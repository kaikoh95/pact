// The layer over the window Pact is using. This puts the pieces where geometry.ts says, as presence.ts says they
// should look, and hands the light to light/layer.ts. The circle and the question are the app's own.
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties } from "react"
import type { Kind } from "../../../engine/src/types.ts"
import { hear, inApp, tell } from "../bridge.ts"
import { watchTyping } from "./typing.ts"
import { send, useLine, useView } from "../line.ts"
import { layer, HOME_MS, type Layer as Drawing, type Scene } from "../light/layer.ts"
import { Circle, TaskList } from "../look/circle.tsx"
import { Group } from "../look/group.tsx"
import { useGroupAsks } from "../app/group-asks.ts"
import type { Mood } from "../look/face.tsx"
import { Question } from "../look/question.tsx"
import { useLook } from "../look/theme.tsx"
import { useAreas } from "./areas.ts"
import { Bar } from "./bar.tsx"
import { askAt, barAt, circleAt, pillAt, stand, targetAt, tieAt, yields, type Rect, type Stand } from "./geometry.ts"
import { lineWords, look, presence, start } from "./presence.ts"
import { useSize, useWindow } from "./use.ts"

const stills = import.meta.glob<string>("../../../site/public/assets/{fire,water,grass}.webp", { eager: true, query: "?url", import: "default" })
const at = (r: Rect): CSSProperties => ({ left: r.x, top: r.y, width: r.w, height: r.h })

// Only a picture of this site's own, to look at the layer in a browser.
function picture() {
  const asked = !inApp && new URLSearchParams(location.search).get("over")
  if (!asked) return undefined
  const url = new URL(asked, location.href)
  return url.origin === location.origin ? url.pathname : undefined
}

// True while the avatar is on its way back, so that the circle stays empty until it arrives.
function useReturning(out: boolean) {
  const [returning, setReturning] = useState(false)
  const [was, setWas] = useState(out)
  if (was !== out) {
    setWas(out)
    setReturning(!out && !document.documentElement.hasAttribute("data-still") && !matchMedia("(prefers-reduced-motion: reduce)").matches)
  }
  useEffect(() => {
    if (!returning) return
    const done = setTimeout(() => setReturning(false), HOME_MS)
    return () => clearTimeout(done)
  }, [returning])
  return returning
}

