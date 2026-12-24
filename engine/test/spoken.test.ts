// A yes out loud in the gate and in the record: what the signed limits let it cover, where only a press counts, and
// that everyone can see which yes was spoken. Pure: a made-up job, no clock and no sound.
import assert from "node:assert/strict"
import { test } from "node:test"
import { decide } from "../src/gate.ts"
import { accepts, read } from "../src/state.ts"
import { why } from "../src/why.ts"
import type { Action, Body, Limits, Meaning, Reason, Signer } from "../src/types.ts"
import { action, gatekeeper, job, limits, Log, pact, person } from "./fixtures.test.ts"

const usd = (cents: number) => ({ cents, currency: "USD" })
const put = (log: Log, by: Signer, body: Body) => {
  assert.equal(accepts(read(log.entries), log.event(by, body), 10), null, body.kind)
  log.add(by, body)
}
/** Something was asked, the gate asked the person for this reason, and they said yes out loud. */
function spoken(meaning: Meaning, more: Partial<Action> = {}, reason: Reason = "needs_yes"): Log {
  const log = job()
  put(log, pact, { kind: "action.asked", action: action("a1", meaning, more) })
  log.checkpoint()
  put(log, gatekeeper, { kind: "action.decided", action: "a1", outcome: "ask", reason })
  put(log, person, { kind: "action.answered", action: "a1", yes: true, spoken: true })
  log.checkpoint()
  return log
}
const setting = { cents: 2000, also: ["book"] as const }
const judge = (log: Log, more: Partial<Limits> = {}, spent: number | null = 0) =>
  decide(read(log.entries), "a1", { limits: { ...limits, spoken: { cents: setting.cents, also: [...setting.also] }, ...more }, spentCents: spent }, 10)

test("a spoken yes counts for what the signed limits cover, and asks for a press everywhere else", () => {
  const press = { outcome: "ask", reason: "needs_press" }
  assert.deepEqual(judge(spoken("pay", { money: usd(2000) })), { outcome: "allow", reason: "ok" }, "2000 cents with a limit of 2000")
  assert.deepEqual(judge(spoken("pay", { money: usd(2400) })), press, "2400 cents with a limit of 2000")
  assert.deepEqual(judge(spoken("pay", {}, "amount_unclear")), press, "an unclear amount")
  assert.deepEqual(judge(spoken("pay", { money: usd(2000) }), { monthCents: 1000 }), press, "over the month")
  assert.deepEqual(judge(spoken("pay", { money: usd(2000) }), {}, null), press, "a month that isn't known")
  assert.deepEqual(judge(spoken("pay", { money: usd(2000) }), { second: { cents: 1000, from: "sam", key: "k" } }), press, "a second yes needed")
  assert.deepEqual(judge(spoken("unsure", {}, "unsure")), press, "unsure")
  assert.deepEqual(judge(spoken("send")), press, "a kind that isn't ticked")
  assert.deepEqual(judge(spoken("book")), { outcome: "allow", reason: "ok" }, "a kind that is ticked")
  const none = spoken("pay", { money: usd(2000) })
  assert.deepEqual(decide(read(none.entries), "a1", { limits, spentCents: 0 }, 10), press, "no setting")
})

test("a spoken yes that isn't enough leaves the question open: a press answers it, and the record shows both", () => {
  const log = spoken("pay", { money: usd(2400) })
  put(log, gatekeeper, { kind: "action.decided", action: "a1", outcome: "ask", reason: "needs_press" })
  const deed = read(log.entries).deeds.a1!
  assert.equal(deed.answer, undefined, "as if it had not been said")
  assert.equal(deed.reason, "needs_yes", "and the question is the one that was asked")
  put(log, person, { kind: "action.answered", action: "a1", yes: true })
  log.checkpoint()
  assert.deepEqual(judge(log), { outcome: "allow", reason: "ok" })
  const told = why(log.entries, { deed: () => ({ does: "Pay" }), said: () => undefined }).map(line => line.words)
  assert.ok(told.includes("You said yes out loud"), "everyone can see which yes was spoken")
  assert.ok(told.includes("You said yes"))
})

test("the record fails a spoken yes where only a press can count, and takes the gate's word for what the limits covered", () => {
  const allowed = (log: Log) => accepts(read(log.entries), log.event(gatekeeper, { kind: "action.decided", action: "a1", outcome: "allow", reason: "ok" }), 10)
  const fails = "It was allowed on a spoken yes where only a press counts."
  assert.equal(allowed(spoken("pay", { money: usd(2000) })), null, "what the limits covered is private")
  assert.equal(allowed(spoken("pay", {}, "amount_unclear")), fails, "an unclear amount")
  assert.equal(allowed(spoken("pay", { money: usd(20_000) }, "over_limit")), fails, "over a limit")
  assert.equal(allowed(spoken("unsure", {}, "unsure")), fails, "unsure")
  assert.equal(allowed(spoken("pay", { money: usd(2000) }, "needs_second")), fails, "a second yes")
  // only a plain yes is written as spoken
  const log = job()
  put(log, pact, { kind: "action.asked", action: action("a1", "pay", { money: usd(2000) }) })
  put(log, gatekeeper, { kind: "action.decided", action: "a1", outcome: "ask", reason: "needs_yes" })
  assert.equal(accepts(read(log.entries), log.event(person, { kind: "action.answered", action: "a1", yes: false, spoken: true }), 10), "Only a plain yes is written as spoken.")
})
