import type { Id, Limits, Result } from "../../engine/src/types.ts"

export const SLOW = 2000
export type Amount = { id: Id; at: number; cents: number; currency: string }
export type Held = Amount & { paid?: true; mine?: true }
export type TillSaid = { hold: Amount } | { spent: Amount & { result: Result } } | { free: Id } | { limits: Partial<Limits> }
export type TillAnswer = { spentCents: number }
type Keep<T> = { get(id: string): T | undefined; put(id: string, value: T): void; remove(id: string): void; list(): T[] }

export function openTill(o: {
  now(): number
  later(ms: number, done: () => void): () => void
  local(): number
  currency(): string
  month(): number
  held: Keep<Held>
  owed: Keep<{ id: Id; said: TillSaid }>
  toMain(): ((said: TillSaid) => Promise<TillAnswer>) | undefined
  setLimits(change: Partial<Limits>): Promise<void>
  both?(): boolean
}) {
  // a hold of this Mac's own that outlived a stop of Pact holds nothing any more
  for (const one of o.held.list()) if (one.mine) o.held.remove(one.id)
  const open = new Map<Id, number | null>()
  let telling: Promise<void> | undefined

  const counts = (one: Held) => one.at >= o.month() && one.currency === o.currency()
  const sum = (but?: Id, others = false) => o.held.list().filter(one => one.id !== but && counts(one) && !(others && one.mine)).reduce((all, one) => all + one.cents, 0)

  const asked = (line: (said: TillSaid) => Promise<TillAnswer>, said: TillSaid) => new Promise<TillAnswer | undefined>(done => {
    const off = o.later(SLOW, () => done(undefined))
    line(said).then(answer => { off(); done(typeof answer?.spentCents === "number" ? answer : undefined) }, () => { off(); done(undefined) })
  })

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
    active: (): boolean => !!o.both?.() || o.toMain() !== undefined || o.held.list().some(one => !one.mine),
    main: (): boolean => o.toMain() === undefined,

    async hold(a: { id: Id; cents: number; currency: string }): Promise<number | null> {
      const line = o.toMain(), amount: Amount = { ...a, at: o.now() }
      if (!line) {
        if (!o.held.get(a.id)) o.held.put(a.id, { ...amount, mine: true })
        return o.local() + sum(a.id)
      }
      open.set(a.id, null)
      await flush()
      const answer = o.owed.list().length ? undefined : await asked(line, { hold: amount })
      if (!open.has(a.id)) return null
      open.set(a.id, answer ? answer.spentCents : null)
      return answer ? answer.spentCents : null
    },

    end(a: { id: Id; cents: number; currency: string }, result: Result | "not done"): void {
      const line = o.toMain(), paid = result === "done" || result === "unknown"
      if (!line) return void o.held.remove(a.id)
      if (!open.delete(a.id)) return
      const said: TillSaid = paid ? { spent: { ...a, at: o.now(), result } } : { free: a.id }
      o.owed.put(a.id, { id: a.id, said })
      void flush()
    },

    total(): number | null {
      if (o.both?.()) return null
      if (!o.toMain()) return o.local() + sum(undefined, true)
      const answers = [...open.values()]
      const known = answers.findLast(answer => answer !== null)
      return known === undefined || known === null ? null : known
    },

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

    async limits(change: Partial<Limits>): Promise<void> {
      const line = o.toMain()
      if (line && !await asked(line, { limits: change })) throw new Error("Pact can't reach your main Mac, so limits can't be changed here now.")
      await o.setLimits(change)
    },

    alone(): void {
      for (const one of o.owed.list()) o.owed.remove(one.id)
      open.clear()
    },

    line: () => void flush(),
  }
}
export type Till = ReturnType<typeof openTill>
