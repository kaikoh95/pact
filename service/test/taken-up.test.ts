import { NOTICE } from "../src/desktop.ts"
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { check } from "../../engine/src/record.ts"
import type { Ais } from "../src/ais.ts"
import type { Brain, Use } from "../src/brains/brain.ts"
import type { Hands } from "../src/hands.ts"
import { openJobs } from "../src/jobs.ts"
import { openKeys } from "../src/keys.ts"
import { endWords } from "../src/may-end.ts"
import { openPrivate } from "../src/private.ts"
import { YOUR_MAC } from "../src/reach.ts"
import { openRecord } from "../src/record.ts"
import { openViews } from "../src/views.ts"

const T = new Date(2026, 11, 1, 9, 0).getTime()

function world(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pact-taken-up-"))
  mkdirSync(join(home, "files"))
  const store = openPrivate(home), views = openViews(), keys = openKeys(home, "Mac"), record = openRecord(home, keys, () => T)
  store.put("limits", "limits", { currency: "USD", freeCents: 0, oneCents: 10_000, monthCents: 50_000, messages: "ask", people: [], off: [], free: [] })
  store.put("me", "me", { name: "Ana", avatar: "fire", pact: "Ember", setUp: "done", paused: false })
  const runs: { brief: string; wish: string; use: Use }[] = []
  const brain: Brain = {
    id: "ai", name: "An AI", local: true, look: async () => ({ id: "ai", name: "An AI", state: "ready" }) as never,
    run: ({ brief, wish, use }) => { runs.push({ brief, wish, use }); return { tell() {}, stop: async () => {} } },
  }
  const ais: Ais = { handlers: {} as Ais["handlers"], look: async () => {}, list: () => [], why: () => "", onOff: () => () => {}, pick: () => ({ brain }), heard() {}, onRoom: () => () => {}, close() {} }
  const hands: Hands = {
    here: true, mac: undefined, onTold: () => () => {}, onHere: () => () => {}, onPicture: () => () => {}, close() {},
    ask: async what => (what === "apps" ? { apps: [], browser: "com.apple.Safari" } : {}) as never,
  }
  const jobs = openJobs({
    home, record, private: store, hands, views, keys, ais, now: () => T, later: soon, looked: Promise.resolve(), allow() {}, onPause: () => () => {},
  })
  t.after(() => { jobs.close(); views.close(); record.close(); store.close(); rmSync(home, { recursive: true, force: true }) })
  const started = async (n: number) => { for (let i = 0; i < 200 && runs.length < n; i++) await new Promise(setImmediate) }
  return { jobs, store, record, runs, started }
}

// only the notice before a job gets the desktop runs out here
const soon = (ms: number, done: () => void) => {
  let on = ms === NOTICE
  if (on) setImmediate(() => { if (on) done() })
  return () => { on = false }
}

