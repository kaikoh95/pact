// What a third review found, turned round: each of these worked against the record, and doesn't any more.
import test from "node:test"
import assert from "node:assert/strict"
import { hash, sign } from "../src/crypto.ts"
import { append, chainOf, write } from "../src/record.ts"
import { decide } from "../src/gate.ts"
import { accepts, read } from "../src/state.ts"
import { checkStep, forked, gone, partOf, readRoom, take, tally, type Cards, type Hidden } from "../src/room.ts"
import type { Body, Entry, Event, RoomBody, RoomTerms, Signer } from "../src/types.ts"
import { action, gatekeeper, job, limits, pact, person } from "./fixtures.test.ts"
import { gate, keys } from "./fixtures.test.ts"
import { deviceOf, opening, pactOf, Room, room, START, step, terms, who } from "./rooms.fixtures.test.ts"

const MIN = 60_000
const phoneOf = (name: string, i = 70) => ({ id: `${name}-phone`, name: "Phone", key: keys(i).key })
const macOf = (name: string, i = 71) => ({ id: `${name}-mac2`, name: "Mac", key: keys(i).key })
const via = (name: string, device: string, i: number) => ({ by: { as: "person", id: name, device } as Signer, secret: keys(i).secret })
type Card = NonNullable<ReturnType<Cards>>
const card = (name: string, devices = [deviceOf(name)], key = pactOf(name)): Card => ({ devices, pact: key })
/** Everyone's card 1, unless given others. */
const cards = (more: Record<string, Record<number, Card>> = {}): Cards => (member, n) =>
  more[member]?.[n] ?? (n === 1 && ["ana", "ben", "chi", "dee"].includes(member) ? card(member) : undefined)
function withDevices(names: string[], member: string, devices: Card["devices"], n = 1): RoomTerms {
  const t = terms(names)
  const theirs = t.members.find(m => m.id === member)!
  theirs.devices = devices
  theirs.card = n
  return t
}
const open = (t: RoomTerms, key = gate.key): RoomBody => ({ kind: "room.opened", terms: t, gate: key })
const answering = (r: Room, id: string, yes: boolean): RoomBody => ({ kind: "step.answered", step: id, asked: r.state.steps[id]!.hash, yes })
const ALL = ["ana", "ben", "chi"]
const allYes = (r: Room, id: string, names = ALL) => names.forEach(n => r.answer(n, id, true))
const checkpoint = (r: Room, name: string) => r.put("person", name, { kind: "checkpoint.signed", ...r.head() })
const got = (part: (Entry<RoomBody> | Hidden)[], steps: string[]) => {
  const found = checkStep(part, steps)
  assert.ok(typeof found !== "string", String(found))
  return found
}

test("a part has every number: the entry, or for another step what its place in the chain takes", () => {
  const r = room()
  const other = r.ask("ben")
  r.answer("ana", other, true)
  const id = r.ask("ana")
  allYes(r, id)
  const part = partOf(r.entries, [id])
  assert.equal(part.length, r.entries.length)
  const hidden = part.filter(e => !("event" in e)) as Hidden[]
  assert.deepEqual(hidden.map(h => [Object.keys(h).sort().join(), h.step]), [["n,rest,step", other], ["n,rest,step", other]])
  const found = got(part, [id])
  assert.equal(found.missing, 2)
  assert.equal(tally(found.state, id, r.now).is, "yes")
  assert.deepEqual(found.state.heads, r.state.heads)
  // what comes after the last whole entry can't be shown to be anything, so it isn't there
  r.answer("chi", other, true)
  assert.equal(partOf(r.entries, [id]).length, part.length)
  assert.equal(checkStep([...part, { n: part.length + 1, step: other, rest: "a".repeat(64) }], [id]), "link")
})

