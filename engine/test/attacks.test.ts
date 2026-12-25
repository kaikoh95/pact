// Ways an independent review got round the rooms' rules. Each of them is shut.
import { test } from "node:test"
import assert from "node:assert/strict"
import { sign as signature } from "../src/crypto.ts"
import { limits } from "../src/limits.ts"
import { append, check, write } from "../src/record.ts"
import { accepts, read } from "../src/state.ts"
import { acceptsRoom, follows, forked, late, readRoom, take, type Cards } from "../src/room.ts"
import type { Body, Entry, RoomBody, RoomTerms } from "../src/types.ts"
import { device, gate, job, keys, opened, person } from "./fixtures.test.ts"
import { cardsFrom, cardsOf, deviceOf, NAMES, pactOf, Room, room, rows, START, step, tableOf, taking, terms, type Try, who } from "./rooms.fixtures.test.ts"

/** What a Mac says to each entry in turn, taking them as they come. */
const follow = (entries: Entry<RoomBody>[]) => {
  const state = readRoom([])
  return entries.map(entry => take(state, entry, taking))
}
const whole = (r: Room, entry: Entry<RoomBody>) => [...r.entries, entry]
const checkpoint = (r: Room): RoomBody => ({ kind: "checkpoint.signed", n: 1, head: r.state.heads[1]! })
const forged = (r: Room, body: RoomBody, o: Omit<Try, "at"> & { at?: unknown; name?: string } = {}) =>
  append(r.entries.at(-1), r.event("person", o.name ?? "ben", body, o as Try), (o.at ?? r.now) as number, gate.secret)

// ---------- Shapes are exact ----------

