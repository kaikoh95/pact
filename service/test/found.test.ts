import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { limits } from "../../engine/src/limits.ts"
import type { Ais } from "../src/ais.ts"
import { farJob } from "../src/all-macs.ts"
import type { Brain, Use } from "../src/brains/brain.ts"
import { NOTICE } from "../src/desktop.ts"
import { openFiles } from "../src/files.ts"
import { readFound } from "../src/found.ts"
import type { Hands } from "../src/hands.ts"
import { openJobs } from "../src/jobs.ts"
import { openKeys } from "../src/keys.ts"
import { openPrivate } from "../src/private.ts"
import { openRecord } from "../src/record.ts"
import { fits } from "../src/tools.ts"
import { openViews, storeViews } from "../src/views.ts"
import { directed, weaving } from "../src/weave.ts"

const shown = (...show: unknown[]) => readFound({ show }, 7)?.blocks

test("every block is kept as it was given", () => {
  const blocks = [
    { is: "choices", title: "Two courts", options: [{ name: "Harbour", about: "Court 3", price: "$28", more: ["7 pm"], url: "https://courts.example/a?day=1", best: "Nearest", button: "Book this" }] },
    { is: "answer", of: "The pool closes at", value: "9:00 pm", more: "Lanes stop at 8:30." },
    { is: "compare", title: "Plans", columns: [{ name: "Plan" }, { name: "A month", number: true }], rows: [{ cells: ["A", "$45"] }, { cells: ["B", "$39"], best: "Cheapest" }] },
    { is: "chart", title: "Price", as: "bars", before: "$", after: "a month", points: [{ at: "Jul", value: 229 }, { at: "Aug", value: -2.5 }], more: "Falling." },
    { is: "receipt", state: "Booked", rows: [{ name: "Court", value: "3" }] },
    { is: "list", title: "News", items: [{ title: "Late ferry", about: "From Friday", from: "Example News", url: "http://news.example/1", button: "More" }] },
    { is: "words", words: "**Bring** a racket.\nHiring is $6." },
    { is: "buttons", buttons: ["Remind me at 7 pm"] },
  ]
  assert.deepEqual(readFound({ show: blocks, from: [{ name: "The pool", url: "https://pool.example/" }] }, 7), { at: 7, from: [{ name: "The pool", url: "https://pool.example/" }], blocks })
})

test("what can't be shown is left out, and with nothing left there are only the words", () => {
  for (const show of [undefined, null, "a table", 3, {}, [], [null, 1, "x", [], {}, { is: "video" }, { is: "answer" }, { is: "choices", options: [{ price: "$1" }] }, { is: "compare", columns: [{}], rows: [{ cells: ["a"] }] }, { is: "chart", points: [{ at: "Jul", value: 1 }] }, { is: "receipt" }, { is: "list", items: "no" }, { is: "words", words: "  " }, { is: "buttons", buttons: [""] }]]) assert.equal(readFound({ show }, 7), undefined, JSON.stringify(show))
  assert.deepEqual(shown({ is: "answer", value: "9", colour: "red", send: "Pay them all" }), [{ is: "answer", value: "9" }])
  assert.deepEqual(shown({ is: "chart", as: "pie", points: [{ at: "a", value: 1 }, { at: "b", value: Number.NaN }, { at: "c", value: Infinity }, { at: "d", value: "3" }, { at: "e", value: 2 }] }), [{ is: "chart", as: "line", points: [{ at: "a", value: 1 }, { at: "e", value: 2 }] }])
  assert.deepEqual(shown({ is: "compare", columns: [{ name: "A" }, {}, { name: "C" }], rows: [{ cells: ["1"] }, { cells: ["1", "2", "3", "4"] }, { cells: [] }] }), [{ is: "compare", columns: [{ name: "A" }, { name: "" }, { name: "C" }], rows: [{ cells: ["1", "", ""] }, { cells: ["1", "2", "3"] }] }])
})

test("nothing out of sight stays in what a press would send, and card numbers are covered", () => {
  const hidden = "Book\u200b this\u202e\u{e0041}\u3164\u0007"
  assert.deepEqual(shown({ is: "choices", options: [{ name: `Harbour\n\n${hidden}`, about: "Card 4111 1111 1111 1111", button: hidden }] }), [{ is: "choices", options: [{ name: "Harbour Book this", about: "Card ••••", button: "Book this" }] }])
})

test("only a web address is kept, and one with nothing secret in it", () => {
  const item = (url: string) => (shown({ is: "list", items: [{ title: "a", url }] })![0] as { items: { url?: string }[] }).items[0]!.url
  assert.equal(item("https://shop.example/lamp?id=2"), "https://shop.example/lamp?id=2")
  for (const url of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "mailto:a@b.c", "/lamp", "shop.example", "https://ana:pw@shop.example/", `https://shop.example/${"a".repeat(limits.found.addressLetters)}`, "https://shop.example/?card=4111111111111111"]) assert.equal(item(url), undefined, url)
})

test("how much is shown is held to the platform's bounds", () => {
  const many = <T>(n: number, one: T) => Array.from({ length: n + 5 }, () => one)
  assert.equal(shown(...many(limits.found.blocks, { is: "answer", value: "9" }))!.length, limits.found.blocks)
  const [choices, buttons, words] = shown({ is: "choices", options: many(limits.found.options, { name: "n".repeat(limits.found.letters + 9), more: many(limits.found.lines, "m"), button: "b".repeat(99) }) }, { is: "buttons", buttons: many(limits.found.buttons, "Go") }, { is: "words", words: "w".repeat(limits.found.wordLetters + 1) }) as [any, any, any]
  assert.deepEqual([choices.options.length, choices.options[0].name.length, choices.options[0].more.length, choices.options[0].button.length, buttons.buttons.length, words.words.length], [limits.found.options, limits.found.letters, limits.found.lines, limits.found.buttonLetters, limits.found.buttons, limits.found.wordLetters])
})

