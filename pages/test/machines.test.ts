import assert from "node:assert/strict"
import { test } from "node:test"
import type { MacLine } from "../../service/src/contract.ts"
import { machines } from "../src/look/macs.ts"

const mac = (id: string, more: Partial<MacLine> = {}): MacLine => ({ id, name: id, reach: "here", running: 0, has: { recipes: [], apps: [], sites: [] }, jobs: [], asks: [], ...more })

test("Now shows the Mac it talks to, then the two paired last, and says when one it leaves out is locked", () => {
  const { first, more, lockedMore } = machines({ self: "own", macs: [mac("undated"), mac("old", { paired: 1, locked: true }), mac("new", { paired: 3 }), mac("own"), mac("middle", { paired: 2 })] })
  assert.deepEqual(first.map(one => one.id), ["own", "new", "middle"])
  assert.equal(more, 2)
  assert.equal(lockedMore, true)
})