test("A: a nonce such as __proto__ is taken by nobody, so no record can be ruined with it", () => {
  for (const nonce of ["__proto__", "constructor", ""]) {
    const r = room()
    assert.match(acceptsRoom(r.state, r.event("person", "ben", checkpoint(r), { nonce }), r.now) ?? "(accepted)", /sense/, nonce)
    const entry = forged(r, checkpoint(r), { nonce })
    assert.equal(follow(whole(r, entry)).at(-1), "rule")
    assert.equal(check(whole(r, entry)).ok, false)

    const log = job()
    const event = write("job1", nonce, person, { kind: "control.taken", why: "chose" }, keys(1).secret)
    assert.match(accepts(read(log.entries), event, 10) ?? "(accepted)", /sense/, nonce)
  }
})
test("B: a time that is no whole number is refused everywhere", () => {
  for (const at of ["later", 1.5 + START, -1, null]) {
    const r = room()
    assert.match(acceptsRoom(r.state, r.event("person", "ben", checkpoint(r)), at as number) ?? "(accepted)", /sense/, String(at))
    // a gate can sign a word, but not a fraction
    const entry = typeof at === "string" || at === -1 ? forged(r, checkpoint(r), { at }) : { ...forged(r, checkpoint(r)), at: at as number }
    assert.equal(follow(whole(r, entry)).at(-1), "hash", String(at))
    assert.equal(check(whole(r, entry)).ok, false, String(at))

    const log = job()
    assert.match(accepts(read(log.entries), log.event(person, { kind: "control.taken", why: "chose" }), at as number) ?? "(accepted)", /sense/, String(at))
  }
  const late = append(job().entries.at(-1), job().event(person, { kind: "control.taken", why: "chose" }), "later" as never, gate.secret)
  assert.deepEqual(check([...job().entries, late]), { ok: false, n: 4, problem: "hash" })
})
test("H2: a body, an event and a signer have exactly their own fields", () => {
  const r = room()
  const plain = checkpoint(r)
  const extra: [string, (r: Room) => Entry<RoomBody>][] = [
    ["body", r => forged(r, { ...plain, note: "Chi's card is 4111" } as never)],
    ["by", r => forged(r, plain, { by: { as: "person", id: "ben", device: "ben-mac", note: "x" } } as never)],
    ["gate's by", r => append(r.entries.at(-1), r.event("gate", "", { kind: "room.closed", outcome: "expired" }, { by: { as: "gate", id: "gate", device: "x" } as never }), START + 10_000_000, gate.secret)],
    ["seen", r => forged(r, plain, { seen: { ...r.head(), note: "x" } } as never)],
    ["event", r => {
      const { sig, ...unsigned } = r.event("person", "ben", plain)
      const more = { ...unsigned, note: "x" }
      return append(r.entries.at(-1), { ...more, sig: signature(more, who("ben").d.secret) } as never, r.now, gate.secret)
    }],
    ["device", r => forged(r, { kind: "device.added", device: { id: "p", name: "Phone", key: keys(100).key, owner: "Ben" } } as never)],
    ["step", r => append(r.entries.at(-1), r.event("pact", "ana", r.asking({ ...step("s9"), note: "x" } as never)), r.now, gate.secret)],
    ["where", r => append(r.entries.at(-1), r.event("pact", "ana", r.asking(step("s9", { where: { app: "a", url: "x" } as never }))), r.now, gate.secret)],
    ["money", r => append(r.entries.at(-1), r.event("pact", "ana", r.asking(step("s9", { money: { cents: 1, currency: "USD", card: "4111" } as never }))), r.now, gate.secret)],
  ]
  for (const [what, made] of extra) {
    const entry = made(r)
    assert.equal(follow(whole(r, entry)).at(-1), "rule", what)
    assert.equal(check(whole(r, entry)).ok, false, what)
  }
})
test("H3: an entry has exactly its own fields, though none of them is signed over", () => {
  const r = room()
  const noted = { ...r.entries.at(-1)!, note: "Ben said yes" }
  assert.equal(follow([...r.entries.slice(0, -1), noted]).at(-1), "hash")
  assert.deepEqual(check([...r.entries.slice(0, -1), noted]), { ok: false, n: 3, problem: "hash" })
  const upper = { ...r.entries.at(-1)!, sig: r.entries.at(-1)!.sig.toUpperCase() }
  assert.equal(follow([...r.entries.slice(0, -1), upper]).at(-1), "hash")
  assert.equal(check([...r.entries.slice(0, -1), upper]).ok, false)

  const log = job()
  const marked = { ...log.entries.at(-1)!, note: "x" }
  assert.deepEqual(check([...log.entries.slice(0, -1), marked]), { ok: false, n: 3, problem: "hash" })
})
test("H2: in a job's record too, a body, an event and a signer have exactly their own fields", () => {
  const log = job()
  const state = () => read(log.entries)
  const no = (by: unknown, body: unknown) => accepts(state(), write("job1", "n99", by as never, body as Body, keys(1).secret), 10) ?? "(accepted)"
  assert.equal(no(person, { kind: "control.taken", why: "chose" }), "(accepted)")
  assert.match(no(person, { kind: "control.taken", why: "chose", note: "x" }), /sense/)
  assert.match(no({ ...person, note: "x" }, { kind: "control.taken", why: "chose" }), /sense/)
  assert.match(no(person, { kind: "device.added", device: { ...device, id: "d2", key: keys(100).key, owner: "x" } }), /sense/)
  assert.match(accepts(state(), { ...log.event(person, { kind: "control.taken", why: "chose" }), note: "x" } as never, 10) ?? "(accepted)", /sense/)
  // who signed is part of the shape, also where the signature has been checked already
  assert.match(accepts(state(), write("job1", "n98", { as: "guest", id: "ben", pact: false } as never, { kind: "control.taken", why: "chose" }, keys(1).secret), 10, true) ?? "(accepted)", /sense/)
  assert.match(accepts(read([]), write("job2", "n1", person, { ...opened(), note: "x" } as never, keys(1).secret), 10) ?? "(accepted)", /sense/)
})

