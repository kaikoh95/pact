// A job uses the notes and learnings of all the person's Macs. Each Mac says which notes it has, and the others copy each
// one whole and keep it, so it still works while that Mac is off. A circle's note never leaves its Mac. Copies go only
// when their Mac says the note is gone, or is no longer one of the person's: never because it can't be reached.
import { createHash } from "node:crypto"
import type { Id } from "../../engine/src/types.ts"
import type { FarNote } from "./contract.ts"
import { habits, type Habit } from "./habits.ts"
import type { Handlers } from "./line.ts"
import { farId } from "./mac-id.ts"
import type { LikeKept, Private } from "./private.ts"
import { learning } from "./suggest.ts"

type FarHabit = Omit<Habit, "jobs">
/** under: which main Mac the ids were given by. Under another one they name nothing. */
export type FarLikeKept = LikeKept & { mac: string; stamp: string; under: string }
export type FarHabitsKept = { mac: string; under: string; lines: FarHabit[] }
declare module "./private.ts" {
  interface Kinds {
    farLike: FarLikeKept
    farHabits: FarHabitsKept
  }
}

export type Notes = { notes: { id: Id; stamp: string }[]; habits: FarHabit[] }

const stampOf = (like: LikeKept) => createHash("sha256").update(JSON.stringify([like.title ?? null, like.words, like.where ?? null, ...(like.task || like.keep || like.instead ? [like.task ?? null, like.keep ?? null, like.instead ?? null] : [])])).digest("hex").slice(0, 16)

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

function readNotes(value: unknown): Notes | undefined {
  if (!isRecord(value) || !Array.isArray(value.notes) || !Array.isArray(value.habits)) return
  return {
    notes: value.notes.filter((one): one is Notes["notes"][number] => isRecord(one) && typeof one.id === "string" && typeof one.stamp === "string"),
    habits: value.habits.filter((one): one is FarHabit => isRecord(one) && typeof one.id === "string" && typeof one.words === "string" && typeof one.from === "string"),
  }
}

function readNote(got: unknown): FarNote | undefined {
  if (!isRecord(got) || typeof got.words !== "string" || typeof got.at !== "number") return
  const { words, at, title, where, noted, task, keep, instead } = got
  return { words, at, ...(typeof title === "string" && { title }), ...(typeof where === "string" && { where }), ...(noted === true && { noted: true as const }), ...(typeof task === "string" && { task }), ...(keep === true && { keep: true as const }),
    ...(Array.isArray(instead) && { instead: instead.filter(mark => typeof mark === "string") }) }
}

/** This Mac's own first. Of two that say the same, or speak for the same part of a task, the first stays. */
export function joined(own: Habit[], others: Habit[]): Habit[] {
  const taken = new Set<string>()
  const marks = (one: Habit) => [`id ${one.id}`, `words ${one.words}`, ...(one.lead ? [`part ${one.lead.part}`] : []), ...(one.quiet ? [`part ${one.quiet}`] : [])]
  for (const one of own) for (const mark of marks(one)) taken.add(mark)
  return [...own, ...others.filter(one => {
    const mine = marks(one)
    if (mine.some(mark => taken.has(mark))) return false
    for (const mark of mine) taken.add(mark)
    return true
  })]
}

