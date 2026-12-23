// The films of jobs: when one runs, what it came to, and where each step is in it. The hands do the filming.
import { createHash, randomBytes } from "node:crypto"
import { createReadStream, existsSync, mkdirSync, statSync } from "node:fs"
import { statfs } from "node:fs/promises"
import { homedir } from "node:os"
import { join, resolve, sep } from "node:path"
import type { Id, Print } from "../../engine/src/types.ts"
import type { Recording } from "./contract.ts"
import type { Do } from "./hand.ts"
import { Away, TooLong, type Hands } from "./hands.ts"
import type { Jobs } from "./jobs.ts"
import { newId } from "./keys.ts"
import { Sorry } from "./line.ts"
import type { JobKept, Private } from "./private.ts"
import type { Ledger } from "./record.ts"

export type Film = NonNullable<JobKept["recordings"]>[number]
type Ended = Recording["ended"]
type Came = Do["recordEnd"][1]
export type Room = (folder: string) => Promise<{ free: number; total: number }>

const FULL = "Your disk is nearly full, so the recording stopped. The job goes on."
const GB = 1e9

// ---------- Files in the person's folder ----------

/** A title as part of a file's name. */
export function safeName(title: string): string {
  const plain = title.toWellFormed().replace(/[/:\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, "").replace(/\s+/g, " ").replace(/^[. ]+/, "")
  const letters = Array.from(plain).slice(0, 60)
  while (Buffer.byteLength(letters.join("")) > 200) letters.pop() // a file's name holds 255 bytes, date and all
  return letters.join("").trim() || "Job"
}

/** The date there, as 2026-12-24. */
export function day(at: number): string {
  const date = new Date(at)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, "0")).join("-")
}

/** The first of "name", "name 2" and so on that nothing has. taken: paths in small letters that are spoken for. */
export function freeFile(folder: string, name: string, ending: string, taken = new Set<string>()): string {
  for (let n = 1; ; n++) {
    const path = join(folder, `${name}${n > 1 ? ` ${n}` : ""}${ending}`)
    if (!existsSync(path) && !taken.has(path.toLowerCase())) return path
  }
}

export const inside = (folder: string, path: string) => resolve(path).startsWith(resolve(folder) + sep)
/** A path as a person reads it. */
export const asRead = (path: string) => inside(homedir(), path) ? `~${resolve(path).slice(resolve(homedir()).length)}` : path

export const roomIn: Room = async folder => {
  const disk = await statfs(folder)
  return { free: disk.bavail * disk.bsize, total: disk.blocks * disk.bsize }
}
/** By the same rule as the hands: 5% of the disk, at most 10 GB of it and never under 2 GB. */
export const roomNeeded = (total: number) => Math.max(2 * GB, Math.min(10 * GB, total / 20))

/** The engine's print of a file, read in pieces. */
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

// ---------- Filming ----------

export function openRecordings(o: {
  folder: string; private: Private; record: Ledger; hands: Hands; jobs: Jobs; now: () => number; room?: Room
}): {
  on(job: Id): boolean
  settled(job: Id): Promise<void>
  idle(): Promise<void>
  close(): Promise<void>
} {
  const { private: store, record, hands, jobs } = o
  const room = o.room ?? roomIn
  const running = new Map<Id, string>() // the file of each job's film that the hands are on
  const queues = new Map<Id, Promise<void>>()
  const told = new Set<Id>() // that it couldn't start
  let awake = true, closing = false
  let setting = store.get("settings", "settings")?.record ?? false

  const failed = (error: unknown) => console.error(`Pact couldn't keep a recording: ${error instanceof Error ? error.name : "unknown"}`)

  /** One thing at a time for each job. */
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

  /** Whether this one is recorded. Said when it was asked for, or else by the setting at its first window. */
  function wanted(job: Id): boolean {
    const kept = store.get("job", job)
    if (!kept) return false
    if (kept.record !== undefined) return kept.record
    const record = setting
    jobs.keep(job, one => { one.record = record })
    return record
  }

  const ready = (job: Id) => !closing && awake && hands.here && !running.has(job) && jobs.window(job) !== undefined && wanted(job)

  async function begin(job: Id) {
    if (!ready(job)) return
    mkdirSync(o.folder, { recursive: true, mode: 0o700 }) // they may have moved it since
    const { free, total } = await room(o.folder)
    if (!ready(job)) return
    if (free < roomNeeded(total)) return cantStart(job, films(job).length ? FULL : "This job isn't being recorded: your disk is nearly full.")
    const window = jobs.window(job)!
    const started = o.now()
    const claimed = new Set(store.list("job").flatMap(one => one.recordings ?? []).map(one => one.file.toLowerCase()))
    const file = freeFile(o.folder, `${day(started)} ${safeName(store.get("job", job)!.title)}`, ".mp4", claimed)
    // noted before it starts, so that no film is ever one that Pact doesn't know of
    keep(job, list => [...list, { file, started, from: 0 }])
    try {
      const got = await hands.ask("record", { window, file })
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

  /** Where each step is, counted over all films, now that this one has ended. */
  function place(job: Id, ended: Film & { seconds: number }, gaps: [number, number][]) {
    const missing = (until: number) => gaps.reduce((sum, [from, to]) => sum + Math.max(0, Math.min(to, until) - Math.max(from, ended.started)), 0)
    for (const step of store.list("step", job)) {
      // one from before this film's first picture gets that picture's, unless an earlier film has it
      if (step.at < ended.started && step.second !== undefined) continue
      const into = (step.at - ended.started - missing(step.at)) / 1000
      store.put("step", step.id, { ...step, second: ended.from + Math.max(0, Math.min(ended.seconds, into)) }, job)
    }
  }

  /** What a film came to: by what the hands say, or else by its file. */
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

  /** Its fingerprint goes into the job's record, also when the job has ended by then. */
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
      if (error instanceof Away || error instanceof TooLong) return // at the next chance
      if (!(error instanceof Sorry)) throw error
    }
    if (closing) return
    complete(job, file, came, why)
    await sign(job, file)
  }

  /** What an earlier run, or a lost line, left unfinished. */
  function takeUp() {
    for (const kept of store.list("job")) {
      const left = (kept.recordings ?? []).filter(one => (one.seconds === undefined || !one.print) && running.get(kept.id) !== one.file)
      if (!left.length) continue
      turn(kept.id, async () => {
        for (const one of left) {
          if (film(kept.id, one.file)?.seconds === undefined) await finish(kept.id, one.file, "cut")
          else await sign(kept.id, one.file)
        }
        await begin(kept.id)
      })
    }
  }

  const owner = (file: string) => store.list("job").find(job => job.recordings?.some(one => one.file === file))?.id

  const offs = [
    jobs.onWindow((job, window) => turn(job, async () => {
      const file = running.get(job)
      if (file) await hands.ask("recordNext", { file, window })
      else await begin(job)
    })),
    jobs.onEnded(job => turn(job, async () => {
      told.delete(job)
      const file = running.get(job)
      if (file) await finish(job, file)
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
          if (news.why === "sleep") await begin(job) // it ended on waking, so it may be awake already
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

  return {
    on: job => running.has(job),
    async settled(job) { await queues.get(job) },
    async idle() { await Promise.all(queues.values()) },
    async close() {
      if (closing) return
      closing = true
      for (const off of offs) off()
      // The hands are ended while they can still be asked. The prints are taken at the next start.
      await Promise.all([...running].map(async ([job, file]) => {
        try {
          complete(job, file, await hands.ask("recordEnd", { file }, { ms: 2000 }), "cut")
        } catch (error) { failed(error) }
      }))
      running.clear()
    },
  }
}
