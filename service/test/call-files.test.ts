// A call's sound file: what it is called, and what goes to the Trash when a job is forgotten. Pure.
import assert from "node:assert/strict"
import { test } from "node:test"
import { callName, withoutJob, type CallKept } from "../src/call-files.ts"
import { ringsOf } from "../src/call-rings.ts"

test("a call's file is named by its day and its job, as a film is", () => {
  const at = new Date(2026, 11, 24, 15, 4).getTime()
  assert.equal(callName(at, "Desk lamp"), "2026-12-24 Desk lamp, call")
  assert.equal(callName(at, "a/b: c"), "2026-12-24 ab c, call", "nothing in it that a file's name can't hold")
  assert.equal(callName(at, undefined), "2026-12-24 Call", "a call that had no job")
})

test("forgetting a job moves its calls to the Trash only if no other job uses them", () => {
  const call = (file: string, jobs: string[]): CallKept => ({ file, started: file.length, seconds: 60, bytes: 1000, jobs, prints: Object.fromEntries(jobs.map(job => [job, `print of ${job}`])) })
  const calls = [call("/m/one.m4a", ["lamp"]), call("/m/both.m4a", ["lamp", "desk"]), call("/m/other.m4a", ["desk"])]
  const { trash, left, gone } = withoutJob(calls, "lamp")
  assert.deepEqual(trash, ["/m/one.m4a"])
  assert.deepEqual(gone.map(one => one.file), ["/m/one.m4a"])
  assert.deepEqual(left, [{ ...calls[1]!, jobs: ["desk"], prints: { desk: "print of desk" } }], "the other job still plays it")
  assert.deepEqual(withoutJob(calls, "nothing"), { trash: [], left: [], gone: [] })
})

test("the rings on the avatar over the work window: two while Pact speaks, one otherwise", () => {
  assert.equal(ringsOf({ state: "speaking" }), "speaking")
  for (const state of ["starting", "listening", "heard", "thinking", "away"] as const) assert.equal(ringsOf({ state }), "listening")
})