test("P1 to P3: nothing can be left out of the middle, and what is hidden belongs to another step", () => {
  const r = room()
  const id = r.ask("ana")
  allYes(r, id)
  const left = r.leave("chi")
  const part = partOf(r.entries, [id])
  assert.equal(checkStep(part.filter(e => e.n !== left.n - 1), [id]), "link")
  // a leaving belongs to no step, and passed off as another step's it doesn't fit the chain
  const after = r.put("person", "ana", { kind: "checkpoint.signed", ...r.head() })
  const whole = partOf(r.entries, [id])
  const swapped = whole.map(e => e.n === left.n ? { n: left.n, step: "elsewhere", rest: "a".repeat(64) } : e)
  assert.equal(checkStep(swapped, [id]), "link")
  assert.equal(after.n, left.n + 1)
  // an answer to the step asked about can't be hidden either
  const no = room()
  const asked = no.ask("ana")
  no.answer("ben", asked, false)
  no.answer("ana", asked, true)
  checkpoint(no, "chi")
  const hidden = partOf(no.entries, []).map(e => e)
  assert.equal(checkStep(hidden, [asked]), "rule")
  assert.equal(checkStep([...partOf(no.entries, [asked]).slice(0, 4), { n: 5, step: null as never, rest: "a".repeat(64) }, ...partOf(no.entries, [asked]).slice(5)], [asked]), "hash")
  assert.equal(checkStep([{ n: 1, step: "x", rest: "a".repeat(64) }, ...part.slice(1)], [id]), "link")
})

test("P3: the end of a part can be cut, so it says who else signed for it after it began", () => {
  const r = room()
  const id = r.ask("ana")
  allYes(r, id)
  checkpoint(r, "ben") // before it began: nothing about beginning
  assert.deepEqual(got(partOf(r.entries, [id]), [id]).confirmed, [])
  r.begin("ana", id)
  assert.deepEqual(got(partOf(r.entries, [id]), [id]).confirmed, [])
  // the one whose Mac keeps the order confirms nothing for itself
  checkpoint(r, "ana")
  assert.deepEqual(got(partOf(r.entries, [id]), [id]).confirmed, [])
  // and a checkpoint that names an entry before it began doesn't cover it
  const early = { n: r.entries.length - 3, head: r.state.heads[r.entries.length - 3]! }
  r.put("person", "chi", { kind: "checkpoint.signed", ...early })
  assert.deepEqual(got(partOf(r.entries, [id]), [id]).confirmed, [])
  checkpoint(r, "ben")
  assert.deepEqual(got(partOf(r.entries, [id]), [id]).confirmed, ["ben"])
  // one that didn't begin has nothing confirmed, also beside one that did
  const second = r.ask("ana")
  checkpoint(r, "chi")
  r.ask("ana")
  checkpoint(r, "ben") // who signs twice is named once
  assert.deepEqual(got(partOf(r.entries, [id, second]), [id, second]).confirmed, [])
  assert.deepEqual(got(partOf(r.entries, [id]), [id]).confirmed, ["ben", "chi"])
})

test("Q1: what a person's newest card no longer has isn't counted", () => {
  const r = new Room()
  r.put("person", "ana", open(withDevices(ALL, "ben", [deviceOf("ben"), macOf("ben")])))
  r.join("ben")
  r.join("chi")
  const id = r.ask("ana")
  r.answer("ana", id, true)
  r.answer("chi", id, true)
  r.put("person", "ben", answering(r, id, true), via("ben", "ben-mac2", 71))
  /** Every card of Ben's, the oldest first. */
  const had = (...ben: Card["devices"][]) => (member: string) => member === "ben" ? ben : undefined
  const lost = had([deviceOf("ben"), macOf("ben")], [deviceOf("ben")])
  const out = [{ member: "ben", device: "ben-mac2" }]
  assert.deepEqual(gone(r.state, lost), out)
  assert.equal(tally(r.state, id, r.now).is, "yes")
  assert.equal(tally(r.state, id, r.now, out).is, "waiting")
  assert.equal(tally(r.state, id, r.now, out).yes, 2)
  // the same name with another key isn't that device
  assert.deepEqual(gone(r.state, had([deviceOf("ben"), macOf("ben")], [deviceOf("ben"), macOf("ben", 72)])), out)
  assert.deepEqual(gone(r.state, () => undefined), [])
  // one that no card had yet, such as a phone added a moment ago, isn't gone
  r.put("person", "ben", { kind: "device.added", device: phoneOf("ben") })
  assert.deepEqual(gone(r.state, had([deviceOf("ben"), macOf("ben")])), [])
  assert.deepEqual(gone(r.state, lost), out)
  // another person's device of the same name is another device
  assert.equal(tally(r.state, id, r.now, [{ member: "chi", device: "ben-mac2" }]).is, "yes")
  // a no stays a no, as when the device is taken out
  const second = r.ask("ana")
  r.put("person", "ben", answering(r, second, false), via("ben", "ben-mac2", 71))
  assert.equal(tally(r.state, second, r.now, out).is, "no")
})

