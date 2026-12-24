import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { print } from "../../engine/src/crypto.ts"
import { check } from "../../engine/src/record.ts"
import type { Job } from "../src/contract.ts"
import { openPrivate } from "../src/private.ts"
import { filePrint, freeFile, safeName } from "../src/recordings.ts"
import { control, entries, folder, kinds, pact, pretendHands, puppet, type Page, type PretendHands } from "./scripted.ts"

const SHOP = "https://shop.example/lamp"
const lamp = (): Page => ({ title: "Desk lamp A", controls: [control("button", "Add to basket", { at: [10, 80, 120, 30] })], words: ["Lamp A"] })
const morning = new Date(2026, 11, 24, 10, 0, 0).getTime()

type Ended = { seconds: number; bytes: number; gaps?: [number, number][] }

/** Hands that make a real file for each film, and say what the test tells them about its end. */
function camera(hands: PretendHands, time: { at: number; lag: number }) {
  const ends = new Map<string, Ended>()
  let next: Ended | undefined
  hands.on("record", ({ file }) => {
    writeFileSync(file, "a film")
    return { started: time.at + time.lag }
  })
  hands.on("recordEnd", ({ file }) => {
    if (!ends.has(file)) ends.set(file, next ?? { seconds: 10, bytes: 6 })
    next = undefined
    return ends.get(file)!
  })
  return { ends, willSay: (ended: Ended) => { next = ended } }
}

async function filming(t: TestContext, o: { home?: string; room?: () => Promise<{ free: number; total: number }>; words?: string; record?: boolean; setting?: boolean } = {}) {
  const time = { at: morning, lag: 0 }
  const ai = puppet()
  const hands = pretendHands({ [SHOP]: lamp })
  const film = camera(hands, time)
  const s = await pact(t, { brains: [ai.brain], hands, now: () => time.at, ...(o.home && { home: o.home }), ...(o.room && { room: o.room }) })
  if (o.setting === false) await s.window.ask("settings", { record: false })
  const { job } = await s.window.ask("ask", { words: o.words ?? "Buy a desk lamp", ...(o.record !== undefined && { record: o.record }) })
  const view = (ready?: (job: Job) => unknown) => s.window.view(`job/${job}`, ready)
  const open = () => ai.call("open", { address: SHOP, say: "Opening the shop" })
  /** Another window of the same app, such as a sign-in. */
  const another = () => {
    const window = hands.add("com.apple.Safari", "Safari", { title: "Sign in", controls: [], words: [] }).window
    hands.tell({ told: "opened", window })
    return window.id
  }
  return { ...s, ai, hands, job, time, film, view, open, another }
}
type Filming = Awaited<ReturnType<typeof filming>>
const said = (job: Job) => job.chat.filter(message => message.from === "pact" && message.about === undefined).map(message => message.words)
const recordFile = (s: Filming, at = 0) => s.hands.asked.filter(one => one.do === "record")[at]!.with as { file: string; window: number }

