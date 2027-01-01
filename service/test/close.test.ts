import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import type { Ais } from "../src/ais.ts"
import type { Brain, Use } from "../src/brains/brain.ts"
import { NOTICE } from "../src/desktop.ts"
import type { Made, Told, Window } from "../src/hand.ts"
import type { Hands } from "../src/hands.ts"
import { openJobs } from "../src/jobs.ts"
import { openKeys } from "../src/keys.ts"
import { openPrivate } from "../src/private.ts"
import { openRecord } from "../src/record.ts"
import { openViews } from "../src/views.ts"

const T = new Date(2026, 11, 1, 9, 0).getTime()
const signal = new AbortController().signal
const SAFARI = "com.apple.Safari"
const own: Made[] = [{ owner: "7@1", window: 31 }, { owner: "7@1", started: true }]

function world(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pact-close-"))
  mkdirSync(join(home, "files"))
  const store = openPrivate(home), views = openViews(), keys = openKeys(home, "Mac"), record = openRecord(home, keys, () => T)
  store.put("limits", "limits", { currency: "USD", freeCents: 0, oneCents: 10_000, monthCents: 50_000, messages: "ask", people: [], off: [], free: [] })
  store.put("me", "me", { name: "Ana", avatar: "fire", pact: "Ember", setUp: "done", paused: false })
  const uses: Use[] = [], closed: Made[][] = []
  const mac = { left: [] as Made[], tell: (_: Told) => {} }
  const brain: Brain = {
    id: "ai", name: "An AI", local: true, look: async () => ({}) as never,
    run: ({ use }) => { uses.push(use); return { tell() {}, stop: async () => {} } },
  }
  const ais: Ais = { handlers: {} as Ais["handlers"], look: async () => {}, list: () => [], why: () => "", onOff: () => () => {}, pick: () => ({ brain }), heard() {}, onRoom: () => () => {}, close() {} }
  const window: Window = { id: 31, app: "Safari", bundle: SAFARI, title: "Lamps", url: "https://lamps.example/", frame: [0, 0, 800, 600], front: true }
  const hands: Hands = {
    here: true, mac: undefined, onTold: listen => { mac.tell = listen; return () => {} }, onHere: () => () => {}, onPicture: () => () => {}, close() {},
    async ask(what, details) {
      if (what === "close") { closed.push((details as { made: Made[] }).made); return { left: mac.left } as never }
      return ({
        apps: { apps: [{ name: "Safari", bundle: SAFARI, running: false }], browser: SAFARI }, windows: { windows: [window] }, open: { window, made: own },
        see: { window, scale: 1, controls: [], words: ["Lamps"], more: { up: false, down: false } },
      } as Record<string, unknown>)[what] as never ?? {} as never
    },
  }
  const jobs = openJobs({ home, record, private: store, hands, views, keys, ais, now: () => T, later: soon, looked: Promise.resolve(), allow() {}, onPause: () => () => {} })
  t.after(() => { jobs.close(); views.close(); record.close(); store.close(); rmSync(home, { recursive: true, force: true }) })
  return {
    jobs, store, closed, mac,
    async opened() {
      const { job } = await jobs.handlers.ask({ words: "Find a lamp" })
      for (let i = 0; i < 200 && !uses.length; i++) await new Promise(setImmediate)
      await uses[0]!("plan", { title: "Lamp", steps: ["Find a lamp"], goal: "A lamp is named" }, signal)
      await uses[0]!("open", { address: "https://lamps.example/", say: "Opening the shop" }, signal)
      return { job, finish: async () => { await uses[0]!("finish", { result: "Lamp B.", done: true, shows: "The page lists Lamp B" }, signal); await jobs.settled(job) } }
    },
  }
}
const soon = (ms: number, done: () => void) => {
  let on = ms === NOTICE
  if (on) setImmediate(() => { if (on) done() })
  return () => { on = false }
}
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(setImmediate) }

test("a job that is done leaves what it opened until Close, which closes that and nothing else, once", async t => {
  const { jobs, store, closed, mac, opened } = world(t)
  const { job, finish } = await opened()
  mac.tell({ told: "opened", owner: "7@1", window: { id: 32, app: "Safari", bundle: SAFARI, title: "", frame: [0, 0, 1, 1], front: true } })
  await finish()
  const all = [...own, { owner: "7@1", window: 32 }]
  assert.deepEqual([store.get("job", job)!.opened, closed], [all, []])
  await jobs.handlers.close({ job })
  assert.deepEqual([closed, store.get("job", job)!.opened, store.get("job", job)!.state], [[all], undefined, "done"])
  await jobs.handlers.close({ job })
  assert.equal(closed.length, 1)
})

test("Stop ends the job and closes what it opened, and so does Close on one that goes on", async t => {
  for (const how of ["stop", "close"] as const) await t.test(how, async t => {
    const { jobs, store, closed, opened } = world(t)
    const { job } = await opened()
    await jobs.handlers[how]({ job })
    await settle()
    assert.deepEqual([store.get("job", job)!.state, closed, store.get("job", job)!.opened], ["stopped", [own], undefined])
  })
})

test("what the Mac couldn't close stays the job's, and it is said; quitting Pact closes nothing", async t => {
  const { jobs, store, closed, mac, opened } = world(t)
  const { job } = await opened()
  await jobs.handlers.stop({ job, leave: true })
  await settle()
  assert.deepEqual(closed, [])
  mac.left = [own[0]!]
  await assert.rejects(jobs.handlers.close({ job }), /may be asking on your Mac whether to save/)
  assert.deepEqual(store.get("job", job)!.opened, [own[0]])
})
