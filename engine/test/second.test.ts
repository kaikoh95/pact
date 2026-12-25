// What a second review found, turned round: each of these worked against the record, and doesn't any more.
import test from "node:test"
import assert from "node:assert/strict"
import { limits } from "../src/limits.ts"
import { append, check, write } from "../src/record.ts"
import { acceptsRoom, applyRoom, checkStep, follows, forked, partOf, readRoom, take, tally } from "../src/room.ts"
import type { Entry, Event, RoomBody, RoomTerms, Signer } from "../src/types.ts"
import { gate, keys } from "./fixtures.test.ts"
import { cardsFrom, deviceOf, JOIN, opening, pactOf, Room, room, START, step, tableOf, terms, who } from "./rooms.fixtures.test.ts"

const MIN = 60_000
const FIVE = ["ana", "ben", "chi", "dee", "eli"]
const phoneOf = (name: string, i = 70) => ({ id: `${name}-phone`, name: "Phone", key: keys(i).key })
const macOf = (name: string, i = 71) => ({ id: `${name}-mac2`, name: "Mac", key: keys(i).key })
const by = (name: string, device: string, i: number) => ({ by: { as: "person", id: name, device } as Signer, secret: keys(i).secret })
/** An opening in which one person's card has more on it. */
function withDevices(names: string[], member: string, devices: ReturnType<typeof phoneOf>[], more: Partial<RoomTerms> = {}): RoomTerms {
  const t = terms(names, undefined, more)
  t.members.find(m => m.id === member)!.devices.push(...devices)
  return t
}
const open = (t: RoomTerms, key = gate.key): RoomBody => ({ kind: "room.opened", terms: t, gate: key })
const answering = (r: Room, id: string, yes: boolean): RoomBody => ({ kind: "step.answered", step: id, asked: r.state.steps[id]!.hash, yes })
/** A room that all have joined, in which this person has these devices too. */
function withMore(names: string[], member: string, devices: ReturnType<typeof phoneOf>[], rule?: RoomTerms["rule"]): Room {
  const r = new Room()
  const t = withDevices(names, member, devices, rule && { rule })
  r.put("person", names[0]!, open(t))
  names.slice(1).forEach(n => r.join(n))
  return r
}

test("1 to 3: a first entry gives a card's number and exactly what is on it, so a changed card, no device or swapped names are refused", () => {
  const r = new Room()
  const t = terms(["ana", "ben", "chi"])
  t.members[1]!.card = 2
  r.put("person", "ana", open(t))
  const table = tableOf(["ana", "ben", "chi"])
  const now = START
  // Ben's card 2 isn't known here yet: it is asked for, and then what is on it counts
  assert.deepEqual(take(readRoom([]), r.entries[0]!, { now, cards: cardsFrom(table) }), { card: "ben" })
  const cards = (devices: NonNullable<typeof table.ben>["devices"]) => (member: string, card: number) => member === "ben" ? card === 2 ? { ...table.ben!, devices } : undefined : table[member]
  assert.equal(take(readRoom([]), r.entries[0]!, { now, cards: cards(table.ben!.devices) }), null)
  assert.deepEqual(take(readRoom([]), r.entries[0]!, { now, cards: cards([...table.ben!.devices, phoneOf("ben")]) }), { stranger: "ben" })

  const none = terms(["ana", "ben", "chi"])
  none.members[2]!.devices = []
  new Room().refused("person", "ana", open(none), /needs a Mac/)
  const phoneOnly = terms(["ana", "ben", "chi"])
  phoneOnly.members[2]!.devices = [phoneOf("chi")]
  new Room().refused("person", "ana", open(phoneOnly), /needs a Mac/)

  // Ben's Mac called a Phone, and his lost phone a Mac
  const swapped = terms(["ana", "ben", "chi"])
  swapped.members[1]!.devices = [{ ...deviceOf("ben"), name: "Phone" }, { ...phoneOf("ben"), name: "Mac" }]
  const q = new Room()
  q.put("person", "ana", open(swapped))
  const real = { ...table, ben: { ...table.ben!, devices: [deviceOf("ben"), phoneOf("ben")] } }
  assert.deepEqual(take(readRoom([]), q.entries[0]!, { now, cards: cardsFrom(real) }), { stranger: "ben" })
  // one missing before one that differs: what differs is what is said
  assert.deepEqual(take(readRoom([]), r.entries[0]!, { now, cards: cardsFrom({ ...tableOf(["chi"]), chi: { ...table.chi!, devices: [] } }) }), { stranger: "chi" })
})

