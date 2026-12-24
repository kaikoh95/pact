// A recording's second, smaller file stands beside it under a name both sides work out alike.
import assert from "node:assert/strict"
import { test } from "node:test"
import { smallOf } from "../src/files.ts"

test("the small copy of a recording is named after it", () => {
  assert.equal(smallOf("/Movies/Pact/2026-12-24 Desk lamp.mp4"), "/Movies/Pact/2026-12-24 Desk lamp small.mp4")
  assert.equal(smallOf("/Movies/Pact/2026-12-24 Desk lamp 2.MP4"), "/Movies/Pact/2026-12-24 Desk lamp 2 small.mp4")
})
