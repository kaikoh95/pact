import assert from "node:assert/strict"
import { test } from "node:test"
import { callName, withoutJob, type CallKept, openCallFiles } from "../src/call-files.ts"
import { ringsOf } from "../src/call-rings.ts"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { CallFile } from "../src/contract.ts"
import { openPrivate } from "../src/private.ts"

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

test("a call that the job's video holds is not shown again by itself", t => {
  const home = mkdtempSync(join(tmpdir(), "pact-call-files-")), store = openPrivate(home)
  t.after(() => { store.close(); rmSync(home, { recursive: true, force: true }) })
  let view = (_: string): CallFile[] => []
  const calls = openCallFiles({ private: store, files: { address: (file: string) => file } as never, views: { provide: (_: string, give: typeof view) => { view = give }, changed() {} } as never })
  for (const started of [1000, 90_000]) {
    const file = join(home, `${started}.m4a`)
    writeFileSync(file, "sound")
    calls.kept({ file, started, seconds: 5, bytes: 5, jobs: ["j"] })
  }
  const shown = (recordings: object[]) => { store.put("job", "j", { id: "j", recordings } as never); return view("calls/j").map(call => call.started) }
  const film = { file: "f", started: 500, from: 0, seconds: 20, bytes: 1 }
  assert.deepEqual(shown([]), [1000, 90_000], "no video: each is played by itself")
  assert.deepEqual(shown([film]), [1000, 90_000], "recordings that no video was made of have no call in them")
  assert.deepEqual(shown([{ ...film, whole: true, until: 60_000 }]), [90_000], "only what came after the video")
})