test("H2: every string in a room's record has its kind and its limit", () => {
  const r = room()
  const long = "a".repeat(65)
  const asked = (more: Record<string, unknown>) => r.asking({ ...step("s9"), ...more } as never)
  const added = (more: Record<string, unknown>) => ({ kind: "device.added", device: { id: "p", name: "Phone", key: keys(100).key, ...more } }) as never
  const why = (as: "person" | "pact", body: RoomBody, o: object = {}) => acceptsRoom(r.state, r.event(as, as === "pact" ? "ana" : "ben", body, o), r.now)
  const refused = (what: string, got: string | null) => assert.match(got ?? "(accepted)", /sense/, what)
  assert.equal(why("pact", asked({})), null)
  assert.equal(why("pact", asked({ where: { app: "a".repeat(255), site: "s".repeat(255) } })), null)
  assert.equal(why("person", added({})), null)
  assert.equal(why("person", added({ name: "Mac" })), null)
  refused("a device's name", why("person", added({ name: "Ben's iPhone" })))
  refused("a key", why("person", added({ key: "k".repeat(64) })))
  refused("a short key", why("person", added({ key: "a".repeat(62) })))
  refused("a device id", why("person", added({ id: long })))
  refused("a nonce", why("person", checkpoint(r), { nonce: long }))
  refused("a log", why("person", checkpoint(r), { log: long }))
  refused("a step id", why("pact", asked({ id: long })))
  refused("an app", why("pact", asked({ where: { app: "a".repeat(256) } })))
  refused("a site", why("pact", asked({ where: { app: "a", site: "a".repeat(256) } })))
  refused("a currency", why("pact", asked({ money: { cents: 1, currency: "usd" } })))
  refused("another currency", why("pact", asked({ money: { cents: 1, currency: "USDX" } })))
  refused("a print", why("pact", asked({ what: "Chi's card" })))
  refused("own", why("pact", asked({ own: "x" })))
  refused("a head", why("person", { kind: "checkpoint.signed", n: 1, head: "x" }))
  refused("seen", why("person", checkpoint(r), { seen: { n: 1, head: "x" } }))
  refused("asked", why("person", { kind: "step.answered", step: "s1", asked: "x", yes: true }))
  refused("evidence", why("pact", { kind: "step.done", step: "s1", result: "done", evidence: "Ben's address" }))
  refused("done", why("person", { kind: "step.checked", step: "s1", done: "x", found: "right" }))
  refused("a signature", acceptsRoom(r.state, { ...r.event("person", "ben", checkpoint(r)), sig: "a".repeat(130) }, r.now))
})

/** Every string in a value, with the way to it. */
const strings = (value: unknown, path: string[] = []): string[][] =>
  typeof value === "string" ? [path] : typeof value === "object" && value !== null ? Object.entries(value).flatMap(([key, part]) => strings(part, [...path, key])) : []

test("H2: no words anybody wrote are in a room's record, in any kind of entry", () => {
  const sentence = "Chi lives at 12 Elm Street"
  // the only words there are: an app and a site. A device is a Mac or a Phone, and a currency three capitals
  const words = new Set(["body.step.where.app", "body.step.where.site"])
  const kinds = new Set<string>()
  for (const [kind, row] of Object.entries(rows)) {
    const { r, as, name, body } = row()
    const event = r.event(as, name, body)
    assert.equal(acceptsRoom(r.state, event, r.now), null, kind)
    for (const path of strings(event)) {
      const changed = structuredClone(event) as any
      path.slice(0, -1).reduce((part, key) => part[key], changed)[path.at(-1)!] = sentence
      if (words.has(path.join("."))) continue
      assert.notEqual(acceptsRoom(r.state, changed, r.now, true), null, `${kind} ${path.join(".")}`)
    }
    kinds.add(kind)
  }
  assert.equal(kinds.size, Object.keys(rows).length)
})

// ---------- Whose keys these are ----------

const four = ["ana", "ben", "chi", "dee"]

