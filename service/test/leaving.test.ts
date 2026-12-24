// How somebody is shown out, and what a friend is shown while the owner is in control.
import assert from "node:assert/strict"
import { test } from "node:test"
import { whatShows } from "../src/friends.ts"
import { showOut } from "../src/leaving.ts"
import { counted } from "../src/paid.ts"

test("a visit ends in this order: the picture, the line, the record, and the meeting point last", () => {
  const did: string[] = []
  showOut({ stop: () => (did.push("picture"), () => void did.push("record")), drop: () => void did.push("line"), tell: () => void did.push("meeting point") })
  assert.deepEqual(did, ["picture", "line", "record", "meeting point"])
})

test("a step that fails keeps no later one from happening", () => {
  const did: string[] = []
  assert.throws(() => showOut({ stop: () => () => { throw new Error("disk") }, drop: () => void did.push("line"), tell: () => void did.push("meeting point") }))
  assert.deepEqual(did, ["line", "meeting point"])
})

test("while the owner is in control a friend sees nothing, unless Keep showing is ticked", () => {
  const cases: [owner: boolean, keep: boolean, shows: string][] = [[true, false, "owner"], [true, true, "picture"], [false, false, "picture"], [false, true, "picture"]]
  for (const [owner, keep, shows] of cases) assert.equal(whatShows({ owner, keep }), shows)
})

test("a pay press that the window refused was not done, whoever pressed", () => {
  assert.equal(counted("done", "pay", "| Your card was declined."), "failed")
  assert.equal(counted("done", "pay", "| Thank you. Your order is placed."), "done")
  assert.equal(counted("done", "harmless", "| Your card was declined."), "done")
  assert.equal(counted("unknown", "pay", "| Your card was declined."), "unknown")
})
