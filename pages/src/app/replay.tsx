import { CallSound } from "./call.tsx"
import { useEffect, useLayoutEffect, useRef, useState, type VideoHTMLAttributes } from "react"
import { farOf } from "../../../service/src/mac-id.ts"
import type { Job, Recording, Step } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { begun, plays, through, unkeep, useFile, wholeFile, type NoFilm } from "../wire.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Problem } from "../look/button.tsx"
import { Block, Line, Round } from "../look/skeleton.tsx"
import { Icon } from "../look/icon.tsx"
import { OnPicture } from "../look/on-picture.tsx"
import { stamp } from "../look/scrub.ts"
import { Scrubber } from "../look/scrubber.tsx"
import { day, filmName, length, size } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { Missing } from "./job.tsx"
import { Making } from "./making.tsx"
import { Page, PageSkeleton } from "./page.tsx"

type Timed = Step & { second: number }
const FOLLOWS = 150 // ms
const SKIP = 5 // seconds
const UNPLAYED = {
  gone: "The recording isn’t on your Mac any more. It may have been moved or deleted.",
  changed: "The recording changed on your Mac. Open this page again to play it.",
  broken: "The recording can’t be played here.",
}
const WHY_EARLY = { disk: "It stopped early: the disk was nearly full.", sleep: "It stopped early: the Mac went to sleep.", "turned off": "It was turned off part way.", cut: "Pact was closed part way." }

function useFilms(films: Recording[]) {
  const videos = useRef(new Map<number, HTMLVideoElement>())
  const [film, setFilm] = useState(0)
  const current = useRef(0)
  const pending = useRef<{ second: number; play: boolean }>(null)
  const held = useRef<{ playing: boolean; to: number; sought: number; wait?: ReturnType<typeof setTimeout> | undefined }>(null)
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
      if (pending.current) return void (pending.current = { second: to - films[next]!.from, play: start })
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

  function hold() {
    held.current = { playing: playing || pending.current?.play === true, to: at, sought: 0 }
    player()?.pause()
  }
  /** The handle keeps to the finger at once. The picture follows a few times a second, since a phone fetches it from the Mac each time. */
  function slide(second: number) {
    const now = held.current
    if (!now) return
    now.to = second
    setAt(second)
    const seek = () => {
      now.wait = undefined
      now.sought = performance.now()
      goTo(now.to, false)
    }
    if (now.wait === undefined) now.wait = setTimeout(seek, Math.max(0, now.sought + FOLLOWS - performance.now()))
  }
  function letGo(second: number) {
    const was = held.current
    clearTimeout(was?.wait)
    held.current = null
    goTo(second, was?.playing ?? false)
  }
  useEffect(() => () => clearTimeout(held.current?.wait), [])

  const mine = (run: () => void) => (event: { currentTarget: HTMLVideoElement }) => void (event.currentTarget === player() && !pending.current && run())
  const passed = () => void (held.current || setAt(now()))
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

  return { film, at, playing, total, shape, broken: broken[films[film]?.url ?? ""], failed, now, goTo, hold, slide, letGo, play, player, videoFor }
}

type Filmed = { url: string; still?: string | undefined; steps: number[]; failed(why: NoFilm["why"]): void }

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

const savingWords = ({ share, waits }: { share: number; waits: boolean }) => `${waits ? "Waiting for your Mac" : "Saving"}, ${Math.round(share * 100)}%`
const saveWords = (what: string, bytes: string, begun?: number) => (begun ? `${what}: go on from ${Math.floor(begun * 100)}%` : `${what}, ${bytes}`)