test("C: the terms name every Pact, so nobody can take another's id or key before they join", () => {
  const r = room(four, { by: "leader", leader: "dee" }, { wait: true })
  r.join("ben")
  // Dee's Pact key as a device of Ben's: it harms nobody
  r.put("person", "ben", { kind: "device.added", device: { id: "x", name: "Phone", key: pactOf("dee").key } })
  r.refused("person", "ben", { kind: "member.joined", terms: r.state.heads[1]!, pact: pactOf("dee") } as never, /sense/)
  r.join("dee")
  r.join("chi")
  assert.equal(r.why("pact", "ana", r.asking(step("s9"))), null)
  assert.deepEqual(r.state.members.dee!.pact, pactOf("dee"))
})
test("C: in the first entry every key and Pact id is another's than every other", () => {
  const open = (change: (t: RoomTerms) => void) => {
    const t = terms(["ana", "ben"])
    change(t)
    return new Room().why("person", "ana", { kind: "room.opened", terms: t, gate: gate.key }) ?? "(accepted)"
  }
  assert.equal(open(() => {}), "(accepted)")
  assert.match(open(t => { t.members[1]!.pact.id = t.members[0]!.pact.id }), /Pact/)
  assert.match(open(t => { t.members[1]!.pact.key = t.members[0]!.pact.key }), /key/)
  assert.match(open(t => { t.members[1]!.pact.key = deviceOf("ana").key }), /key/)
  assert.match(open(t => { t.members[1]!.pact.key = gate.key }), /key/)
  assert.match(open(t => { t.members[1]!.devices = [deviceOf("ana")] }), /key/)
})
test("D: a first entry that names what isn't on a person's card here is from a stranger", () => {
  const mine = keys(88)
  const r = new Room()
  const t = terms(["ana", "ben", "chi"])
  t.members[1]!.devices = [{ id: "ben-mac", name: "Mac", key: mine.key }]
  r.put("person", "ana", { kind: "room.opened", terms: t, gate: gate.key })
  const first = r.entries[0]!
  const taken = (cards: Cards) => take(readRoom([]), first, { now: START, cards })
  assert.deepEqual(taken(cardsOf(["ana", "ben", "chi"])), { stranger: "ben" })

  const fine = room()
  const is = (table: ReturnType<typeof tableOf>) => take(readRoom([]), fine.entries[0]!, { now: START, cards: cardsFrom(table) })
  const all = tableOf(["ana", "ben", "chi"])
  const ben = all.ben!
  assert.equal(is(all), null)
  // a card says exactly who someone is: nothing more, nothing less, nothing else
  for (const [what, card] of [
    ["one more on the card", { ...ben, devices: [...ben.devices, { id: "p", name: "Phone", key: keys(100).key }] }],
    ["none", { ...ben, devices: [] }],
    ["another id", { ...ben, devices: [{ ...deviceOf("ben"), id: "other" }] }],
    ["another name", { ...ben, devices: [{ ...deviceOf("ben"), name: "Phone" }] }],
    ["another Pact key", { ...ben, pact: { ...pactOf("ben"), key: mine.key } }],
    ["another Pact", { ...ben, pact: { ...pactOf("ben"), id: "other" } }],
  ] as const) assert.deepEqual(is({ ...all, ben: card as never }), { stranger: "ben" }, what)
  // a card that isn't here is asked for, and one that differs says more than one that is missing
  assert.deepEqual(is(tableOf(["ana", "ben"])), { card: "chi" })
  assert.deepEqual(is({ ...tableOf(["ana", "ben"]), ben: { ...ben, devices: [] } }), { stranger: "ben" })
})

// ---------- Time ----------

const MIN = 60_000
const WAITS = limits.sharedJob.joinMinutes, WAIT_WORDS = new RegExp(`${WAITS} minutes`) // from limits.json

test("B2: an entry that comes late is taken, and late() says by how much", () => {
  const r = room()
  const id = r.ask("ana")
  r.answer("ana", id, true)
  const entry = r.entries.at(-1)!
  const state = readRoom(r.entries.slice(0, -1))
  assert.equal(take(state, entry, { ...taking, now: entry.at + 25 * 60 * MIN }), null)
  assert.equal(late(entry, entry.at + 25 * 60 * MIN), 25 * 60 * MIN)
  assert.equal(late(entry, entry.at + 2 * MIN + 1), 2 * MIN + 1)
  assert.equal(late(entry, entry.at + 2 * MIN), 0)
  assert.equal(late(entry, entry.at - MIN), 0)
})
test("B3: an entry ahead of the clock is refused, so the gate can't close a room early", () => {
  const r = room()
  const close = append(r.entries.at(-1), r.event("gate", "", { kind: "room.closed", outcome: "expired" }), START + 10_000_000, gate.secret)
  assert.equal(take(readRoom(r.entries), close, { ...taking, now: START + MIN }), "time")
})
test("B2, K: tally never stands before the newest entry, whatever the clock here says", () => {
  const r = room()
  const id = r.ask("ana", { until: START + 10 * MIN })
  for (const n of ["ana", "ben", "chi"]) r.answer(n, id, true)
  assert.equal(r.is(id, START + 9 * MIN), "yes")
  r.put("person", "chi", { kind: "member.left", member: "chi", why: "left" }, { at: START + 10 * MIN })
  assert.equal(r.is(id, START + 9 * MIN), "late")
})

