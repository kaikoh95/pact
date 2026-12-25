// A code for the Home Screen copy of a browser that is already paired.
import { limits } from "../../engine/src/limits.ts"
import assert from "node:assert/strict"
import { test } from "node:test"
import { codeLasts, needsWords, worksAgain } from "../src/portal.ts"

test("a code asked over a paired browser's own line works for ten minutes and needs no words; every other is as before", () => {
  assert.equal(codeLasts({ what: "mine", home: true }), limits.portal.homeCodeMinutes * 60_000)
  assert.equal(codeLasts({ what: "mine" }), limits.portal.codeSeconds * 1000)
  assert.equal(codeLasts({ what: "friend", job: "j", may: "watch", minutes: 5 }), limits.portal.codeSeconds * 1000)
  assert.equal(codeLasts({ what: "circle" }, 86_400_000), 86_400_000)
  assert.equal(needsWords({ what: "mine", home: true }), false)
  for (const visit of [{ what: "mine" }, { what: "friend", job: "j", may: "control", minutes: 5 }, { what: "circle" }] as const) assert.equal(needsWords(visit), true)
})

test("a circle's invitation made for whoever confirmed is as any other: a day, three words and the starter's yes. Only a circle's works again", () => {
  const visit = { what: "circle", mail: "sam@example.com" } as const
  assert.equal(codeLasts(visit, 86_400_000), 86_400_000)
  assert.equal(needsWords(visit), true)
  assert.equal(worksAgain(visit), true)
  for (const other of [{ what: "mine" }, { what: "mine", home: true }, { what: "friend", job: "j", may: "watch", minutes: 5 }] as const) assert.equal(worksAgain(other), false)
})