export function Layer() {
  useLook()
  const stage = useView("stage") ?? null, now = useView("now"), me = useView("me"), line = useLine()
  const friends = useView("friends")
  const win = useWindow()
  const [state, happen] = useReducer(presence, start)
  const question = stage?.question
  // Pact's own question comes first. The group's waits until there is none.
  const group = useGroupAsks()
  const theirs_ = question ? undefined : group[0]
  const asking = question?.id ?? theirs_?.step.step
  const control = stage?.control

  // ---------- What they do ----------
  useEffect(() => hear((message) => {
    if ("pointer" in message) happen({ pointer: message.pointer })
    else if ("clicked" in message) happen({ clicked: message.clicked })
  }), [])
  useEffect(() => {
    const pressed = (event: PointerEvent) => {
      const on = event.target as Element
      if (!on.closest("[data-own], .home")) { if (!inApp) happen({ clicked: "page" }) }
      else if (!on.closest(".home")) happen({ elsewhere: true })
    }
    const moved = (event: PointerEvent) => happen({ pointer: [event.clientX, event.clientY] })
    addEventListener("pointerdown", pressed)
    if (!inApp) addEventListener("pointermove", moved)
    return () => {
      removeEventListener("pointerdown", pressed)
      removeEventListener("pointermove", moved)
    }
  }, [])
  const last = useRef(control) // kept while the window is away, and with it the stage
  useEffect(() => {
    if (control === "you") happen({ tookOver: true })
    else if (control && last.current === "you") happen({ handedBack: true })
    if (control) last.current = control
  }, [control])
  useEffect(() => happen({ asked: asking ?? null }), [asking])

  useEffect(() => watchTyping((typing) => tell({ typing })), [])

  // ---------- Where everything stands ----------
  const [lineRef, lineSize] = useSize<HTMLDivElement>({ w: 180, h: 30 })
  const [cardRef, cardSize] = useSize<HTMLDivElement>({ w: 340, h: 200 })
  const measure = useCallback((home: HTMLDivElement | null) => lineRef(home?.querySelector<HTMLDivElement>(".circle-line") ?? null), [lineRef])
  // The card itself, which knows how much it holds also where it is kept shorter than that.
  const measureCard = useCallback((place: HTMLDivElement | null) => cardRef(place?.querySelector<HTMLDivElement>(".ask") ?? null), [cardRef])

  const mood: Mood = control === "you" ? "eyes shut" : stage?.avatar.mood ?? "resting"
  const resting = mood === "resting" && !asking
  const circle = circleAt(win, resting)
  const disc = { x: circle.cx - circle.r, y: 0, w: circle.r * 2, h: circle.r * 2 }
  const pill = pillAt(win, circle, lineSize.w)
  const target = stage && control === "pact" && stage.avatar.at === "out" && stage.avatar.spot ? targetAt(win, stage.avatar.spot) : null
  const about = question?.spot ? targetAt(win, question.spot) : target ?? undefined
  const place = stage?.bar ? barAt(win, target ?? about) : null
  const floor = place ?? { x: 0, y: win.h, w: win.w, h: 0, compact: false }
  const shown = question && state.card === question.id ? question : undefined
  const prices = shown?.spot ? (shown.keep ?? []).map(box => targetAt(win, box)) : [] // the amount the card asks about
  const shared = theirs_ && state.card === asking ? theirs_ : undefined
  const card = shown || shared ? askAt(win, shown?.spot && about, target ?? undefined, { w: 340, h: cardSize.h + 2 }, [disc, pill, ...prices], floor) : null
  const held = useRef<Stand | null>(null)
  const beside = target ? stand(win, target, [disc, pill], held.current, [...(place ? [place] : []), ...(card ? [card] : [])]) : null
  const outlined = stage?.avatar.used ? null : target
  held.current = beside
  const tie = beside && target ? tieAt(win, circle, beside, target, card ?? undefined) : null
  const returning = useReturning(!!beside)

  const covers = (piece: Rect) => !!target && yields(piece, target)
  const shows = look(state, [disc, pill, ...(card ? [card] : []), ...(place ? [place] : [])])
  // Over what it is about to use, the circle and its line turn see-through and give up their clicks.
  const aside = state.front && !state.list && (covers(disc) || covers(pill))
  useAreas(state, aside ? ["circle", "line"] : [])

  // ---------- The light ----------
  const canvas = useRef<HTMLCanvasElement>(null)
  const [drawing, setDrawing] = useState<Drawing | "cannot" | null>(null)
  const kind: Kind = me?.avatar ?? "fire"
  const known = !!me
  useEffect(() => {
    if (!known) return
    let gone = false, made: Drawing | undefined
    layer(canvas.current!, kind, () => setDrawing("cannot")).then(
      (next) => { if (gone) next.end(); else setDrawing((made = next)) },
      () => { if (!gone) setDrawing("cannot") },
    )
    return () => { gone = true; made?.end(); setDrawing(null) }
  }, [kind, known])
  const scene: Scene = { window: stage?.window, win, circle, behind: !state.front, mood, at: beside, tie, target: outlined }
  const drawn = useRef("")
  useLayoutEffect(() => {
    if (!drawing || drawing === "cannot") return
    const next = JSON.stringify([scene.window, win, circle, scene.behind, mood, beside?.box, outlined, tie?.to, tie?.path.length])
    if (next === drawn.current) return
    drawn.current = next
    drawing.set(scene)
  })
  useEffect(() => { drawn.current = "" }, [drawing])

  // ---------- Commands ----------
  const take = async () => {
    await send("take", { job: stage!.job })
    happen({ tookOver: true })
  }
  const back = () => send("back", { job: stage!.job })
  const steer = (from: HTMLElement) => {
    const box = from.getBoundingClientRect()
    if (drawing && drawing !== "cannot") drawing.steer([box.x + box.width / 2, box.y])
    happen({ steered: true })
  }

  // a job waits for them with a question, or with "Carry on"
  const carried = (now?.jobs ?? []).filter((job) => job.carry && job.state === "waiting").map((job) => ({ job: job.id, kind: "open" as const }))
  const asks = [...(now?.asks ?? []).filter((one) => one.id !== question?.id), ...(question && !question.waiting ? [question] : []), ...carried, ...group.map(({ step }) => ({ job: step.step, kind: "yes" as const }))]
  const { words, needs } = stage ? lineWords({ line: stage.line, mood, control: stage.control }, asks, shown?.kind ?? (shared ? "yes" : null)) : { words: "", needs: false }
  const open = useCallback((next: boolean) => happen(next ? { line: true } : { escape: true }), [])
  const over = picture()

  // Someone else in this job: said on the layer, in every window of the owner's, with End beside it.
  const here = (friends?.list ?? []).filter((one) => one.job === stage?.job)

  return (
    <main className="layer" aria-label="Pact over this window">
      {over && <img className="over" src={over} alt="" />}
      <p className="hidden" aria-live="polite">{question ? `${question.title} ${question.lines.join(". ")}` : theirs_ ? `${theirs_.step.title} ${theirs_.step.lines.join(". ")}` : ""}</p>
      {stage && (
        <>
          {control === "you" && state.pointer && <span className="hand" aria-hidden="true" style={{ transform: `translate(${state.pointer[0]}px, ${state.pointer[1]}px)` }} />}
          <div ref={measure} className="held" data-away={aside || undefined} onFocus={(event) => event.target.matches(":focus-visible") && happen({ keyboard: true })} onBlur={() => happen({ keyboard: false })}>
            <Circle
              kind={kind} name={me?.pact || "Pact"} line={words} needs={needs} small={resting}
              mood={beside || returning ? "away" : mood} presence={aside && shows === "solid" ? "see" : shows}
              open={state.list} onOpen={open} onFront={() => happen({ line: true })}
            >
              <TaskList jobs={now?.jobs ?? []} onJob={(id) => tell({ go: `/job/${id}` })} onAsk={(wish) => send("ask", { words: wish })} />
            </Circle>
          </div>
          {(shown || shared) && card && (
            <div key={asking} ref={measureCard} className="asked" data-own data-behind={!state.front || undefined} inert={!state.front} style={{ left: card.x, top: card.y, width: card.w, "--most": `${card.h}px` } as CSSProperties}>
              {shown ? <Question question={shown} level={2} /> : <Group step={shared!.step} room={shared!.room} level={2} open={() => tell({ go: `/room/${shared!.room.id}` })} />}
            </div>
          )}
          {place && <Bar stage={stage} place={place} why={line === "coming back" ? "Pact can’t be reached just now." : undefined} onSteer={steer} onTake={take} onBack={back} />}
          {here.length > 0 && (
            <div className="guests" data-own style={{ top: 9 + (stage.recording ? 32 : 0) }}>
              {here.map((one) => (
                <p key={one.id} className="recording gel frost" role="status">
                  <span>{one.name} {one.control ? "is in control" : "is watching"}</span>
                  <button type="button" className="guest-end" onClick={() => void send("browser", { id: one.id, end: true }).catch(() => {})}>End</button>
                </p>
              ))}
            </div>
          )}
          {/* On a call the avatar has rings, where it is: at home, or out beside what it uses. */}
          {stage.call && <span className="call-rings" data-rings={stage.call === "speaking" ? 2 : 1} aria-hidden="true" style={at(beside ? beside.box : disc)} />}
          {stage.call && !beside && <p className="call-word gel frost" style={{ left: circle.cx, top: disc.h + 40 }}>On a call</p>}
          {stage.recording && <p className="recording gel frost" data-away={covers({ x: win.w - 130, y: 8, w: 122, h: 28 }) || undefined}><i aria-hidden="true" /><span>Recording</span></p>}
        </>
      )}
      {/* Under the circle, its line and the cards, so the light never runs across their words. */}
      <canvas ref={canvas} aria-hidden="true" hidden />
      {target && drawing === "cannot" && (
        <div aria-hidden="true">
          {beside && <img className="spare" src={stills[`../../../site/public/assets/${kind}.webp`]} alt="" style={at(beside.box)} />}
          {outlined && <span className="spare-ring" data-kind={kind} style={at(outlined)} />}
        </div>
      )}
    </main>
  )
}
