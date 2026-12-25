import assert from "node:assert/strict"
import { test } from "node:test"
import type { Browser } from "../src/contract.ts"
import { openClosing } from "../src/closing.ts"
import { everything, reachOf } from "../src/reach.ts"

const browser = (what: Browser["what"]): Browser => ({ id: "b", name: "A phone", what, here: true, seen: 0 })

test("only the person answers whether a job is stopped so that Pact can close, and only the app asks", () => {
  const mine = reachOf(browser("mine"))
  assert.ok(mine.view("closing") && mine.may("closing", { yes: true }) && mine.may("closing", { yes: false }), "their own paired browser answers")
  assert.ok(!mine.may("closing", { ask: "quit" }) && !mine.may("closing", { ask: "quit", yes: true }), "and never asks")
  assert.ok(everything.may("closing", { ask: "quit" }) && everything.may("closing", { yes: true }), "the Mac's own window and the app")
  for (const what of ["second", "friend"] as const) {
    const theirs = reachOf(browser(what))
    assert.ok(!theirs.view("closing"), `${what} isn't told`)
    for (const details of [{ yes: true }, { yes: false }, { ask: "quit" }, {}]) assert.ok(!theirs.may("closing", details), `${what} can't answer`)
  }
})

function opened(jobs: string[], update?: number) {
  const stopped: string[] = []
  let changes = 0
  const o = { update }
  const closing = openClosing({
    running: () => jobs.filter(job => !stopped.includes(job)), stop: async job => void stopped.push(job),
    update: () => o.update, now: () => 5, changed: () => changes++,
  })
  return { closing, stopped, o, changes: () => changes }
}

test("a quit under a job that runs is asked, and yes stops the job and lets Pact close", async () => {
  const { closing, stopped } = opened(["a", "b"])
  assert.equal(closing.view(), null)
  assert.deepEqual(await closing.handler({ ask: "quit" }), { why: "quit" })
  assert.deepEqual(closing.view(), { why: "quit", at: 5, sheet: true })
  await closing.handler({ yes: true })
  assert.deepEqual(stopped, ["a", "b"])
  assert.deepEqual(closing.view(), { why: "quit", at: 5, go: true })
})

test("Later calls the quit off and stops nothing, and a yes with nothing asked is refused", async () => {
  const { closing, stopped } = opened(["a"])
  await assert.rejects(closing.handler({ yes: true }), /Nothing is asked now/)
  await closing.handler({ ask: "quit" })
  await closing.handler({ yes: false })
  assert.equal(closing.view(), null)
  assert.deepEqual(stopped, [])
})

test("an update that waits is asked about while a job runs, without a quit, and Later holds until its installer runs again", async () => {
  const { closing, o, stopped } = opened(["a"], 100)
  closing.look()
  assert.deepEqual(closing.view(), { why: "update", at: 5 })
  await closing.handler({ yes: false })
  assert.equal(closing.view(), null)
  o.update = 200
  assert.deepEqual(closing.view()?.why, "update")
  await closing.handler({ yes: true })
  assert.deepEqual(stopped, ["a"])
  assert.equal(closing.view()?.go, true)
})

test("with no job running nothing is asked, and a quit that was held goes on once its job has ended", async () => {
  const none = opened([], 100)
  none.closing.look()
  assert.equal(none.closing.view(), null)
  const { closing, stopped } = opened(["a"])
  await closing.handler({ ask: "quit" })
  stopped.push("a") // it ended by itself
  closing.look()
  assert.equal(closing.view()?.go, true)
})
