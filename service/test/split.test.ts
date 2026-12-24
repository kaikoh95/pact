// 0.4, a job for several: one small test for each rule that plain code decides. Values in, values out.
import assert from "node:assert/strict"
import test from "node:test"
import { pagesFor } from "../src/asker.ts"
import { AT_ONCE, mayGet, nextPieces, pieceAt, piecesOf, PIECE } from "../src/fetch.ts"
import { form } from "../src/join.ts"
import { heldCents, shareFinding } from "../src/owe.ts"
import { mateFree } from "../src/own-list.ts"
import { atReserve, hourLeft, isWhole, leftOver, wordsOf } from "../src/parts.ts"
import { practiceResult } from "../src/practice.ts"

test("a share is held in the month of whoever owes it, and its question says what it is over", () => {
  const held = [{ id: "a", cents: 1033, currency: "USD", at: 2000 }, { id: "b", cents: 500, currency: "USD", at: 500 }, { id: "c", cents: 700, currency: "EUR", at: 2000 }]
  assert.equal(heldCents(held, "USD", 1000), 1033, "this month, in this currency")
  assert.equal(heldCents(held, "USD", 0), 1533)
  assert.equal(heldCents(held, "USD", 0, "a"), 500, "without the one that is being asked about")
  const limits = { oneCents: 5000, monthCents: 20000 }
  assert.deepEqual(shareFinding(1033, limits, 18000), { left: 2000 })
  assert.deepEqual(shareFinding(1033, limits, 19500), { over: "month", left: 500 })
  assert.deepEqual(shareFinding(6000, limits, 0), { over: "one", left: 20000 })
  assert.deepEqual(shareFinding(1033, limits, null), { over: "unknown", left: null }, "not known is never taken as nothing spent")
})

test("something large goes in pieces of 24,000 bytes, four at a time, only to whom it was offered", () => {
  assert.equal(piecesOf(0), 1)
  assert.equal(piecesOf(PIECE), 1)
  assert.equal(piecesOf(PIECE + 1), 2)
  assert.equal(piecesOf(8_000_000), 334)
  const all = new Uint8Array(PIECE + 5).fill(7)
  assert.equal(pieceAt(all, 0).length, PIECE)
  assert.equal(pieceAt(all, 1).length, 5)
  assert.deepEqual(nextPieces(10, new Set(), new Set()), [0, 1, 2, 3])
  assert.equal(AT_ONCE, 4)
  // cut in the middle: it goes on from the piece it was at
  assert.deepEqual(nextPieces(10, new Set([0, 1, 2]), new Set([3])), [4, 5, 6])
  assert.deepEqual(nextPieces(3, new Set([0, 1, 2]), new Set()), [])
  const offered = { to: "ben", bytes: PIECE * 2 }
  assert.ok(mayGet(offered, "ben", 1))
  assert.ok(!mayGet(offered, "chi", 0), "it wasn't meant for them")
  assert.ok(!mayGet(offered, "ben", 2) && !mayGet(offered, "ben", -1) && !mayGet(offered, "ben", 0.5) && !mayGet(undefined, "ben", 0))
})

test("a helper's hour and what they keep of their plan end a part, and waiting costs nothing", () => {
  assert.equal(hourLeft(60, 0), 3_600_000)
  assert.equal(hourLeft(60, 3_599_000), 1000)
  assert.equal(hourLeft(60, 4_000_000), 0)
  assert.equal(hourLeft(null, 9e9), null, "as long as it takes")
  assert.ok(!atReserve(0.79, 20) && atReserve(0.8, 20) && atReserve(1, 20))
  assert.ok(!atReserve(undefined, 20), "a plan that says nothing of itself isn't taken as used up")
})

test("a part is whole only when every row asked for is there and shown, and a window's words are what a row is read from", () => {
  const ask = { title: "Lamps", words: "", columns: ["Lamp", "Price"], rows: ["Lamp A", "Lamp B"] }
  const row = (name: string, price: string) => ({ cells: [name, price], from: "https://shop.example/", seen: [name] })
  assert.ok(isWhole(ask, [row("Lamp A", "$18.00"), row("lamp b", "$24.00")], true))
  assert.ok(!isWhole(ask, [row("Lamp A", "$18.00")], true), "one is missing")
  assert.ok(!isWhole(ask, [row("Lamp A", "$18.00"), row("Lamp B", "not shown")], true))
  assert.ok(!isWhole(ask, [row("Lamp A", "$18.00"), row("Lamp B", "$24.00")], false), "handed in as not done")
  assert.equal(wordsOf({ window: { title: "Shop" }, controls: [{ name: "Buy now" }, { name: "Email", value: "a@b.example" }], words: ["Lamp A $18.00"] }), "Shop\nBuy now\nEmail\na@b.example\nLamp A $18.00")
})

test("a part about pages 1 to 40 of a document gets only those, and otherwise all of them", () => {
  assert.deepEqual(pagesFor("Summarise pages 1 to 40", 200), [1, 40])
  assert.deepEqual(pagesFor("Pages 41-80, the tables", 200), [41, 80])
  assert.deepEqual(pagesFor("page 7", 200), [7, 7])
  assert.deepEqual(pagesFor("pages 150 to 400", 200), [150, 200])
  assert.deepEqual(pagesFor("pages 40 to 10", 200), [40, 40])
  assert.deepEqual(pagesFor("The whole report", 200), [1, 200])
})

test("one's other Mac counts as free only while it asks, says so, and has been given nothing", () => {
  assert.ok(mateFree({ last: 1000, free: true, busy: false }, 15_999))
  assert.ok(!mateFree({ last: 1000, free: true, busy: false }, 16_000), "it stopped asking")
  assert.ok(!mateFree({ last: 1000, free: false, busy: false }, 2000))
  assert.ok(!mateFree({ last: 1000, free: true, busy: true }, 2000))
  assert.ok(!mateFree(undefined, 0))
})

test("what a part that was cut off left in its folder is taken away at the start, and nothing else", () => {
  assert.deepEqual(leftOver(["p1", "p-2", ".DS_Store", "..", "a b"], new Set(["p-2"])), ["p1"])
})

test("a practice friend hands in what the pretend shop shows, something made up that the form catches, or nothing", () => {
  const ask = { title: "The price of Lamp B", words: "practice.shop/lamps", columns: ["Lamp", "Price"], rows: ["Lamp B"] }
  const good = practiceResult("good", ask)!
  assert.deepEqual(good.rows!.map(row => row.cells), [["Lamp B", "$24.00"]])
  assert.equal(form(ask, good), null)
  assert.equal(form(ask, practiceResult("invents", ask)!), "A row doesn't have a cell for each column.")
  assert.equal(practiceResult("quiet", ask), null)
})
