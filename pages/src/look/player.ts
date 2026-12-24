// A recording in a browser that can't play it from its address: it takes the pieces the video needs next and hands
// them to it. A step's first picture is drawn over the video at once on a jump, until the video's own is there.
import { NoFilm, piece } from "../wire.ts"

const AHEAD = 2 // pieces after the one that plays, at least
const SOON = 4 // seconds that are asked for ahead: pieces can be a tenth of a second long, and a video waits with that little
const LOW = 3 // seconds: with less than this ahead while playing, the next pieces come before anything else
const BEHIND = 30 // seconds of what was seen that are kept
const AFTER = 60 // and of what lies ahead of where it plays, after a jump back
const EARLY = 1 // the page starts a step this many seconds before it, when it passes over what lies between
const PICTURES = 8 * 1024 * 1024 // as many first pictures as are kept
const SMALL = 20 * 1024 // a first picture from the small copy is under this. Heavier ones wait behind the pieces

type About = { type: string; seconds: number; keys: number[]; stamp: string }
export type Film = { url: string; steps: number[]; failed?(why: NoFilm["why"]): void } // steps: the second of each, in this film
export type Player = { jump(step: number): Promise<void>; close(): void }

declare const ManagedMediaSource: typeof MediaSource | undefined

export function openPlayer(video: HTMLVideoElement, canvas: HTMLCanvasElement, o: Film): Player {
  const Source = typeof ManagedMediaSource === "undefined" ? (typeof MediaSource === "undefined" ? undefined : MediaSource) : ManagedMediaSource
  const over = new AbortController()
  const on = <E extends EventTarget>(to: E, name: string, run: () => void) => to.addEventListener(name, run, { signal: over.signal })
  const pictures = new Map<number, Uint8Array<ArrayBuffer>>() // by the piece that starts with it
  const tried = new Set<number>() // pieces that came since the last jump: none is asked for twice, whatever became of it
  let about: About | undefined
  let buffer: SourceBuffer | undefined
  let job: { piece: number; picture: boolean; stop: AbortController } | undefined
  let pictured = 0 // bytes of first pictures
  let working = false

  const fail = (why: NoFilm["why"]) => {
    if (over.signal.aborted) return
    close()
    o.failed?.(why)
  }
  if (!Source) {
    queueMicrotask(() => o.failed?.("broken"))
    return { jump: async () => {}, close: () => {} }
  }
  const source = new Source()
  video.disableRemotePlayback = true // without it a Safari that manages the source itself won't open it
  const address = URL.createObjectURL(source)
  video.src = address

  // ---------- What is there ----------

  const until = (i: number) => about!.keys[i + 1] ?? about!.seconds
  const pieceAt = (second: number) => Math.max(0, about!.keys.findLastIndex((key) => key <= second + 0.001))
  const range = () => Array.from({ length: buffer!.buffered.length }, (_, i) => [buffer!.buffered.start(i), buffer!.buffered.end(i)] as const)
  function loaded(i: number) {
    const edge = Math.min(0.3, (until(i) - about!.keys[i]!) / 2)
    return range().some(([from, to]) => from <= about!.keys[i]! + edge && to >= until(i) - edge)
  }
  /** The pieces that the next step starts in, early or not. */
  function nextStep() {
    const next = o.steps.filter((step) => step > video.currentTime).sort((a, b) => a - b)[0]
    return next === undefined ? [] : [...new Set([pieceAt(Math.max(0, next - EARLY)), pieceAt(next)])]
  }

  /** What to ask for now, if anything. */
  function wanted(): { piece: number; picture: boolean } | undefined {
    const now = pieceAt(video.currentTime)
    const missing = (i: number) => i < about!.keys.length && !tried.has(i) && !loaded(i)
    const want = (i: number) => ({ piece: i, picture: false })
    if (missing(now)) return want(now)
    if (video.hidden) return // the film after this one waits with its first piece
    // While it waits for more, more is what it gets, however much it seems to have.
    const waits = !video.paused && video.readyState < 3
    let soon: number | undefined
    for (let i = now + 1; i < about!.keys.length && (i <= now + AHEAD || about!.keys[i]! < video.currentTime + SOON || waits && soon === undefined); i++) {
      if (!missing(i)) continue
      soon = i
      break
    }
    const ahead = range().find(([from, to]) => from <= video.currentTime + 0.1 && to > video.currentTime)
    if (soon !== undefined && !video.paused && (ahead?.[1] ?? 0) - video.currentTime < LOW) return want(soon)
    const step = nextStep().find(missing)
    const without = pictured < PICTURES ? o.steps.map(pieceAt).filter((i) => !pictures.has(i)).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0] : undefined
    const picture = without === undefined ? undefined : { piece: without, picture: true }
    const pieces = soon ?? step
    // Without a small copy every picture is a big one, and they would hold up what is about to be played.
    if (picture && (pieces === undefined || pictured <= pictures.size * SMALL)) return picture
    return pieces === undefined ? undefined : want(pieces)
  }

  // ---------- Handing it to the video ----------

  let last: Promise<void> = Promise.resolve()
  /** One change to the video's buffer at a time. */
  function change(work: () => void): Promise<void> {
    const done = last.then(() => new Promise<void>((resolve, reject) => {
      if (over.signal.aborted) return resolve()
      const settle = (broke?: boolean) => {
        buffer!.removeEventListener("updateend", ended)
        buffer!.removeEventListener("error", errored)
        if (broke) reject(new NoFilm("broken"))
        else resolve()
      }
      const ended = () => settle(), errored = () => settle(true)
      buffer!.addEventListener("updateend", ended)
      buffer!.addEventListener("error", errored)
      try {
        work()
        if (!buffer!.updating) settle()
      } catch (error) {
        buffer!.removeEventListener("updateend", ended)
        buffer!.removeEventListener("error", errored)
        reject(error)
      }
    }))
    last = done.catch(() => {})
    return done
  }

  async function add(bytes: Uint8Array<ArrayBuffer>) {
    try {
      await change(() => buffer!.appendBuffer(bytes))
    } catch (error) {
      if ((error as Error).name !== "QuotaExceededError") throw error
      await trim(5)
      await change(() => buffer!.appendBuffer(bytes))
    }
  }

  async function remove(from: number, to: number) {
    if (range().some(([a, b]) => a < to && b > from)) await change(() => buffer!.remove(from, to))
  }

  /** Takes away what was seen long ago, and what a jump back left far ahead. */
  async function trim(behind = BEHIND) {
    const before = video.currentTime - behind, far = video.currentTime + AFTER
    if (before > 0) await remove(0, before)
    const keep = nextStep()
    const kept = keep.length ? [about!.keys[keep[0]!]!, until(keep.at(-1)!)] as const : [far, far] as const
    const end = about!.seconds + 1
    if (end > far) {
      if (kept[0] > far) await remove(far, Math.min(kept[0], end))
      if (Math.max(far, kept[1]) < end) await remove(Math.max(far, kept[1]), end)
    }
    for (const i of tried) if (until(i) <= before || about!.keys[i]! >= far && !keep.includes(i)) tried.delete(i)
  }

  async function take(want: { piece: number; picture: boolean }) {
    const stop = new AbortController()
    job = { ...want, stop }
    over.signal.addEventListener("abort", () => stop.abort(), { signal: stop.signal })
    const how = { signal: stop.signal, stamp: about!.stamp, spare: () => video.hidden !== false }
    let added: Promise<void> = Promise.resolve()
    try {
      if (want.picture) {
        const picture = new Uint8Array(await piece(o.url, want.piece, "small", how))
        pictures.set(want.piece, picture)
        pictured += picture.length
        // it came after the jump to its step, and the video's own isn't there yet
        if (waitsFor === want.piece) draw(want.piece)
        return
      }
      // What has come of a piece can be shown before the rest is here.
      const part = (bytes: Uint8Array<ArrayBuffer>) => void (added = added.then(() => add(bytes)))
      if (want.piece === 0 && early) await early(part, stop.signal)
      else await piece(o.url, want.piece, "full", { ...how, part })
      early = undefined
      await added
      tried.add(want.piece)
      await trim()
    } catch (error) {
      if (!stop.signal.aborted) throw error
      await added.catch(() => {})
      // Half a piece would be read as the start of the next one.
      if (!over.signal.aborted && !want.picture && source.readyState === "open") buffer!.abort()
    } finally {
      job = undefined
    }
  }

  async function pump() {
    if (working || !buffer || over.signal.aborted) return
    working = true
    try {
      for (let want = wanted(); want && !over.signal.aborted; want = wanted()) await take(want)
      finish()
    } catch (error) {
      fail(error instanceof NoFilm ? error.why : "broken")
    } finally {
      working = false
    }
  }

  /** With the last piece in, the video may come to its end instead of waiting for more. */
  function finish() {
    if (over.signal.aborted || source.readyState !== "open" || buffer!.updating) return
    const end = about!.keys.length - 1
    if (loaded(end) && until(end) - video.currentTime < 6) source.endOfStream()
  }

  // ---------- A step's first picture ----------

  let decoder: VideoDecoder | undefined
  let drawing = 0 // which jump the picture is for

  let waitsFor: number | undefined // the piece whose first picture a jump still waits for
  function hide() {
    drawing++
    waitsFor = undefined
    canvas.hidden = true
  }

  function draw(i: number) {
    const data = pictures.get(i)
    if (!data || typeof VideoDecoder === "undefined") return
    const mine = ++drawing
    decoder?.close()
    decoder = new VideoDecoder({
      output(frame) {
        if (mine === drawing && !over.signal.aborted) {
          canvas.width = frame.displayWidth
          canvas.height = frame.displayHeight
          canvas.getContext("2d")!.drawImage(frame, 0, 0)
          canvas.hidden = false
        }
        frame.close()
      },
      error: () => {},
    })
    // Its own words for how to read it are in the fifth to eighth byte.
    decoder.configure({ codec: `avc1.${Array.from(data.subarray(5, 8), (byte) => byte.toString(16).padStart(2, "0")).join("")}`, optimizeForLatency: true })
    decoder.decode(new EncodedVideoChunk({ type: "key", timestamp: 0, data }))
    void decoder.flush().catch(() => {})
  }

  /** The video shows the place it was sent to. */
  function arrived() {
    const mine = drawing
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(() => { if (mine === drawing) hide() })
    // A paused video that had the picture already may not call: by now it shows it.
    setTimeout(() => { if (mine === drawing && !video.seeking) hide() }, 200)
  }

  function jumped() {
    if (!about) return
    tried.clear()
    const now = pieceAt(video.currentTime)
    if (now !== 0 && job?.piece !== 0) early = undefined
    // What is no longer needed is dropped, so that what is needed doesn't wait behind it.
    if (job && !loaded(now) && (job.picture || job.piece < now || job.piece > now + AHEAD)) job.stop.abort()
    canvas.hidden = true
    waitsFor = pictures.has(now) ? undefined : now
    draw(now)
    void pump()
  }

  // ---------- Opening ----------

  /** The first piece is asked for along with what the film is, to save the way there and back. */
  function begin() {
    const come: Uint8Array<ArrayBuffer>[] = []
    let give: ((bytes: Uint8Array<ArrayBuffer>) => void) | undefined
    const stop = new AbortController()
    over.signal.addEventListener("abort", () => stop.abort(), { signal: stop.signal })
    const whole = piece(o.url, 0, "full", { signal: stop.signal, spare: () => video.hidden !== false, part: (bytes) => (give ? give(bytes) : void come.push(bytes)) })
    whole.catch(() => {}) // it is looked at when the piece is wanted
    return async (part: (bytes: Uint8Array<ArrayBuffer>) => void, unwanted: AbortSignal) => {
      unwanted.addEventListener("abort", () => stop.abort())
      come.forEach(part)
      give = part
      await whole
    }
  }
  let early: ReturnType<typeof begin> | undefined = begin()

  on(video, "seeking", jumped)
  on(video, "seeked", arrived)
  for (const name of ["timeupdate", "play", "pause", "waiting"]) on(video, name, () => void pump())
  on(video, "waiting", () => { if (about && !loaded(pieceAt(video.currentTime))) tried.delete(pieceAt(video.currentTime)) })

  const opened = new Promise<void>((done) => source.addEventListener("sourceopen", () => done(), { once: true, signal: over.signal }))
  void (async () => {
    const told = JSON.parse(new TextDecoder().decode(await piece(o.url, 0, "about", { signal: over.signal, spare: () => video.hidden !== false }))) as About
    await opened
    if (!Source.isTypeSupported(told.type)) return fail("broken")
    buffer = source.addSourceBuffer(told.type)
    source.duration = told.seconds
    about = told
    void pump()
  })().catch((error) => fail(error instanceof NoFilm ? error.why : "broken"))

  function close() {
    if (over.signal.aborted) return
    over.abort()
    hide()
    decoder?.close()
    decoder = undefined
    URL.revokeObjectURL(address)
    video.removeAttribute("src")
    video.load()
  }

  return {
    async jump(step) {
      const second = o.steps[step]
      if (second === undefined || over.signal.aborted) return
      const there = new Promise<void>((done) => video.addEventListener("seeked", () => done(), { once: true, signal: over.signal }))
      video.currentTime = second
      await there
    },
    close,
  }
}
