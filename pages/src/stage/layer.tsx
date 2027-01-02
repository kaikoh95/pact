import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties } from "react"
import type { Kind } from "../../../engine/src/types.ts"
import type { Box } from "../../../service/src/contract.ts"
import { hear, inApp, tell } from "../bridge.ts"
import { watchTyping } from "./typing.ts"
import { send, useLine, useView } from "../line.ts"
import { layer, type Layer as Drawing, type Scene } from "../light/layer.ts"
import { useNewTask } from "../app/ask-box.tsx"
import { TaskList } from "../app/panel.tsx"
import { Circle } from "../look/circle.tsx"
import { Group } from "../look/group.tsx"
import { useGroupAsks } from "../app/group-asks.ts"
import { newCount, newLines, roomNews } from "../app/news.ts"
import { saying } from "../app/saying.ts"
import type { Mood } from "../look/face.tsx"
import { Question } from "../look/question.tsx"
import { useLook } from "../look/theme.tsx"
import { useAreas } from "./areas.ts"
import { CallStart } from "./call-start.tsx"
import { useDragging } from "./dragging.ts"
import { askAt, circleAt, opensAt, pillAt, placeOn, stand, tieAt, yields, type Rect, type Stand } from "./geometry.ts"
import { lineWords, look, presence, start } from "./presence.ts"
import { useCounted } from "../look/resumes.ts"
import { useReturning, useSize, useWindow } from "./use.ts"

const stills = import.meta.glob<string>("../../../site/public/assets/{fire,water,grass}.webp", { eager: true, query: "?url", import: "default" })
const at = (r: Rect): CSSProperties => ({ left: r.x, top: r.y, width: r.w, height: r.h })

/** The whole main display, in points from this layer's top left: the layer fills what the menu bar and the Dock leave free. */
const display = (): Rect => {
  const { availLeft = 0, availTop = 0 } = screen as Screen & { availLeft?: number; availTop?: number }
  return { x: -availLeft, y: -availTop, w: screen.width, h: screen.height }
}

function picture() {
  const asked = !inApp && new URLSearchParams(location.search).get("over")
  if (!asked) return undefined
  const url = new URL(asked, location.href)
  return url.origin === location.origin ? url.pathname : undefined
}

