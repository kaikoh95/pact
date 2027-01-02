import type { Made } from "./hand.ts"
import { randomBytes } from "node:crypto"
import { closeSync, openSync } from "node:fs"
import { basename, join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { print, toHex } from "../../engine/src/crypto.ts"
import type { Id, Kind, Limits, Meaning, Money, Print, Private as Private_, Recipe } from "../../engine/src/types.ts"
import type { Briefing } from "./brief.ts"
import type { Effort } from "./may-end.ts"
import type { CircleKept, Coming } from "./circles.ts"
import type { Card, Signed } from "./between.ts"
import type { EntryKept, RoomKept } from "./rooms.ts"
import type { FriendKept } from "./known.ts"
import type { InviteKept } from "./invites.ts"
import type { Walk, Ai, Like, Me, Message, Question, Recording, Settings, Step, Found, Job, TaskPick } from "./contract.ts"

export interface MeKept { name: string; avatar: Kind; pact: string; setUp: Me["setUp"]; paused: boolean; pausedAt?: number }
export interface KnownKept { name: string; keep?: boolean; times?: number }
/** instead: the marks of the notes this one replaced. */
export type LikeKept = Omit<Like, "long" | "aside" | "seen" | "helped"> & { instead?: string[] }
export interface Went { meaning: Meaning; money?: Money; place: string; result: "done" | "unknown" }
export interface JobKept extends Pick<Job, "id" | "title" | "line" | "state" | "wish" | "ai" | "control" | "resumes" | "unlocking" | "desktop" | "queued" | "plan" | "goal" | "started" | "used"> {
  ended?: number
  using?: { notes: Id[]; recipes: Id[]; promises?: Id[] }
  /** What it met in what Pact knows. A promise's goes over to each look as that ends. */
  path?: Walk[]
  /** What kind of work it is, as the quick model named it. */
  task?: string
  carry?: boolean
  app?: { name: string; icon?: string }
  picture?: string
  cents?: number
  currency?: string
  went?: Went[]
  theirs?: Private_
  result?: string
  found?: Found
  wentSaid?: string
  missing?: string
  opened?: Made[] // what it opened on the Mac and nothing has closed yet
  effort?: Effort
  recordings?: { file: string; started: number; from: number; seconds?: number; bytes?: number; ended?: Recording["ended"]; print?: Print; whole?: true; until?: number }[] // whole: the one video made of the recordings up to "until"
  recipe?: string
  stood?: Record<Id, Record<string, string>>
  privates?: { at: number; what: Private_ }[]
  offer?: boolean
  look?: boolean
  again?: Job["again"]
  endedWith?: string // while a job that had ended goes on: what it had come to, for its AI
  asked?: string
  labels?: Job["labels"]
  grant?: Id
  after?: Id
  room?: Id
  circle?: Id
  record?: boolean
  part?: { room?: Id; list: Id; part: Id; only?: string[]; for: string; sent?: string }
  promise?: Job["promise"]
  /** Whom they let a promise message without asking. */
  sends?: { id: Print; name: string; until?: number }[]
  apart?: true
  follows?: { recipe: Id; name: string; exact: boolean; alone: boolean; steps: string[]; stuck?: NonNullable<Briefing["recipe"]>["stuck"]; blameless?: true }
}
export interface StepKept extends Step { what?: string }
export interface QuestionKept extends Question { answered?: { at: number; yes?: boolean; words?: string } }
export interface RecipeKept extends Recipe { worked: number; failed: number; avatar: Kind; unfinished?: true; task?: string }
export interface PrintKept { salt: string; text?: string; bytes?: string } // bytes: base64

export interface PickKept extends TaskPick { id: Id; at: number }
export interface LearnKept { on: boolean; since?: number; removed: string[] }

export interface Kinds {
  me: MeKept
  settings: Settings
  limits: Limits
  ai: Ai
  like: LikeKept
  known: KnownKept
  friend: FriendKept
  invited: InviteKept
  job: JobKept
  step: StepKept
  message: Message
  question: QuestionKept
  recipe: RecipeKept
  print: PrintKept
  circle: Omit<CircleKept, "cards">
  cards: Signed<Card>[]
  joining: Coming
  room: RoomKept
  entry: EntryKept
  pick: PickKept
  learn: LearnKept
  update: { to: string; had: string; folder?: string; pid?: number }
  newer: { told: string }
}

export type Private = {
  get<K extends keyof Kinds>(kind: K, id: Id): Kinds[K] | undefined
  list<K extends keyof Kinds>(kind: K, job?: Id): Kinds[K][]
  put<K extends keyof Kinds>(kind: K, id: Id, value: Kinds[K], job?: Id): void
  remove(kind: keyof Kinds, id: Id): void
  keep(contents: string | Uint8Array, job: Id): Print
  forget(job: Id): void
  dropPrints(job: Id): void
  sizes(kinds: (keyof Kinds)[]): { job: Id; bytes: number }[]
  anyway<K extends keyof Kinds>(kind: K, id: Id, value: Kinds[K], job?: Id): void
  onChange(listen: (kind: keyof Kinds, id: Id, job?: Id) => void): () => void
  close(): void
}

const SHAPE = 1

export function openDatabase(path: string, shape: string): DatabaseSync {
  closeSync(openSync(path, "a", 0o600))
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(path, { timeout: 2000 })
    const { user_version } = db.prepare("PRAGMA user_version").get() as { user_version: number }
    if (user_version > SHAPE) throw new Newer()
    // A rollback journal is taken away after each write, so nothing deleted stays behind in one.
    db.exec("PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON")
    if (user_version < SHAPE) db.exec(`BEGIN; ${shape}; PRAGMA user_version = ${SHAPE}; COMMIT`)
    return db
  } catch (error) {
    db?.close()
    if (error instanceof Newer) throw new Error("This folder was written by a newer Pact. Update Pact to open it.")
    throw new Error(`${basename(path)} in Pact's folder can't be read. Restore it from a backup.`)
  }
}
class Newer extends Error {}

