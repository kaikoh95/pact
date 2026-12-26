import assert from "node:assert/strict"
import test from "node:test"
import { newestFirst } from "../src/app/newest.ts"

test("the newest is first, the later written of two at the same time too, and each keeps its number", () => {
  assert.deepEqual(newestFirst([{ at: 1 }, { at: 3 }, { at: 2 }, { at: 3 }]).map(({ n }) => n), [3, 1, 2, 0])
})
