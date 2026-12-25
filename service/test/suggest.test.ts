import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import type { Brain, Quick } from "../src/brains/brain.ts"
import type { Browser, Views as Shown } from "../src/contract.ts"
import { openPrivate, type JobKept } from "../src/private.ts"
import { reachOf } from "../src/reach.ts"
import { openSuggest, shape } from "../src/suggest.ts"
import type { Views } from "../src/views.ts"

const says = (parts: Record<string, unknown>) => JSON.stringify(parts)
const three = (a: string, b: string, c: string) => [[a], [b], [c]]

const NOW = new Date(2027, 0, 1, 10, 0).getTime()
const at = (y: number, m: number, d: number, h = 23, min = 59) => new Date(y, m - 1, d, h, min).getTime()

test("a part always has three options, or it is not there", () => {
  const got = shape(says({
    when: { options: [["now"], ["right now"], ["tomorrow morning", "2027-01-02T09:00"]] }, // "now" twice
    often: { options: [["every day", "day"]] }, // too few: filled up
    how: { options: [["new"], ["used"]] }, // too few, and nothing to fill it with
    budget: { options: [["under $150", "150"], ["under $200", 200], ["no limit, just tell me"], ["under $500"]] }, // too many
  }), { now: NOW })
  assert.deepEqual(got.map(one => one.part), ["when", "often", "budget"])
  for (const one of got) assert.equal(one.options.length, 3, one.part)
  assert.deepEqual(got[0]!.options.map(option => option.say), ["now", "tomorrow morning", "in 3 days"], "now is one of the three, and later is offered")
  assert.deepEqual(got[0]!.options[1], { say: "tomorrow morning", first: at(2027, 1, 2, 9, 0) })
  assert.deepEqual(got[1]!.options, [{ say: "every day", every: { each: "day" } }, { say: "just once" }, { say: "every Monday", every: { each: "week", day: 1 } }])
  assert.deepEqual(got[2]!.options, [{ say: "under $150", cents: 15000 }, { say: "under $200", cents: 20000 }, { say: "no limit, just tell me" }])
  assert.deepEqual(shape("no JSON at all"), [])
  assert.deepEqual(shape(says({ when: { options: [["now"], ["now"], ["immediately"]] } }))[0]!.options.map(option => option.say), ["now", "tomorrow morning", "in 3 days"])
})

test("what is answered, skipped or always skipped is not asked, a day to keep at it until is By when, and the usual pick leads", () => {
  const said = says({
    when: { label: "By when", options: [["by 15 January", "2027-01-15"], ["this week", "2027-01-10"], ["by end of January", "2027-01-31"]] },
    often: { filled: true, options: [["every day", "day"], ["twice a day", "hour 12"], ["every hour", "hour"]] },
    how: { options: three("new, from NZ shops", "new or refurbished", "any shop that ships here") },
    budget: { options: three("under $150", "under $200", "no limit, just tell me") },
  })
  const got = shape(said, { have: ["how"], quiet: ["budget"], lead: { often: "Twice a day" }, now: NOW })
  assert.deepEqual(got.map(one => [one.part, one.label]), [["when", "By when"], ["often", "How often"]])
  assert.deepEqual(got[0]!.options[0], { say: "by 15 January", by: at(2027, 1, 15) })
  assert.deepEqual(got[1]!.options, [{ say: "twice a day", every: { each: "hour", n: 12 } }, { say: "every day", every: { each: "day" } }, { say: "every hour", every: { each: "hour" } }])
  assert.equal(got[1]!.filled, true)
})

