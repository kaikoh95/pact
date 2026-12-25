// A call in Try an example: which made-up friend says what, and when. Pure: no voice and no clock.
import assert from "node:assert/strict"
import { test } from "node:test"
import { answerTo, ANSWERS, hellos, HELLOS, type Friend } from "../src/practice-call.ts"

const friends: Friend[] = [{ id: "mo", name: "Mo", place: 1 }, { id: "kim", name: "Kim", place: 2 }, { id: "lee", name: "Lee", place: 3 }]

test("each practice friend says one sentence when the person comes on, one after the other", () => {
  const turns = hellos(friends, 1000)
  assert.deepEqual(turns.map(turn => turn.who.id), ["mo", "kim", "lee"])
  assert.deepEqual(turns.map(turn => turn.words), HELLOS)
  assert.deepEqual(turns.map(turn => turn.at), [3500, 8500, 13_500], "never two at once")
  assert.deepEqual(hellos([], 0), [])
})

test("the friends take turns to answer what the person says", () => {
  assert.deepEqual([0, 1, 2, 3].map(n => answerTo(friends, n, 0)!.who.id), ["mo", "kim", "lee", "mo"])
  assert.equal(answerTo(friends, 1, 5000)!.words, ANSWERS[1])
  assert.ok(answerTo(friends, 0, 5000)!.at > 5000)
  assert.equal(answerTo([], 0, 0), undefined)
})
