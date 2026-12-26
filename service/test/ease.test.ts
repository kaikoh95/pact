import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import type { Ais } from "../src/ais.ts"
import type { Brain, Use } from "../src/brains/brain.ts"
import { NOTICE } from "../src/desktop.ts"
import type { Sight } from "../src/hand.ts"
import type { Hands } from "../src/hands.ts"
import { openJobs, type Floor } from "../src/jobs.ts"
import { openKeys } from "../src/keys.ts"
import { openPrivate } from "../src/private.ts"
import { openRecord } from "../src/record.ts"
import { openViews } from "../src/views.ts"

const T = new Date(2026, 11, 1, 9, 0).getTime()
const GEAR = "¤" // what is read off a picture of a gear

function world(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pact-ease-"))
  mkdirSync(join(home, "files"))
  const store = openPrivate(home), views = openViews(), keys = openKeys(home, "Mac"), record = openRecord(home, keys, () => T)
  store.put("limits", "limits", { currency: "USD", freeCents: 0, oneCents: 10_000, monthCents: 50_000, messages: "ask", people: [], off: [], free: [] })
  store.put("me", "me", { name: "Ana", avatar: "fire", pact: "Ember", setUp: "done", paused: false })
  const uses: Use[] = [], pressed: string[] = []
  const brain: Brain = { id: "ai", name: "An AI", local: true, look: async () => ({}) as never, run: ({ use }) => { uses.push(use); return { tell() {}, stop: async () => {} } } }
  const ais: Ais = { handlers: {} as Ais["handlers"], look: async () => {}, list: () => [], why: () => "", onOff: () => () => {}, pick: () => ({ brain }), heard() {}, onRoom: () => () => {}, close() {} }
  const page = { name: "Settings", drawn: GEAR, words: ["Level 1-1"], url: "https://game.example/", at: [10, 10, 40, 20] as [number, number, number, number], did: { did: true, how: "press" } as object }
  const sight = (): Sight => ({
    window: { id: 1, app: "Safari", bundle: "com.apple.Safari", title: "Game", url: page.url, frame: [0, 0, 800, 600], front: true },
    scale: 1, controls: [{ mark: "1", role: "button", name: page.name, at: page.at, after: 0 }], words: page.words, more: { up: false, down: false },
  })
  const hands: Hands = {
    here: true, mac: undefined, onTold: () => () => {}, onHere: () => () => {}, onPicture: () => () => {}, close() {},
    ask: async (what: string) => {
      if (what === "press" || what === "point") pressed.push(page.name)
      return (what === "apps" ? { apps: [], browser: "com.apple.Safari" } : what === "see" ? sight() : what === "glance" ? { words: page.drawn }
        : what === "windows" ? { windows: [sight().window] } : what === "press" ? page.did : {}) as never
    },
  }
  const later = (ms: number, done: () => void) => {
    let on = ms === NOTICE
    if (on) setImmediate(() => { if (on) done() })
    return () => { on = false }
  }
  const jobs = openJobs({ home, record, private: store, hands, views, keys, ais, now: () => T, later, looked: Promise.resolve(), allow() {}, onPause: () => () => {} })
  t.after(() => { jobs.close(); views.close(); record.close(); store.close(); rmSync(home, { recursive: true, force: true }) })
  const floor = (jobs as unknown as { floor: Floor }).floor
  const quiet = async (is: () => boolean) => { for (let i = 0; i < 400 && !is(); i++) await new Promise(setImmediate) }
  const done = new Set<string>()
  const asked = () => store.list("question").find(one => one.kind === "yes" && !done.has(one.id))
  return {
    page, pressed,
    async job() {
      const had = uses.length, { job } = await jobs.handlers.ask({ words: "Play the game" })
      await quiet(() => uses.length > had)
      Object.assign(floor.job(job)!, { sight: sight(), at: 1 })
      return { use: uses.at(-1)!, end: () => jobs.handlers.stop({ job }) }
    },
    /** One press. The tick it was asked with, or undefined where it went without a question. */
    async press(use: Use, tick = false, ordinary?: boolean): Promise<{ ahead: string | undefined } | undefined> {
      const signal = new AbortController().signal, before = pressed.length
      let over = false
      const going = use("look", {}, signal).then(() => use("press", { number: 1, say: "Opening it", ...(ordinary !== undefined && { ordinary }) }, signal)).finally(() => { over = true })
      await quiet(() => over || !!asked())
      const question = asked()
      if (question) done.add(question.id)
      if (question) await jobs.handlers.answer({ question: question.id, yes: true, ...(tick && { ahead: true }) })
      await going
      assert.equal(pressed.length, before + 1, "it was pressed")
      return question && { ahead: question.ahead }
    },
  }
}

