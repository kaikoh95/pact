import assert from "node:assert/strict"
import { test } from "node:test"
import type { Stamp } from "../../service/src/contract.ts"
import { allPaused, outNote, revoking, stampNote } from "../src/app/stamps.ts"

const stamp = (more: Partial<Stamp> = {}): Stamp => ({ id: "m", name: "Mac mini", reach: "here", running: 0, ...more })

test("a stamp says how its Mac is, and what waits for it", () => {
  const rows: [Partial<Stamp>, { here: boolean; none: boolean }, string][] = [
    [{ self: true, running: 2 }, { here: true, none: false }, "This Mac · 2 jobs running"],
    [{ self: true, running: 1 }, { here: false, none: false }, "1 job running"],
    [{ paused: true }, { here: true, none: false }, "Paused by you"],
    [{ reach: "away", paused: true, waits: "pause" }, { here: true, none: false }, "Pauses when it’s back"],
    [{ reach: "away", waits: "resume" }, { here: true, none: false }, "Resumes when it’s back"],
    [{ running: 1 }, { here: false, none: true }, "Offline"],
  ]
  for (const [more, at, want] of rows) assert.equal(stampNote(stamp(more), at), want)
})

test("the passport is paused only when every Mac is", () => {
  assert.deepEqual([allPaused([stamp({ paused: true }), stamp()]), allPaused([stamp({ paused: true })]), allPaused([])], [false, true, false])
})

test("revoking says what becomes of running jobs, and never that the only Mac is lost", () => {
  assert.match(revoking(stamp({ running: 2 }), false)[0]!, /2 jobs running there stop now/)
  assert.match(revoking(stamp({ reach: "away" }), false)[0]!, /stop when it’s back/)
  assert.match(revoking(stamp({ code: true, running: 1 }), false)[0]!, /go on too/)
  assert.match(revoking(stamp({ self: true }), true).join(" "), /only Mac.*go on using it/)
  assert.ok(!revoking(stamp({ self: true }), true).join(" ").includes("leaves"))
})

test("a revoked Mac says how it comes back", () => {
  const mac = { meet: "m", name: "iMac", at: Date.now() }
  assert.equal(outNote(mac, true), "Revoked today")
  assert.equal(outNote({ ...mac, at: 0 }, true), "Taken off")
  assert.equal(outNote({ ...mac, back: true }, true), "Comes back when it’s on")
  assert.match(outNote({ ...mac, code: true }, false), /code from your main Mac/)
})