// ---------- Nobody is the whole group ----------

const opens = (names: string[], more: Partial<RoomTerms> = {}, at = START) => {
  const r = new Room()
  return acceptsRoom(r.state, r.event("person", names[0]!, { kind: "room.opened", terms: terms(names, undefined, more), gate: gate.key }), at) ?? "(accepted)"
}
const two = ["ana", "ben"]

test("E: a room is opened when it says, waits ten minutes for the others, and ends after that", () => {
  assert.equal(opens(two), "(accepted)")
  assert.equal(opens(two, {}, START + 2 * MIN), "(accepted)")
  assert.equal(opens(two, { opened: START + 2 * MIN, join: START + (2 + WAITS) * MIN }), "(accepted)")
  assert.match(opens(two, {}, START + 2 * MIN + 1), /when it says/)
  assert.match(opens(two, { opened: START + 2 * MIN + 1, join: START + (3 + WAITS) * MIN }), /when it says/)
  assert.match(opens(two, { join: 0 }), WAIT_WORDS)
  assert.match(opens(two, { join: START + WAITS * MIN - 1 }), WAIT_WORDS)
  assert.match(opens(two, { until: START + WAITS * MIN }), /after that/)
  assert.equal(opens(two, { until: START + WAITS * MIN + 1 }), "(accepted)")
})
test("E: a room is for two people up to as many as a circle holds, which is thirty", () => {
  assert.match(opens(["ana"]), /two/)
  assert.equal(opens(NAMES.slice(0, 12)), "(accepted)")
  const t = terms(NAMES.slice(0, 12))
  for (let i = 0; i < 19; i++) t.members.push({ id: `mo${i}`, card: 1, devices: [], pact: { id: `mo${i}-pact`, key: keys(110 + i).key } }) // 31
  const r = new Room()
  assert.match(acceptsRoom(r.state, r.event("person", "ana", { kind: "room.opened", terms: t, gate: gate.key }), START) ?? "(accepted)", /sense/)
})
test("E2: after another room at least two count, and the opener is one of them", () => {
  const after = (still: string[]) => ({ log: "room0", n: 3, head: "c".repeat(64), still })
  assert.equal(opens(two, { after: after(["ana", "ben"]) }), "(accepted)")
  assert.match(opens(["ana", "ben", "chi"], { after: after(["ana"]) }), /two/)
  assert.match(opens(["ana", "ben", "chi"], { after: after(["ben", "chi"]) }), /opener/i)
})
test("L: nothing is asked of fewer than two", () => {
  const r = room()
  r.leave("ana", "chi")
  assert.equal(r.why("pact", "ana", r.asking(step("s9"))), null)
  r.leave("ana", "ben")
  r.refused("pact", "ana", r.asking(step("s9")), /two/)

  // and after another room, of those who count, however many more are in it
  const next = room(["ana", "ben", "chi"], undefined, { after: { log: "room0", n: 3, head: "c".repeat(64), still: ["ana", "ben"] } })
  assert.equal(next.why("pact", "chi", next.asking(step("s9"))), null)
  next.leave("ana", "ben")
  next.refused("pact", "chi", next.asking(step("s9")), /two/)
  // two count, and only the one asking is in it
  const alone = room(["ana", "ben"], undefined, { wait: true, after: { log: "room0", n: 3, head: "c".repeat(64), still: ["ana", "ben"] } })
  alone.refused("pact", "ana", alone.asking(step("s9")), /two/, { at: START + 10 * MIN })
})

