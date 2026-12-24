// Records as the engine wrote them after 0.3, before lists and shares (commit 873aa61). The same calls make the same
// bytes, keys and signatures coming from fixed seeds, so each record's last hash, taken from that engine, pins all of it.
// Whatever the rules gain, these have to go on passing.
import { test } from "node:test"
import assert from "node:assert/strict"
import { check } from "../src/record.ts"
import { action, fingerprint, gatekeeper, job, keys, pact, person } from "./fixtures.test.ts"
import { room } from "./rooms.fixtures.test.ts"

// 0.1: a job with a payment asked, said yes to, done and closed
const alone = job()
alone.add(pact, { kind: "action.asked", action: action("a1", "pay", { money: { cents: 2400, currency: "USD" }, what: fingerprint }) })
alone.checkpoint()
alone.add(gatekeeper, { kind: "action.decided", action: "a1", outcome: "ask", reason: "needs_yes" })
alone.add(person, { kind: "action.answered", action: "a1", yes: true })
alone.checkpoint()
alone.add(gatekeeper, { kind: "action.decided", action: "a1", outcome: "allow", reason: "ok" })
alone.add(gatekeeper, { kind: "action.done", action: "a1", result: "done", evidence: fingerprint })
alone.add(gatekeeper, { kind: "pact.closed", outcome: "done", result: fingerprint })

// 0.2: a friend who takes control and touches
const visited = job()
const eve = { as: "guest", id: "eve" } as const, k = keys(9)
visited.add(person, { kind: "guest.added", guest: { id: "eve", key: k.key, may: "control", until: 500 } })
visited.add(person, { kind: "grant.given", grant: { id: "g2", from: "ana", to: "eve", limits: fingerprint, until: 500 } })
visited.add(eve, { kind: "control.taken", why: "chose" }, k.secret)
visited.add(eve, { kind: "touch.made", touch: "t1", what: fingerprint }, k.secret)
visited.add(gatekeeper, { kind: "action.asked", action: action("a1", "harmless", { grant: "g2", touch: "t1" }) })
visited.add(gatekeeper, { kind: "action.decided", action: "a1", outcome: "allow", reason: "ok" })

// 0.3: a room of three, under "most", that asked, said yes, did, checked and closed
const shared = room(["ana", "ben", "chi"], { by: "most" })
const s = shared.ask("ana")
for (const n of ["ana", "ben"]) shared.answer(n, s, true)
shared.begin("ana", s)
const done = shared.done("ana", s).hash
shared.put("person", "ben", { kind: "step.checked", step: s, done, found: "right" })
shared.put("person", "chi", { kind: "checkpoint.signed", ...shared.head() })
shared.put("person", "ana", { kind: "room.closed", outcome: "done" })

for (const [name, entries, last] of [
  ["0.1, a payment", alone.entries, "fc682c7519c118386281d6bf4d1fe45a5ab86e291f6d263f3a57622a2be72456"],
  ["0.2, a friend's finger", visited.entries, "7c20b188a286017ac66f663d8ccac6ee05a5041ccb20dd02cf537afade3b44a2"],
  ["0.3, a room's step", shared.entries, "85df339eef07b0e24819690dc68e00a6eba5813928599cb465d472900b3f2491"],
] as const) {
  test(`a record of ${name} still passes check`, () => {
    assert.equal(entries.at(-1)!.hash, last, "it isn't the record that was written then")
    assert.deepEqual(check(entries), { ok: true, upTo: 0 })
  })
}