test("a chip's rhythm is what the promise will do, however often, and never free words", () => {
  // from every minute to every month: all are offered, each with the rhythm the engine holds
  const offered = shape(says({ often: { options: [
    ["every 10 minutes", "minute 10"], ["every hour", "hour"], ["twice a day", "hour 12"], ["every Friday at 8:30", "week friday 08:30"], ["on the 15th", "month 15"], ["every morning", "day 08:00"],
  ] } }), { now: NOW })
  assert.deepEqual(offered[0]!.options, [{ say: "every 10 minutes", every: { each: "minute", n: 10 } }, { say: "every hour", every: { each: "hour" } }, { say: "twice a day", every: { each: "hour", n: 12 } }])
  const calendar = shape(says({ often: { options: [["every Friday at 8:30", "week friday 08:30"], ["on the 15th", "month 15"], ["every morning", "day 08:00"]] } }), { now: NOW })
  assert.deepEqual(calendar[0]!.options.map(option => option.every), [{ each: "week", day: 5, minute: 510 }, { each: "month", day: 15 }, { each: "day", minute: 480 }])
  // one that says it repeats but whose rhythm can't be read is not offered: the chip would say what the promise doesn't do
  const unread = shape(says({ often: { options: [
    ["every hour", "1 hour"], ["hourly", { each: "hour" }], ["every 2 weeks", "2 weeks"], ["every 0 minutes", "minute 0"], ["on the 31st of every month", "month 31"], ["every day at 25:00", "day 25:00"], ["twice a day"], ["week monday"], ["day 08:30"], ["only once"],
  ] } }), { now: NOW })
  assert.deepEqual(unread[0]!.options, [{ say: "only once" }, { say: "just once" }, { say: "every day", every: { each: "day" } }])
  // a date that isn't one, or has passed, and an amount that isn't one, stay words
  const loose = shape(says({
    when: { options: [["last week", "2026-12-20T09:00"], ["on the 31st", "2027-02-31"], ["at some point", "soon"]] },
    budget: { options: [["under $150", "$150"], ["cheap", "-5"], ["about a hundred", "1e2"]] },
  }), { now: NOW })
  assert.deepEqual(loose.map(one => one.options), [[{ say: "last week" }, { say: "on the 31st" }, { say: "at some point" }], [{ say: "under $150" }, { say: "cheap" }, { say: "about a hundred" }]])
})

/** An AI that answers when the test says so, and keeps what it was asked. */
function fake() {
  const asked: { words: string; signal: AbortSignal; answer(said: string): void; say?: (more: string) => void }[] = []
  let warmed = 0
  const quick: Quick = {
    uses: "small", warm() { warmed++ }, async rest() {},
    ask: (words, signal, heard) => new Promise((done, fail) => {
      signal.addEventListener("abort", () => fail(new Error("cut off")))
      asked.push({ words, signal, answer: done, ...(heard && { say: heard }) })
    }),
  }
  const brain = { id: "fake", name: "Fake", local: true, quick: () => quick } as unknown as Brain
  return { asked, warmed: () => warmed, ais: { pick: () => ({ brain }) } }
}

function open() {
  const home = mkdtempSync(join(tmpdir(), "pact-suggest-"))
  const store = openPrivate(home)
  const work: Record<string, () => unknown> = {}
  const views = { provide: (name: string, made: () => unknown) => { work[name] = made }, changed() {} } as unknown as Views
  const ai = fake()
  const suggest = openSuggest({ ais: ai.ais, private: store, views, now: () => Date.parse("2027-01-04T10:00"), later: () => () => {} })
  return {
    store, ai, ...suggest.handlers, learnings: () => work.learnings!() as Shown["learnings"], landed: () => work.suggestion!() as Shown["suggestion"],
    close() { suggest.close(); store.close(); rmSync(home, { recursive: true, force: true }) },
  }
}
const job = (id: string, wish: string, more: Partial<JobKept> = {}): JobKept => ({ id, title: wish.slice(0, 20), line: "", state: "done", wish, ai: "", control: "pact", plan: [], started: Date.parse("2027-01-02T09:00"), ...more })
const ANSWER = says({ budget: { options: three("under $200", "under $150", "no limit, just tell me") } })

