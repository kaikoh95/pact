// A code for the Home Screen copy of a browser that is already paired.
import assert from "node:assert/strict"
import { test } from "node:test"
import { codeLasts, needsWords } from "../src/portal.ts"

test("a code asked over a paired browser's own line works for ten minutes and needs no words; every other is as before", () => {
  assert.equal(codeLasts({ what: "mine", home: true }), 600_000)
  assert.equal(codeLasts({ what: "mine" }), 120_000)
  assert.equal(codeLasts({ what: "friend", job: "j", may: "watch", minutes: 5 }), 120_000)
  assert.equal(codeLasts({ what: "circle" }, 86_400_000), 86_400_000)
  assert.equal(needsWords({ what: "mine", home: true }), false)
  for (const visit of [{ what: "mine" }, { what: "second", cents: 1, name: "Mia" }, { what: "friend", job: "j", may: "control", minutes: 5 }, { what: "circle" }] as const) assert.equal(needsWords(visit), true)
})
