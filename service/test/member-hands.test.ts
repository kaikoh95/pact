// A member's hand in somebody else's window, as the owner's record has it. Values in, values out: the record is the
// engine's own rules over a list of entries held here.
import assert from "node:assert/strict"
import test from "node:test"
import { append } from "../../engine/src/record.ts"
import { accepts, read } from "../../engine/src/state.ts"
import type { Body, Event } from "../../engine/src/types.ts"
import { action, gate, gatekeeper, grant, job, keys, person } from "../../engine/test/fixtures.test.ts"
import { guestOf, openMemberHands, readFar, signFar, wantedPrint } from "../src/member-hands.ts"

const benMac = keys(31), benPact = keys(32)

function owner() {
  const log = job()
  let ids = 0
  const lent: boolean[] = []
  const add = (event: Event) => {
    const refusal = accepts(read(log.entries), event, 10)
    if (refusal !== null) throw new Error(refusal)
    log.entries.push(append(log.entries.at(-1), event, log.entries.length + 1, gate.secret))
    return log.entries.at(-1)!
  }
  const hands = openMemberHands({
    record: { state: () => read(log.entries), add: (_, event) => add(event), write: (_, as, body: Body) => add(log.event(as === "person" ? person : gatekeeper, body)) },
    now: () => 10, newId: () => `id${++ids}`, grant: () => grant.id, lend: (_, on) => void lent.push(on),
  })
  return { log, hands, lent }
}
const ids = (n: number): [string, string, string, string] => [`t${n}`, `a${n}`, `b${n}`, `c${n}`]

test("a member's Pact presses in the owner's window: the record has it under their Pact's key, and says whose Pact", () => {
  const { log, hands, lent } = owner()
  const signing = hands.enter(log.id, { key: benMac.key, pact: benPact.key }, 500_000)
  assert.equal(signing.pact, true)
  assert.deepEqual(hands.enter(log.id, { key: benMac.key, pact: benPact.key }, 500_000), signing, "the same guest the second time")

  const wanted = { act: "press", on: 3, say: "Going on" }
  const signed = signFar({ signing, wanted, pact: true, person: benMac.secret, pactKey: benPact.secret, ids: ids(1) })
  assert.ok(readFar(JSON.parse(JSON.stringify(signed)), { signing, wanted: { say: "Going on", on: 3, act: "press" }, pact: true }), "the same thing wanted, in any order")
  assert.equal(readFar(signed, { signing, wanted: { ...wanted, on: 4 }, pact: true }), undefined, "signed for another button")
  assert.equal(readFar(signed, { signing, wanted, pact: false }), undefined, "their Pact's touch isn't their own")
  assert.equal(readFar(signed, { signing: { ...signing, guest: "eve" }, wanted, pact: true }), undefined)

  const touch = hands.touch(log.id, signing.guest, signed)
  assert.equal(read(log.entries).control, signing.guest)
  assert.deepEqual(lent, [true])
  // the gate writes the action for that touch, under the member's own grant
  const asked: Body = { kind: "action.asked", action: action("a1", "harmless", { grant: signing.grant, touch }) }
  assert.equal(accepts(read(log.entries), log.event(gatekeeper, asked), 10), null)
  log.add(gatekeeper, asked)
  log.add(gatekeeper, { kind: "action.decided", action: "a1", outcome: "allow", reason: "ok" })
  const made = log.entries.find(entry => entry.event.body.kind === "touch.made")!
  assert.deepEqual(made.event.by, { as: "guest", id: signing.guest, pact: true })

  // the turn ends with what their Mac signed along with the touch, and the owner's own Pact has the window again
  hands.back(log.id)
  assert.equal(read(log.entries).control, "pact")
  assert.deepEqual(lent, [true, false])
  // a second turn, and the same touch can't be written twice
  const again = signFar({ signing, wanted, pact: false, person: benMac.secret, pactKey: benPact.secret, ids: ids(2) })
  hands.touch(log.id, signing.guest, again)
  assert.throws(() => hands.touch(log.id, signing.guest, again))
  // the owner takes the window in the middle of that turn, and hands it back to their own Pact
  log.add(person, { kind: "control.taken", why: "touched" })
  hands.back(log.id)
  log.add(person, { kind: "control.returned" })
  assert.equal(read(log.entries).guests[signing.guest]!.wait, true)
  // the switch is still on: the next touch is let in by the owner's Mac giving control again
  hands.touch(log.id, signing.guest, signFar({ signing, wanted, pact: true, person: benMac.secret, pactKey: benPact.secret, ids: ids(3) }))
  assert.equal(read(log.entries).control, signing.guest)
  // for good: their visit ends, and they can't come into this job again
  hands.out(log.id, benMac.key, "left")
  assert.equal(read(log.entries).control, "pact")
  assert.equal(guestOf(read(log.entries), benMac.key, 10), "over")
  assert.throws(() => hands.enter(log.id, { key: benMac.key, pact: benPact.key }, 500_000), /can't be used any more/)
})

test("a place in a picture is signed as it is, a fraction and all", () => {
  assert.equal(wantedPrint({ act: "point", share: [0.25, 0.5] }), wantedPrint({ share: [0.25, 0.5], act: "point", say: undefined }))
  assert.notEqual(wantedPrint({ act: "point", share: [0.25, 0.5] }), wantedPrint({ act: "point", share: [0.5, 0.25] }))
})
