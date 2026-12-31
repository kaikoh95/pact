import assert from "node:assert/strict"
import { test } from "node:test"
import type { Circle } from "../../service/src/contract.ts"
import { CIRCLE, realOnly } from "../src/app/practice-data.ts"

test("an older Mac's own Practice is left out, and the list stays the same one between reads", () => {
  const family: Circle = { ...CIRCLE, id: "family", name: "Family" }
  const old = [family, { ...CIRCLE, name: "Practice" }], now = [family]
  assert.deepEqual(realOnly(old).map((circle) => circle.id), ["family"])
  assert.equal(realOnly(old), realOnly(old))
  assert.equal(realOnly(now), now)
})