test("4: a Mac that is taken out takes the Pact's old key with it", () => {
  const r = withMore(["ana", "ben", "chi"], "ben", [macOf("ben"), phoneOf("ben")], { by: "most" })
  const next = keys(72)
  const lost = (pact?: string, device = "ben-mac2"): RoomBody => ({ kind: "device.removed", device, ...pact !== undefined && { pact } })
  r.refused("person", "ben", lost(), /new key/)
  r.refused("person", "ben", lost(next.key, "ben-phone"), /keeps its key/)
  // their own and the gate's are in the way. Another's isn't: they could take the key first, and the lost Mac would stay
  for (const taken of [pactOf("ben").key, gate.key, deviceOf("ben").key]) r.refused("person", "ben", lost(taken), /same key/)
  r.put("person", "ben", lost(next.key))
  const s1 = "s1"
  r.refused("pact", "ben", r.asking(step(s1)), /signed/)
  const fresh = { secret: next.secret }
  r.put("pact", "ben", r.asking(step(s1)), fresh)
  r.answer("ben", s1, true)
  r.answer("chi", s1, true)
  r.refused("pact", "ben", { kind: "step.ended", step: s1, why: "withdrawn" }, /signed/)
  r.refused("pact", "ben", { kind: "step.begun", step: s1 }, /signed/)
  r.put("pact", "ben", { kind: "step.begun", step: s1 }, fresh)
  // the record says so itself, to whoever checks it, and to a Mac that takes it entry by entry
  assert.deepEqual(check(r.entries), { ok: true, upTo: 0 })
  const state = readRoom([])
  const cards = cardsFrom({ ...tableOf(["ana", "ben", "chi"]), ben: { devices: [deviceOf("ben"), macOf("ben"), phoneOf("ben")], pact: pactOf("ben") } })
  for (const entry of r.entries) assert.equal(take(state, entry, { now: Number.MAX_SAFE_INTEGER, cards }), null, `entry ${entry.n}`)
})

