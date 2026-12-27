import assert from "node:assert/strict"
import { test } from "node:test"
import type { PromiseLook } from "../../service/src/contract.ts"
import { byDay } from "../src/app/promise-days.ts"

const at = (day: number, hour: number) => new Date(2027, 0, day, hour, 31).getTime()
const look = (n: number, day: number, hour: number, dollars?: number, more: Partial<PromiseLook> = {}): PromiseLook => ({ n, at: at(day, hour), found: `Look ${n}`, ...(dollars !== undefined && { price: { cents: dollars * 100, currency: "USD" }, where: "a shop" }), ...more })

test("the newest three stand by themselves, and those before them by the day", () => {
  const { newest, days } = byDay([look(1, 1, 9, 195), look(2, 1, 10, 195, { missed: 3 }), look(3, 2, 9, 199), look(4, 2, 10, 190), look(5, 3, 8, 190), look(6, 3, 9, 190), look(7, 3, 10, 185)], "USD")
  assert.deepEqual(newest.map(row => [row.look.n, row.said?.words, row.said?.tone]), [[7, "$5 less", "good"], [6, "No change", undefined], [5, "No change", undefined]])
  assert.deepEqual(days.map(day => [new Date(day.at).getDate(), day.looks.map(row => row.look.n), day.range, day.missed]), [[2, [4, 3], "$190 to $199", 0], [1, [2, 1], "$195, no change", 3]])
})

test("a look that failed is said so, and the next price is held against the last one that was read", () => {
  const { newest } = byDay([look(1, 1, 8, 190), look(2, 1, 9, undefined, { trouble: "the page did not load" }), look(3, 1, 10, 192)], "USD")
  assert.deepEqual(newest.map(row => row.said?.words), ["$2 more", "Couldn’t read", undefined])
})

test("something to do is done or not done, and has no price to compare", () => {
  const { newest } = byDay([look(1, 1, 8, 190), look(2, 2, 8, undefined, { trouble: "no answer" })], "USD", true)
  assert.deepEqual(newest.map(row => row.said?.words), ["Not done", "Done"])
})
