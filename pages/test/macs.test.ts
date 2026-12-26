import assert from "node:assert/strict"
import test from "node:test"
import type { MacLine } from "../../service/src/contract.ts"
import { macChips, onMac } from "../src/look/macs.ts"
import { nextOwn } from "../src/portal/which.ts"

const mac = (id: string, name: string, reach: MacLine["reach"] = "here"): MacLine => ({ id, name, reach, running: 0, has: { recipes: [], apps: [], sites: [] }, jobs: [], asks: [] })

test("a job on another Mac says which, and says so when that Mac can't be reached", () => {
  assert.equal(onMac({ mac: "b7", name: "Mac mini" }), "on Mac mini")
  assert.equal(onMac({ mac: "b7", name: "Mac mini", away: true }), "Can’t reach Mac mini right now")
})

test("the Macs to pick from show only with more than one Mac, and one that can't take an ask says why", () => {
  const rows: [string, MacLine[] | undefined, ReturnType<typeof macChips>][] = [
    ["not known yet", undefined, []],
    ["one Mac", [mac("main", "MacBook")], []],
    ["two Macs", [mac("main", "MacBook"), mac("b7", "Mac mini")], [{ id: "main", name: "MacBook" }, { id: "b7", name: "Mac mini" }]],
    ["one asleep, one out of reach", [mac("main", "MacBook"), mac("b7", "Mac mini", "asleep"), mac("c9", "Old iMac", "away")],
      [{ id: "main", name: "MacBook" }, { id: "b7", name: "Mac mini", off: "asleep" }, { id: "c9", name: "Old iMac", off: "out of reach" }]],
  ]
  for (const [name, macs, want] of rows) assert.deepEqual(macChips(macs), want, name)
})

test("a browser whose Mac is away goes to the person's next Mac, and stops once each was tried", () => {
  const rows: [string, string[], string, string[], string | undefined][] = [
    ["the other Mac", ["book", "mini"], "book", [], "mini"],
    ["back to the first, which wasn't tried in this round", ["book", "mini"], "mini", [], "book"],
    ["each was tried", ["book", "mini"], "mini", ["book"], undefined],
    ["one Mac only", ["book"], "book", [], undefined],
    ["three Macs, one tried", ["book", "mini", "old"], "mini", ["book"], "old"],
  ]
  for (const [name, own, current, tried, want] of rows) assert.equal(nextOwn(own, current, tried), want, name)
})
