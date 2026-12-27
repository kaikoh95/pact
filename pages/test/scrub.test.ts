import assert from "node:assert/strict"
import { test } from "node:test"
import { grabs, slid, stamp } from "../src/look/scrub.ts"

test("the handle goes with the finger, and slower the further the finger is from the line", () => {
  const o = { width: 300, total: 600 }
  assert.equal(slid(100, { ...o, by: 10, away: 0 }), 120)
  assert.equal(slid(100, { ...o, by: 10, away: 80 }), 106)
  assert.equal(slid(100, { ...o, by: 10, away: -200 }), 102)
  assert.deepEqual([slid(5, { ...o, by: -50, away: 0 }), slid(590, { ...o, by: 50, away: 0 })], [0, 600])
  assert.deepEqual([grabs(120, 100), grabs(140, 100)], [true, false])
})

test("a time in a recording reads as minutes, and as hours only where the whole is that long", () => {
  assert.deepEqual([stamp(0), stamp(65.9), stamp(600)], ["0:00", "1:05", "10:00"])
  assert.deepEqual([stamp(65, 4000), stamp(3725)], ["0:01:05", "1:02:05"])
})
