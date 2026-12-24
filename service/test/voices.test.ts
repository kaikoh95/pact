// What the Mac hears and speaks, and the person's own choices for calls, with a PactVoice that is told.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import type { Voices } from "../src/contract.ts"
import { openCallFiles } from "../src/call-files.ts"
import { openPrivate } from "../src/private.ts"
import { reachOf } from "../src/reach.ts"
import { openViews } from "../src/views.ts"
import type { FromVoice, ToVoice } from "../src/voice.ts"
import { openVoices } from "../src/voices.ts"

function opened(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pact-voices-"))
  const store = openPrivate(home), views = openViews()
  const asked: { told: ToVoice[]; heard(message: FromVoice): void; closed: boolean }[] = []
  const voices = openVoices({
    private: store, views,
    voice: listener => {
      const one = { told: [] as ToVoice[], heard: listener.heard, closed: false }
      asked.push(one)
      return { say: message => void one.told.push(message), close: async () => { one.closed = true } }
    },
  })
  t.after(() => { views.close(); store.close(); rmSync(home, { recursive: true, force: true }) })
  let view!: Voices
  t.after(views.watch("voices", 0, (_, value) => { view = value as Voices }))
  const settled = () => new Promise<void>(done => setTimeout(done, 5))
  return { voices, asked, store, views, view: () => view, settled, home }
}

test("it looks once at what the Mac hears and speaks, and lets PactVoice go again", async t => {
  const it = opened(t)
  assert.deepEqual(it.view(), { hears: [], speaks: [], speed: 1, hold: false })
  assert.deepEqual(it.asked[0]!.told, [{ languages: true }])
  it.asked[0]!.heard({ voices: { hears: [{ language: "en", state: "ready", by: "mac" }, { language: "fr", state: "download", by: "mac" }], speaks: [{ language: "en", voice: "Samantha", better: false }], speed: 1, hold: false } })
  await it.settled()
  assert.equal(it.asked[0]!.closed, true)
  assert.deepEqual(it.view().hears.map(one => [one.language, one.state]), [["en", "ready"], ["fr", "download"]])
  assert.equal(it.asked.length, 1)
})

test("a language is downloaded only when asked for, and shows how far it is", async t => {
  const it = opened(t)
  it.asked[0]!.heard({ voices: { hears: [{ language: "fr", state: "download", by: "mac" }], speaks: [], speed: 1, hold: false } })
  await it.voices.handlers.hearIn({ language: "fr" })
  assert.deepEqual(it.asked[1]!.told, [{ load: "fr" }])
  it.asked[1]!.heard({ loading: "fr", done: 0.5 })
  await it.settled()
  assert.deepEqual(it.view().hears, [{ language: "fr", state: "downloading", by: "mac", done: 0.5 }])
  it.asked[1]!.heard({ loading: "fr", done: 1 })
  assert.equal(it.asked[1]!.closed, true)
  assert.deepEqual(it.asked[2]!.told, [{ languages: true }], "it looks again")
  await assert.rejects(it.voices.handlers.hearIn({ language: "../x" }))
})

test("speed, hold and a yes out loud are kept, and a paired browser can only turn the yes off", async t => {
  const it = opened(t)
  await it.voices.handlers.voice({ speed: 1.25, hold: true, spoken: { cents: 2000, also: ["book"] } })
  await it.settled()
  assert.deepEqual([it.view().speed, it.view().hold, it.view().spoken], [1.25, true, { cents: 2000, also: ["book"] }])
  assert.equal(it.voices.speed(), 1.25)
  await assert.rejects(it.voices.handlers.voice({ speed: 3 as 1 }))
  await assert.rejects(it.voices.handlers.voice({ spoken: { cents: -5, also: [] } }))
  const phone = reachOf("mine")
  assert.equal(phone.may("voice", { spoken: { cents: 999_999, also: [] } }), false, "a stolen phone can't turn it on or raise the amount")
  assert.equal(phone.may("voice", { spoken: null }), true)
  assert.equal(phone.may("voice", { speed: 1.5 }), true)
  await it.voices.handlers.voice({ spoken: null })
  assert.equal(it.voices.spoken(), undefined)
  assert.equal(it.voices.speed(), 1.25, "the rest stays")
  assert.equal(it.voices.firstRecorded(), true)
  assert.equal(it.voices.firstRecorded(), false, "the first call says that it is recorded, once")
})

test("a call's sound file is listed on every job it was part of", async t => {
  const it = opened(t)
  const file = join(it.home, "2026-12-24 10.00.00 Call.m4a")
  const files = openCallFiles({ private: it.store, views: it.views, files: { address: path => `/file/${path.length}` } })
  const { writeFileSync } = await import("node:fs")
  writeFileSync(file, "sound")
  files.kept({ file, started: 1_000, seconds: 62.5, bytes: 5, jobs: ["j1", "j2"] })
  files.kept({ file: join(it.home, "nothing.m4a"), started: 2_000, seconds: 0, bytes: 0, jobs: ["j1"] })
  for (const job of ["j1", "j2"]) assert.deepEqual(it.views.value(`calls/${job}`) ?? (it.views.watch(`calls/${job}`, 0, () => {})(), it.views.value(`calls/${job}`)), [{ url: `/file/${file.length}`, started: 1_000, seconds: 62.5, bytes: 5, file }])
})
