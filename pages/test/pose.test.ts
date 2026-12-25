import { test } from "node:test"
import assert from "node:assert/strict"
import { moves } from "../src/light/pose.ts"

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
  // moods that settle: a question can wait all afternoon
  assert.equal(moves("asking", 5, true, false), true)
  assert.equal(moves("asking", 7, true, false), false)
  assert.equal(moves("eyes shut", 3, true, false), false)
  assert.equal(moves("pleased", 3, true, false), false)
  assert.equal(moves("away", 0, true, false), false)
})