test("a job is recorded from its first window to its end, and the film is kept, signed and shown once it has ended", async t => {
  const s = await filming(t)
  assert.equal(s.hands.count("record"), 0, "no window yet")
  s.time.lag = 500
  await s.open()
  const asked = await s.hands.heard("record")
  assert.equal(asked.file, join(s.home, "recordings", "2026-12-24 Buy a desk lamp.mp4"))
  assert.equal(asked.window, 1)
  await s.window.view("stage", stage => stage.recording)
  assert.deepEqual((await s.view()).recordings, [], "only films that have ended")

  s.time.at += 5000
  await s.ai.call("press", { number: 1, say: "Adding it" })
  s.film.willSay({ seconds: 6, bytes: 6 })
  await s.window.ask("stop", { job: s.job })
  const done = await s.view(j => j.recordings.length && j.proof.entries === entries(s.home, s.job).length && kinds(entries(s.home, s.job)).includes("recording.kept") && j.steps.every(step => step.second !== undefined))
  const [film] = done.recordings
  assert.match(film!.url, /^\/file\//)
  assert.deepEqual([film!.from, film!.seconds, film!.bytes, film!.file, film!.ended], [0, 6, 6, asked.file, undefined])
  assert.deepEqual(done.steps.map(step => step.second), [0, 4.5], "the first was before the first picture")

  const list = entries(s.home, s.job)
  assert.deepEqual(kinds(list).slice(-2), ["recording.kept", "checkpoint.signed"])
  assert.equal(check(list).ok, true)
  const kept = list.at(-2)!.event.body as { kind: "recording.kept"; print: string; seconds: number }
  assert.equal(kept.seconds, 6)
  const store = openPrivate(s.home)
  const { salt } = store.get("print", kept.print)!
  store.close()
  assert.equal(kept.print, print(readFileSync(asked.file), salt))
  assert.equal(s.hands.count("record"), 1)
})

test("what the person asked for counts before the setting", async t => {
  for (const [o, filmed] of [[{ setting: false }, false], [{ record: false }, false], [{ setting: false, record: true }, true]] as const) {
    const s = await filming(t, o)
    await s.open()
    s.another()
    await s.window.ask("stop", { job: s.job })
    await s.view(j => j.state === "stopped")
    if (filmed) await s.view(j => j.recordings.length)
    assert.equal(s.hands.count("record"), filmed ? 1 : 0, JSON.stringify(o))
    assert.equal(s.hands.count("recordNext"), filmed ? 1 : 0)
  }
})

test("when the job goes on in another window, so does the film, and back when it closes", async t => {
  const s = await filming(t)
  await s.open()
  await s.window.view("stage", stage => stage.recording)
  const other = s.another()
  const { file } = recordFile(s)
  assert.deepEqual(await s.hands.heard("recordNext"), { file, window: other })
  s.hands.tell({ told: "gone", window: other })
  assert.deepEqual(await s.hands.heard("recordNext", 2), { file, window: 1 })
  assert.equal(s.hands.count("record"), 1)
})

test("a file is named after the day and the job, safely, and never over another", t => {
  assert.equal(safeName("  .Desk/lamp: the\u0007 cheap\u202e one  "), "Desklamp the cheap one")
  assert.equal(safeName("..."), "Job")
  assert.equal(safeName("x".repeat(80)), "x".repeat(60))
  assert.ok(Buffer.byteLength(safeName("💡".repeat(60))) <= 200)
  assert.equal(safeName("Lamp \ud83d"), "Lamp \ufffd")
  const home = folder(t)
  writeFileSync(join(home, "2026-12-24 Lamp.mp4"), "")
  assert.equal(freeFile(home, "2026-12-24 Lamp", ".mp4"), join(home, "2026-12-24 Lamp 2.mp4"))
  assert.equal(freeFile(home, "2026-12-24 Lamp", ".mp4", new Set([join(home, "2026-12-24 lamp 2.mp4").toLowerCase()])), join(home, "2026-12-24 Lamp 3.mp4"))
})

test("a film's print is the engine's own, however large the file", async t => {
  const home = folder(t)
  const file = join(home, "film")
  const salt = "0123456789abcdef"
  const big = Buffer.alloc(5 * 1024 * 1024, 7)
  for (const contents of [Buffer.alloc(0), Buffer.from("x"), big]) {
    writeFileSync(file, contents)
    assert.equal(await filePrint(file, salt), print(contents, salt), `${contents.length} bytes`)
  }
  big[3_000_000] = 8
  writeFileSync(file, big)
  assert.notEqual(await filePrint(file, salt), print(Buffer.alloc(big.length, 7), salt))
})

test("a recording that can't start is told once, and the job goes on", async t => {
  const s = await filming(t)
  s.hands.on("record", () => { throw new Error("Screen recording is off.") })
  assert.equal((await s.open()).ended, undefined)
  await s.view(j => said(j).length)
  s.another()
  await s.hands.heard("record", 2)
  await s.ai.call("look")
  await s.window.ask("stop", { job: s.job })
  const job = await s.view(j => j.state === "stopped")
  assert.deepEqual(said(job), ["This job isn't being recorded: Screen recording is off."])
  assert.deepEqual(job.recordings, [])
})

test("with too little room on the disk, nothing is recorded", async t => {
  const s = await filming(t, { room: async () => ({ free: 4e9, total: 100e9 }) }) // 5% is 5 GB
  await s.open()
  const job = await s.view(j => said(j).length)
  assert.deepEqual(said(job), ["This job isn't being recorded: your disk is nearly full."])
  assert.equal(s.hands.count("record"), 0)
})

test("the room needed is 5% of the disk, at least 2 GB and at most 10 GB", async t => {
  for (const [free, total, filmed] of [[11e9, 1000e9, true], [9e9, 1000e9, false], [2.1e9, 10e9, true], [1.9e9, 10e9, false]] as const) {
    const s = await filming(t, { room: async () => ({ free, total }) })
    await s.open()
    if (filmed) await s.hands.heard("record")
    else await s.view(j => said(j).length)
    assert.equal(s.hands.count("record"), filmed ? 1 : 0, `${free} of ${total}`)
  }
})

test("after the disk is full no more films start, and the person is told", async t => {
  const s = await filming(t)
  await s.open()
  await s.window.view("stage", stage => stage.recording)
  s.hands.tell({ told: "recordingEnded", file: recordFile(s).file, why: "disk" })
  const job = await s.view(j => j.recordings.length)
  assert.equal(job.recordings[0]!.ended, "disk")
  assert.deepEqual(said(job), ["Your disk is nearly full, so the recording stopped. The job goes on."])
  await s.window.view("stage", stage => !stage.recording)
  s.another()
  s.hands.tell({ told: "awake", awake: true, locked: false })
  await s.ai.call("look")
  await s.window.ask("stop", { job: s.job })
  await s.view(j => j.state === "stopped")
  assert.equal(s.hands.count("record"), 1)
})

test("a window that goes takes its film with it after a while, and the next window has the next one", async t => {
  const s = await filming(t)
  await s.open()
  await s.window.view("stage", stage => stage.recording)
  s.hands.tell({ told: "gone", window: 1 })
  s.hands.tell({ told: "recordingEnded", file: recordFile(s).file, why: "gone" })
  const job = await s.view(j => j.recordings.length)
  assert.equal(job.recordings[0]!.ended, undefined)
  await s.open()
  await s.hands.heard("record", 2)
})

test("a sleep in the middle makes two films, and every step is at the right place in them", async t => {
  const s = await filming(t)
  s.time.lag = 1000
  await s.open() // before the first picture
  await s.window.view("stage", stage => stage.recording)
  s.time.at += 11_000 // 10 s into the film, after a gap of 4 s
  await s.ai.call("press", { number: 1, say: "Adding it" })
  s.time.at += 10_000
  const first = recordFile(s).file
  s.film.willSay({ seconds: 16, bytes: 6, gaps: [[morning + 3000, morning + 7000]] })
  s.hands.tell({ told: "awake", awake: false, locked: true })
  s.hands.tell({ told: "recordingEnded", file: first, why: "sleep" })
  const slept = await s.view(j => j.recordings.length)
  assert.equal(slept.recordings[0]!.ended, "sleep")
  assert.equal(s.hands.count("record"), 1, "not while it sleeps")

  s.time.at += 10 * 60_000
  s.time.lag = 0
  s.hands.tell({ told: "awake", awake: true, locked: false })
  await s.hands.heard("record", 2)
  await s.window.view("stage", stage => stage.recording)
  assert.equal(recordFile(s, 1).file, join(s.home, "recordings", "2026-12-24 Buy a desk lamp 2.mp4"))
  s.time.at += 7000
  await s.ai.call("look")
  await s.ai.call("press", { number: 1, say: "Adding another" })
  s.film.willSay({ seconds: 20, bytes: 6 })
  await s.window.ask("stop", { job: s.job })
  const job = await s.view(j => j.recordings.length === 2 && j.steps.at(-1)!.second !== undefined)
  assert.deepEqual(job.recordings.map(film => [film.from, film.seconds]), [[0, 16], [16, 20]])
  assert.deepEqual(job.steps.map(step => step.second), [0, 6, 23])
})

test("turning the setting off ends every film, and they don't start again", async t => {
  const s = await filming(t)
  await s.open()
  await s.window.view("stage", stage => stage.recording)
  await s.window.ask("settings", { theme: "dark" })
  await s.window.ask("settings", { record: false })
  const job = await s.view(j => j.recordings.length)
  assert.equal(job.recordings[0]!.ended, "turned off")
  await s.window.ask("settings", { record: true })
  s.another()
  s.hands.tell({ told: "awake", awake: true, locked: false })
  await s.ai.call("look")
  await s.window.ask("stop", { job: s.job })
  await s.view(j => j.state === "stopped")
  assert.equal(s.hands.count("record"), 1)
  assert.equal(s.hands.count("recordEnd"), 1)
})

test("when the hands go away, the film is completed once they are back, as far as the file goes", async t => {
  const s = await filming(t)
  await s.open()
  await s.window.view("stage", stage => stage.recording)
  const { file } = recordFile(s)
  s.hands.drop()
  await s.window.view("me", me => !me.mac.hands)
  utimesSync(file, new Date(morning + 42_000), new Date(morning + 42_000))
  s.hands.on("recordEnd", () => { throw new Error("There is no such recording.") })
  s.time.at += 100_000
  await s.hands.connect(s.service.address)
  const job = await s.view(j => j.recordings.length)
  assert.deepEqual([job.recordings[0]!.ended, job.recordings[0]!.seconds, job.recordings[0]!.bytes], ["cut", 42, 6])
  await s.hands.heard("record", 2)
})

test("stopping the service ends the films, and what is left is done at the next start", async t => {
  const s = await filming(t)
  await s.open()
  await s.window.view("stage", stage => stage.recording)
  const { file } = recordFile(s)
  s.film.willSay({ seconds: 8, bytes: 6 })
  await s.close()
  assert.equal(s.hands.count("recordEnd"), 1)

  const hands = pretendHands({})
  const again = await pact(t, { home: s.home, hands })
  const job = await again.window.view(`job/${s.job}`, j => j.recordings.length && kinds(entries(s.home, s.job)).includes("recording.kept"))
  assert.deepEqual([job.recordings[0]!.ended, job.recordings[0]!.seconds], ["cut", 8])
  assert.ok(existsSync(file))
})

test("a film left by a crash is completed from its file, and one without a file is dropped", async t => {
  const s = await filming(t, { record: false })
  await s.close()
  const file = join(s.home, "recordings", "left.mp4")
  writeFileSync(file, "half a film")
  utimesSync(file, new Date(morning + 30_000), new Date(morning + 30_000))
  const store = openPrivate(s.home)
  store.put("job", s.job, { ...store.get("job", s.job)!, recordings: [{ file, started: morning, from: 0 }, { file: join(s.home, "recordings", "none.mp4"), started: morning, from: 0 }] }, s.job)
  store.close()
  const hands = pretendHands({})
  hands.on("recordEnd", () => { throw new Error("There is no such recording.") })
  const again = await pact(t, { home: s.home, hands })
  const job = await again.window.view(`job/${s.job}`, j => j.recordings.length && kinds(entries(s.home, s.job)).includes("recording.kept"))
  assert.deepEqual(job.recordings.map(one => [one.ended, one.seconds, one.bytes]), [["cut", 30, 11]])
})

test("showing a recording reveals the last film", async t => {
  const s = await filming(t)
  await assert.rejects(s.window.ask("show", { job: s.job, what: "recording" }), /no recording/)
  await s.open()
  await s.window.view("stage", stage => stage.recording)
  s.film.willSay({ seconds: 5, bytes: 6 })
  s.hands.tell({ told: "awake", awake: false, locked: true })
  s.hands.tell({ told: "recordingEnded", file: recordFile(s).file, why: "sleep" })
  await s.view(j => j.recordings.length === 1)
  s.hands.tell({ told: "awake", awake: true, locked: false })
  await s.hands.heard("record", 2)
  await s.window.view("stage", stage => stage.recording)
  s.film.willSay({ seconds: 5, bytes: 6 })
  await s.window.ask("stop", { job: s.job })
  await s.view(j => j.recordings.length === 2)
  await s.window.ask("show", { job: s.job, what: "recording" })
  assert.notEqual(recordFile(s, 1).file, recordFile(s).file)
  assert.deepEqual(await s.hands.heard("reveal"), { file: recordFile(s, 1).file })
})