test("Q1: one person can't have two devices of one name, and nobody can take another's new one by naming theirs so", () => {
  const t = terms(ALL)
  t.members[1]!.devices.push({ ...phoneOf("ben"), id: "ben-mac" })
  new Room().refused("person", "ana", open(t), /named twice/)
  const r = room()
  r.refused("person", "ben", { kind: "device.added", device: { ...phoneOf("ben"), id: "ben-mac" } }, /already here/)
  r.put("person", "chi", { kind: "device.added", device: phoneOf("ben", 73) })
  r.put("person", "ben", { kind: "device.added", device: phoneOf("ben") })
})

test("Q2: a first entry that differs from a card says whose", () => {
  const r = new Room()
  r.put("person", "ana", open(withDevices(ALL, "ben", [deviceOf("ben"), phoneOf("ben")], 2)))
  const now = START
  assert.equal(take(readRoom([]), r.entries[0]!, { now, cards: cards({ ben: { 2: card("ben", [deviceOf("ben"), phoneOf("ben")]) } }) }), null)
  assert.deepEqual(take(readRoom([]), r.entries[0]!, { now, cards: cards({ ben: { 2: card("ben") } }) }), { stranger: "ben" })
})

test("R: two stories through two card numbers, with the cards to hand", () => {
  const second = keys(98)
  const one = card("ana"), two = card("ana", [phoneOf("ana")])
  const opened = (t: RoomTerms, g: typeof gate, signer: { by: Signer; secret: string }) =>
    append(undefined, write("room1", `n-${g.key.slice(0, 8)}`, signer.by, open(t, g.key), signer.secret), START, g.secret) as Entry<RoomBody>
  const a = opened(withDevices(ALL, "ana", one.devices), gate, { by: { as: "person", id: "ana", device: "ana-mac" }, secret: who("ana").d.secret })
  const b = opened(withDevices(ALL, "ana", two.devices, 2), second, via("ana", "ana-phone", 70))
  const signed = cards({ ana: { 1: one, 2: card("ana", [deviceOf("ana"), phoneOf("ana")]) } })
  assert.equal(forked(a, b), false)
  assert.equal(forked(a, b, undefined, signed), true)
  assert.equal(forked(b, a, undefined, signed), true)
  // a key that is on no card of theirs doesn't count, whatever an opening says
  const third = keys(97)
  const t = withDevices(ALL, "ana", [deviceOf("ana"), phoneOf("ana", 96)], 1)
  const faked = opened(t, third, via("ana", "ana-phone", 96))
  assert.equal(forked(a, faked, undefined, signed), false)
  assert.equal(forked(faked, a, undefined, signed), false)
})

