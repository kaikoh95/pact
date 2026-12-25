import { test } from "node:test"
import assert from "node:assert/strict"
import type { Mood } from "../src/look/face.tsx"
import { AWAKE_STILL, moves, pose, rested } from "../src/light/pose.ts"

test("an avatar that rests or works goes on moving for as long as it is seen", () => {
  for (const felt of [0, 5, 3600, 86400]) {
    assert.equal(moves("resting", felt, true, false), true)
    assert.equal(moves("working", felt, true, false), true)
  }
})

test("it holds still only when it is not seen, when stillness is asked for, or when its mood has settled", () => {
  assert.equal(moves("resting", 5, false, false), false)
  assert.equal(moves("resting", 5, true, true), false)
  assert.equal(moves("working", 5, false, true), false)
  assert.equal(moves("asking", 5, true, false), true)
  assert.equal(moves("asking", 7, true, false), false)
  assert.equal(moves("eyes shut", 3, true, false), false)
  assert.equal(moves("pleased", 3, true, false), false)
  assert.equal(moves("away", 0, true, false), false)
})

test("an idle avatar is awake, and sleeps only while its Mac is asleep or locked", () => {
  const awake = { awake: true, hands: true }, locked = { awake: false, hands: true }, closed = { awake: false, hands: false }
  const table: [Mood, typeof awake | undefined, Mood][] = [
    ["resting", awake, "resting"],
    ["resting", locked, "asleep"],
    ["resting", closed, "resting"],
    ["resting", undefined, "resting"],
    ["working", locked, "working"],
    ["asking", locked, "asking"],
    ["eyes shut", locked, "eyes shut"],
    ["away", locked, "away"],
  ]
  for (const [mood, mac, shown] of table) assert.equal(rested(mood, mac), shown)
})

test("the awake idle avatar and the sleeping one are drawn from different stretches of the turn", () => {
  for (const now of [0, 1.5, 7, 100.2]) {
    const idle = pose("resting", now), asleep = pose("asleep", now)
    assert.ok(idle.as === "feeling" && idle.s >= 8 && idle.s < 12)
    assert.ok(asleep.as === "feeling" && asleep.s >= 12.9 && asleep.s < 17.4)
  }
  assert.ok(AWAKE_STILL[0] >= 8 && AWAKE_STILL[0] < 12)
  assert.equal(moves("asleep", 3600, true, false), true)
  assert.equal(moves("asleep", 5, true, true), false)
})
