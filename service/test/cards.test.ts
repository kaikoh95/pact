import { limits } from "../../engine/src/limits.ts"
import assert from "node:assert/strict"
import test from "node:test"
import type { Card, List, Mac } from "../src/between.ts"
import { afterTwo, againAfter, isOut, passesOn, wishesWith, newDevices, removal, twoNote, withMac, withoutMac, withoutPhones, withPhone } from "../src/cards.ts"
import { pickMain } from "../src/macs.ts"

const mac = (n: number): Mac => ({ id: `mac${n}`, key: `${n}`.repeat(64), line: `line${n}`, meet: `meet${n}` })
const card: Card = { circle: "family", member: "ben", v: 3, name: "Ben", avatar: "fire", pact: { id: "pact", key: "a".repeat(64), name: "Ben's Pact", ai: "" }, macs: [mac(1)], phones: [] }
const list = (v: number, members: string[], name = "Family"): List => ({ circle: "family", v, name, starter: "ana", members: members.map(id => ({ id, root: id })) })

test("a second Mac is one more Mac on the same card", () => {
  const two = withMac(card, mac(2))!
  assert.deepEqual([two.member, two.v, two.macs.map(one => one.id)], ["ben", 4, ["mac1", "mac2"]])
  assert.equal(withMac(two, mac(2)), two)
  assert.equal(withMac(two, { ...mac(3), key: mac(1).key }), undefined)
})

test("a lost Mac is taken off the card, and their Pact gets a new key", () => {
  const two = withMac(card, mac(2))!, next = withoutMac(two, "mac2", "b".repeat(64))!
  assert.deepEqual([next.v, next.macs.map(one => one.id), next.pact.key], [5, ["mac1"], "b".repeat(64)])
  assert.equal(withoutMac(two, "mac2", two.pact.key), undefined)
  assert.equal(withoutMac(card, "mac1", "b".repeat(64)), undefined)
})

test("one's own left, or a card of one's own without this Mac, means out", () => {
  const two = withMac(card, mac(2))!, now = list(4, ["ana", "ben"])
  assert.equal(isOut(now, [], two, "ben", "mac2"), false)
  assert.equal(isOut(now, ["ben"], two, "ben", "mac2"), true)
  assert.equal(isOut(now, [], withoutMac(two, "mac2", "b".repeat(64)), "ben", "mac2"), true)
  assert.equal(isOut(list(5, ["ana"]), [], two, "ben", "mac2"), true)
})

test("two lists with one number lead to one that keeps every removal", () => {
  const before = list(4, ["ana", "ben", "chi", "dee"])
  const one = list(5, ["ana", "ben", "dee"]), other = list(5, ["ana", "ben", "chi", "mia"], "Home")
  const next = afterTwo(one, other, before)
  assert.deepEqual([next.v, next.name, next.members.map(m => m.id).sort()], [6, "Home", ["ana", "ben", "mia"]])
  assert.deepEqual(afterTwo(other, one, before), next)
  assert.deepEqual(afterTwo(one, other).members.map(m => m.id).sort(), ["ana", "ben"])
})

test("a Mac that was turned away is dialled again by itself, later each time, and then no more", () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(againAfter), [2000, 5000, 15_000, 60_000, undefined])
})

test("another main Mac is picked by hand, and the page names the one that is missing", () => {
  assert.deepEqual(pickMain({ name: "Kai's iMac" }), { becomes: true, missing: "Kai's iMac" })
  assert.deepEqual(pickMain(undefined), { becomes: false })
})

test("a phone's key goes on the card once, and off it when the phone is removed", () => {
  const phone = { id: "phone1", key: "c".repeat(64) }, on = withPhone(card, phone)!
  assert.deepEqual([on.v, on.phones], [4, [phone]])
  assert.equal(withPhone(on, phone), on)
  const again = withPhone(on, { id: "phone1", key: "d".repeat(64) })!
  assert.deepEqual([again.v, again.phones], [5, [{ id: "phone1", key: "d".repeat(64) }]])
  const two = withPhone(on, { id: "phone2", key: "e".repeat(64) })!
  for (const taken of [phone.key, card.pact.key, mac(1).key]) assert.equal(withPhone(two, { id: "phone2", key: taken }), undefined)
  assert.equal(withPhone(on, { id: mac(1).id, key: "f".repeat(64) }), undefined)
  assert.deepEqual([withoutPhones(on, ["phone1"]).v, withoutPhones(on, ["phone1"]).phones], [5, []])
  assert.equal(withoutPhones(on, ["phone2"]), on)
})

test("in a room a lost phone goes as it is, a lost Mac with their Pact's new key, and a new device is added once", () => {
  const old = "a".repeat(64), fresh = "b".repeat(64)
  assert.deepEqual(removal({ id: "phone1", name: "Phone", key: "c".repeat(64) }, old, old), { kind: "device.removed", device: "phone1" })
  assert.deepEqual(removal({ id: "mac2", name: "Mac", key: mac(2).key }, old, fresh), { kind: "device.removed", device: "mac2", pact: fresh })
  assert.equal(removal({ id: "mac2", name: "Mac", key: mac(2).key }, fresh, fresh), undefined)
  const inRoom = [{ id: "mac1", name: "Mac" as const, key: mac(1).key }], phone = { id: "phone1", name: "Phone" as const, key: "c".repeat(64) }
  assert.deepEqual(newDevices(inRoom, [...inRoom, phone]), [phone])
})

test("two cards with one number: the circle says whose Macs told different things", () => {
  assert.equal(twoNote("Ben", "card"), "Ben's Macs told different people different things. Pact kept the card it had.")
})

test("a starter keeps one wish for each member, as many as limits.json says, and only the starter's invitation is passed on", () => {
  const others = Array.from({ length: limits.room.wishes + 1 }, (_, i) => `m${i}`)
  const members = ["ana", "ben", "chi", ...others], wish = (by: string, id = by, until = 2000) => ({ id, by, until })
  const kept = wishesWith([wish("ben"), wish("zed"), wish("chi", "old", 500)], members, 1000, wish("ben", "new"))
  assert.deepEqual(kept, [wish("ben", "new")])
  const five = others.slice(0, -1).map(by => wish(by))
  assert.deepEqual(wishesWith(five, members, 1000, wish(others.at(-1)!)), five)
  assert.deepEqual([passesOn({ until: 2000 }, "ana", "ana", 1000), passesOn({ until: 2000 }, "chi", "ana", 1000), passesOn({ until: 500 }, "ana", "ana", 1000), passesOn(undefined, "ana", "ana", 1000)], [true, false, false, false])
})