test("S: while a question about the month is unanswered, the gate goes on asking it", () => {
  const put = (l: ReturnType<typeof job>, by: Parameters<ReturnType<typeof job>["event"]>[0], body: Body) => {
    const event = l.event(by, body)
    l.nonces--
    const no = accepts(read(l.entries), event, 10)
    assert.equal(no, null, `${body.kind}: ${no}`)
    l.add(by, body)
  }
  const money = { cents: 500, currency: "USD" }
  for (const early of [true, false]) {
    const l = job(), mine = { ...limits, freeCents: early ? 0 : 1000 }
    put(l, pact, { kind: "action.asked", action: action("a1", "pay", { money }) })
    const go = (spentCents: number | null) => {
      l.checkpoint()
      const decided = decide(read(l.entries), "a1", { limits: mine, spentCents }, 10)
      put(l, gatekeeper, { kind: "action.decided", action: "a1", ...decided })
      return decided
    }
    if (early) {
      go(0)
      put(l, person, { kind: "action.answered", action: "a1", yes: true })
    }
    assert.equal(go(null).reason, "month_unknown")
    assert.deepEqual(go(0), { outcome: "ask", reason: "month_unknown" })
    put(l, person, { kind: "action.answered", action: "a1", yes: true })
    assert.equal(go(0).outcome, "allow")
  }
})

test("U and V: a new Pact key has its own hundred, and only their own keys are in its way", () => {
  const r = new Room()
  r.put("person", "ana", open(withDevices(ALL, "ben", [deviceOf("ben"), macOf("ben")])))
  r.join("ben")
  r.join("chi")
  for (let i = 0; i < 100; i++) {
    r.ask("ben", { until: r.now + MIN })
    r.put("pact", "ben", { kind: "step.ended", step: `s${i + 1}`, why: "withdrawn" })
  }
  r.refused("pact", "ben", r.asking(step("more")), /as often/)
  // somebody else takes the key first
  r.put("person", "chi", { kind: "device.added", device: { id: "x", name: "Phone", key: keys(72).key } })
  r.refused("person", "ben", { kind: "device.removed", device: "ben-mac2", pact: gate.key }, /same key/)
  r.refused("person", "ben", { kind: "device.removed", device: "ben-mac2", pact: pactOf("ben").key }, /same key/)
  r.refused("person", "ben", { kind: "device.removed", device: "ben-mac2", pact: who("ben").d.key }, /same key/)
  r.put("person", "ben", { kind: "device.removed", device: "ben-mac2", pact: keys(72).key })
  r.put("pact", "ben", r.asking(step("mine")), { secret: keys(72).secret })
})

test("Y: a host and an app may have an underscore", () => {
  const r = room()
  r.put("pact", "ana", r.asking(step("s1", { where: { app: "com.maker.my_app", site: "my_shop.example.com" } })))
})

test("a part: the numbers have no gaps, and it begins with the first entry, also if the keeper signs otherwise", () => {
  /** An entry as the keeper could sign it: at this number, after this hash. */
  const signedAt = (n: number, prev: string, event: Event<RoomBody>): Entry<RoomBody> => {
    const chained = chainOf({ n, prev, at: START, event }, true)
    return { n, prev, at: START, event, hash: hash(chained), sig: sign(chained, gate.secret) }
  }
  const r = room(["ana", "ben"], undefined, { wait: true })
  const [first] = r.entries
  const joins = r.event("person", "ben", { kind: "member.joined", terms: first!.hash })
  assert.ok(typeof checkStep([first!, signedAt(2, first!.hash, joins)], []) === "object")
  assert.equal(checkStep([first!, signedAt(3, first!.hash, joins)], []), "link")
  const unseen = { n: 5, step: "x", rest: "a".repeat(64) }
  const behind = hash({ n: 5, prev: first!.hash, step: "x", rest: unseen.rest })
  assert.equal(checkStep([first!, unseen, signedAt(6, behind, joins)], []), "link")
  const before = { n: 1, step: "x", rest: "a".repeat(64) }
  const opened = signedAt(2, hash({ n: 1, prev: "0".repeat(64), step: "x", rest: before.rest }), first!.event)
  assert.equal(checkStep([before, opened], []), "link")
})

