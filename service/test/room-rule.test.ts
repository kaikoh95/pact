// A room's own rule (in code, a circle's): who may change it, what the other Macs take, and what follows it.
import assert from "node:assert/strict"
import { test } from "node:test"
import { newKeys } from "../../engine/src/crypto.ts"
import { write } from "../../engine/src/record.ts"
import { acceptsRoom, readRoom } from "../../engine/src/room.ts"
import type { RoomBody, RoomTerms } from "../../engine/src/types.ts"
import { readBetween, type RoomRule, type Ruling, type Signed } from "../src/between.ts"
import { ruleFor } from "../src/promise-room.ts"
import { nextRuling, ruleAmong, ruleToStart, signRuling, signsAgain, takesRuling, type Starts } from "../src/room-rule.ts"

const keys = (n: number) => newKeys(new Uint8Array(32).fill(n))
const ana = keys(1), anaSecond = keys(2), ben = keys(3), chi = keys(4)
// Ana started the room "family". Its list is number 4, and her card, number 2, names her two Macs.
const at: Starts = { circle: "family", list: 4, card: 2, keys: [ana.key, anaSecond.key] }
const ruling = (rule: RoomRule, by = ana, more: Partial<Ruling> = {}, held?: Signed<Ruling>, under = at) => signRuling({ ...nextRuling(held, rule, under), ...more }, by)

/** A Mac of the room: it keeps whichever rule it takes. */
function mac(knows: Starts = at) {
  let held: Signed<Ruling> | undefined
  return { knows, hears(s: Signed<Ruling>) { if (takesRuling(held, s, this.knows)) held = s; return this }, get rule() { return held?.what.rule } }
}

test("only whoever looks after the room sets its rule: any Mac on their card, and nobody else", () => {
  const first = ruling({ by: "most" })
  assert.equal(takesRuling(undefined, first, at), true)
  assert.equal(takesRuling(undefined, ruling({ by: "most" }, anaSecond), at), true, "her other Mac")
  assert.equal(takesRuling(undefined, ruling({ by: "leader", leader: "ben" }, ben), at), false, "a member who doesn't look after it")
  assert.equal(takesRuling(undefined, ruling({ by: "all" }, chi), at), false)
  assert.equal(takesRuling(undefined, signRuling({ ...first.what, circle: "work" }, ana), at), false, "a rule of another room")
})

test("a change that one member forges is refused by the others", () => {
  const real = ruling({ by: "all" })
  // Ben writes Ana's rule over with his own key, with hers and a made-up signature, and with her signature on other words
  const forged: Signed<Ruling>[] = [
    ruling({ by: "leader", leader: "ben" }, ben, {}, real),
    { ...ruling({ by: "leader", leader: "ben" }, ben, {}, real), key: ana.key },
    { ...real, what: { ...real.what, v: 2, rule: { by: "leader", leader: "ben" } } },
  ]
  for (const one of forged) assert.equal(mac().hears(real).hears(one).rule?.by, "all")
  // no server and no Mac can bring an older rule back, or the same one twice
  const next = ruling({ by: "most" }, ana, {}, real)
  assert.deepEqual(mac().hears(real).hears(next).hears(real).rule, { by: "most" })
  assert.equal(takesRuling(next, next, at), false)
})

test("whoever handed the room over, and a Mac taken off the card, can't set its rule any more", () => {
  const real = ruling({ by: "all" })
  // Ana hands the room to Ben with list 5. Ben's Mac signs the rule again as it is, under that list
  const bens: Starts = { circle: "family", list: 5, card: 1, keys: [ben.key] }
  assert.equal(signsAgain(real, bens), true)
  assert.equal(signsAgain(real, at), false, "while a Mac on the starter's card signed it, nothing is signed again")
  const again = ruling(real.what.rule, ben, {}, real, bens)
  assert.deepEqual(again.what, { circle: "family", list: 5, card: 1, v: 2, rule: { by: "all" } })
  // Ana signs one more, counted far ahead. A Mac that has heard of the handover refuses it
  const late = ruling({ by: "leader", leader: "ana" }, ana, { v: 1000 }, real)
  assert.deepEqual(mac(bens).hears(again).hears(late).rule, { by: "all" })
  // A Mac that hasn't heard of it takes hers, and Ben's replaces it as soon as the list is there
  const behind = mac().hears(real).hears(late)
  assert.equal(behind.rule?.by, "leader")
  assert.equal(takesRuling(late, again, at), false, "signed under a list that isn't here yet: it comes again after the list")
  behind.knows = bens
  assert.deepEqual(behind.hears(again).rule, { by: "all" })
  // her lost Mac is taken off her card, which is number 3 then: what it signs under the card before loses to her next one
  const after: Starts = { ...at, card: 3, keys: [ana.key] }
  const lost = ruling({ by: "most" }, anaSecond, { v: 1000 }, real)
  const hers = ruling({ by: "all" }, ana, {}, real, after)
  assert.equal(takesRuling(lost, hers, after), true)
  assert.equal(takesRuling(hers, lost, after), false)
  assert.equal(takesRuling(undefined, signRuling({ ...lost.what, card: 3 }, anaSecond), after), false)
})