export function openPrivate(home: string): Private {
  const db = openDatabase(join(home, "private.sqlite"), `
    CREATE TABLE things (kind TEXT NOT NULL, id TEXT NOT NULL, job TEXT, value TEXT NOT NULL, PRIMARY KEY (kind, id));
    CREATE INDEX things_job ON things (job)`)
  const listeners = new Set<(kind: keyof Kinds, id: Id, job?: Id) => void>()
  const one = db.prepare("SELECT value FROM things WHERE kind = ? AND id = ?")
  const ofKind = db.prepare("SELECT id, value FROM things WHERE kind = ? ORDER BY rowid")
  const ofJob = db.prepare("SELECT id, value FROM things WHERE kind = ? AND job = ? ORDER BY rowid")
  const insert = db.prepare(`INSERT INTO things (kind, id, job, value) VALUES (?, ?, ?, ?)
    ON CONFLICT (kind, id) DO UPDATE SET value = excluded.value, job = coalesce(excluded.job, job) RETURNING job`)
  const remove = db.prepare("DELETE FROM things WHERE kind = ? AND id = ? RETURNING job")
  const forget = db.prepare("DELETE FROM things WHERE job = ? OR (kind = 'job' AND id = ?) RETURNING kind, id")

  const prints = db.prepare("DELETE FROM things WHERE kind = 'print' AND job = ? RETURNING id")
  const tell = (kind: keyof Kinds, id: Id, job: unknown) => {
    for (const listen of listeners) listen(kind, id, typeof job === "string" ? job : undefined)
  }
  // what couldn't be written yet: it is read in place of what is in the database
  const held = new Map<string, { kind: keyof Kinds; id: Id; value: string; job?: Id }>()
  const key = (kind: keyof Kinds, id: Id) => `${kind} ${id}`
  const write = (kind: keyof Kinds, id: Id, value: string, job?: Id) => {
    const row = insert.get(kind, id, job ?? null, value) as { job: string | null }
    held.delete(key(kind, id))
    return row.job
  }
  const flush = () => {
    try {
      for (const one of [...held.values()]) write(one.kind, one.id, one.value, one.job)
    } catch { /* still no room */ }
  }

  const store: Private = {
    get(kind, id) {
      const row = held.get(key(kind, id)) ?? one.get(kind, id) as { value: string } | undefined
      return row && JSON.parse(row.value)
    },
    list(kind, job) {
      const rows = (job === undefined ? ofKind.all(kind) : ofJob.all(kind, job)) as { id: Id; value: string }[]
      const all = new Map(rows.map(row => [row.id, row.value]))
      for (const one of held.values()) if (one.kind === kind && (job === undefined || one.job === job)) all.set(one.id, one.value)
      return [...all.values()].map(value => JSON.parse(value))
    },
    put(kind, id, value, job) {
      const to = write(kind, id, JSON.stringify(value), job)
      flush()
      tell(kind, id, to)
    },
    anyway(kind, id, value, job) {
      try { store.put(kind, id, value, job) } catch {
        const of = job ?? held.get(key(kind, id))?.job
        held.set(key(kind, id), { kind, id, value: JSON.stringify(value), ...(of !== undefined && { job: of }) })
        tell(kind, id, of)
      }
    },
    remove(kind, id) {
      held.delete(key(kind, id))
      const row = remove.get(kind, id) as { job: string | null } | undefined
      if (row) tell(kind, id, row.job)
    },
    keep(contents, job) {
      const salt = toHex(randomBytes(16))
      const id = print(contents, salt)
      store.put("print", id, typeof contents === "string" ? { salt, text: contents } : { salt, bytes: Buffer.from(contents).toString("base64") }, job)
      return id
    },
    forget(job) {
      for (const [at, one] of held) if (one.job === job) held.delete(at)
      for (const row of forget.all(job, job) as { kind: keyof Kinds; id: Id }[]) tell(row.kind, row.id, job)
    },
    dropPrints(job) {
      for (const row of prints.all(job) as { id: Id }[]) tell("print", row.id, job)
    },
    sizes(kinds) {
      return db.prepare(`SELECT job, sum(length(CAST(value AS BLOB))) AS bytes FROM things
        WHERE job IS NOT NULL AND kind IN (${kinds.map(() => "?").join(",")}) GROUP BY job`).all(...kinds) as { job: Id; bytes: number }[]
    },
    onChange(listen) {
      listeners.add(listen)
      return () => { listeners.delete(listen) }
    },
    close() { flush(); db.close() },
  }
  return store
}
