// Buying together: a step with shares, how its yes is counted, and what a room may spend in all.
import { test } from "node:test"
import assert from "node:assert/strict"
import { check } from "../src/record.ts"
import { follows, tally } from "../src/room.ts"
import type { Money, Rule, Step } from "../src/types.ts"
import { HOUR, Room, room, step, terms } from "./rooms.fixtures.test.ts"

const FIVE = ["ana", "ben", "chi", "dee", "eli"]
const usd = (cents: number): Money => ({ cents, currency: "USD" })
/** Ana pays $31.00 unless said otherwise, for these. */
const split = (cents: Record<string, number>, pays = "ana"): Partial<Step> => ({ shares: { pays, cents } })
const three = split({ ana: 1034, ben: 1033, chi: 1033 })
const refused = (r: Room, more: Partial<Step>, why: RegExp, name = "ana") =>
  r.refused("pact", name, r.asking(step("s9", { until: r.now + HOUR, ...more })), why)

test("shares have to add up to the price exactly, and each is a whole number over nothing", () => {
  const r = room()
  refused(r, split({ ana: 1033, ben: 1033, chi: 1033 }), /add up/) // 3,099
  refused(r, split({ ana: 1550, ben: 1550, chi: 0 }), /doesn't make sense/)
  refused(r, split({ ana: 1035, ben: 1033, chi: 1033 }), /add up/) // 3,101
  refused(r, split({ ana: 4100, ben: -1000 }), /doesn't make sense/)
  const { money: _, ...unpriced } = step("s9", { until: r.now + HOUR, ...three })
  r.refused("pact", "ana", r.asking(unpriced), /price/)
  refused(r, split({ ben: 3100 }), /two/)
  assert.equal(r.why("pact", "ana", r.asking(step("s9", three))), null)
})
test("everyone with a share is in the room, and who pays is who asks", () => {
  const r = room(["ana", "ben", "chi"])
  refused(r, split({ ana: 1550, zed: 1550 }), /isn't in/)
  refused(r, split({ ana: 1550, ben: 1550 }, "ben"), /pays/)
  r.leave("chi")
  refused(r, three, /isn't in/)
})

/** Five people, "most" or another rule, and Ana asking for $31.00 in shares. */
function asked(rule: Rule, cents = { ana: 1034, ben: 1033, chi: 1033 }) {
  const r = room(FIVE, rule)
  return { r, id: r.ask("ana", split(cents)) }
}
const count = (r: Room, id: string) => tally(r.state, id, r.now)

test("under “most”, 3 of 5 yes with one sharer silent is still waiting", () => {
  const { r, id } = asked({ by: "most" })
  for (const n of ["ana", "ben", "dee"]) r.answer(n, id, true)
  assert.deepEqual(count(r, id), { is: "waiting", yes: 2, need: 3, of: 5 }) // one more is missing: Chi's
  r.refused("pact", "ana", { kind: "step.begun", step: id }, /hasn't said yes/)
  r.answer("chi", id, true)
  assert.deepEqual(count(r, id), { is: "yes", yes: 3, need: 3, of: 5 })
})
test("one no of somebody with a share is a no, though the rule has enough", () => {
  const { r, id } = asked({ by: "most" })
  for (const n of ["ana", "ben", "dee", "eli"]) r.answer(n, id, true)
  r.answer("chi", id, false)
  assert.equal(r.is(id), "no")
})
test("under a leader, those with a share are counted too", () => {
  const { r, id } = asked({ by: "leader", leader: "dee" })
  r.answer("dee", id, true)
  assert.deepEqual(count(r, id), { is: "waiting", yes: 1, need: 4, of: 4 })
  for (const n of ["ana", "ben", "chi"]) r.answer(n, id, true)
  assert.equal(r.is(id), "yes")
})
test("where it is each for themselves, no step can be asked but one with shares, and only those with one count", () => {
  const r = room(FIVE, { by: "own" })
  refused(r, {}, /for themselves/)
  const id = r.ask("ana", three)
  assert.deepEqual(count(r, id), { is: "waiting", yes: 0, need: 3, of: 3 })
  for (const n of ["ana", "ben", "chi"]) r.answer(n, id, true)
  assert.deepEqual(count(r, id), { is: "yes", yes: 3, need: 3, of: 3 })
  r.begin("ana", id)
})
test("somebody with a share who leaves ends the question", () => {
  const { r, id } = asked({ by: "leader", leader: "dee" })
  r.leave("chi")
  assert.equal(r.is(id), "ended")
})
test("a whole record with shares passes check, up to who was paid back", () => {
  const r = room(["ana", "ben", "chi"], { by: "own" })
  const id = r.ask("ana", three)
  for (const n of ["ana", "ben", "chi"]) r.answer(n, id, true)
  r.begin("ana", id)
  r.done("ana", id)
  r.put("person", "ana", { kind: "share.paid", step: id, member: "ben" })
  assert.deepEqual(check(r.entries), { ok: true, upTo: 0 })
})

// ---------- The room's most ----------

/** A room that may spend $100.00 together, in which $60.00 has come to this. */
function sixty(result: "done" | "failed" | "unknown" | "begun") {
  const r = room(["ana", "ben"], undefined, { most: usd(10_000) })
  const id = pay(r, 6000)
  r.begin("ana", id)
  if (result !== "begun") r.done("ana", id, result)
  return r
}
function pay(r: Room, cents: number, currency = "USD"): string {
  const id = r.ask("ana", { money: { cents, currency } })
  for (const n of ["ana", "ben"]) r.answer(n, id, true)
  return id
}
const begin = (r: Room, id: string) => r.why("pact", "ana", { kind: "step.begun", step: id })

test("after 60.00 of 100.00, another 40.00 may begin and 40.01 may not", () => {
  const r = sixty("done")
  assert.equal(begin(r, pay(r, 4000)), null)
  assert.match(begin(r, pay(r, 4001)) ?? "(accepted)", /more than the shared job/)
})
test("what is begun or unknown counts against it, and what failed doesn't", () => {
  for (const result of ["begun", "unknown"] as const) {
    const r = sixty(result)
    assert.match(begin(r, pay(r, 4001)) ?? "(accepted)", /more than the shared job/, result)
  }
  const r = sixty("failed")
  assert.equal(begin(r, pay(r, 10_000)), null)
})
test("another money than the room's most can't be counted, so it doesn't begin", () => {
  const r = sixty("done")
  assert.match(begin(r, pay(r, 1, "EUR")) ?? "(accepted)", /money/)
})
test("in a room with a most, a payment that names no price doesn't begin, and a booking without one does", () => {
  const r = sixty("done")
  const free = (meaning: "pay" | "book") => {
    const { money: _, ...rest } = step(`${meaning}-free`, { meaning, until: r.now + HOUR })
    r.put("pact", "ana", r.asking(rest))
    for (const n of ["ana", "ben"]) r.answer(n, rest.id, true)
    return begin(r, rest.id)
  }
  assert.match(free("pay") ?? "(accepted)", /no price/)
  assert.equal(free("book"), null)
})
test("a room goes on as agreed only with the same most", () => {
  const old = room(["dee", "ana", "ben", "chi"], { by: "most" }, { most: usd(10_000) })
  const next = (most?: Money) => terms(["ana", "ben", "chi"], { by: "most" }, { ...(most && { most }), after: { log: "room1", ...old.head(), still: ["ana", "ben", "chi"] } })
  assert.equal(follows(old.entries, next(usd(10_000))), true)
  for (const most of [undefined, usd(10_001), { cents: 10_000, currency: "EUR" }]) assert.equal(follows(old.entries, next(most)), false, JSON.stringify(most))
})
test("in a room that goes on, somebody with a share who doesn't count for the rule still says yes, and their leaving ends it", () => {
  const asked = () => {
    const r = room(["ana", "ben", "chi"], { by: "most" }, { after: { log: "room0", n: 3, head: "c".repeat(64), still: ["ana", "ben"] } })
    const id = r.ask("ana", three)
    for (const n of ["ana", "ben"]) r.answer(n, id, true)
    return { r, id }
  }
  const yes = asked()
  assert.equal(yes.r.is(yes.id), "waiting")
  yes.r.answer("chi", yes.id, true)
  assert.equal(yes.r.is(yes.id), "yes")
  const gone = asked()
  gone.r.leave("chi")
  assert.equal(gone.r.is(gone.id), "ended")
})
