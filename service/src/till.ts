// One limit over a person's own Macs. The main Mac keeps the month's total: before a payment is decided, another Mac
// asks it to hold the amount, and gets back everything else that is paid or held this month. A hold becomes a payment,
// or is let go. Each has the action's own id, so asking or telling twice changes nothing, and what couldn't be told is
// told at the next line. Without an answer in two seconds the total isn't known, and the gate asks.
import type { Id, Limits, Result } from "../../engine/src/types.ts"

export const SLOW = 2000
export type Amount = { id: Id; at: number; cents: number; currency: string }
export type Held = Amount & { paid?: true; mine?: true } // mine: the main Mac's own, which is in its own record once paid
export type TillSaid = { hold: Amount } | { spent: Amount & { result: Result } } | { free: Id } | { limits: Partial<Limits> }
export type TillAnswer = { spentCents: number }
type Keep<T> = { get(id: string): T | undefined; put(id: string, value: T): void; remove(id: string): void; list(): T[] }

export function openTill(o: {
  now(): number
  later(ms: number, done: () => void): () => void
  /** What this Mac's own records say was paid this month, in the person's money. */
  local(): number
  currency(): string
  /** When this month began. */
  month(): number
  /** On the main Mac: every hold and every payment of the other Macs. On another: what the main one has yet to be told. */
  held: Keep<Held>
  owed: Keep<{ id: Id; said: TillSaid }>
  /** The line to the main Mac, on a Mac that isn't it. It rejects when the main Mac can't be reached. */
  toMain(): ((said: TillSaid) => Promise<TillAnswer>) | undefined
  setLimits(change: Partial<Limits>): Promise<void>
  /** Two of the person's Macs both think they are the main one: nobody knows the total until the person picks. */
  both?(): boolean
}) {
  // a hold of this Mac's own that outlived a stop of Pact holds nothing any more
  for (const one of o.held.list()) if (one.mine) o.held.remove(one.id)
  const open = new Map<Id, number | null>() // on another Mac: the holds that are on, with what the main one answered
  let telling: Promise<void> | undefined

  const counts = (one: Held) => one.at >= o.month() && one.currency === o.currency()
  const sum = (but?: Id, others = false) => o.held.list().filter(one => one.id !== but && counts(one) && !(others && one.mine)).reduce((all, one) => all + one.cents, 0)

  /** In two seconds, or not at all. */
  const asked = (line: (said: TillSaid) => Promise<TillAnswer>, said: TillSaid) => new Promise<TillAnswer | undefined>(done => {
    const off = o.later(SLOW, () => done(undefined))
    line(said).then(answer => { off(); done(typeof answer?.spentCents === "number" ? answer : undefined) }, () => { off(); done(undefined) })
  })

  /** Tells the main Mac what it hasn't heard yet, the oldest first. It stops at the first that doesn't get through. */
  function flush(): Promise<void> {
    if (telling) return telling
    const mine = telling = (async () => {
      await undefined // so that it is never over before it is kept above
      const line = o.toMain()
      if (!line) return
      for (const one of o.owed.list()) {
        if (!await asked(line, one.said)) return
        o.owed.remove(one.id)
      }
    })().finally(() => { if (telling === mine) telling = undefined })
    return mine
  }

  return {
    /** Whether there is more than this Mac to count: it is not the main one, or the main one has heard of another. */
    active: (): boolean => !!o.both?.() || o.toMain() !== undefined || o.held.list().some(one => !one.mine),
    main: (): boolean => o.toMain() === undefined,

    /** Before a payment is decided. Everything else that is paid or held this month, or null: not known. */
    async hold(a: { id: Id; cents: number; currency: string }): Promise<number | null> {
      const line = o.toMain(), amount: Amount = { ...a, at: o.now() }
      if (!line) {
        if (!o.held.get(a.id)) o.held.put(a.id, { ...amount, mine: true })
        return o.local() + sum(a.id)
      }
      open.set(a.id, null)
      await flush()
      const answer = o.owed.list().length ? undefined : await asked(line, { hold: amount })
      if (!open.has(a.id)) return null // let go meanwhile
      open.set(a.id, answer ? answer.spentCents : null)
      return answer ? answer.spentCents : null
    },

    /** How it came out. A hold becomes a payment, or is let go. Unknown counts as paid. */
    end(a: { id: Id; cents: number; currency: string }, result: Result | "not done"): void {
      const line = o.toMain(), paid = result === "done" || result === "unknown"
      if (!line) return void o.held.remove(a.id) // paid, it is in this Mac's own record now
      if (!open.delete(a.id)) return
      const said: TillSaid = paid ? { spent: { ...a, at: o.now(), result } } : { free: a.id }
      o.owed.put(a.id, { id: a.id, said })
      void flush()
    },

    /** What the gate decides with: the month's total over all the Macs, or null where it isn't known. */
    total(): number | null {
      if (o.both?.()) return null
      if (!o.toMain()) return o.local() + sum(undefined, true)
      const answers = [...open.values()]
      // the main Mac's answer to the hold that is on. With none on, or none answered, nobody here knows
      const known = answers.findLast(answer => answer !== null)
      return known === undefined || known === null ? null : known
    },

    /** On the main Mac: what another Mac said. */
    async take(said: TillSaid): Promise<TillAnswer> {
      const read = (a: Amount): Amount | undefined =>
        typeof a?.id === "string" && a.id.length <= 100 && Number.isSafeInteger(a.cents) && a.cents >= 0 && typeof a.currency === "string" && a.currency.length <= 3 && Number.isSafeInteger(a.at) ? { id: a.id, at: a.at, cents: a.cents, currency: a.currency } : undefined
      let about: Id | undefined
      if ("hold" in said) {
        const a = read(said.hold)
        if (a && !o.held.get(a.id)) o.held.put(a.id, a)
        about = a?.id
      } else if ("spent" in said) {
        const a = read(said.spent)
        if (a && said.spent.result === "failed") o.held.remove(a.id)
        else if (a) o.held.put(a.id, { ...a, paid: true })
        about = a?.id
      } else if ("free" in said) {
        if (typeof said.free === "string" && !o.held.get(said.free)?.paid) o.held.remove(said.free)
      } else if ("limits" in said) await o.setLimits(said.limits)
      return { spentCents: o.local() + sum(about) }
    },

    /** Limits are the main Mac's. From another Mac a change goes there first, and is refused while it can't be reached. */
    async limits(change: Partial<Limits>): Promise<void> {
      const line = o.toMain()
      if (line && !await asked(line, { limits: change })) throw new Error("Pact can't reach your main Mac, so limits can't be changed here now.")
      await o.setLimits(change)
    },

    /** This Mac was made the main one by hand. Its total starts from what it has itself paid, which is in its own
     *  record: what the Mac before it was still to be told is nobody's to hear any more. */
    alone(): void {
      for (const one of o.owed.list()) o.owed.remove(one.id)
      open.clear()
    },

    /** There is a line to the main Mac again. */
    line: () => void flush(),
  }
}
export type Till = ReturnType<typeof openTill>