test("follows: who counts in the next room is whoever was in the old one then, without the one who kept the order", () => {
  const old = room(["ana", "ben", "chi", "dee"], undefined, { wait: true })
  old.join("ben")
  old.join("chi")
  const before = old.head()
  old.leave("chi")
  old.join("dee")
  const head = old.head()
  const next = (still: string[], at = head, log = "room1") => terms(["ana", "ben", "chi", "dee"], undefined, { after: { log, ...at, still } })
  assert.equal(follows(old.entries, next(["ben", "dee"])), true)
  // an earlier point, after which someone left and someone joined, is no longer where to go on from
  assert.equal(follows(old.entries, next(["ben", "chi"], before)), false)
  for (const still of [["ana", "ben", "dee"], ["ben"], ["ben", "chi", "dee"], ["ben", "chi"], ["ben", "eli"], ["ben", "ben", "dee"]]) {
    assert.equal(follows(old.entries, next(still)), false, still.join(" "))
  }
  assert.equal(follows(old.entries, next(["ben", "dee"], { n: head.n, head: "0".repeat(64) })), false)
  assert.equal(follows(old.entries, next(["ben", "dee"], { n: head.n + 1, head: head.head })), false)
  assert.equal(follows(old.entries, next(["ben", "dee"], head, "room9")), false)
  assert.equal(follows(old.entries, terms(["ana", "ben", "dee"])), false)
  assert.equal(follows([], next(["ben", "dee"])), false)
})
test("follows: a room of two ends, and after a room that itself followed, who counted there counts", () => {
  const pair = room(["ana", "ben"])
  assert.equal(follows(pair.entries, terms(["ana", "ben"], undefined, { after: { log: "room1", ...pair.head(), still: ["ben"] } })), false)

  const second = room(["ben", "chi", "dee"], undefined, { wait: true, after: { log: "room0", n: 3, head: "c".repeat(64), still: ["ben", "chi", "dee"] } })
  // chi and dee haven't joined, and count all the same
  assert.equal(follows(second.entries, terms(["ben", "chi", "dee"], undefined, { after: { log: "room1", ...second.head(), still: ["chi", "dee"] } })), true)
})

// ---------- Two stories from the first entry ----------

/** The same opener opens "room1" behind a gate of their choosing. */
function behind(g = gate, o: Try = {}, names = ["ana", "ben", "chi"]) {
  const r = new Room()
  const event = r.event("person", "ana", { kind: "room.opened", terms: terms(names), gate: g.key }, o)
  return append(undefined, event, START, g.secret)
}

test("F: two openings of one room are two stories, though each names a gate of its own", () => {
  const second = keys(98)
  const a = behind(), b = behind(second, { nonce: "other" })
  assert.equal(forked(a, b, gate.key), true)
  assert.equal(forked(b, a, second.key), true)
  // the same opening under one gate at two times is one too
  assert.equal(forked(a, append(undefined, a.event, START + 1, gate.secret), gate.key), true)

  // two openings need no gate from outside
  assert.equal(forked(a, b), true)
  const later = room()
  const one = append(later.entries.at(-1), later.event("person", "ben", { kind: "member.left", member: "ben", why: "left" }), START, gate.secret)
  const other = append(later.entries.at(-1), later.event("person", "chi", { kind: "member.left", member: "chi", why: "left" }), START, gate.secret)
  assert.equal(forked(one, other), false)
  assert.equal(forked(one, other, gate.key), true)
  // a job's opening by the same key, under the same name, is not a second story about this room
  const jobs = write("room1", "n1", { as: "person", id: "ana", device: "ana-mac" }, { ...opened(), gate: second.key }, who("ana").d.secret)
  assert.equal(forked(a, append(undefined, jobs, START, second.secret) as never), false)

  assert.equal(forked(a, a, gate.key), false)
  assert.equal(forked(a, behind(second, { log: "room2" }), gate.key), false)
  // somebody else can't make one up: not by signing as the opener, nor with a gate that isn't the one named
  assert.equal(forked(a, behind(second, { secret: who("eli").d.secret, nonce: "other" }), gate.key), false)
  assert.equal(forked(a, append(undefined, b.event, START, keys(97).secret), gate.key), false)
  assert.equal(forked(a, { ...b, at: b.at + 1 }, gate.key), false)
  // nor can another person's opening of a room with the same name
  const bens = new Room()
  const theirs = append(undefined, bens.event("person", "ben", { kind: "room.opened", terms: terms(["ben", "ana"]), gate: second.key }), START, second.secret)
  assert.equal(forked(a, theirs, gate.key), false)
  // nor an entry signed with a key that the terms beside it call the opener's
  const t = terms(["ana", "ben", "chi"])
  t.members[0]!.devices = [{ id: "ana-mac", name: "Mac", key: keys(96).key }]
  const mine = new Room()
  const faked = append(undefined, mine.event("person", "ana", { kind: "room.opened", terms: t, gate: second.key }, { secret: keys(96).secret }), START, second.secret)
  assert.equal(forked(a, faked, gate.key), false)
  assert.equal(forked(faked, a, gate.key), false)
})