test("a line to a job of theirs that has ended takes the same job up again, in the same record", async t => {
  const { jobs, store, record, runs, started } = world(t)
  const { job } = await jobs.handlers.ask({ words: "Find a lamp" })
  await started(1)
  await runs[0]!.use("plan", { title: "Lamp", steps: ["Find a lamp"], goal: "A lamp and its price are named" }, new AbortController().signal)
  await runs[0]!.use("finish", { result: "Lamp B costs $24.", done: true, shows: "The shop's page lists Lamp B at $24" }, new AbortController().signal)
  await jobs.settled(job)
  const first = record.entries(job)
  assert.equal(store.get("job", job)!.state, "done")
  assert.equal(record.state(job).status, "closed")

  assert.equal(await jobs.handlers.say({ job, words: "And in brass?" }), undefined, "no other job")
  await started(2)
  const kept = store.get("job", job)!
  assert.equal(store.list("job").length, 1)
  assert.deepEqual([kept.state === "done", kept.ended, kept.result, kept.started], [false, undefined, undefined, T])
  assert.deepEqual(store.list("message", job).map(message => message.words), ["Lamp B costs $24.", "And in brass?"])
  assert.equal(runs[1]!.wish, "Find a lamp")
  assert.match(runs[1]!.brief, /It ended with: Lamp B costs \$24\./)
  assert.match(runs[1]!.brief, /And in brass\?/)
  const kinds = record.entries(job).slice(first.length).map(entry => `${entry.event.by.as} ${entry.event.body.kind}`)
  assert.deepEqual(kinds, ["person pact.reopened", "person grant.ended", "person grant.given", "person steer.given"])
  assert.deepEqual(record.entries(job).slice(0, first.length), first, "what was signed before stays as it was")
  const state = record.state(job)
  assert.equal(state.status, "open")
  assert.equal(state.grants[kept.grant!]!.after, Object.keys(state.grants)[0])

  await runs[1]!.use("finish", { result: "Lamp C is brass, $31.", done: true, shows: "The page lists Lamp C in brass at $31" }, new AbortController().signal)
  await jobs.settled(job)
  const again = store.get("job", job)!
  assert.deepEqual([again.state, again.result, typeof again.ended], ["done", "Lamp C is brass, $31.", "number"])
  assert.equal(record.entries(job).filter(entry => entry.event.body.kind === "checkpoint.signed").length >= 2, true)
  assert.equal(check(record.entries(job)).ok, true)
  assert.deepEqual(record.checked(job), { entries: record.entries(job).length, ok: true })
})

test("a job of their own doesn't end as done without a goal and what shows it, nor as given up at the first try", async t => {
  const { jobs, store, runs, started } = world(t)
  const { job } = await jobs.handlers.ask({ words: "Find a lamp" })
  await started(1)
  const use = (tool: string, details: object) => runs[0]!.use(tool, details, new AbortController().signal)
  assert.deepEqual(await use("finish", { result: "Lamp B costs $24.", done: true, shows: "The page lists it" }), { words: endWords.noGoal })
  await use("plan", { title: "Lamp", steps: ["Find a lamp"], goal: "A lamp and its price are named" })
  assert.equal(store.get("job", job)!.goal, "A lamp and its price are named")
  assert.deepEqual(await use("finish", { result: "Lamp B costs $24.", done: true }), { words: endWords.noShows })
  assert.deepEqual(await use("finish", { result: "The shop didn't respond.", done: false }), { words: endWords.another })
  assert.equal(store.get("job", job)!.state, "working")
  assert.deepEqual(await use("finish", { result: "Lamp B costs $24.", done: true, shows: "The page lists Lamp B at $24", missing: "hold a key down" }), { words: "This job has ended. There is nothing more to do.", ended: true })
  await jobs.settled(job)
  const kept = store.get("job", job)!
  assert.deepEqual([kept.state, kept.result, kept.missing], ["done", "Lamp B costs $24.\n\nPact can't do this yet: hold a key down", "hold a key down"])
})

test("a job is at work, and filmed, only while the person isn't using the Mac", async t => {
  const { jobs, started } = world(t)
  const heard: boolean[] = []
  jobs.onActing((_, on) => heard.push(on))
  const { job } = await jobs.handlers.ask({ words: "Find a lamp" })
  assert.equal(jobs.acting(job), false, "not before the notice has run out")
  await started(1)
  assert.equal(jobs.acting(job), true)
  await jobs.handlers.take({ job })
  assert.equal(jobs.acting(job), false)
  await jobs.handlers.back({ job })
  assert.equal(jobs.acting(job), true)
  await jobs.handlers.stop({ job })
  assert.deepEqual(heard, [true, false, true, false])
})

test("End on Your Mac lets the job go on at once, but not one they took over", async t => {
  const { jobs, started } = world(t)
  const { job } = await jobs.handlers.ask({ words: "Find a lamp" })
  await started(1)
  jobs.used(YOUR_MAC)
  assert.equal(jobs.acting(job), false)
  await jobs.handlers.back({ job: YOUR_MAC })
  assert.equal(jobs.acting(job), true)
  await jobs.handlers.take({ job })
  jobs.used(YOUR_MAC)
  await jobs.handlers.back({ job: YOUR_MAC })
  assert.equal(jobs.acting(job), false)
  await jobs.handlers.stop({ job })
})