function Player({ job }: { job: Job }) {
  const me = useView("me")
  const settings = useView("settings")
  const [chosen, setChosen] = useState(0)
  const [asking, setAsking] = useState(false)
  const [deleted, setDeleted] = useState(false)
  const remove = useAction()
  const whole = wholeFile()
  const [saving, setSaving] = useState<{ share: number; waits: boolean; small: boolean }>()
  const recordings = useRef(job.recordings)
  recordings.current = job.recordings
  const [saved, setSaved] = useState<{ url: string; name: string; kept: string }[]>([])
  // What this browser kept of it is let go only now: Safari reads it while it saves the file.
  useEffect(() => () => saved.forEach((one) => (URL.revokeObjectURL(one.url), unkeep(one.kept))), [saved])
  const [share, setShare] = useState<{ full?: number | undefined; small?: number | undefined }>({})
  const partOf = (small: boolean, i = 0) => `${job.id} ${small ? "small" : "full"} ${i}`
  useEffect(() => {
    if (whole && !saving) void Promise.all([begun(partOf(false)), begun(partOf(true))]).then(([full, small]) => setShare({ full, small }))
  }, [job.id, !saving])
  const save = async (small: boolean) => {
    const all: { url: string; name: string; kept: string }[] = []
    const join = () => send("joinFilm", { job: job.id, ...(small && { small: true as const }) })
    setSaved([])
    setSaving({ share: 0, waits: false, small })
    const one = await through(join).catch((error) => {
      setSaving(undefined)
      throw error
    })
    if (small && one.url === undefined) {
      setSaving(undefined)
      throw new Error("The parts of this recording don’t fit into one smaller file. Use Save.")
    }
    const parts = one.url !== undefined && one.bytes !== undefined ? [{ url: one.url, bytes: one.bytes }] : job.recordings
    const bytes = parts.reduce((sum, film) => sum + film.bytes, 0)
    let before = 0
    try {
      for (const [i, film] of parts.entries()) {
        const kept = partOf(small, i)
        const find = async () => {
          const now = await join()
          return now.url !== undefined ? { url: now.url, stamp: now.stamp } : { url: recordings.current[i]?.url ?? film.url }
        }
        const url = await whole!(kept, find, (share, waits) => setSaving({ share: (before + share * film.bytes) / bytes, waits, small }))
        before += film.bytes
        all.push({ url, name: filmName(job.title || "", i, parts.length), kept })
      }
    } catch (error) {
      all.forEach((one) => URL.revokeObjectURL(one.url))
      throw new Error("The recording couldn’t be fetched from your Mac. Try again.", { cause: error })
    } finally {
      setSaving(undefined)
    }
    setSaved(all)
    for (const one of all) Object.assign(document.createElement("a"), { href: one.url, download: one.name }).click()
  }
  const films = job.recordings
  // Pact, the steps and the call are in the picture and the sound already.
  const drawn = films.length > 0 && films.every((film) => film.whole)
  const recorded = films.length > 0
  const last = films.at(-1)
  const smallBytes = films.every((film) => film.small) ? films.reduce((sum, film) => sum + film.small!, 0) : 0
  const steps = job.steps.filter((step): step is Timed => step.second !== undefined).sort((a, b) => a.second - b.second)
  const { film, at, playing, total, shape, broken, failed, now, goTo, hold, slide, letGo, play, player, videoFor } = useFilms(films)

  const shown = recorded ? steps : job.steps.map((step, i): Timed => ({ ...step, second: i }))
  // A film lands a hair before the second it was sent to.
  const reached = recorded ? shown.findLastIndex((step) => step.second <= at + 0.05) : chosen
  const index = Math.max(0, reached)
  const step = shown[index]
  const who = (step: Step) => (step.who === "you" ? "You" : step.who === "friend" ? "Someone you let in" : (me?.pact ?? "Pact"))
  const spoken = step ? `${step.words}, by ${step.who === "you" ? "you" : step.who === "friend" ? "someone you let in" : (me?.pact ?? "Pact")}` : ""

  const choose = (i: number) => {
    const to = shown[Math.max(0, Math.min(shown.length - 1, i))]
    if (!to) return
    if (recorded) goTo(to.second)
    else setChosen(shown.indexOf(to))
  }
  const toggle = () => {
    if (!player()) return
    if (!player()!.paused) return player()!.pause()
    if (now() >= total - 0.1) goTo(0, true)
    else play()
  }

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      const target = event.target as Element
      if (event.altKey || event.ctrlKey || event.metaKey || target.closest('input:not([type="radio"]), textarea, dialog, .home, [role="menu"]')) return
      if (event.key === " " && !target.closest("button, a, input")) {
        event.preventDefault()
        toggle()
      } else if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && !target.closest('input, [role="slider"]')) {
        event.preventDefault()
        choose(reached + (event.key === "ArrowRight" ? 1 : -1))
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
          {me && !drawn && <OnPicture kind={me.avatar} mood={step?.who === "you" ? "eyes shut" : "working"} spot={step?.who === "you" ? undefined : step?.spot} quiet={!playing} />}
          {step && !drawn && (
            <span className="caption gel" data-who={step.who}>
              {who(step)}: {step.words}
            </span>
          )}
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
            <Scrubber at={at} total={total} onHold={hold} onSlide={slide} onLetGo={letGo} onGo={goTo} />
            <span className="transport-time">{stamp(at, total)}</span>
            <div className="transport-buttons">
              <button type="button" className="btn plain round" aria-label={`Back ${SKIP} seconds`} onClick={() => goTo(at - SKIP)}>
                −{SKIP}
              </button>
              <button type="button" className="btn go round big" aria-label={playing ? "Pause" : "Play"} onClick={toggle}>
                <Icon name={playing ? "pause" : "play"} />
              </button>
              <button type="button" className="btn plain round" aria-label={`Forward ${SKIP} seconds`} onClick={() => goTo(at + SKIP)}>
                +{SKIP}
              </button>
            </div>
            <span className="transport-time">{stamp(total)}</span>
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
      {drawn ? null : recorded ? <CallSound job={job} at={at} playing={playing} onGo={(second) => goTo(second, true)} /> : <CallSound job={job} />}
      {last && (
        <Card className="recording">
          <div>
            <p>
              <b>Recording on {job.on?.name ?? "this Mac"}, {size(films.reduce((sum, film) => sum + film.bytes, 0))}</b>
            </p>
            <p className="note">
              {last.ended ? WHY_EARLY[last.ended] : "Only you can delete it"}
            </p>
          </div>
          <div className="buttons">
            {whole ? (
              <>
                {(saving === undefined || !saving.small) && (
                  <Act look="go" icon="download" onPress={() => save(false)}>
                    {saving ? savingWords(saving) : saveWords("Save", size(films.reduce((sum, film) => sum + film.bytes, 0)), share.full)}
                  </Act>
                )}
                {smallBytes > 0 && (saving === undefined || saving.small) && (
                  <Act icon="download" onPress={() => save(true)}>
                    {saving ? savingWords(saving) : saveWords("Save smaller", size(smallBytes), share.small)}
                  </Act>
                )}
              </>
            ) : (
              <>
                {(films.length > 1 || job.on) && (
                  <Act look="go" icon="download" onPress={() => send("joinFilm", { job: job.id, keep: true })}>
                    {films.length > 1 ? "Save as one video" : "Save to this Mac"}
                  </Act>
                )}
                {!job.on && (
                  <Act look={films.length > 1 ? "plain" : "go"} icon="folder" onPress={() => send("show", { job: job.id, what: "recording" })}>
                    Show in folder
                  </Act>
                )}
              </>
            )}
            {saved.map((one) => (
              <a key={one.url} className="link" href={one.url} download={one.name}>
                {one.name}
              </a>
            ))}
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
                  const far = farOf(job.id)
                  if (far) await send("onOther", { mac: far.mac, do: "tidy", with: { what: "recordings", ids: [far.id] } })
                  else await send("tidy", { what: "recordings", ids: [job.id] })
                  for (const small of [false, true]) job.recordings.forEach((_, i) => unkeep(partOf(small, i)))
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
    </>
  )
}

export function Replay({ id }: { id: string }) {
  const job = useView(`job/${id}`)
  if (job === undefined) {
    return (
      <PageSkeleton back sub>
        <div className="replay">
          <Block />
          <div className="transport panel gel">
            <div className="transport-top">
              <div className="scrubber">
                <Block tall={6} w="100%" round={3} />
              </div>
              <span />
              <Round size={52} />
            </div>
            <ol className="track">
              {[0, 1, 2, 3].map((i) => (
                <li key={i}>
                  <span className="bar" />
                  <Line w="80%" />
                  <Line w="30%" />
                </li>
              ))}
            </ol>
          </div>
        </div>
      </PageSkeleton>
    )
  }
  if (job === null) return <Missing title="That job isn’t here" words="It may have been forgotten, or the address may be wrong." />
  const sub = `${day(job.ended ?? job.started)}${job.recordings.length ? `, ${length(job.recordings.reduce((sum, film) => sum + film.seconds, 0))}, with sound` : ""}`
  return (
    <Page title={job.title || "Untitled"} sub={sub} back={{ to: `/records/history/${id}`, words: "History" }}>
      <div className="replay">
        {job.making ? <Making share={job.making.share} /> : <Player job={job} />}
      </div>
    </Page>
  )
}