// ---------- No growing without end ----------

const another = (i: number): RoomBody => ({ kind: "device.added", device: { id: `d${i}`, name: "Phone", key: keys(120 + i).key } })

test("SIZE: a person has at most ten devices at once, also in the terms", () => {
  const r = room(), most = limits.devices, words = new RegExp(`at most ${most} devices`) // from limits.json
  for (let i = 0; i < most - 1; i++) r.put("person", "ben", another(i))
  r.refused("person", "ben", another(most - 1), words)
  r.put("person", "chi", another(most))
  const many = (count: number) => {
    const t = terms(["ana", "ben"])
    t.members[1]!.devices = Array.from({ length: count }, (_, i) => ({ id: `d${i}`, name: i ? "Phone" : "Mac", key: keys(120 + i).key }))
    const fresh = new Room()
    return acceptsRoom(fresh.state, fresh.event("person", "ana", { kind: "room.opened", terms: t, gate: gate.key }), START)
  }
  assert.equal(many(most), null)
  assert.match(many(most + 1) ?? "(accepted)", words)
})
test("H: a checkpoint is from someone in it, and only after something new", () => {
  const r = room(["ana", "ben", "chi", "dee"], undefined, { wait: true })
  r.join("ben")
  r.join("chi")
  const sign = () => checkpoint(r)
  r.refused("person", "dee", sign(), /in it/)
  r.put("person", "ben", sign())
  r.refused("person", "ben", sign(), /nothing new/i)
  r.put("person", "chi", sign())
  // another's checkpoint is nothing new either
  r.refused("person", "ben", sign(), /nothing new/i)
  r.put("person", "chi", { kind: "member.left", member: "chi", why: "left" })
  r.refused("person", "chi", sign(), /in it/)
  r.put("person", "ben", sign())
  r.put("person", "ana", { kind: "room.closed", outcome: "done" })
  r.put("person", "ben", sign())
  r.put("person", "ana", sign())
  for (const name of ["ana", "ben"]) r.refused("person", name, sign(), /nothing new/i)
})
test("SIZE: from 5,000 entries on, nothing new is asked, added or signed, and what was asked is finished", () => {
  const stops = new Set(["step.asked", "device.added", "checkpoint.signed", "list.made", "help.offered", "part.taken"])
  for (const [kind, row] of Object.entries(rows)) {
    if (kind === "room.opened") continue
    const { r, as, name, body } = row()
    const newest = r.state.heads[r.state.n]!
    r.state.n = limits.entries - 1
    r.state.heads[limits.entries - 1] = newest
    assert.equal(r.why(as, name, body), null, `${kind} one before it is full`)
    r.state.n = limits.entries
    r.state.heads[limits.entries] = newest
    if (!stops.has(kind)) assert.equal(r.why(as, name, body), null, kind)
    else r.refused(as, name, body, /full/)
  }
})

// ---------- A lost phone ----------

const removed = (id: string): RoomBody => ({ kind: "device.removed", device: id })
const phoneKeys = keys(120)
const fromPhone = { by: { as: "person", id: "ben", device: "d0" } as const, secret: phoneKeys.secret }

/** Ben has a Mac and a phone. */
function phoned(): Room {
  const r = room()
  r.put("person", "ben", another(0))
  return r
}

