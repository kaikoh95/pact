// A code for the Home Screen copy of a browser that is already paired.
import assert from "node:assert/strict"
import { test } from "node:test"
import { approved } from "../src/account.ts"
import { codeLasts, mailed, needsWords, worksAgain } from "../src/portal.ts"

test("a code asked over a paired browser's own line works for ten minutes and needs no words; every other is as before", () => {
  assert.equal(codeLasts({ what: "mine", home: true }), 600_000)
  assert.equal(codeLasts({ what: "mine" }), 120_000)
  assert.equal(codeLasts({ what: "friend", job: "j", may: "watch", minutes: 5 }), 120_000)
  assert.equal(codeLasts({ what: "circle" }, 86_400_000), 86_400_000)
  assert.equal(needsWords({ what: "mine", home: true }), false)
  for (const visit of [{ what: "mine" }, { what: "second", cents: 1, name: "Mia" }, { what: "friend", job: "j", may: "control", minutes: 5 }, { what: "circle" }] as const) assert.equal(needsWords(visit), true)
})

test("a second yes invited by email: its code lasts seven days, needs no words and is still good after a try that failed", () => {
  const visit = { what: "second", cents: 100_00, name: "sam@example.com", to: "sam@example.com" } as const
  assert.equal(codeLasts(visit), 7 * 86_400_000)
  assert.equal(needsWords(visit), false)
  assert.equal(worksAgain(visit), true)
  for (const other of [{ what: "mine" }, { what: "mine", home: true }, { what: "second", cents: 1, name: "Mia" }, { what: "friend", job: "j", may: "watch", minutes: 5 }] as const) assert.equal(worksAgain(other), false)
})

test("a browser comes in by a mailed invitation only with the key the invited address accepted with, while it lasts", () => {
  const key = "k".repeat(43), now = 1_000_000
  assert.equal(approved({ key, name: "Sam", until: now + 1 }, key, now), true)
  assert.equal(approved({ key, until: now + 1 }, "x".repeat(43), now), false, "another key")
  assert.equal(approved({ key, until: now - 1 }, key, now), false, "its time is over")
  assert.equal(approved({ key: null, until: now + 1 }, key, now), false, "not accepted yet")
  assert.equal(approved({ until: now + 1 }, "", now), false)
  assert.equal(approved(undefined, key, now), false)
})

test("a circle's invitation made for whoever accepted a mail is as any other: a day, three words and the starter's yes", () => {
  const visit = { what: "circle", mail: "sam@example.com" } as const
  assert.equal(codeLasts(visit, 86_400_000), 86_400_000)
  assert.equal(needsWords(visit), true)
  assert.equal(mailed(visit), false, "nobody is let in on the word of whoever sent the mail")
})
