// A call's recording and a disk that is nearly full. No PactVoice and no sound: only what it is told.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { openCalls } from "../src/call.ts"
import type { Call } from "../src/contract.ts"
import { openViews } from "../src/views.ts"
import type { FromVoice, ToVoice } from "../src/voice.ts"

const GB = 1e9
const FULL = "Your disk is nearly full, so the recording stopped. The call goes on."

function calling(t: TestContext, free: number) {
  const folder = mkdtempSync(join(tmpdir(), "pact-call-room-"))
  const views = openViews()
  const told: ToVoice[] = []
  const waits: { ms: number; done: () => void }[] = []
  const disk = { free }
  const calls = openCalls({
    views, now: () => 1_000_000, model: fileURLToPath(new URL("../models/silero_vad.int8.onnx", import.meta.url)),
    later: (ms, done) => { const one = { ms, done }; waits.push(one); return () => { const at = waits.indexOf(one); if (at >= 0) waits.splice(at, 1) } },
    voice: () => ({ pid: undefined, say: message => void told.push(message), packet: () => {}, hear: () => {}, close: async () => {} }),
    record: { on: () => true, folder, room: async () => ({ free: disk.free, total: 500 * GB }) },
    jobs: { handlers: {} as never, spoke: async () => {}, typing: () => false },
  })
  t.after(async () => { await calls.close(); views.close(); rmSync(folder, { recursive: true, force: true }) })
  const window = calls.window("mac", { call: () => {}, speak: () => {}, listen: () => {} })
  let call: Call = null
  const off = views.watch("call", 0, (_, value) => { call = value as Call })
  t.after(off)
  const settled = () => new Promise<void>(done => setTimeout(done, 20))
  /** The next look at the disk. */
  const look = async () => {
    const one = waits.find(wait => wait.ms === 10_000)!
    waits.splice(waits.indexOf(one), 1)
    one.done()
    await settled()
  }
  const start = async () => { await window.call({}); await settled() }
  return { window, told, disk, look, start, settled, call: () => call!, records: () => told.filter(one => "record" in one || "recordEnd" in one) }
}

test("with too little room a call starts without a recording, and says so", async t => {
  const it = calling(t, 5 * GB) // 10 GB are needed on a disk of 500
  await it.start()
  assert.deepEqual(it.records(), [])
  assert.equal(it.call().recording, false)
  assert.equal(it.call().note, "This call isn't being recorded: your disk is nearly full.")
})

test("a recording stops when the room runs out halfway, and the call goes on", async t => {
  const it = calling(t, 50 * GB)
  await it.start()
  assert.equal(it.records().length, 1)
  assert.equal(it.call().recording, true)
  await it.look()
  assert.equal(it.records().length, 1, "still room: nothing changes")
  it.disk.free = 9 * GB
  await it.look()
  assert.deepEqual(it.records().at(-1), { recordEnd: true })
  assert.equal(it.call().recording, false)
  assert.equal(it.call().note, FULL)
  assert.ok(it.call(), "the call goes on")
})