test("forked takes a key only from the newest card that is known, or a lost Mac could tell a second story for its owner", () => {
  const second = keys(98)
  const old = card("ana", [deviceOf("ana"), macOf("ana")]), now = card("ana", [deviceOf("ana")], { id: "ana-pact", key: keys(72).key })
  const opened = (t: RoomTerms, g: typeof gate, signer: { by: Signer; secret: string }) =>
    append(undefined, write("room1", `n-${g.key.slice(0, 8)}`, signer.by, open(t, g.key), signer.secret), START, g.secret) as Entry<RoomBody>
  const mine = { by: { as: "person", id: "ana", device: "ana-mac" } as Signer, secret: who("ana").d.secret }
  const a = opened(withDevices(ALL, "ana", old.devices), gate, mine)
  const b = opened(withDevices(ALL, "ana", old.devices), second, via("ana", "ana-mac2", 71))
  // with no card to hand, each names both
  assert.equal(forked(a, b), true)
  assert.equal(forked(a, b, undefined, cards({ ana: { 1: old, 2: now } })), false)
  assert.equal(forked(b, a, undefined, cards({ ana: { 1: old, 2: now } })), false)
  // and also if the lost Mac gives a card number that nobody has
  const far = opened(withDevices(ALL, "ana", old.devices, 9), second, via("ana", "ana-mac2", 71))
  assert.equal(forked(a, far, undefined, cards({ ana: { 1: old, 2: now } })), false)
  assert.equal(forked(a, b, undefined, cards({ ana: { 1: old } })), true)
})

test("who asked for a step confirms nothing about it", () => {
  const r = room()
  const id = r.ask("ben")
  allYes(r, id)
  r.begin("ben", id)
  checkpoint(r, "ben")
  checkpoint(r, "ana") // whose Mac keeps the order, asking or not
  assert.deepEqual(got(partOf(r.entries, [id]), [id]).confirmed, [])
  checkpoint(r, "chi")
  assert.deepEqual(got(partOf(r.entries, [id]), [id]).confirmed, ["chi"])
  // of two steps asked about, neither's asker counts
  const second = r.ask("chi")
  allYes(r, second)
  r.begin("chi", second)
  checkpoint(r, "chi")
  checkpoint(r, "ben")
  assert.deepEqual(got(partOf(r.entries, [id, second]), [id, second]).confirmed, [])
})

test("an entry of a step that isn't asked about has to be hidden", () => {
  const r = room()
  const other = r.ask("ben")
  allYes(r, other)
  const id = r.ask("ana")
  const part = partOf(r.entries, [id])
  assert.equal(checkStep(r.entries, [id]), "rule")
  // also one entry of it, among the hidden ones
  const last = r.entries.findLastIndex(e => e.event.body.kind === "step.answered" && e.event.body.step === other)
  assert.equal(checkStep(part.map((e, i) => i === last ? r.entries[i]! : e), [id]), "rule")
  assert.ok(typeof checkStep(part, [id]) === "object")
})

test("one person asks two hundred times in a room, whatever keys they bring", () => {
  const r = new Room()
  r.put("person", "ana", open(withDevices(ALL, "ben", [deviceOf("ben"), macOf("ben"), macOf("ben", 74), phoneOf("ben")].map((d, i) => ({ ...d, id: `d${i}` })))))
  r.join("chi")
  const by = () => ({ by: { as: "person", id: "ben", device: "d0" } as Signer, secret: who("ben").d.secret })
  r.put("person", "ben", { kind: "member.joined", terms: r.state.heads[1]! }, by())
  let pact = { secret: who("ben").p.secret }
  let n = 0
  for (const [device, next] of [["d1", 80], ["d2", 81], [undefined, 0]] as const) {
    for (let i = 0; i < 100 && n < 200; i++, n++) {
      r.put("pact", "ben", r.asking(step(`q${n}`, { until: r.now + MIN })), pact)
      r.put("pact", "ben", { kind: "step.ended", step: `q${n}`, why: "withdrawn" }, pact)
    }
    if (!device) break
    r.put("person", "ben", { kind: "device.removed", device, pact: keys(next).key }, by())
    pact = { secret: keys(next).secret }
  }
  assert.equal(n, 200)
  r.refused("pact", "ben", r.asking(step("more")), /as often/, pact)
})