export function openAllNotes(o: {
  private: Private
  later(ms: number, done: () => void): () => void
  /** The person's other Macs, once that is really known: undefined takes nothing away. */
  macs(): { id: string; away: boolean }[] | undefined
  watch(mac: string): () => void
  /** What that Mac last showed of its notes. */
  value(mac: string): unknown
  ask(mac: string, id: Id): Promise<unknown>
}) {
  const store = o.private
  const scope = () => store.get("main", "main")?.paired.me.public ?? ""
  const followed = new Map<string, { stop(): void; seen?: unknown; away?: boolean }>()
  const wanted = new Map<Id, { mac: string; id: Id; stamp: string }>()
  let under = scope(), since = learning(store).since, on = learning(store).on
  let shown: Notes | undefined
  let due = false, busy = false, closed = false

  function forget(mac: string) {
    followed.get(mac)?.stop()
    followed.delete(mac)
    for (const [key, want] of wanted) if (want.mac === mac) wanted.delete(key)
  }

  function take(mac: string, said: Notes) {
    const listed = new Map(said.notes.map(one => [farId(mac, one.id), one]))
    for (const copy of store.list("farLike")) if (copy.mac === mac && !listed.has(copy.id)) store.remove("farLike", copy.id)
    for (const [key, want] of wanted) if (want.mac === mac && !listed.has(key)) wanted.delete(key)
    for (const [key, { id, stamp }] of listed) {
      if (store.get("farLike", key)?.stamp === stamp) wanted.delete(key)
      else if (wanted.get(key)?.stamp !== stamp) wanted.set(key, { mac, id, stamp })
    }
    if (!learning(store).on || !said.habits.length) return store.remove("farHabits", mac)
    const kept: FarHabitsKept = { mac, under, lines: said.habits }
    if (JSON.stringify(store.get("farHabits", mac)) !== JSON.stringify(kept)) store.put("farHabits", mac, kept)
  }

  function look() {
    due = false
    if (closed) return
    if (under !== scope()) {
      under = scope()
      for (const mac of [...followed.keys()]) forget(mac)
    }
    for (const copy of store.list("farLike")) if (copy.under !== under) store.remove("farLike", copy.id)
    for (const copy of store.list("farHabits")) if (copy.under !== under) store.remove("farHabits", copy.mac)
    const macs = o.macs()
    if (!macs) return
    const ids = new Set(macs.map(mac => mac.id))
    for (const mac of [...followed.keys()]) if (!ids.has(mac)) forget(mac)
    for (const copy of store.list("farLike")) if (!ids.has(copy.mac)) store.remove("farLike", copy.id)
    for (const copy of store.list("farHabits")) if (!ids.has(copy.mac)) store.remove("farHabits", copy.mac)
    for (const { id: mac, away } of macs) {
      let one = followed.get(mac)
      if (!one) followed.set(mac, one = { stop: o.watch(mac) })
      const value = o.value(mac)
      // Asked again only when that Mac shows something else or comes back, so one that says no isn't asked over and over.
      if (value === one.seen && away === one.away) continue
      one.seen = value
      one.away = away
      const said = readNotes(value)
      if (said) take(mac, said)
    }
    void fetch()
  }

  async function fetch() {
    if (busy) return
    busy = true
    for (let next; !closed && (next = wanted.entries().next().value);) {
      const [key, want] = next
      try {
        const got = await o.ask(want.mac, want.id)
        if (under !== scope()) wanted.delete(key)
        if (closed || wanted.get(key) !== want) continue
        wanted.delete(key)
        const note = readNote(got)
        if (note) store.put("farLike", key, { ...note, id: key, mac: want.mac, stamp: want.stamp, under })
        else store.remove("farLike", key)
      } catch {
        for (const [other, one] of wanted) if (one.mac === want.mac) wanted.delete(other)
      }
    }
    busy = false
  }

  function stir() {
    if (due || closed) return
    due = true
    o.later(0, look)
  }

  const off = store.onChange(kind => {
    if (kind === "like" || kind === "job" || kind === "recipe" || kind === "pick" || kind === "learn") shown = undefined
    if (kind !== "learn") return
    const now = learning(store)
    if (now.on === on && now.since === since) return
    ;({ on, since } = now)
    for (const copy of store.list("farHabits")) store.remove("farHabits", copy.mac)
    // Turned on again, what the others last said is taken afresh. Cleared, it waits for what they say next.
    if (now.on) for (const one of followed.values()) delete one.seen
    stir()
  })

  return {
    /** What this Mac shows the person's other Macs. */
    view: (): Notes => shown ??= {
      notes: store.list("like").filter(like => like.circle === undefined).map(like => ({ id: like.id, stamp: stampOf(like) })),
      habits: habits({ jobs: store.list("job"), recipes: store.list("recipe"), picks: store.list("pick"), learn: learning(store) }).map(({ jobs: _, ...one }) => one),
    },
    handlers: {
      async note({ id }) {
        const like = typeof id === "string" ? store.get("like", id) : undefined
        if (!like || like.circle !== undefined) return null
        const { words, title, where, at, noted, task, keep, instead } = like
        return { words, at, ...(title !== undefined && { title }), ...(where !== undefined && { where }), ...(noted && { noted }), ...(task && { task }), ...(keep && { keep }), ...(instead && { instead }) }
      },
    } satisfies Pick<Handlers, "note">,
    /** The other Macs' learnings, for suggestions. None with learning off. */
    habits: (): Habit[] => learning(store).on ? store.list("farHabits").flatMap(copy => copy.lines.map(one => ({ ...one, jobs: [] }))) : [],
    /** Something changed of the person's Macs, or of what one of them shows. */
    stir,
    close() {
      closed = true
      off()
      for (const mac of [...followed.keys()]) forget(mac)
    },
  }
}
