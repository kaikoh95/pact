import assert from "node:assert/strict"
import { test } from "node:test"
import { asks } from "../src/asks.ts"
import type { Limits } from "../src/types.ts"

const NOW = 1000
const limits = (more: Partial<Limits> = {}): Limits => ({ currency: "USD", freeCents: 0, oneCents: 100_00, monthCents: 500_00, messages: "ask", people: [], off: [], free: [], ...more })
const said = (more?: Partial<Limits>) => asks(limits(more), NOW).map(one => one.words)
const one = (what: string, more?: Partial<Limits>) => asks(limits(more), NOW).find(asked => asked.what === what)?.words

test("as it comes, everything that matters is asked before", () => {
  assert.deepEqual(said(), ["Paying", "Booking", "Sending", "Deleting", "Sharing", "Signing in"])
  assert.deepEqual(asks(limits(), NOW).map(asked => asked.will), ["pay", "book", "send", "delete", "share", "sign in"])
})

test("what may be paid without asking is said, as far as the other limits let it", () => {
  assert.equal(one("pay", { freeCents: 50_00 }), "Paying more than $50.00")
  assert.equal(one("pay", { freeCents: 50_00, oneCents: 30_00 }), "Paying more than $30.00")
  assert.equal(one("pay", { freeCents: 50_00, monthCents: 20_00 }), "Paying more than $20.00")
  assert.equal(one("pay", { freeCents: 50_00, second: { cents: 10_00, from: "f", key: "k" } }), "Paying more than $10.00")
  assert.equal(one("pay", { freeCents: 50_00, monthCents: 0 }), "Paying")
})

test("messages go by how they are to go", () => {
  assert.equal(one("send", { messages: "people" }), "Sending")
  assert.equal(one("send", { messages: "people", people: ["Mo", "Ana"] }), "Sending to anyone but Mo and Ana")
  assert.equal(one("send", { messages: "people", people: ["Mo", "Ana", "Bo", "Cy", "Di"] }), "Sending to anyone but Mo, Ana and 3 others")
  assert.equal(one("send", { messages: "ask", people: ["Mo"] }), "Sending")
  // Pact sends nothing then, so it has nothing to ask
  assert.equal(one("send", { messages: "draft" }), undefined)
  assert.equal(one("send", { messages: "never" }), undefined)
})

test("what was allowed ahead isn't asked while it lasts", () => {
  assert.equal(one("book", { free: [{ what: "book", until: NOW + 1 }] }), undefined)
  assert.equal(one("book", { free: [{ what: "book", until: NOW }] }), "Booking")
  assert.equal(one("book", { free: [{ what: "book", where: "shop.example", until: NOW + 1 }] }), "Booking anywhere but shop.example")
  assert.equal(one("delete", { free: [{ what: "delete", where: "a.example", until: NOW + 1 }, { what: "delete", where: "b.example", until: NOW + 1 }] }), "Deleting anywhere but a.example and b.example")
  assert.equal(one("send", { messages: "people", people: ["Mo"], free: [{ what: "send", where: "mail.example", until: NOW + 1 }] }), "Sending to anyone but Mo, except on mail.example")
})