test("a press Pact is unsure of can be allowed for the rest of the job, on that site, and never where money or a confirmation is", async t => {
  const w = world(t), first = await w.job()
  assert.deepEqual(await w.press(first.use), { ahead: "Allow ordinary presses on this site for this job" })
  assert.ok(await w.press(first.use, true), "a yes without the tick allows nothing more")
  assert.equal(await w.press(first.use), undefined, "then it isn't asked")
  Object.assign(w.page, { name: "Map" })
  assert.equal(await w.press(first.use), undefined, "nor is another button there")

  Object.assign(w.page, { name: "Confirm" })
  assert.deepEqual(await w.press(first.use), { ahead: undefined })
  Object.assign(w.page, { name: "Settings", words: ["Card number", "Total $12.00"] })
  assert.deepEqual(await w.press(first.use), { ahead: undefined })
  Object.assign(w.page, { words: ["Level 1-1"], url: "https://other.example/" })
  assert.ok((await w.press(first.use))?.ahead, "another site asks")
  Object.assign(w.page, { name: "Delete", drawn: "Delete", url: "https://game.example/" })
  assert.match((await w.press(first.use))!.ahead!, /^Don't ask again/, "deleting has its own tick")

  await first.end()
  Object.assign(w.page, { name: "Map", drawn: GEAR })
  assert.ok((await w.press((await w.job()).use))?.ahead, "and the next job asks")
})

test("the AI that sees the page says whether a press is ordinary, and never where money or a confirmation is", async t => {
  const w = world(t), { use } = await w.job()
  assert.equal(await w.press(use, false, true), undefined, "an icon it calls ordinary isn't asked")
  Object.assign(w.page, { name: "I agree", drawn: "I agree" })
  assert.ok(await w.press(use, false, false), "what it says agrees to something is")
  for (const [name, words] of [["Confirm", ["Level 1-1"]], ["Send", ["Level 1-1"]], ["Map", ["Card number", "Total $12.00"]]] as const) {
    Object.assign(w.page, { name, drawn: name === "Map" ? GEAR : name, words })
    assert.ok(await w.press(use, false, true), `${name}: whatever it says`)
  }
  Object.assign(w.page, { name: "Map", drawn: "", words: ["Level 1-1"], at: [10, 900, 40, 20] })
  assert.ok((await w.press(use, false, true))?.ahead, "nor does its word count for what Pact can't look at, though theirs does")
})

test("after two yeses the same press isn't asked again, in another job too, also when Pact couldn't tell what it did", async t => {
  const w = world(t), first = await w.job()
  Object.assign(w.page, { name: "One more creature", did: { did: false, why: "unsure" } })
  assert.ok(await w.press(first.use))
  assert.ok(await w.press(first.use))
  assert.equal(await w.press(first.use), undefined)
  await first.end()
  const { use } = await w.job()
  assert.equal(await w.press(use), undefined)
  Object.assign(w.page, { name: "Confirm" })
  for (let i = 0; i < 3; i++) assert.ok(await w.press(use), "a confirmation always asks")
})