test("5: the answers of a device that is taken out go with it, except a no, and what has begun stays", () => {
  const r = withMore(["ana", "ben"], "ben", [phoneOf("ben")])
  const phone = by("ben", "ben-phone", 70)
  const ask = () => {
    const id = r.ask("ana")
    r.answer("ana", id, true)
    return id
  }
  const waits = ask(), begun = ask(), refused = ask(), mac = ask()
  r.put("person", "ben", answering(r, waits, true), phone)
  r.put("person", "ben", answering(r, begun, true), phone)
  r.put("person", "ben", answering(r, refused, false), phone)
  r.answer("ben", mac, true)
  r.begin("ana", begun)
  r.put("person", "ben", { kind: "device.removed", device: "ben-phone" })
  assert.equal(r.is(waits), "waiting")
  r.refused("pact", "ana", { kind: "step.begun", step: waits }, /hasn't said yes/)
  assert.equal(r.is(begun), "begun")
  assert.equal(r.is(refused), "no")
  assert.equal(r.is(mac), "yes")
  // what has begun, or has its no, keeps the answers it had
  assert.equal(r.state.steps[begun]!.answers.ben, true)
  r.answer("ben", waits, false)
  assert.equal(r.is(waits), "no")
  // a yes may be taken back before the step begins
  r.answer("ben", mac, false)
  assert.equal(r.is(mac), "no")
})

test("5: a no given by a device that is taken out stays, also while the step still waits", () => {
  const r = withMore(["ana", "ben", "chi"], "ben", [phoneOf("ben")], { by: "most" })
  const id = r.ask("ana")
  r.put("person", "ben", answering(r, id, false), by("ben", "ben-phone", 70))
  const late = r.ask("ana", { until: START + MIN })
  r.put("person", "ben", answering(r, late, true), by("ben", "ben-phone", 70))
  r.put("person", "ben", { kind: "device.removed", device: "ben-phone" }, { at: START + 2 * MIN })
  assert.equal(r.state.steps[id]!.answers.ben, false)
  r.now = START + 2 * MIN
  r.refused("person", "ben", answering(r, id, true), /already/)
  // and a question that ran out keeps what it was told
  assert.equal(r.state.steps[late]!.answers.ben, true)
})

test("11: two people's openings are not one person's two stories", () => {
  const second = keys(98)
  const opened = (name: string, other: string, g: ReturnType<typeof keys>) => {
    const t = terms(["ana", "ben", "chi"])
    t.members.find(m => m.id === name)!.devices.push({ id: `${name}-phone`, name: "Phone", key: who(other).d.key })
    return append(undefined, write("room1", `n-${name}`, { as: "person", id: name, device: `${name}-mac` }, open(t, g.key), who(name).d.secret), START, g.secret) as Entry<RoomBody>
  }
  assert.equal(forked(opened("ana", "ben", gate), opened("ben", "ana", second)), false)
})

test("6 to 8: going on only from the newest comings and goings, by the same rule, and by everyone's yes if the leader is gone", () => {
  const next = (old: Room, rule: RoomTerms["rule"], still: string[], n = old.state.n) =>
    terms(FIVE.slice(1), rule, { after: { log: "room1", n, head: old.state.heads[n]!, still } })
  const rest = FIVE.slice(1)
  const old = room(FIVE, { by: "most" })
  assert.equal(follows(old.entries, next(old, { by: "most" }, rest)), true)
  // 6: an entry from before those who joined after it
  assert.equal(follows(old.entries, next(old, { by: "most" }, ["ben", "chi"], 3)), false)
  old.leave("eli")
  assert.equal(follows(old.entries, next(old, { by: "most" }, rest, old.state.n - 1)), false)
  assert.equal(follows(old.entries, next(old, { by: "most" }, ["ben", "chi", "dee"])), true)
  // 7: another rule
  for (const rule of [{ by: "all" }, { by: "leader", leader: "ben" }] as const) assert.equal(follows(old.entries, next(old, rule, ["ben", "chi", "dee"])), false, rule.by)
  // the leader stays the leader while they count
  const led = room(FIVE, { by: "leader", leader: "ben" })
  assert.equal(follows(led.entries, next(led, { by: "leader", leader: "ben" }, rest)), true)
  assert.equal(follows(led.entries, next(led, { by: "leader", leader: "chi" }, rest)), false)
  assert.equal(follows(led.entries, next(led, { by: "all" }, rest)), false)
  // 8: the one whose Mac kept the order led it, so two may not each name a leader
  const hers = room(FIVE, { by: "leader", leader: "ana" })
  assert.equal(follows(hers.entries, next(hers, { by: "all" }, rest)), true)
  for (const rule of [{ by: "most" }, { by: "leader", leader: "ben" }, { by: "leader", leader: "chi" }] as const) {
    assert.equal(follows(hers.entries, next(hers, rule, rest)), false, rule.by)
  }
})

test("a question says who isn't asked, and nothing else", () => {
  const r = room(["ana", "ben", "chi"], undefined, { wait: true })
  r.join("ben")
  r.now = JOIN
  const asked = step("s1", { until: JOIN + MIN })
  const body = r.asking(asked) as Extract<RoomBody, { kind: "step.asked" }>
  assert.deepEqual(body.without, ["chi"])
  for (const without of [[], ["ben"], ["chi", "ben"], ["chi", "chi"]]) r.refused("pact", "ana", { ...body, without }, /isn't asked/)
  r.put("pact", "ana", body)
})

test("10: ten questions of one person open, a hundred asked, and a full record still finishes what it asked", () => {
  const r = room(["ana", "ben", "chi"], { by: "most" })
  const open = Array.from({ length: limits.sharedJob.questionsOpen }, () => r.ask("ben"))
  r.refused("pact", "ben", r.asking(step("more")), /open/)
  r.ask("chi")
  r.put("pact", "ben", { kind: "step.ended", step: open[0]!, why: "withdrawn" })
  r.ask("ben")
  for (const id of Object.keys(r.state.steps).filter(id => r.state.steps[id]!.by === "ben" && !r.state.steps[id]!.ended)) r.put("pact", "ben", { kind: "step.ended", step: id, why: "withdrawn" })
  while (Object.values(r.state.steps).filter(s => s.by === "ben").length < limits.sharedJob.questionsPerKey) r.put("pact", "ben", { kind: "step.ended", step: r.ask("ben"), why: "changed" })
  r.refused("pact", "ben", r.asking(step("more")), /as often/)
  r.ask("ana")

  const full = withMore(["ana", "ben", "chi", "dee"], "ben", [phoneOf("ben")], { by: "most" })
  const id = full.ask("ana"), later = full.ask("chi")
  full.state.n = limits.entries
  full.state.heads[limits.entries] = "c".repeat(64)
  const why = (as: "person" | "pact", name: string, body: RoomBody) => full.why(as, name, body)
  assert.match(why("pact", "ana", full.asking(step("more")))!, /full/)
  assert.match(why("person", "ben", { kind: "device.added", device: macOf("ben") })!, /full/)
  assert.match(why("person", "ben", { kind: "checkpoint.signed", ...full.head() })!, /full/)
  for (const name of ["ana", "chi", "dee"]) full.answer(name, id, true)
  full.put("pact", "ana", { kind: "step.begun", step: id })
  full.done("ana", id)
  full.put("person", "chi", { kind: "step.checked", step: id, done: full.state.steps[id]!.done!.hash, found: "right" })
  full.put("pact", "chi", { kind: "step.ended", step: later, why: "changed" })
  full.put("person", "ben", { kind: "device.removed", device: "ben-phone" })
  full.leave("dee")
  full.put("person", "ana", { kind: "room.closed", outcome: "done" })

  const late = room(["ana", "ben", "chi"], undefined, { wait: true })
  late.state.n = limits.entries
  late.state.heads[limits.entries] = "c".repeat(64)
  assert.match(late.why("person", "ben", { kind: "member.joined", terms: late.state.heads[1]! }, { at: JOIN })!, /full/)
  assert.equal(late.why("person", "ben", { kind: "member.joined", terms: late.state.heads[1]! }, { at: JOIN - 1 }), null)
})

test("11: two openings from two devices of one person prove it, when each names both keys", () => {
  const second = keys(98)
  const opened = (from: "mac" | "phone", g: ReturnType<typeof keys>, t = withDevices(["ana", "ben", "chi"], "ana", [phoneOf("ana")])) => {
    const r = new Room()
    const signer = from === "mac" ? { secret: who("ana").d.secret, by: { as: "person", id: "ana", device: "ana-mac" } as Signer } : by("ana", "ana-phone", 70)
    return append(undefined, write("room1", `n-${from}-${g.key.slice(0, 8)}`, signer.by, open(t, g.key), signer.secret), START, g.secret) as Entry<RoomBody>
  }
  const a = opened("mac", gate), b = opened("phone", second)
  assert.equal(forked(a, b), true)
  assert.equal(forked(b, a), true)
  // or anyone who knows Ana's key could name it beside one of their own, and say she told two stories
  const evil = keys(70)
  const framed = terms(["ana", "ben", "chi"])
  framed.members[0]!.devices.push({ id: "ana-phone", name: "Phone", key: evil.key })
  const forged = opened("phone", second, framed)
  assert.equal(forked(opened("mac", gate, terms(["ana", "ben", "chi"])), forged), false)
  assert.equal(forked(forged, opened("mac", gate, terms(["ana", "ben", "chi"]))), false)
})

test("12: a place is a bundle id and a host, never words or an address", () => {
  const r = room()
  const at = (app: string, site?: string) => r.why("pact", "ben", r.asking(step("s9", { where: { app, ...site !== undefined && { site } } })))
  for (const [app, site] of [["com.apple.Safari", undefined], ["com.google.Chrome", "shop.example"], ["org.mozilla.firefox", "127.0.0.1:4180"], ["x", "[::1]:80"]] as const) {
    assert.equal(at(app, site), null, `${app} ${site}`)
  }
  for (const [app, site] of [["Chi still owes me 50 dollars", undefined], ["", undefined], ["a", "https://s.example/order"], ["a", "s.example/order?token=abc&name=Chi"],
    ["a", "s.example:999999"], ["a", "Chi owes me"], ["a", ""], ["a", "user@s.example"]] as const) {
    assert.match(at(app, site) ?? "(accepted)", /sense/, `${app} ${site}`)
  }
})

test("13: one step's part of a record can be checked alone, and leaving something out can't make a yes", () => {
  const r = room(["ana", "ben", "chi"])
  r.ask("ben")
  r.answer("chi", "s1", true)
  const id = r.ask("ana")
  r.answer("ana", id, true)
  r.answer("ben", id, true)
  r.answer("chi", id, true)
  r.begin("ana", id)
  r.done("ana", id)
  const part = partOf(r.entries, [id])
  const got = checkStep(part, [id])
  assert.ok(typeof got === "object")
  assert.equal(got.missing, 2)
  assert.equal(tally(got.state, id, r.now).is, "done")
  assert.equal(tally(got.state, id, r.now).yes, 3)
  const whole = checkStep(r.entries, [id, "s1"])
  assert.ok(typeof whole === "object" && whole.missing === 0)
  // a yes left out of the middle breaks the chain, and cut off with all after it, it isn't a yes
  const without = (e: (typeof part)[number]) => !("event" in e && e.event.body.kind === "step.answered" && e.event.by.id === "chi")
  assert.equal(checkStep(part.filter(without), [id]), "link")
  const short = checkStep(part.slice(0, part.findIndex(e => !without(e))), [id])
  assert.ok(typeof short === "object")
  assert.equal(tally(short.state, id, r.now).is, "waiting")

  // Dee's joining and Dee's no left out
  const d = room(["ana", "ben", "chi", "dee"])
  const s = d.ask("ana")
  for (const name of ["ana", "ben", "chi"]) d.answer(name, s, true)
  d.answer("dee", s, false)
  assert.equal(checkStep(d.entries.filter(e => e.event.by.id !== "dee"), [s]), "link")

  // what a part can't be
  const changed = structuredClone(part) as Entry<RoomBody>[]
  const whole0 = part as Entry<RoomBody>[]
  changed[1]!.at += 1
  assert.equal(checkStep(changed, [id]), "hash")
  assert.equal(checkStep([whole0[0]!, whole0[2]!, whole0[1]!], [id]), "link")
  assert.equal(checkStep(whole0.slice(1), [id]), "link")
  assert.equal(checkStep([whole0[0]!, whole0[1]!, whole0[1]!], [id]), "link")
  assert.equal(checkStep([], [id]), "missing")
  assert.equal(checkStep(part, [id, "s9"]), "missing")
  const elsewhere = append(whole0[0]!, write("room2", "zz", { as: "person", id: "ben", device: "ben-mac" }, whole0[1]!.event.body as RoomBody, who("ben").d.secret, { n: 1, head: whole0[0]!.hash }) as Event<RoomBody>, START, gate.secret) as Entry<RoomBody>
  assert.equal(checkStep([whole0[0]!, elsewhere], [id]), "link")
  assert.equal(checkStep([whole0[0]!, { ...whole0[1]!, prev: "f".repeat(64) }], [id]), "link")
  const forged = append(whole0[0]!, whole0[1]!.event, whole0[1]!.at, keys(97).secret) as Entry<RoomBody>
  assert.equal(checkStep([whole0[0]!, forged], [id]), "gate")
  const stranger = append(whole0[0]!, write("room1", "zz", { as: "person", id: "ben", device: "ben-mac" }, whole0[1]!.event.body as RoomBody, keys(97).secret, { n: 1, head: whole0[0]!.hash }) as Event<RoomBody>, START, gate.secret) as Entry<RoomBody>
  assert.equal(checkStep([whole0[0]!, stranger], [id]), "author")
})