export function Layer() {
  const settings = useLook()
  const stage = useView("stage") ?? null, now = useView("now"), all = useView("allNow"), me = useView("me"), line = useLine()
  const friends = useView("friends")
  const win = useWindow()
  const [state, happen] = useReducer(presence, start)
  const [summons, setSummons] = useState(0)
  const question = stage?.question
  const group = useGroupAsks()
  const theirs_ = question ? undefined : group[0]
  const asking = question?.id ?? theirs_?.step.step
  const control = stage?.control
  const idle = !stage
  const quiet = useRef(idle)
  quiet.current = idle

  useEffect(() => hear((message) => {
    if ("pointer" in message) happen({ pointer: message.pointer })
    else if ("clicked" in message) happen(quiet.current ? { elsewhere: true } : { clicked: message.clicked })
    else if ("summon" in message) {
      happen({ summoned: message.summon })
      if (message.summon) setSummons((was) => was + 1)
    }
  }), [])
  useEffect(() => {
    const pressed = (event: PointerEvent) => {
      const on = event.target as Element
      if (!on.closest("[data-own], .home")) { if (!inApp) happen(quiet.current ? { elsewhere: true } : { clicked: "page" }) }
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
  const last = useRef(control)
  useEffect(() => {
    if (control === "you") happen({ tookOver: true })
    else if (control && last.current === "you") happen({ handedBack: true })
    if (control) last.current = control
  }, [control])
  useEffect(() => happen({ asked: asking ?? null }), [asking])
  useEffect(() => happen({ handedBack: true }), [stage?.job])
  useEffect(() => tell({ open: state.list }), [state.list])
  useEffect(() => { if (summons) document.querySelector<HTMLElement>(".circle-list textarea")?.focus() }, [summons])

  useEffect(() => watchTyping((typing) => tell({ typing })), [])

  const [lineRef, lineSize] = useSize<HTMLDivElement>({ w: 180, h: 30 })
  const [cardRef, cardSize] = useSize<HTMLDivElement>({ w: 340, h: 200 })
  const measure = useCallback((home: HTMLDivElement | null) => lineRef(home?.querySelector<HTMLDivElement>(".circle-line") ?? null), [lineRef])
  const measureCard = useCallback((place: HTMLDivElement | null) => cardRef(place?.querySelector<HTMLDivElement>(".ask") ?? null), [cardRef])

  const told = saying(all, me?.paused ?? false, group.length)
  const mood: Mood = control === "you" ? "eyes shut" : stage?.avatar.mood ?? told.mood
  const resting = mood === "resting" && !asking
  const kept = settings?.floatingAt
  const nest = circleAt(win, resting, kept)
  const dragged = useDragging(win, nest, (floatingAt) => send("settings", { floatingAt }))
  const circle = circleAt(win, resting, dragged ?? kept)
  const opens = opensAt(win, circle)
  const disc = { x: circle.cx - circle.r, y: circle.cy - circle.r, w: circle.r * 2, h: circle.r * 2 }
  const pill = pillAt(win, circle, lineSize.w)
  const on = (box: Box) => placeOn(inApp ? display() : { x: 0, y: 0, ...win }, box, stage?.frame)
  const target = stage && control === "pact" && stage.avatar.at === "out" && stage.avatar.spot ? on(stage.avatar.spot) : null
  const about = question?.spot ? on(question.spot) : target ?? undefined
  const floor = { x: 0, y: win.h, w: win.w, h: 0 }
  const shown = question && state.card === question.id ? question : undefined
  const prices = shown?.spot ? (shown.keep ?? []).map(on) : []
  const shared = !idle && theirs_ && state.card === asking ? theirs_ : undefined
  const card = shown || shared ? askAt(win, shown?.spot && about, target ?? undefined, { w: 340, h: cardSize.h + 2 }, [disc, pill, ...prices], floor) : null
  const held = useRef<Stand | null>(null)
  const word = { x: circle.cx - 40, y: opens.up ? disc.y - 64 : disc.y + disc.h + 40, w: 80, h: 24 }
  const beside = target ? stand(win, target, [disc, pill, ...(stage?.call ? [word] : [])], held.current, card ? [card] : []) : null
  const outlined = stage?.avatar.used ? null : target
  held.current = beside
  const tie = beside && target ? tieAt(win, circle, beside, target, card ?? undefined) : null
  const returning = useReturning(!!beside)

  const covers = (piece: Rect) => !!target && yields(piece, target)
  const near = look(state, [disc, pill, ...(card ? [card] : [])], control)
  const shows = idle && (told.needs || !told.idle && mood !== "resting" || dragged) ? "solid" : near
  const hushed = idle && told.small && shows !== "solid"
  const aside = state.front && !state.list && (covers(disc) || covers(pill))
  useAreas(state, aside ? ["circle", "line"] : hushed ? ["line"] : [])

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
  const scene: Scene = { window: stage?.window, win, circle, behind: !state.front && control !== "pact", mood, at: beside, tie, target: outlined }
  const drawn = useRef("")
  useLayoutEffect(() => {
    if (!drawing || drawing === "cannot") return
    const next = JSON.stringify([scene.window, win, circle, scene.behind, mood, beside?.box, outlined, tie?.to, tie?.path.length])
    if (next === drawn.current) return
    drawn.current = next
    drawing.set(scene)
  })
  useEffect(() => { drawn.current = "" }, [drawing])

  const fresh = useNewTask()
  const steer = () => {
    const box = document.querySelector(".circle-list .task-box")?.getBoundingClientRect()
    if (box && drawing && drawing !== "cannot") drawing.steer([box.x + box.width / 2, box.y])
  }

  const said = useCounted(stage?.line ?? "", stage?.resumes)
  const carried = (now?.jobs ?? []).filter((job) => job.carry && job.state === "waiting").map((job) => ({ job: job.id, kind: "open" as const }))
  const asks = [...(now?.asks ?? []).filter((one) => one.id !== question?.id), ...(question && !question.waiting ? [question] : []), ...carried, ...group.map(({ step }) => ({ job: step.step, kind: "yes" as const }))]
  const { words, needs } = stage ? lineWords({ line: said, counts: stage.resumes !== undefined, control: stage.control }, asks, shown?.kind ?? (shared ? "yes" : null)) : { words: told.line, needs: told.needs }
  const circles = useView("circles"), news = roomNews(circles, "")
  const list = [
    ...(idle ? group.map(({ step, room }) => ({ id: step.step, title: "Waiting for your yes", note: room.title, open: () => tell({ go: `/room/${room.id}` }) })) : []),
    ...news.map((one) => ({ id: one.circle, title: one.words, note: newLines(one.lines), open: () => tell({ go: `/circles/${one.circle}` }) })),
  ]
  // Closed by a key, the circle takes the focus back, which is not someone moving to it by keyboard.
  const closing = useRef(false)
  const open = useCallback((next: boolean) => {
    closing.current = !next
    queueMicrotask(() => (closing.current = false))
    happen(next ? { line: true } : { escape: true })
  }, [])
  const over = picture()

  const here = stage ? (friends?.list ?? []).filter((one) => one.job === stage.job) : []

  return (
    <main className="layer" aria-label="Pact over this window">
      {over && <img className="over" src={over} alt="" />}
      <p className="hidden" aria-live="polite">{question ? `${question.title} ${question.lines.join(". ")}` : theirs_ ? `${theirs_.step.title} ${theirs_.step.lines.join(". ")}` : ""}</p>
      {(stage || me?.setUp === "done") && (
        <>
          {control === "you" && state.pointer && <span className="hand" aria-hidden="true" style={{ transform: `translate(${state.pointer[0]}px, ${state.pointer[1]}px)` }} />}
          <div ref={measure} className="held" data-idle={idle || undefined} data-side={opens.side} data-up={opens.up || undefined} style={{ "--x": `${opens.side === "middle" ? circle.cx : opens.side === "left" ? circle.cx - circle.r : win.w - circle.cx - circle.r}px`, "--y": `${opens.up ? win.h - circle.cy - circle.r : circle.cy - circle.r}px`, "--room": `${Math.max(160, opens.room)}px` } as CSSProperties} data-away={aside || undefined} onFocus={(event) => event.target.matches(":focus-visible") && !closing.current && happen({ keyboard: true })} onBlur={() => happen({ keyboard: false })}>
            <Circle
              kind={kind} name={me?.pact || "Pact"} line={words} more={newCount(news.length)} needs={needs} small={resting} quiet={hushed}
              mood={beside || returning ? "away" : mood} presence={aside && shows === "solid" ? "see" : shows}
              open={state.list} onOpen={open} onFront={() => happen({ line: true })}
            >
              <TaskList
                jobs={all?.jobs ?? []} asks={all?.asks ?? []} here={stage?.job} trouble={line === "coming back" ? "Pact can’t be reached just now." : stage?.bar?.why}
                rooms={(circles ?? []).flatMap((circle) => circle.rooms.filter((room) => room.state !== "over"))} news={list} fresh={fresh}
                call={(job) => <CallStart job={job} onStarted={() => happen({ escape: true })} />} go={(path) => tell({ go: path })} onSent={steer}
              />
            </Circle>
          </div>
          {(shown || shared) && card && (
            <div key={asking} ref={measureCard} className="asked" data-own data-behind={!state.front || undefined} inert={!state.front} style={{ left: card.x, top: card.y, width: card.w, "--most": `${card.h}px` } as CSSProperties}>
              {shown ? <Question question={shown} level={2} /> : <Group step={shared!.step} room={shared!.room} level={2} open={() => tell({ go: `/room/${shared!.room.id}` })} />}
            </div>
          )}
          {here.length > 0 && (
            <div className="guests" data-own style={{ top: 9 + (stage?.recording ? 32 : 0) }}>
              {here.map((one) => (
                <p key={one.id} className="recording gel frost" role="status">
                  <span>{one.name} {one.control ? "is in control" : "is watching"}</span>
                  <button type="button" className="guest-end" onClick={() => void send("browser", { id: one.id, end: true }).catch(() => {})}>End</button>
                </p>
              ))}
            </div>
          )}
          {stage?.call && <span className="call-rings" data-rings={stage.call === "speaking" ? 2 : 1} aria-hidden="true" style={at(beside ? beside.box : disc)} />}
          {stage?.call && <p className="call-word gel frost" style={{ left: circle.cx, top: word.y }}>On a call</p>}
          {stage?.recording && <p className="recording gel frost" data-away={covers({ x: win.w - 130, y: 8, w: 122, h: 28 }) || undefined}><i aria-hidden="true" /><span>Recording</span></p>}
        </>
      )}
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
