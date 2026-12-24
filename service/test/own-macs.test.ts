import assert from "node:assert/strict"
import test from "node:test"
import { openOwnMacs, type CameBy } from "../src/own-macs.ts"

test("a lost Mac is lost everywhere: off every circle's card, and its line to the main Mac ends", () => {
  const kept = new Map<string, CameBy>(), ended: string[] = [], lost: string[] = []
  const macs = openOwnMacs({
    kept: { put: (id, value) => void kept.set(id, value), remove: id => void kept.delete(id), list: () => [...kept.values()] },
    end: browser => void ended.push(browser), lose: (circle, mac) => void lost.push(`${circle} ${mac}`),
  })
  macs.came("friends", "mac-f", "line-1")
  macs.came("family", "mac-g", "line-1")
  macs.came("friends", "mac-h", "line-2") // another Mac of theirs
  macs.lost("mac-f")
  assert.deepEqual(lost, ["family mac-g"], "the circle it was asked in has taken it off already")
  assert.deepEqual(ended, ["line-1"])
  assert.deepEqual([...kept.keys()], ["mac-h"])
  macs.lost("nobody's")
  assert.deepEqual(ended, ["line-1"])
})
