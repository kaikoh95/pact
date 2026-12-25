import { limits } from "../../engine/src/limits.ts"
import test from "node:test"
import assert from "node:assert/strict"
import { readBetween } from "../src/between.ts"

const hex = (n: number, c = "a") => c.repeat(n)
const id = "abcDEF012_-xyz"
const event = { log: id, nonce: id, by: { as: "person", id, device: id }, body: { kind: "x" }, sig: hex(128) }
const entry = { n: 1, prev: hex(64), at: 5, event, hash: hex(64), sig: hex(128) }
const mac = { id, key: hex(64), line: hex(43, "b"), meet: hex(22, "c") }
const card = { circle: id, member: id, v: 1, name: "Ana", avatar: "fire", pact: { id, key: hex(64), name: "Ana's Pact", ai: "" }, macs: [mac], phones: [] }
const list = { circle: id, v: 1, name: "Friends", starter: id, members: [{ id, root: hex(64) }] }
const signed = <T>(what: T) => ({ what, key: hex(64), sig: hex(128) })
const good: unknown[] = [
  { know: { list: 1, cards: { [id]: 1 }, rooms: { [id]: { n: 2, head: hex(64) } } } },
  { want: { list: true } }, { want: { cards: [id] } }, { want: { room: [id, 3] } },
  { lists: [signed(list)] }, { cards: [signed(card)] }, { left: signed({ circle: id, member: id }) },
  { event }, { entry }, { refused: id, why: "no" },
  { contents: { print: hex(64), salt: hex(32), text: "words" } },
  { now: { room: id, line: "Reading", mood: "working", recording: false } },
  { said: { room: id, id, words: "hello", at: 1 } },
  { recipe: signed({ name: "r" }) }, { bring: { circle: "Family", code: "x".repeat(86) } },
  { last: { lists: [signed(list)], cards: [signed(card)] } }, { last: { lists: [], cards: [], left: signed({ circle: id, member: id }) } }, { has: "last" }, { all: true },
  { bring: { circle: "Family", code: "x".repeat(86), until: 1 } },
  { cards: [signed({ ...card, name: "🦊".repeat(limits.room.nameLetters), pact: { ...card.pact, name: `${"🦊".repeat(limits.room.nameLetters)}'s Pact` } })] },
  { shared: { room: id, may: null, until: 0 } }, { do: 1, with: { any: 1 } }, { did: 1, got: null },
  // 0.4: something large goes in pieces
  { get: { id: 1, print: hex(64), at: 0 } }, { piece: { id: 1, at: 0, b64: "QUJD" } }, { large: { print: hex(64), salt: id, bytes: 40000 } },
]
const ownOnly: unknown[] = [
  { hold: { id, at: 1, cents: 5, currency: "USD" } }, { held: id, spentCents: 5 }, { spent: { id, at: 1, cents: 5, currency: "USD", result: "done" } }, { free: id }, { limits: { any: 1 }, v: 2 },
]
const read = (m: unknown, own = false) => readBetween(typeof m === "string" ? m : JSON.stringify(m), own)

test("each thing two Macs say is taken as it is", () => {
  for (const m of good) assert.deepEqual(read(m), m, JSON.stringify(m))
  for (const m of ownOnly) assert.deepEqual(read(m, true), m, JSON.stringify(m))
})
test("what only one person's own Macs say ends the line from anyone else", () => {
  for (const m of ownOnly) assert.equal(read(m), null, JSON.stringify(m))
})
test("what a later version says is passed over: a new word, or more in what a Mac is doing", () => {
  for (const m of [{ part: { any: 1 } }, { later: [] }, { newer: "x" }]) assert.equal(read(m), "unknown", JSON.stringify(m))
  const now = { room: id, line: "Reading", mood: "working", recording: false }
  assert.ok(read({ now: { ...now, part: "p1" } }) !== null)
  assert.equal(read({ now: { ...now, mood: "new" } }), null)
  assert.equal(read({ know: { list: 1, cards: {}, rooms: {} }, part: 1 }), null)
})
test("anything that isn't exactly one of them is nothing", () => {
  for (const m of good) {
    const more = { ...(m as object), extra: 1 }
    assert.equal(read(more), null, JSON.stringify(more))
  }
  for (const m of [
    "not json", "null", "[]", "1", {}, { want: { all: true } }, { want: { list: true, cards: [id] } },
    { lists: [{ ...signed(list), what: { ...list, note: "x" } }] }, { cards: [signed({ ...card, macs: [{ ...mac, name: "Ana's iMac" }] })] },
    { cards: [signed({ ...card, name: "a".repeat(limits.room.nameLetters + 1) })] }, { cards: [signed({ ...card, avatar: "ghost" })] },
    { know: { list: -1, cards: {}, rooms: {} } }, { said: { room: id, id, words: "a".repeat(limits.chat.letters + 1), at: 1 } },
    { event: { ...event, extra: 1 } }, { entry: { ...entry, extra: 1 } },
  ]) assert.equal(read(m), null, JSON.stringify(m).slice(0, 80))
})

test("a name that couldn't be shown whole and as it is, on a card or a list, is refused", () => {
  for (const name of ["", " Ana", "Ana\u202e", "half \ud83e", "x".repeat(limits.room.nameLetters + 1), "🦊".repeat(limits.room.nameLetters + 1)]) {
    assert.equal(read({ cards: [signed({ ...card, name })] }), null, JSON.stringify(name))
    assert.equal(read({ lists: [signed({ ...list, name })] }), null, JSON.stringify(name))
  }
})
