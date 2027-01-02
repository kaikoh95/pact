import { createHash, randomBytes } from "node:crypto"
import { createReadStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs"
import { copyFile, statfs } from "node:fs/promises"
import { homedir, tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"
import { ALL_FORMATS, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource, FilePathSource, FilePathTarget, Input, Mp4OutputFormat, Output } from "mediabunny"
import type { Id, Kind, Print } from "../../engine/src/types.ts"
import { smallOf, stampOf } from "./files.ts"
import type { Recording } from "./contract.ts"
import type { Do } from "./hand.ts"
import { Away, TooLong, type Hands } from "./hands.ts"
import type { Jobs } from "./jobs.ts"
import { newId } from "./keys.ts"
import { Sorry, type Handlers } from "./line.ts"
import type { CallKept } from "./call-files.ts"
import type { Filmer } from "./filming.ts"
import { hideText } from "./private-fields.ts"
import { chatOf, directed, weaving } from "./weave.ts"
import type { JobKept, Private } from "./private.ts"
import type { Ledger } from "./record.ts"

export type Film = NonNullable<JobKept["recordings"]>[number]
type Ended = Recording["ended"]
type Came = Do["recordEnd"][1]
type Room = (folder: string) => Promise<{ free: number; total: number }>

const FULL = "Your disk is nearly full, so the recording stopped. The job goes on."
const GB = 1e9
const BYTES = 400_000 // of a second of video, at most

export function safeName(title: string): string {
  const plain = title.toWellFormed().replace(/[/:\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, "").replace(/\s+/g, " ").replace(/^[. ]+/, "")
  const letters = Array.from(plain).slice(0, 60)
  while (Buffer.byteLength(letters.join("")) > 200) letters.pop() // a file's name holds 255 bytes, date and all
  return letters.join("").trim() || "Job"
}

export function day(at: number): string {
  const date = new Date(at)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, "0")).join("-")
}

export function freeFile(folder: string, name: string, ending: string, taken = new Set<string>()): string {
  for (let n = 1; ; n++) {
    const path = join(folder, `${name}${n > 1 ? ` ${n}` : ""}${ending}`)
    if (!existsSync(path) && !taken.has(path.toLowerCase())) return path
  }
}

export const inside = (folder: string, path: string) => resolve(path).startsWith(resolve(folder) + sep)
export const asRead = (path: string) => inside(homedir(), path) ? `~${resolve(path).slice(resolve(homedir()).length)}` : path

export const smaller = (file: string): { small?: number } => { const stat = statSync(smallOf(file), { throwIfNoEntry: false }); return stat?.size ? { small: stat.size } : {} }

export const roomIn: Room = async folder => {
  const disk = await statfs(folder)
  return { free: disk.bavail * disk.bsize, total: disk.blocks * disk.bsize }
}
/** The same rule as the hands. */
export const roomNeeded = (total: number) => Math.max(2 * GB, Math.min(10 * GB, total / 20))

export async function filePrint(file: string, salt: string): Promise<Print> {
  const size = statSync(file).size
  const head = createHash("sha256").update(`${Buffer.byteLength(salt)}:${salt}`)
  let read = 0
  if (size) for await (const piece of createReadStream(file, { end: size - 1 })) {
    head.update(piece as Buffer)
    read += (piece as Buffer).length
  }
  if (read !== size) throw new Error("the file changed while it was read")
  return head.digest("hex")
}

/** record: what this job was told, where it was told. setting: what jobs are told otherwise. */
export type Readiness = { closing: boolean; awake: boolean; here: boolean; running: boolean; acting: boolean; window: boolean; record: boolean | undefined; setting: boolean }
/** Whether a recording of a job's stretch of work begins now. A stretch lasts from its first window until the person uses the Mac, another job gets the desktop, or this one sleeps or ends, and is one file of the whole screen. */
export const mayBegin = (at: Readiness): boolean => !at.closing && at.awake && at.here && !at.running && at.acting && at.window && (at.record ?? at.setting)

type Track = { codec: string; shape: string; description: string }
function trackOf({ codec, description: how }: { codec: string; description?: AllowSharedBufferSource | undefined }, shape: unknown[]): Track {
  const bytes = !how ? Buffer.alloc(0) : ArrayBuffer.isView(how) ? Buffer.from(how.buffer, how.byteOffset, how.byteLength) : Buffer.from(how)
  return { codec, shape: shape.join("x"), description: bytes.toString("hex") }
}

/** Films go into one file as they are only when every one was made the same way: the same pictures' size and codec, and the same sound where there is sound. */
export function fitTogether(films: { video: Track; audio?: Track | undefined }[]): boolean {
  const same = (tracks: Track[]) => tracks.every(one => one.codec === tracks[0]!.codec && one.shape === tracks[0]!.shape && one.description === tracks[0]!.description)
  return films.length > 0 && same(films.map(one => one.video)) && same(films.flatMap(one => one.audio ?? []))
}

/** One film of several, one after the other, their pictures and sound copied as they are. False: they don't fit together, and nothing is written. */
export async function joinFilms(parts: string[], to: string): Promise<boolean> {
  const inputs = parts.map(file => new Input({ formats: ALL_FORMATS, source: new FilePathSource(file) }))
  try {
    const films = await Promise.all(inputs.map(async input => {
      const video = (await input.getPrimaryVideoTrack())!, audio = await input.getPrimaryAudioTrack()
      const how = (await video.getDecoderConfig())!, howSound = audio && (await audio.getDecoderConfig())!
      return {
        video, audio, how, howSound, seconds: await input.computeDuration(),
        tracks: { video: trackOf(how, [video.codedWidth, video.codedHeight]), ...(howSound && { audio: trackOf(howSound, [howSound.numberOfChannels, howSound.sampleRate]) }) },
      }
    }))
    if (!fitTogether(films.map(one => one.tracks))) return false
    const out = new Output({ format: new Mp4OutputFormat(), target: new FilePathTarget(to) })
    const withSound = films.find(one => one.audio)
    const seen = new EncodedVideoPacketSource(films[0]!.video.codec!), heard = withSound && new EncodedAudioPacketSource(withSound.audio!.codec!)
    out.addVideoTrack(seen)
    if (heard) out.addAudioTrack(heard)
    await out.start()
    let from = 0, firstSeen = true, firstHeard = true
    for (const film of films) {
      const sounds = film.audio && new EncodedPacketSink(film.audio).packets()[Symbol.asyncIterator]()
      let sound = await sounds?.next()
      const soundUpTo = async (until: number) => {
        for (; sound && !sound.done && sound.value.timestamp <= until; sound = await sounds!.next()) {
          if (sound.value.timestamp < 0) continue
          await heard!.add(sound.value.clone({ timestamp: sound.value.timestamp + from }), firstHeard ? { decoderConfig: film.howSound! } : undefined)
          firstHeard = false
        }
      }
      for await (const picture of new EncodedPacketSink(film.video).packets()) {
        await soundUpTo(picture.timestamp)
        await seen.add(picture.clone({ timestamp: picture.timestamp + from }), firstSeen ? { decoderConfig: film.how } : undefined)
        firstSeen = false
      }
      await soundUpTo(Infinity)
      from += film.seconds
    }
    await out.finalize()
    return true
  } finally {
    for (const input of inputs) input.dispose()
  }
}

export function openRecordings(o: {
  folder: string; private: Private; record: Ledger; hands: Hands; jobs: Jobs; now: () => number
  /** Where a job's films put together wait to be fetched, and the address a browser fetches a file by. */
  joined?: string; address?: (file: string) => string
  /** The calls that were part of a job, and whether one of them still goes on or is being written. */
  calls?: (job: Id) => CallKept[]; calling?: (job: Id) => boolean
  /** Makes a job's one video. Without it the recordings stay as they are. */
  film?: Filmer; names?: () => { kind: Kind; pact: string; mac: string }
}): {
  /** Undefined: nothing is being made of it. Without a share, it waits for a call to end. */
  making(job: Id): { share?: number } | undefined
  /** A call about these jobs is over, and its sound is kept. */
  called(jobs: Id[]): void
  handlers: Pick<Handlers, "joinFilm">
  on(job: Id): boolean
  settled(job: Id): Promise<void>
  idle(): Promise<void>
  close(): Promise<void>
} {
  const { private: store, record, hands, jobs } = o
  const running = new Map<Id, string>()
  const queues = new Map<Id, Promise<void>>()
  const told = new Set<Id>()
  let awake = true, closing = false
  let setting = store.get("settings", "settings")?.record ?? false

  const failed = (error: unknown) => console.error(`Pact couldn't keep a recording: ${error instanceof Error ? error.name : "unknown"}`)

  function turn(job: Id, work: () => Promise<unknown>): void {
    const next = (queues.get(job) ?? Promise.resolve()).then(async () => { if (!closing) await work() }).catch(failed)
    queues.set(job, next)
    void next.then(() => { if (queues.get(job) === next) queues.delete(job) })
  }

  const films = (job: Id): Film[] => store.get("job", job)?.recordings ?? []
  const film = (job: Id, file: string) => films(job).find(one => one.file === file)
  const keep = (job: Id, change: (films: Film[]) => Film[]) => jobs.keep(job, kept => { kept.recordings = change(kept.recordings ?? []) })
  const change = (job: Id, file: string, to: Partial<Film>) => keep(job, list => list.map(one => one.file === file ? { ...one, ...to } : one))
  const drop = (job: Id, file: string) => keep(job, list => list.filter(one => one.file !== file))
  const restage = (job: Id) => jobs.keep(job, () => {})
  const noMore = (job: Id) => jobs.keep(job, kept => { kept.record = false })

  function say(job: Id, words: string) {
    const id = newId()
    store.put("message", id, { id, from: "pact", words, at: o.now() }, job)
  }
  function cantStart(job: Id, words: string) {
    if (!told.has(job)) say(job, words)
    told.add(job)
  }

  function ready(job: Id): boolean {
    const kept = store.get("job", job)
    if (!kept) return false
    const at = { closing, awake, here: hands.here, running: running.has(job), acting: jobs.acting(job), window: jobs.window(job) !== undefined, record: kept.record, setting }
    // told once, at the first stretch that could be recorded: a change of the setting is for the jobs after it
    if (kept.record === undefined && mayBegin({ ...at, record: true })) jobs.keep(job, one => { one.record = setting })
    return mayBegin(at)
  }

  async function begin(job: Id) {
    if (!ready(job)) return
    mkdirSync(o.folder, { recursive: true, mode: 0o700 })
    const { free, total } = await roomIn(o.folder)
    if (!ready(job)) return
    if (free < roomNeeded(total)) return cantStart(job, films(job).length ? FULL : "This job isn't being recorded: your disk is nearly full.")
    const started = o.now()
    const claimed = new Set(store.list("job").flatMap(one => one.recordings ?? []).map(one => one.file.toLowerCase()))
    const file = freeFile(o.folder, `${day(started)} ${safeName(store.get("job", job)!.title)}`, ".mp4", claimed)
    // noted before it starts, so that no film is ever one that Pact doesn't know of
    keep(job, list => [...list, { file, started, from: 0 }])
    try {
      const got = await hands.ask("record", { file })
      if (closing) return
      change(job, file, { started: got.started })
      running.set(job, file)
      restage(job)
    } catch (error) {
      if (closing) return
      if (existsSync(file)) await finish(job, file, "cut")
      else drop(job, file)
      if (error instanceof Sorry && !(error instanceof Away)) cantStart(job, `This job isn't being recorded: ${error.message}`)
      else if (!(error instanceof Away)) throw error
    }
  }

  function place(job: Id, ended: Film & { seconds: number }, gaps: [number, number][]) {
    const missing = (until: number) => gaps.reduce((sum, [from, to]) => sum + Math.max(0, Math.min(to, until) - Math.max(from, ended.started)), 0)
    for (const step of store.list("step", job)) {
      if (step.at < ended.started && step.second !== undefined) continue
      const into = (step.at - ended.started - missing(step.at)) / 1000
      store.put("step", step.id, { ...step, second: ended.from + Math.max(0, Math.min(ended.seconds, into)) }, job)
    }
  }

  function complete(job: Id, file: string, came: Came | undefined, why: Ended) {
    const one = film(job, file)
    if (!one || one.seconds !== undefined) return
    const stat = statSync(file, { throwIfNoEntry: false })
    // while stopping it may only not be on the disk yet, so the next start decides
    if (!stat?.size) return closing ? undefined : drop(job, file)
    const before = films(job).slice(0, films(job).findIndex(other => other.file === file))
    const ended = {
      ...one, from: before.reduce((sum, other) => sum + (other.seconds ?? 0), 0),
      seconds: came?.seconds ?? Math.max(0, (stat.mtimeMs - one.started) / 1000), bytes: came?.bytes ?? stat.size, ...(why && { ended: why }),
    }
    change(job, file, ended)
    place(job, ended, came?.gaps ?? [])
  }

  async function sign(job: Id, file: string) {
    const ready = () => !closing && record.state(job).status !== "new" && film(job, file)?.seconds !== undefined && !film(job, file)!.print
    if (!ready()) return
    const salt = randomBytes(16).toString("hex")
    const print = await filePrint(file, salt)
    if (!ready()) return
    store.put("print", print, { salt }, job)
    record.write(job, "gate", { kind: "recording.kept", print, seconds: Math.round(film(job, file)!.seconds!) })
    change(job, file, { print })
    record.seal(job)
  }

  async function finish(job: Id, file: string, why?: Ended) {
    if (running.get(job) === file) {
      running.delete(job)
      restage(job)
    }
    let came: Came | undefined
    try {
      came = await hands.ask("recordEnd", { file })
    } catch (error) {
      if (error instanceof Away || error instanceof TooLong) return
      if (!(error instanceof Sorry)) throw error
    }
    if (closing) return
    complete(job, file, came, why)
    if (o.film) return toFilm(job)
    await sign(job, file)
  }

  // A job's one video is made of its recordings once it is over and no call about it goes on. It takes their place, and
  // it is what the record keeps the print of. Where it can't be made, the recordings stay and are signed instead.
  const over = (job: Id) => { const state = store.get("job", job)?.state; return state === "done" || state === "stopped" || state === "failed" }
  const raw = (job: Id) => films(job).filter(one => !one.whole && !one.print && one.seconds !== undefined && existsSync(one.file))
  const unfinished = (job: Id) => films(job).some(one => one.seconds === undefined)
  const due = (job: Id) => !!o.film && over(job) && !running.has(job) && !unfinished(job) && raw(job).length > 0
  const wanted = new Set<Id>()
  let current: { job: Id; share: number; stop(): void } | undefined, filming: Promise<void> = Promise.resolve()

  function toFilm(job: Id) {
    if (!o.film || closing || wanted.has(job)) return
    wanted.add(job)
    filming = filming.then(async () => {
      wanted.delete(job)
      if (closing || !due(job) || o.calling?.(job)) return
      const made = await make(job).catch(error => (failed(error), false))
      current = undefined
      if (closing || !store.get("job", job)) return
      if (!made && over(job)) for (const one of raw(job)) await sign(job, one.file)
      restage(job)
    }).catch(failed)
  }

  async function make(job: Id): Promise<boolean> {
    const kept = store.get("job", job)!, parts = raw(job), first = parts[0]!, earlier = films(job).filter(one => one.whole).at(-1)
    mkdirSync(o.folder, { recursive: true, mode: 0o700 })
    const { free, total } = await roomIn(o.folder)
    const calls = (o.calls?.(job) ?? []).filter(one => existsSync(one.file) && one.started + one.seconds * 1000 > (earlier?.until ?? 0)).map(one => ({ ...one, ...(one.lines && { lines: one.lines.map(line => ({ ...line, words: hideText(line.words) })) }) }))
    const chat = chatOf(store.list("message", job).filter(one => one.at > (earlier?.until ?? 0)).map(one => ({ ...one, words: hideText(one.words) })), calls, kept)
    const woven = weaving(parts.map(one => ({ file: one.file, started: one.started, seconds: one.seconds! })), calls, kept, chat)
    const asked = store.list("message", job).findLast(one => one.from === "you" && !!earlier && one.at > earlier.until! && one.at <= first.started)?.words ?? kept.wish
    const result = kept.result && hideText(kept.result)
    const { found, wentSaid: went } = kept
    const scenes = directed(woven, { asked: hideText(asked), result, found, chat })
    if (free - scenes.seconds * BYTES < roomNeeded(total)) return false
    const second = (step: { second?: number | undefined }) => {
      const part = step.second === undefined ? undefined : parts.findLast(one => one.from <= step.second! + 0.001)
      const scene = part && scenes.scenes.find(one => one.what === "film" && one.file === part.file)
      return scene && step.second! <= part!.from + part!.seconds! + 0.5 ? scene.at + Math.min(step.second! - part!.from, scene.seconds - 0.05) : undefined
    }
    const steps = store.list("step", job).sort((a, b) => a.at - b.at)
    const hidden = join(o.folder, `.${createHash("sha256").update(job).digest("hex").slice(0, 16)}`), to = `${hidden}.mp4`, small = `${hidden} small.mp4`, sound = `${hidden}.m4a`
    const claimed = new Set(store.list("job").flatMap(one => one.recordings ?? []).map(one => one.file.toLowerCase()))
    try {
      for (const file of [to, small, sound]) rmSync(file, { force: true })
      const names = o.names?.() ?? { kind: "fire", pact: "Pact", mac: "your Mac" }
      const work = o.film!({
        to, small, sound, parts: { calls: scenes.calls, films: scenes.films },
        plan: {
          ...names, title: hideText(kept.title), ...(result && { result }), ...(found && { found, ...(went && { went }) }), state: kept.state as "done", took: Math.max(1, ((kept.ended ?? o.now()) - (earlier ? first.started : kept.started)) / 1000),
          scenes: scenes.scenes, seconds: scenes.seconds, ...(scenes.chat && { chat: scenes.chat }),
          steps: steps.flatMap(step => { const at = second(step); return at === undefined ? [] : [{ at, words: hideText(step.words), who: step.who, ...(step.spot && { spot: step.spot }) }] }),
        },
      }, share => {
        if (current?.job !== job || share - current.share < 0.05) return
        current.share = share
        restage(job)
      })
      current = { job, share: 0, stop: work.stop }
      restage(job)
      await work.done
      const same = () => JSON.stringify(raw(job).map(one => one.file)) === JSON.stringify(parts.map(one => one.file))
      // Carried on, forgotten or thrown away meanwhile: what was made no longer fits, and the next end makes it anew.
      if (closing || !over(job) || !same() || !statSync(to, { throwIfNoEntry: false })?.size) return false
      const file = freeFile(o.folder, `${day(first.started)} ${safeName(kept.title)} video`, ".mp4", claimed)
      renameSync(to, file)
      if (statSync(small, { throwIfNoEntry: false })?.size) renameSync(small, smallOf(file))
      const ended = parts.findLast(one => one.ended)?.ended
      for (const step of store.list("step", job)) {
        const at = second(step)
        if (at !== undefined) store.put("step", step.id, { ...step, second: first.from + at }, job)
      }
      keep(job, list => [...list.filter(one => one.whole), { file, started: first.started, from: first.from, seconds: scenes.seconds, bytes: statSync(file).size, whole: true, until: store.get("job", job)!.ended ?? o.now(), ...(ended && { ended }) }])
      for (const one of parts) for (const old of [one.file, smallOf(one.file)]) rmSync(old, { force: true })
      await sign(job, file)
      return true
    } finally {
      for (const file of [to, small, sound]) rmSync(file, { force: true })
    }
  }

  function takeUp() {
    for (const kept of store.list("job")) {
      const left = (kept.recordings ?? []).filter(one => (one.seconds === undefined || !one.print) && running.get(kept.id) !== one.file)
      if (!left.length) continue
      turn(kept.id, async () => {
        for (const one of left) {
          if (film(kept.id, one.file)?.seconds === undefined) await finish(kept.id, one.file, "cut")
          else if (!o.film || one.whole) await sign(kept.id, one.file)
        }
        toFilm(kept.id)
        await begin(kept.id)
      })
    }
  }

  const owner = (file: string) => store.list("job").find(job => job.recordings?.some(one => one.file === file))?.id

  const offs = [
    jobs.onWindow(job => turn(job, async () => {
      if (!running.has(job)) await begin(job)
    })),
    jobs.onActing((job, on) => turn(job, async () => {
      const file = running.get(job)
      if (on) await begin(job)
      else if (file && !jobs.acting(job)) await finish(job, file)
    })),
    jobs.onEnded(job => turn(job, async () => {
      told.delete(job)
      const file = running.get(job)
      if (file) await finish(job, file)
      toFilm(job)
    })),
    hands.onTold(news => {
      if (news.told === "awake") {
        awake = news.awake && !news.locked
        if (awake) for (const job of store.list("job")) if (jobs.window(job.id) !== undefined) turn(job.id, () => begin(job.id))
      } else if (news.told === "recordingEnded") {
        const job = owner(news.file)
        if (job === undefined) return
        turn(job, async () => {
          if (news.why === "disk") {
            noMore(job)
            say(job, FULL)
          }
          await finish(job, news.file, news.why === "gone" ? undefined : news.why)
          if (news.why === "sleep") await begin(job)
        })
      }
    }),
    hands.onHere(here => {
      awake = true
      running.clear()
      if (here) takeUp()
    }),
    store.onChange(kind => {
      if (kind !== "settings") return
      const was = setting
      setting = store.get("settings", "settings")!.record
      if (!was || setting) return
      for (const kept of store.list("job")) {
        if (!kept.record || (jobs.window(kept.id) === undefined && !kept.recordings?.length)) continue
        turn(kept.id, async () => {
          noMore(kept.id)
          const file = running.get(kept.id)
          if (file) await finish(kept.id, file, "turned off")
        })
      }
    }),
  ]

  takeUp()

  const folder = o.joined ?? join(tmpdir(), "pact-films")
  const joining = new Map<string, Promise<string | undefined>>()
  let last: Promise<string | undefined> = Promise.resolve(undefined)

  /** Kept until another one is asked for, so that it is made once however often it is fetched. */
  async function oneFilm(parts: Film[]): Promise<string | undefined> {
    const name = `${createHash("sha256").update(JSON.stringify(parts.map(one => [one.file, one.bytes, one.started]))).digest("hex").slice(0, 32)}.mp4`
    const to = join(folder, name)
    if (existsSync(to)) return to
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    for (const old of readdirSync(folder)) rmSync(join(folder, old), { force: true })
    const { free, total } = await roomIn(folder)
    if (free - parts.reduce((sum, one) => sum + (one.bytes ?? 0), 0) < roomNeeded(total)) return
    const making = `${to}.making`
    try {
      if (!await joinFilms(parts.map(one => one.file), making)) return
      renameSync(making, to)
      return to
    } catch (error) {
      failed(error)
      return
    } finally {
      rmSync(making, { force: true })
    }
  }

  return {
    handlers: {
      async joinFilm({ job, small, keep: copy }) {
        const all = (typeof job === "string" ? films(job) : []).filter(one => one.seconds !== undefined && existsSync(one.file))
        if (!all.length) throw new Sorry("This job has no recording.")
        const parts = small !== true ? all : all.map(one => ({ ...one, file: smallOf(one.file), bytes: smaller(one.file).small ?? 0 }))
        if (parts.some(one => !existsSync(one.file))) throw new Sorry("This recording has no smaller copy.")
        if (!o.address) return {}
        const given = (file: string) => ({ url: o.address!(file), bytes: statSync(file).size, stamp: stampOf(file)! })
        if (parts.length === 1) return given(parts[0]!.file)
        const key = parts.map(one => one.file).join("\n")
        // one at a time: making one clears away the one before it
        const made = joining.get(key) ?? (last = last.then(() => oneFilm(parts))).finally(() => joining.delete(key))
        joining.set(key, made)
        const file = await made
        if (copy === true) {
          if (!file) throw new Sorry("The parts of this recording don’t fit into one video. They are in the same folder.")
          const to = freeFile(o.folder, `${day(all[0]!.started)} ${safeName(store.get("job", job)!.title)}, whole`, ".mp4")
          await copyFile(file, to)
          await hands.ask("reveal", { file: to })
          return {}
        }
        return file ? given(file) : {}
      },
    },
    on: job => running.has(job),
    making: job => !due(job) ? undefined : o.calling?.(job) ? {} : { share: current?.job === job ? current.share : 0 },
    called(jobs) { for (const job of jobs) toFilm(job) },
    async settled(job) {
      await queues.get(job)
      if (current?.job === job) {
        current.stop()
        await filming
      }
    },
    async idle() {
      await Promise.all(queues.values())
      await filming
    },
    async close() {
      if (closing) return
      closing = true
      for (const off of offs) off()
      current?.stop()
      await Promise.all([...running].map(async ([job, file]) => {
        try {
          complete(job, file, await hands.ask("recordEnd", { file }, { ms: 2000 }), "cut")
        } catch (error) { failed(error) }
      }))
      running.clear()
    },
  }
}
