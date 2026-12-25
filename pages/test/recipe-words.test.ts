// What a recipe says about its runs, from the counts alone. No browser and no clock.
import assert from "node:assert/strict"
import { test } from "node:test"
import { failingWords, ranWords } from "../src/app/recipe-words.ts"

const runs = (finished: number, stopped: number, failed: number, failing = 0) => ({ ran: finished + stopped + failed, finished, stopped, failed, failing })

test("a recipe's runs are said with stopped by you apart from couldn't finish", () => {
  assert.equal(ranWords(runs(10, 1, 1)), "Ran 12 times: 10 finished, 1 stopped by you, 1 couldn’t finish")
  assert.equal(ranWords(runs(1, 0, 0)), "Ran 1 time: 1 finished")
  assert.equal(ranWords(runs(0, 2, 0)), "Ran 2 times: 2 stopped by you")
  assert.equal(ranWords(runs(2, 0, 3)), "Ran 5 times: 2 finished, 3 couldn’t finish")
  assert.equal(ranWords(runs(0, 0, 0)), "Not used yet")
})

test("it is said once the last three runs in a row couldn't finish, and not before", () => {
  assert.equal(failingWords(runs(5, 0, 2, 2)), undefined)
  assert.equal(failingWords(runs(5, 0, 3, 3)), "This hasn’t finished the last 3 times.")
  assert.equal(failingWords(runs(0, 0, 5, 5)), "This hasn’t finished the last 5 times.")
  assert.equal(failingWords(runs(5, 0, 3, 0)), undefined, "three that couldn't finish, but not the newest in a row")
})
