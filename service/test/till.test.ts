// One limit over a person's Macs: a main Mac and another, with the line between them inside the test and a clock the
// test holds.
import assert from "node:assert/strict"
import test from "node:test"
import type { Limits } from "../../engine/src/types.ts"
import { unsettled, windowOn, type Both } from "../src/macs.ts"
import { openTill, type Held, type TillAnswer, type TillSaid } from "../src/till.ts"

const keep = <T extends { id: string }>() => {
  const all = new Map<string, T>()
  return { get: (id: string) => all.get(id), put: (id: string, value: T) => void all.set(id, value), remove: (id: string) => void all.delete(id), list: () => [...all.values()] }
}

function two() {
  const timers: (() => void)[] = []
  const later = (_ms: number, done: () => void) => { timers.push(done); return () => { const at = timers.indexOf(done); if (at >= 0) timers.splice(at, 1) } }
  const line = { away: false, loseAnswer: false, heard: [] as TillSaid[] }
  const paid = { main: 0, other: 0 }, limits: Partial<Limits>[] = []
  const common = { now: () => 5000, later, currency: () => "USD", month: () => 1000 }
  const main = openTill({ ...common, local: () => paid.main, held: keep<Held>(), owed: keep(), toMain: () => undefined, setLimits: async change => void limits.push(change) })
  const toMain = async (said: TillSaid): Promise<TillAnswer> => {
    if (line.away) return new Promise(() => {}) // nothing comes back
    line.heard.push(said)
    const answer = await main.take(said)
    if (line.loseAnswer) return new Promise(() => {})
    return answer
  }
  const other = openTill({ ...common, local: () => paid.other, held: keep<Held>(), owed: keep(), toMain: () => toMain, setLimits: async change => void limits.push(change) })
  /** Two seconds pass: whatever was waited for is given up. */
  const slow = async () => { for (let i = 0; i < 200; i++) await Promise.resolve(); for (const done of timers.splice(0)) done() }
  return { main, other, line, paid, limits, slow }
}
const usd = (id: string, cents: number) => ({ id, cents, currency: "USD" })

test("two Macs pay $60.00 each in the same second with $100.00 a month: exactly one fits", async () => {
  const w = two(), MONTH = 10_000
  assert.equal(w.main.active(), false, "a Mac by itself has nothing to ask")
  const [theirs, mine] = await Promise.all([w.other.hold(usd("b", 6000)), w.main.hold(usd("a", 6000))])
  assert.equal(w.main.active(), true)
  const fits = [theirs! + 6000 <= MONTH, mine! + 6000 <= MONTH]
  assert.equal(fits.filter(Boolean).length, 1, `${theirs} ${mine}`)
  // the gate on each Mac decides with the same figures
  assert.equal(w.main.total(), 6000)
  assert.equal(w.other.total(), theirs)
})

test("a hold becomes a payment or is let go, unknown counts as paid, and telling twice changes nothing", async () => {
  const w = two()
  assert.equal(await w.other.hold(usd("one", 2500)), 0)
  w.other.end(usd("one", 2500), "done")
  w.paid.other = 2500
  assert.equal(await w.other.hold(usd("two", 1000)), 2500)
  w.other.end(usd("two", 1000), "not done")
  assert.equal(await w.other.hold(usd("three", 700)), 2500)
  w.other.end(usd("three", 700), "unknown")
  await w.slow()
  assert.equal(w.main.total(), 3200)
  for (const said of [...w.line.heard]) await w.main.take(said) // all of it once more
  assert.equal(w.main.total(), 3200)
  // the main Mac's own payment is in its own record, and counted once
  assert.equal(await w.main.hold(usd("four", 100)), 3200)
  w.paid.main = 100
  w.main.end(usd("four", 100), "done")
  assert.equal(w.main.total(), 3300)
  assert.equal(await w.other.hold(usd("five", 1)), 3300)
})

test("with the main Mac away the total isn't known, each payment asks, and it is told what was paid when it is back", async () => {
  const w = two()
  w.line.away = true
  for (let i = 0; i < 5; i++) {
    const asked = w.other.hold(usd(`p${i}`, 100))
    await w.slow()
    assert.equal(await asked, null)
    assert.equal(w.other.total(), null, "so the gate asks, whatever was allowed ahead")
    w.other.end(usd(`p${i}`, 100), "done")
    await w.slow()
  }
  await assert.rejects((async () => { const change = w.other.limits({ oneCents: 1 }); await w.slow(); await change })(), /can't reach your main Mac/)
  assert.deepEqual(w.limits, [])
  w.line.away = false
  w.other.line()
  await w.slow()
  assert.equal(w.main.total(), 500)
  await w.other.limits({ oneCents: 2000 })
  assert.deepEqual(w.limits, [{ oneCents: 2000 }, { oneCents: 2000 }], "on both")
})

test("a lost answer: the hold stays on the main Mac, the payment asks, and a no lets it go", async () => {
  const w = two()
  w.line.loseAnswer = true
  const asked = w.other.hold(usd("x", 4000))
  await w.slow()
  assert.equal(await asked, null)
  assert.equal(w.main.total(), 4000)
  w.line.loseAnswer = false
  w.other.end(usd("x", 4000), "not done")
  await w.slow()
  assert.equal(w.main.total(), 0)
})

test("the other Mac speaks to the main one as a window does, and takes its limits without what is the main Mac's own", async () => {
  const sent: string[] = [], got: Limits[] = []
  const window = windowOn({ send: (_kind, data) => void sent.push(String(data)) }, { limits: all => void got.push(all) })
  assert.deepEqual(sent.map(text => Object.keys(JSON.parse(text) as object)[0]), ["hello", "watch"])
  const asked = window.ask<TillAnswer>("till", { free: "x" })
  window.heard(JSON.stringify({ id: 1, ok: true, got: { spentCents: 12 } }))
  assert.deepEqual(await asked, { spentCents: 12 })
  const refused = window.ask("till", { free: "y" })
  window.heard(JSON.stringify({ id: 2, ok: false, why: "You can do that only on your Mac." }))
  await assert.rejects(refused, /only on your Mac/)
  window.heard(JSON.stringify({ view: "limits", v: 1, all: { currency: "USD", oneCents: 3000, monthCents: 10_000, usedCents: 777, stopped: [], second: { cents: 1 }, secondName: "Bo" } }))
  assert.deepEqual(got, [{ currency: "USD", oneCents: 3000, monthCents: 10_000 }])
})

test("two Macs that both think they are the main one: the total isn't known, so every payment asks, until the person picks", () => {
  let both: Both | undefined = { id: "both", name: "Studio Mac" }
  const till = openTill({ now: () => 5000, later: () => () => {}, currency: () => "USD", month: () => 1000, local: () => 300, held: keep<Held>(), owed: keep(), toMain: () => undefined, setLimits: async () => {}, both: () => unsettled(both) })
  assert.deepEqual([till.active(), till.total()], [true, null])
  both = { ...both, picked: "other" }
  assert.equal(till.total(), null, "the other one was picked: this one still asks until it is added to it")
  both = { ...both, picked: "this" }
  assert.deepEqual([till.active(), till.total()], [false, 300])
})