test("a later question, or a stop, cuts the one before, and warming asks nothing", async () => {
  const at = open()
  try {
    assert.equal(await at.suggest({ warm: true }), null)
    assert.equal(at.ai.warmed(), 1)
    assert.equal(at.ai.asked.length, 0, "warming asks nothing")
    const first = at.suggest({ words: "Find the cheapest Fitbit Air" })
    const second = at.suggest({ words: "Find the cheapest Fitbit Air 3" })
    assert.equal(await first, null)
    assert.ok(at.ai.asked[0]!.signal.aborted && !at.ai.asked[1]!.signal.aborted)
    assert.equal(await at.suggest({ stop: true }), null)
    assert.equal(await second, null)
    assert.ok(at.ai.asked[1]!.signal.aborted)
    assert.equal(at.ai.asked.length, 2, "a stop asks nothing")
    const third = at.suggest({ words: "Find the cheapest Fitbit Air", tags: [{ part: "when", say: "by 15 January" }], skipped: ["how"] })
    at.ai.asked[2]!.answer(ANSWER)
    assert.deepEqual((await third)!.parts.map(one => one.part), ["budget"])
    assert.deepEqual(JSON.parse(at.ai.asked[2]!.words), { text: "Find the cheapest Fitbit Air", tags: [{ part: "when", say: "by 15 January" }], skipped: ["how"], now: "2027-01-04T10:00, Monday" })
  } finally { at.close() }
})

test("a part is shown only once its line is whole and valid, and an AI that answers all at once still works", async () => {
  const at = open()
  try {
    const WHEN = '{"when":{"options":[["tomorrow morning","2027-01-05T09:00"],["in 3 days","2027-01-07T09:00"],["next Monday","2027-01-11T09:00"]]}}'
    const SHORT = '{"how":{"options":[["new, from NZ shops"],["new or refurbished"]]}}' // one short of three: never shown
    const BUDGET = '{"budget":{"options":[["under $150","150"],["under $200","200"],["no limit, just tell me"]]}}'
    const asked = at.suggest({ words: "Find the cheapest Fitbit Air", id: "w:1" })
    const say = at.ai.asked[0]!.say!
    assert.deepEqual(at.landed(), { id: "w:1", parts: [] })
    say(WHEN.slice(0, 40))
    say(WHEN.slice(40))
    assert.deepEqual(at.landed().parts, [], "all its words are here, but the line isn't over")
    say(`\n${SHORT}\n${BUDGET.slice(0, 30)}`)
    assert.deepEqual(at.landed().parts.map(one => [one.part, one.options.length]), [["when", 3]], "the first row, while the rest is on its way")
    assert.equal(at.landed().parts[0]!.options[0]!.first, Date.parse("2027-01-05T09:00"), "checked here, as ever")
    say(`${BUDGET.slice(30)}\n`)
    assert.deepEqual(at.landed().parts.map(one => one.part), ["when", "budget"], "the row that isn't three is left out")
    at.ai.asked[0]!.answer(`${WHEN}\n${SHORT}\n${BUDGET}\n`)
    assert.deepEqual((await asked)!.parts, at.landed().parts)

    // a later question starts from nothing, and what the one before it says after that goes nowhere
    const next = at.suggest({ words: "Find the cheapest Fitbit Air 3", id: "w:2" })
    say(`${WHEN}\n`)
    assert.deepEqual(at.landed(), { id: "w:2", parts: [] })
    // one that says nothing until it is done: every part comes with the answer, a part a line or all as one
    at.ai.asked[1]!.answer(`${WHEN}\n${BUDGET}`)
    assert.deepEqual((await next)!.parts.map(one => one.part), ["when", "budget"])
    const whole = at.suggest({ words: "Find the cheapest Fitbit Air 4" })
    at.ai.asked[2]!.answer(ANSWER)
    assert.deepEqual((await whole)!.parts.map(one => one.part), ["budget"])
  } finally { at.close() }
})