test("a member who was away, and one who has just come in, end with the rule as it is now", () => {
  const one = ruling({ by: "all" }), two = ruling({ by: "most" }, ana, {}, one), three = ruling({ by: "leader", leader: "ben" }, anaSecond, {}, two)
  const now = { by: "leader", leader: "ben" }
  // whatever order they arrive in, and however often
  for (const order of [[one, two, three], [three, two, one], [two, three, one, two], [three], [one, three, three, two]]) {
    const m = mac()
    for (const s of order) m.hears(s)
    assert.deepEqual(m.rule, now)
  }
  // someone new has the list and the cards they came in with, and takes it from whichever Mac says it first
  assert.deepEqual(mac({ ...at, list: 5 }).hears(three).rule, now)
  // two Macs of the starter changed it at the same moment: every Mac keeps the same one of the two
  const a = ruling({ by: "all" }, ana, {}, three), b = ruling({ by: "most" }, anaSecond, {}, three)
  assert.deepEqual(mac().hears(a).hears(b).rule, mac().hears(b).hears(a).rule)
})

test("what goes between Macs: the rule is read, and one that says more than a rule may is not", () => {
  const good = ruling({ by: "leader", leader: "ben" })
  assert.deepEqual(readBetween(JSON.stringify({ ruled: good }), false), { ruled: good })
  for (const rule of [{ by: "own" }, { by: "leader" }, { by: "all", leader: "ben" }, { by: "some" }, "all"]) {
    assert.equal(readBetween(JSON.stringify({ ruled: { ...good, what: { ...good.what, rule } } }), false), null, JSON.stringify(rule))
  }
})

test("a shared job and a room's promise both follow the room's rule", () => {
  const members = ["ana", "ben", "chi"]
  assert.deepEqual(ruleToStart(undefined, { by: "most" }, members), { by: "most" })
  assert.deepEqual(ruleToStart({ by: "all" }, { by: "most" }, members), { by: "all" }, "another rule chosen for one job")
  assert.deepEqual(ruleToStart(undefined, { by: "leader", leader: "dee" }, members), { by: "all" }, "a leader who is out decides nothing")
  assert.deepEqual(ruleFor({ by: "most" }, [{ by: "all" }], members), { by: "most" }, "not the rule of its newest shared job")
  assert.deepEqual(ruleFor({ by: "leader", leader: "ben" }, [], members), { by: "leader", leader: "ben" })
  assert.deepEqual(ruleAmong({ by: "leader", leader: "dee" }, members), { by: "all" })
})

test("a room from before rooms had a rule has none, and goes on as it did", () => {
  assert.equal(ruleAmong(undefined, ["ana", "ben"]), undefined)
  assert.equal(signsAgain(undefined, at), false, "nothing is signed for it until its starter sets one")
  assert.deepEqual(ruleToStart({ by: "most" }, undefined, ["ana", "ben"]), { by: "most" }, "each shared job chooses")
  assert.deepEqual(ruleFor(undefined, [{ by: "most" }, { by: "all" }], ["ana", "ben"]), { by: "most" }, "its promise asks under its newest shared job's rule")
  // what it kept is read as before, and so is what an older Pact says
  assert.notEqual(readBetween(JSON.stringify({ know: { list: 4, cards: { ana: 2 }, rooms: {} } }), false), null)
})

test("a shared job names everyone a room can hold, so that all of them are asked", () => {
  const opening = (count: number) => {
    const members: RoomTerms["members"] = Array.from({ length: count }, (_, i) => ({ id: `m${i}`, card: 1, devices: [{ id: `m${i}-mac`, name: "Mac", key: keys(40 + i).key }], pact: { id: `m${i}-pact`, key: keys(120 + i).key } }))
    const body: RoomBody = { kind: "room.opened", terms: { goal: "a".repeat(64), members, rule: { by: "all" }, opened: 1000, join: 1000 + 600_000, until: 1000 + 7_200_000 }, gate: keys(250).key }
    return acceptsRoom(readRoom([]), write("room", "n1", { as: "person", id: "m0", device: "m0-mac" }, body, keys(40).secret), 1000)
  }
  assert.equal(opening(30), null)
  assert.notEqual(opening(31), null, "more than a room holds")
})