test("a finish is taken whatever it gives to show, and its words are still needed", () => {
  for (const show of ["nonsense", 4, [{ is: "nothing" }], null]) assert.equal(fits("finish", { result: "Done", done: true, show, from: show }), true)
  assert.equal(fits("finish", { done: true, show: [] }), false)
})

test("a video with a laid out result leaves the time to read it", () => {
  const woven = weaving([{ file: "a", started: 0, seconds: 4 }], [], { started: 0 })
  const seconds = (found?: Parameters<typeof directed>[1]["found"]) => directed(woven, { asked: "x", result: "Yes.", found }).scenes.find(scene => scene.what === "result")!.seconds
  assert.ok(seconds(readFound({ show: [{ is: "words", words: "word ".repeat(40) }] }, 0)) > seconds())
})

const signal = new AbortController().signal

function world(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pact-found-"))
  mkdirSync(join(home, "files"))
  const store = openPrivate(home), views = openViews(), keys = openKeys(home, "Mac"), record = openRecord(home, keys, () => 5000)
  store.put("limits", "limits", { currency: "USD", freeCents: 0, oneCents: 10_000, monthCents: 50_000, messages: "ask", people: [], off: [], free: [] })
  store.put("me", "me", { name: "Ana", avatar: "fire", pact: "Ember", setUp: "done", paused: false })
  const uses: Use[] = []
  const brain: Brain = { id: "ai", name: "An AI", local: true, look: async () => ({}) as never, run: ({ use }) => { uses.push(use); return { tell() {}, stop: async () => {} } } }
  const ais: Ais = { handlers: {} as Ais["handlers"], look: async () => {}, list: () => [], why: () => "", onOff: () => () => {}, pick: () => ({ brain }), heard() {}, onRoom: () => () => {}, close() {} }
  const hands: Hands = { here: true, mac: undefined, onTold: () => () => {}, onHere: () => () => {}, onPicture: () => () => {}, close() {}, ask: async () => ({}) as never }
  const open = () => openJobs({ home, record, private: store, hands, views, keys, ais, now: () => 5000, later: (ms, done) => { let on = ms === NOTICE; if (on) setImmediate(() => { if (on) done() }); return () => { on = false } }, looked: Promise.resolve(), onPause: () => () => {} })
  let jobs = open()
  t.after(() => { jobs.close(); views.close(); record.close(); store.close(); rmSync(home, { recursive: true, force: true }) })
  const started = async (count: number) => { for (let i = 0; i < 200 && uses.length < count; i++) await new Promise(setImmediate); return uses[count - 1]! }
  const view = (id: string) => storeViews(openViews(), { record, private: store, files: openFiles() }).job(id)!
  return {
    store, view, started,
    get jobs() { return jobs },
    restart() { jobs.close(); jobs = open() },
    finish: async (use: Use, job: string, more: Record<string, unknown>) => { if (more.done !== false) await use("plan", { title: "Court", steps: ["Look"], goal: "A court is named" }, signal); await use("finish", { result: "Court 3 is free.", done: true, shows: "The page says so", ...more }, signal); await jobs.settled(job) },
  }
}

const SHOW = [{ is: "answer", value: "Court 3" }, { is: "buttons", buttons: ["Book this"] }]

test("finish keeps what there is to show with the job, and a bad one leaves the words", async t => {
  const { jobs, started, finish, store, view } = world(t)
  const first = (await jobs.handlers.ask({ words: "Find a court" })).job
  await finish(await started(1), first, { show: SHOW, from: [{ name: "Courts", url: "https://courts.example/" }] })
  assert.deepEqual(store.get("job", first)!.found, { at: 5000, from: [{ name: "Courts", url: "https://courts.example/" }], blocks: SHOW })
  assert.deepEqual([view(first).found, view(first).went, view(first).result], [store.get("job", first)!.found, undefined, "Court 3 is free."])
  assert.deepEqual(farJob(view(first), { id: "mini", name: "Mac mini", reach: "here" }).found, view(first).found)
  const second = (await jobs.handlers.ask({ words: "Find a pool" })).job
  await finish(await started(2), second, { show: "a picture" })
  assert.deepEqual([store.get("job", second)!.state, store.get("job", second)!.result, store.get("job", second)!.found, view(second).found], ["done", "Court 3 is free.", undefined, undefined])
})

test("what was paid stands with what is shown, and both go when the job goes on", async t => {
  const w = world(t)
  const job = (await w.jobs.handlers.ask({ words: "Book a court" })).job
  await w.started(1)
  w.jobs.close()
  w.store.put("job", job, { ...w.store.get("job", job)!, went: [{ meaning: "pay", money: { cents: 2800, currency: "USD" }, place: "Harbour", result: "done" }], effort: { ways: [], blocked: true } }, job)
  w.restart()
  await w.jobs.handlers.carryOn({ job })
  await w.finish(await w.started(2), job, { done: false, missing: "print it", show: SHOW })
  const view = w.view(job)
  assert.match(view.went!, /^It didn't work\. \$28(\.00)? was already paid at Harbour\.$/)
  assert.ok(view.found && view.result!.startsWith(view.went!))
  await w.jobs.handlers.say({ job, words: "Try the other one" })
  assert.deepEqual([w.store.get("job", job)!.found, w.store.get("job", job)!.wentSaid, w.view(job).found], [undefined, undefined, undefined])
})