test("what is learned goes with the question, leads the row, and with learning off nothing of it is built or sent", async () => {
  const at = open()
  try {
    at.store.put("job", "a", job("a", "Find a desk lamp under $150", { title: "Desk lamp" }), "a")
    at.store.put("job", "b", job("b", "Find headphones, under $150", { title: "Headphones" }), "b")
    assert.deepEqual(at.learnings(), { on: true, lines: [{ id: "budget", words: "You usually set a budget under $150", from: "From Desk lamp and Headphones" }] })
    const asked = at.suggest({ words: "Find the cheapest Fitbit Air" })
    at.ai.asked[0]!.answer(ANSWER)
    assert.deepEqual((await asked)!.parts[0]!.options.map(option => option.say), ["under $150", "under $200", "no limit, just tell me"], "their usual budget leads")
    assert.equal(JSON.parse(at.ai.asked[0]!.words).habits, "You usually set a budget under $150")

    await at.learn({ on: false })
    assert.deepEqual(at.learnings(), { on: false, lines: [] })
    const off = at.suggest({ words: "Find the cheapest Fitbit Air" })
    at.ai.asked[1]!.answer(ANSWER)
    assert.deepEqual((await off)!.parts[0]!.options.map(option => option.say), ["under $200", "under $150", "no limit, just tell me"])
    assert.ok(!Object.hasOwn(JSON.parse(at.ai.asked[1]!.words), "habits"), "no summary goes")
    await at.learn({ picks: [{ part: "budget", label: "Budget", shown: ["under $200"], took: "under $200" }], job: "a" })
    assert.equal(at.store.list("pick").length, 0, "and nothing is kept")
  } finally { at.close() }
})

test("forgetting a job forgets what was learned from it alone", async () => {
  const at = open()
  try {
    for (const id of ["a", "b", "c"]) {
      at.store.put("job", id, job(id, "Check the surf report"), id)
      await at.learn({ job: id, picks: [{ part: "often", label: "How often", shown: ["every day", "twice a day", "every hour"], took: "twice a day" }, { part: "budget", label: "Budget", shown: ["under $20"], skipped: true }] })
    }
    assert.deepEqual(at.learnings().lines.map(line => line.id), ["asked:a", "pick:often", "skip:budget"])
    assert.equal(at.learnings().lines[1]!.words, "For How often you usually pick “twice a day” over “every day”")
    // a part they always skip is no longer asked
    const asked = at.suggest({ words: "Check the surf report" })
    at.ai.asked[0]!.answer(ANSWER)
    assert.deepEqual((await asked)!.parts, [])

    at.store.forget("a")
    at.store.forget("b")
    assert.deepEqual(at.learnings().lines, [], "one job is no habit")
    assert.equal(at.store.list("pick").length, 2, "only the remaining job's choices are kept")

    // one line taken away stays away, and Clear all starts again from nothing
    at.store.put("job", "d", job("d", "Check the surf report"), "d")
    assert.deepEqual(at.learnings().lines.map(line => line.id), ["asked:c"])
    await at.learn({ remove: "asked:c" })
    assert.deepEqual(at.learnings().lines, [])
    at.store.put("job", "e", job("e", "Buy milk under $5"), "e")
    at.store.put("job", "f", job("f", "Buy bread under $5"), "f")
    assert.deepEqual(at.learnings().lines.map(line => line.id), ["budget"])
    await at.learn({ clear: true })
    assert.deepEqual(at.learnings(), { on: true, lines: [] })
    assert.equal(at.store.list("pick").length, 0)
  } finally { at.close() }
})

test("only the person's own windows may ask for suggestions or see what was learned", () => {
  const browser = (what: Browser["what"]): Browser => ({ id: "b", name: "A phone", what, here: true, seen: 0 })
  for (const mine of [reachOf("mine"), reachOf(browser("mine"))]) assert.ok(mine.may("suggest", { words: "x" }) && mine.may("learn", { clear: true }) && mine.view("learnings") && mine.view("suggestion"))
  for (const other of [reachOf(browser("friend")), reachOf(browser("second"))]) assert.ok(!other.may("suggest", { words: "x" }) && !other.may("learn", { clear: true }) && !other.view("learnings") && !other.view("suggestion"))
})
