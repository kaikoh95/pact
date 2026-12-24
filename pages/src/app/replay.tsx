// A finished job played back, with the avatar drawn over the recording from each step's spot and second.
import { CallSound } from "./call.tsx"
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type VideoHTMLAttributes } from "react"
import type { Job, Recording, Step } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { plays, useFile, type NoFilm } from "../wire.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Loading, Problem } from "../look/button.tsx"
import { Face } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { day, length, size } from "../look/words.ts"
import { offered } from "./here.tsx"
import { Dialog } from "./dialog.tsx"
import { Missing } from "./job.tsx"
import { Page } from "./page.tsx"

type Timed = Step & { second: number }
const BEFORE = 1
const AFTER = 3
const UNPLAYED = {
  gone: "The recording isn’t on your Mac any more. It may have been moved or deleted.",
  changed: "The recording changed on your Mac. Open this page again to play it.",
  broken: "The recording can’t be played here.",
}
const WHY_EARLY = { disk: "It stopped early: the disk was nearly full.", sleep: "It stopped early: the Mac went to sleep.", "turned off": "It was turned off part way.", cut: "Pact was closed part way." }

/** The avatar stands to the right of the spot, or to its left where there is no room, and never on it. */
function Drawn({ step }: { step: Timed }) {
  const me = useView("me")
  if (!me) return null
  const you = step.who === "you"
  const who = you ? "You" : me.pact
  const percent = (share: number) => `${share * 100}%`
  const [x, y, w, h] = step.spot ?? [0, 0, 0, 0]
  const right = x + w < 0.86
  return (
    <>
      {step.spot && !you && <span className="spot" data-kind={me.avatar} style={{ left: percent(x), top: percent(y), width: percent(w), height: percent(h) }} />}
      {step.spot && !you ? (
        <span className="actor" style={{ left: right ? percent(x + w + 0.012) : percent(x - 0.102), top: percent(Math.min(0.86, Math.max(0, y + h / 2 - 0.08))) }}>
          <Face kind={me.avatar} mood="working" size={64} />
        </span>
      ) : (
        // With nothing to stand beside it is at home, and it covers its eyes while you are in control.
        <span className="actor at-home">
          <Face kind={me.avatar} mood={you ? "eyes shut" : "working"} size={56} />
        </span>
      )}
      <span className="caption gel" data-who={step.who}>
        {who}: {step.words}
      </span>
    </>
  )
}

/** A job's films play as one. The next one waits, loaded and hidden, so that there is no gap. */
function useFilms(films: Recording[], passing: (now: number) => number | undefined) {
  const videos = useRef(new Map<number, HTMLVideoElement>())
  const [film, setFilm] = useState(0)
  const current = useRef(0)
  // Where to start the film that is about to be shown.
  const pending = useRef<{ second: number; play: boolean }>(null)
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [broken, setBroken] = useState<Record<string, NoFilm["why"]>>({})
  const [shape, setShape] = useState(16 / 10)

  const total = films.reduce((sum, film) => sum + film.seconds, 0)
  const player = () => videos.current.get(current.current)
  const now = () => (films[current.current]?.from ?? 0) + (player()?.currentTime ?? 0)
  const failed = (url: string, why: NoFilm["why"] = "broken") => setBroken((all) => ({ [url]: why, ...all }))
  const play = () => void player()?.play().catch(() => failed(films[current.current]!.url))

  function goTo(second: number, start = player() ? !player()!.paused : false) {
    const to = Math.max(0, Math.min(total, second))
    const next = Math.max(0, films.findLastIndex((film) => film.from <= to))
    setAt(to)
    if (next === current.current) {
      if (player()) player()!.currentTime = to - films[next]!.from
      if (start) play()
      return
    }
    player()?.pause()
    current.current = next
    pending.current = { second: to - films[next]!.from, play: start }
    setFilm(next)
  }
  function begin() {
    const video = player()
    if (!video || video.readyState === 0) return
    if (video.videoWidth) setShape(video.videoWidth / video.videoHeight)
    const from = pending.current
    if (!from) return
    pending.current = null
    video.currentTime = from.second
    if (from.play) play()
  }
  useLayoutEffect(begin, [film])

  /** Only the film on show is listened to. */
  const mine = (run: () => void) => (event: { currentTarget: HTMLVideoElement }) => void (event.currentTarget === player() && !pending.current && run())
  function passed() {
    const second = now()
    setAt(second)
    if (player()!.paused) return
    const skip = passing(second)
    if (skip === undefined) return
    if (skip === Infinity) player()!.pause()
    else goTo(skip, true)
  }
  const videoFor = (index: number) => ({
    ref: (video: HTMLVideoElement | null) => void (video ? videos.current.set(index, video) : videos.current.delete(index)),
    onLoadedMetadata: (event: { currentTarget: HTMLVideoElement }) => void (event.currentTarget === player() && begin()),
    onTimeUpdate: mine(passed),
    onSeeked: mine(passed),
    onPlay: mine(() => setPlaying(true)),
    onPause: mine(() => setPlaying(false)),
    onEnded: mine(() => films[index + 1] && goTo(films[index + 1]!.from, true)),
    onError: () => failed(films[index]!.url),
  })

  return { film, at, playing, total, shape, broken: broken[films[film]?.url ?? ""], failed, now, goTo, play, player, videoFor }
}