test("J: a lost phone is taken out from the Mac, and nothing by it is taken afterwards", () => {
  const r = phoned()
  const id = r.ask("ana")
  r.answer("ana", id, true)
  r.put("person", "ben", { kind: "step.answered", step: id, asked: r.state.steps[id]!.hash, yes: true }, fromPhone)
  r.put("person", "ben", removed("d0"))
  assert.deepEqual(r.state.members.ben!.devices.map(d => d.id), ["ben-mac"])
  assert.deepEqual(r.state.steps[id]!.answers, { ana: true }) // what the phone said yes to hasn't begun
  const next = r.ask("ana")
  r.refused("person", "ben", { kind: "step.answered", step: next, asked: r.state.steps[next]!.hash, yes: true }, /signed/, fromPhone)
  r.refused("person", "ben", removed("d0"), /no such device/)
  assert.deepEqual(check(r.entries), { ok: true, upTo: 0 })
  const state = readRoom([])
  for (const entry of r.entries) assert.equal(take(state, entry, taking), null, `entry ${entry.n}`)
  const late = forged(r, checkpoint(r))
  const stolen = append(r.entries.at(-1), r.event("person", "ben", checkpoint(r), fromPhone), r.now, gate.secret)
  assert.equal(take(structuredClone(state), late, taking), null)
  assert.equal(take(structuredClone(state), stolen, taking), "author")
  assert.deepEqual(check([...r.entries, stolen]), { ok: false, n: r.entries.length + 1, problem: "author" })
})
test("J: only a Mac takes a device out, and only another one of its own person", () => {
  const r = phoned()
  r.refused("person", "ben", removed("ben-mac"), /only a Mac/i, fromPhone)
  r.refused("person", "ben", removed("d0"), /only a Mac/i, fromPhone)
  r.refused("person", "ben", removed("ben-mac"), /itself/)
  r.refused("person", "ben", removed("ana-mac"), /no such device/)
  r.refused("person", "chi", removed("d0"), /no such device/)
  r.refused("pact", "ben", removed("d0"), /signed/)
  r.leave("ben")
  r.refused("person", "ben", removed("d0"), /isn't in it/)
})
test("J: only a Mac adds a device, so a lost phone can't add one or use up the twenty", () => {
  const r = phoned()
  for (const name of ["Mac", "Phone"] as const) {
    const body: RoomBody = { kind: "device.added", device: { id: "d9", name, key: keys(121).key } }
    r.refused("person", "ben", body, /only a Mac/i, fromPhone)
    r.refused("pact", "ben", body, /signed/)
    r.refused("gate", "ben", body, /signed/)
    r.refused("person", "ben", body, /signed/, { by: { as: "guest", id: "ben" }, secret: who("ben").d.secret })
  }
  assert.equal(r.state.members.ben!.added, 1)
  r.put("person", "ben", another(2))
})
test("SIZE: a person adds twenty devices in all, gone ones too", () => {
  const r = room()
  for (let i = 0; i < limits.sharedJob.devicesAdded; i++) {
    r.put("person", "ben", another(i))
    r.put("person", "ben", removed(`d${i}`))
  }
  r.refused("person", "ben", another(limits.sharedJob.devicesAdded), /No more devices/)
})

// ---------- Small ones ----------

test("G: a no stays a no, and a step that ran out stays late", () => {
  const ended = (id: string): RoomBody => ({ kind: "step.ended", step: id, why: "changed" })
  const r = room()
  const no = r.ask("ana", { until: START + 100 * MIN })
  r.answer("ben", no, false)
  r.refused("pact", "ana", ended(no), /over/)
  assert.equal(r.is(no), "no")
  const late = r.ask("ana", { until: START + MIN })
  r.refused("pact", "ana", ended(late), /over/, { at: START + MIN })
  const yes = r.ask("ana")
  for (const n of ["ana", "ben", "chi"]) r.answer(n, yes, true)
  r.put("pact", "ana", ended(yes))
  r.put("pact", "ana", ended(r.ask("ana")))
})
test("I: an opener who has left closes nothing, and the room still ends with its time", () => {
  const r = room()
  r.leave("ana")
  r.refused("person", "ana", { kind: "room.closed", outcome: "stopped" }, /opener/)
  r.put("gate", "ana", { kind: "room.closed", outcome: "expired" }, { at: START + 10_000_000 })
})
