// A promise's budget after it was given: the person ends the grant that carried it and gives a fresh one, and the
// change names that grant. Nobody else can, the old grant is never rewritten, and the new amount binds what is paid next.
import { test } from "node:test"
import assert from "node:assert/strict"
import { decide } from "../src/gate.ts"
import { check } from "../src/record.ts"
import { accepts, overJob, read } from "../src/state.ts"
import type { Body, Grant, Signer } from "../src/types.ts"
import { action, fingerprint, gatekeeper, grant, job, limits, type Log, pact, person } from "./fixtures.test.ts"

const why = (log: Log, by: Signer, body: Body) => accepts(read(log.entries), log.event(by, body), 10)
const put = (log: Log, by: Signer, body: Body) => { assert.equal(why(log, by, body), null, body.kind); log.add(by, body) }
const refused = (log: Log, by: Signer, body: Body, pattern: RegExp) => assert.match(why(log, by, body) ?? "(accepted)", pattern, body.kind)

const usd = (cents: number) => ({ cents, currency: "USD" })
const anew = (most?: number, more: Partial<Grant> = {}): Grant => ({ ...grant, id: "g2", after: "g1", ...(most !== undefined && { most: usd(most) }), ...more })
const changed = (most?: number): Body => ({ kind: "promise.changed", terms: fingerprint, grant: "g2", ...(most !== undefined && { budget: usd(most) }) })

/** A promise with a budget of $150, as the service writes it. */
function promised(): Log {
  const log = job()
  // the fixture's grant has no amount: this job's own has one from the start
  log.entries.pop()
  log.add(person, { kind: "grant.given", grant: { ...grant, most: usd(15_000) } })
  put(log, person, { kind: "promise.made", terms: fingerprint, by: 500 })
  return log
}
/** Pays that much, with the person's yes, and it is done. */
function pay(log: Log, id: string, cents: number, under: string) {
  put(log, pact, { kind: "action.asked", action: action(id, "pay", { grant: under, money: usd(cents) }) })
  log.checkpoint()
  put(log, gatekeeper, { kind: "action.decided", action: id, outcome: "ask", reason: "needs_yes" })
  put(log, person, { kind: "action.answered", action: id, yes: true })
  log.checkpoint()
  put(log, gatekeeper, { kind: "action.decided", action: id, outcome: "allow", reason: "ok" })
  put(log, gatekeeper, { kind: "action.done", action: id, result: "done", evidence: fingerprint })
}

test("a budget change is signed by the person: the old grant ended, a fresh one in its place, and the change names it", () => {
  const log = promised()
  refused(log, person, { kind: "grant.given", grant: anew(20_000) }, /ended first/)
  put(log, person, { kind: "grant.ended", grant: "g1" })
  put(log, person, { kind: "grant.given", grant: anew(20_000) })
  put(log, person, changed(20_000))
  const state = read(log.entries)
  assert.deepEqual(state.grants.g1, { ...grant, most: usd(15_000), ended: true }, "the old grant stays as it was signed")
  assert.deepEqual(state.grants.g2!.most, usd(20_000))
  assert.equal(log.entries.at(-1)!.event.by.as, "person")
  assert.equal(check(log.entries, log.kept()).ok, true)
})

test("only the owner changes a budget: not their Pact, not the gate, and never with an amount its grant doesn't say", () => {
  const log = promised()
  refused(log, pact, { kind: "grant.ended", grant: "g1" }, /signed|own person/)
  put(log, person, { kind: "grant.ended", grant: "g1" })
  refused(log, pact, { kind: "grant.given", grant: anew(20_000) }, /signed|own person/)
  put(log, person, { kind: "grant.given", grant: anew(20_000) })
  refused(log, pact, changed(20_000), /signed/)
  refused(log, gatekeeper, changed(20_000), /signed/)
  refused(log, person, changed(90_000), /isn't what its grant says/)
  refused(log, person, changed(), /isn't what its grant says/)
  refused(log, person, { kind: "promise.changed", terms: fingerprint, budget: usd(20_000) }, /comes with the grant/)
  refused(log, person, { kind: "promise.changed", terms: fingerprint, grant: "g1", budget: usd(15_000) }, /gone/)
  refused(log, person, { kind: "grant.given", grant: anew(1, { id: "g3" }) }, /already taken/)
})

test("the new amount binds the next look, and what was paid before the change still counts", () => {
  const log = promised()
  pay(log, "a1", 10_000, "g1")
  put(log, person, { kind: "grant.ended", grant: "g1" })
  // under the grant that ended nothing more can be asked
  refused(log, pact, { kind: "action.asked", action: action("a2", "pay", { money: usd(1000) }) }, /has ended/)
  put(log, person, { kind: "grant.given", grant: anew(12_000) })
  put(log, person, changed(12_000))
  put(log, pact, { kind: "action.asked", action: action("a2", "pay", { grant: "g2", money: usd(3000) }) })
  const state = read(log.entries)
  assert.equal(overJob(state, state.deeds.a2!), true, "$100 was paid already, so $30 more is over $120")
  log.checkpoint()
  put(log, gatekeeper, { kind: "action.decided", action: "a2", outcome: "ask", reason: "needs_yes" })
  put(log, person, { kind: "action.answered", action: "a2", yes: true })
  log.checkpoint()
  assert.deepEqual(decide(read(log.entries), "a2", { limits, spentCents: 0 }, 10), { outcome: "ask", reason: "over_limit" })
  put(log, pact, { kind: "action.asked", action: action("a3", "pay", { grant: "g2", money: usd(2000) }) })
  assert.equal(overJob(read(log.entries), read(log.entries).deeds.a3!), false, "$20 more is within it")
})

test("a budget can be taken away, and a record without any of this reads as it always did", () => {
  const log = promised()
  put(log, person, { kind: "grant.ended", grant: "g1" })
  put(log, person, { kind: "grant.given", grant: anew() })
  put(log, person, changed())
  put(log, pact, { kind: "action.asked", action: action("a1", "pay", { grant: "g2", money: usd(99_000) }) })
  assert.equal(overJob(read(log.entries), read(log.entries).deeds.a1!), false)
  const old = promised()
  put(old, person, { kind: "promise.changed", terms: fingerprint, by: 900 })
  assert.deepEqual(read(old.entries).promise, { by: 900, looks: 0, paused: false })
})