type Filmed = { url: string; still?: string | undefined; steps: number[]; failed(why: NoFilm["why"]): void }

/** One film. Where it can't be played from its address, a player brings it in pieces and draws over it. */
function Film({ url, still, steps, failed, ref, ...rest }: Filmed & VideoHTMLAttributes<HTMLVideoElement> & { ref: (video: HTMLVideoElement | null) => void }) {
  const play = plays()
  const src = useFile(play ? undefined : url)
  const poster = useFile(still)
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const player = play?.(video.current!, canvas.current!, { url, steps, failed })
    return () => player?.close()
  }, [url])
  return (
    <>
      <video
        {...rest}
        data-file={url}
        src={src}
        poster={poster}
        ref={(element) => {
          video.current = element
          ref(element)
        }}
      />
      {play && <canvas ref={canvas} className="still" hidden />}
    </>
  )
}

function Player({ job }: { job: Job }) {
  const me = useView("me")
  const settings = useView("settings")
  const [everything, setEverything] = useState(false)
  // Without a recording the steps are still there to walk through.
  const [chosen, setChosen] = useState(0)
  const [asking, setAsking] = useState(false)
  const [deleted, setDeleted] = useState(false)
  const remove = useAction()
  const films = job.recordings
  const recorded = films.length > 0
  const last = films.at(-1)
  const steps = job.steps.filter((step): step is Timed => step.second !== undefined).sort((a, b) => a.second - b.second)

  /** On just the steps, what lies between them is passed over: where to go from here, if anywhere. */
  const passing = (now: number) => {
    if (everything || !steps.length || steps.some((step) => now >= step.second - BEFORE - 0.05 && now < step.second + AFTER)) return
    const next = steps.find((step) => step.second - BEFORE > now)
    return next ? next.second - BEFORE : Infinity
  }
  const { film, at, playing, total, shape, broken, failed, now, goTo, play, player, videoFor } = useFilms(films, passing)

  const shown = recorded ? steps : job.steps.map((step, i): Timed => ({ ...step, second: i }))
  const index = recorded ? Math.max(0, shown.findLastIndex((step) => step.second - BEFORE <= at)) : chosen
  const step = shown[index]
  const who = (step: Step) => (step.who === "you" ? "You" : step.who === "friend" ? "A friend" : (me?.pact ?? "Pact"))
  const spoken = step ? `${step.words}, by ${step.who === "you" ? "you" : step.who === "friend" ? "a friend" : (me?.pact ?? "Pact")}` : ""

  const choose = (i: number) => {
    const to = shown[Math.max(0, Math.min(shown.length - 1, i))]
    if (!to) return
    if (recorded) goTo(to.second)
    else setChosen(shown.indexOf(to))
  }
  const toggle = () => {
    if (!player()) return
    if (!player()!.paused) return player()!.pause()
    const final = steps.at(-1)
    if (!everything && final && now() >= final.second + AFTER - 0.1) goTo(Math.max(0, steps[0]!.second - BEFORE), true)
    else if (now() >= total - 0.1) goTo(0, true)
    else play()
  }

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      const target = event.target as Element
      if (event.altKey || event.ctrlKey || event.metaKey || target.closest('input:not([type="radio"]), textarea, dialog, .home, [role="menu"]')) return
      if (event.key === " " && !target.closest("button, a, input")) {
        event.preventDefault()
        toggle()
      } else if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && !target.closest("input")) {
        event.preventDefault()
        const way = event.key === "ArrowRight" ? 1 : -1
        if (everything && recorded) goTo(now() + 5 * way)
        else choose(index + way)
      }
    }
    addEventListener("keydown", keys)
    return () => removeEventListener("keydown", keys)
  })

  useEffect(() => {
    if (!settings?.readAloud || !spoken || (!playing && at === 0)) return
    speechSynthesis.cancel()
    speechSynthesis.speak(new SpeechSynthesisUtterance(spoken))
  }, [spoken, settings?.readAloud])
  useEffect(() => () => speechSynthesis.cancel(), [])

  const filled = (i: number) => {
    if (i !== index) return i < index ? 1 : 0
    if (!recorded) return 1
    const to = shown[i + 1]?.second ?? total
    return Math.max(0.08, Math.min(1, (at - shown[i]!.second) / Math.max(1, to - shown[i]!.second)))
  }

  return (
    <>
      {recorded ? (
        <div className="screen card" style={{ aspectRatio: shape, maxWidth: `calc(62dvh * ${shape})` }}>
          {films.slice(film, film + 2).map((one, ahead) => (
            <Film
              key={one.url}
              {...videoFor(film + ahead)}
              hidden={ahead > 0}
              url={one.url}
              still={film + ahead === 0 ? job.picture : undefined}
              steps={steps.filter((step) => step.second >= one.from && step.second < one.from + one.seconds).map((step) => step.second - one.from)}
              failed={(why) => failed(one.url, why)}
              preload="auto"
              playsInline
              onClick={toggle}
            />
          ))}
          {step && <Drawn step={step} />}
        </div>
      ) : (
        <p className="note" role={deleted ? "status" : undefined}>
          {deleted ? "The recording was moved to the Trash" : "There’s no recording of this job"}. Here is what was done.
        </p>
      )}
      {broken && (
        <p className="problem" role="alert">
          <Icon name="triangle-alert" size={18} />
          <span>{UNPLAYED[broken]}</span>
        </p>
      )}
      <div className="transport panel gel">
        {recorded && (
          <div className="transport-top">
            <button type="button" className="btn go round big" aria-label={playing ? "Pause" : "Play"} onClick={toggle}>
              <Icon name={playing ? "pause" : "play"} />
            </button>
            <input type="range" aria-label="Position" aria-valuetext={`${Math.round(at)} of ${Math.round(total)} seconds`} min={0} max={total} step={1} value={at} style={{ "--played": `${(at / total) * 100}%` } as CSSProperties} onChange={(event) => goTo(Number(event.target.value))} />
          </div>
        )}
        {shown.length === 0 && <p className="note">Nothing was done on the screen in this job.</p>}
        <ol className="track" aria-label="Steps">
          {shown.map((one, i) => (
            <li key={one.id}>
              <button type="button" aria-current={i === index ? "step" : undefined} onClick={() => choose(i)}>
                <span className="bar">
                  <span style={{ width: `${filled(i) * 100}%` }} />
                </span>
                <span className="track-words">{one.words}</span>
                <span className="who" data-who={one.who}>
                  {who(one)}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
      <p className="hidden" role="status">
        {step ? `Step ${index + 1} of ${shown.length}: ${spoken}` : ""}
      </p>
      {recorded ? <CallSound job={job} at={at} playing={playing} onGo={(second) => goTo(second, true)} /> : <CallSound job={job} />}
      {last && (
        <Card className="recording">
          <div>
            <p>
              <b>Recording on this Mac, {size(films.reduce((sum, film) => sum + film.bytes, 0))}</b>
            </p>
            <p className="note">
              {last.ended ? WHY_EARLY[last.ended] : "Only you can delete it"}
            </p>
          </div>
          <div className="buttons">
            {offered("show") && (
              <Act look="go" icon="folder" onPress={() => send("show", { job: job.id, what: "recording" })}>
                Show in folder
              </Act>
            )}
            <Button onClick={() => setAsking(true)}>Delete…</Button>
          </div>
        </Card>
      )}
      {asking && recorded && (
        <Dialog title="Delete this recording?" onClose={() => setAsking(false)}>
          <p>It goes to the Mac’s Trash. The rest of the job stays: its steps, Why? and its proof.</p>
          <Problem why={remove.why} />
          <div className="buttons end">
            <Button onClick={() => setAsking(false)}>Cancel</Button>
            <Button
              look="go"
              busy={remove.busy}
              onClick={() =>
                void remove.run(async () => {
                  await send("tidy", { what: "recordings", ids: [job.id] })
                  setDeleted(true)
                  setAsking(false)
                })
              }
            >
              Move to Trash
            </Button>
          </div>
        </Dialog>
      )}
      {recorded && (
        <fieldset className="segment gel">
          <legend className="hidden">What to play</legend>
          {[false, true].map((all) => (
            <label key={String(all)}>
              <input type="radio" name="play" checked={everything === all} onChange={() => setEverything(all)} />
              <span>{all ? "Everything" : "Just the steps"}</span>
            </label>
          ))}
        </fieldset>
      )}
    </>
  )
}

export function Replay({ id }: { id: string }) {
  const job = useView(`job/${id}`)
  if (job === undefined) return <Loading />
  if (job === null) return <Missing title="That job isn’t here" words="It may have been forgotten, or the address may be wrong." />
  const sub = `${day(job.ended ?? job.started)}${job.recordings.length ? `, ${length(job.recordings.reduce((sum, film) => sum + film.seconds, 0))}, with sound` : ""}`
  return (
    <Page wide title={job.title || "Untitled"} sub={sub} back={{ to: `/history/${id}`, words: "History" }}>
      <div className="replay">
        <Player job={job} />
      </div>
    </Page>
  )
}
