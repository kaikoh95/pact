// When the task box asks its person's AI, and when it doesn't.
import assert from "node:assert/strict"
import { test } from "node:test"
import type { TaskAsk } from "../../service/src/contract.ts"
import { current, ghost, openTaskBox, PAUSE, sentence } from "../src/app/task-parts.ts"

const ask = (part: TaskAsk["part"], label: string, says: [string, string, string], more: Partial<TaskAsk> = {}): TaskAsk => ({ part, label, options: says.map(say => ({ say })) as TaskAsk["options"], ...more })
const ALL = [
  { ...ask("when", "By when", ["by 15 January", "this week", "by end of January"]), options: [{ say: "by 15 January", by: "2027-01-15" }, { say: "this week" }, { say: "by end of January" }] as TaskAsk["options"] },
  ask("often", "How often", ["every day", "twice a day", "every hour"]),
  ask("how", "How", ["new, from NZ shops", "new or refurbished", "any shop that ships here"]),
  ask("budget", "Budget", ["under $150", "under $200", "no limit, just tell me"]),
]

/** A box with a clock and an AI that the test moves. */
function open() {
  const sent: { words: string; tags: { part: string; say: string }[]; skipped: string[]; answer(parts: TaskAsk[] | null): void }[] = []
  let timer: { at: number; done(): void } | undefined, now = 0, stops = 0
  const box = openTaskBox({
    ask: details => new Promise(done => sent.push({ ...details, answer: parts => done(parts && { parts }) })),
    stop: () => { stops++ },
    later: (ms, done) => { const mine = timer = { at: now + ms, done }; return () => { if (timer === mine) timer = undefined } },
    changed: () => {},
  })
  return {
    box, sent, stops: () => stops,
    pass(ms: number) { now += ms; if (timer && timer.at <= now) { const due = timer; timer = undefined; due.done() } },
    async answer(parts: TaskAsk[] | null) { sent.at(-1)!.answer(parts); await new Promise(done => setImmediate(done)) },
  }
}

test("one question goes after the pause, for all the parts, and never for fewer than three words", () => {
  const at = open()
  at.box.type("Find the")
  at.pass(PAUSE)
  assert.equal(at.sent.length, 0, "two words say too little")
  at.box.type("Find the cheapest")
  at.pass(PAUSE - 1)
  assert.equal(at.sent.length, 0, "not before the pause")
  at.box.type("Find the cheapest Fitbit")
  at.pass(PAUSE - 1)
  assert.equal(at.sent.length, 0, "typing on starts the pause again")
  at.pass(1)
  assert.deepEqual(at.sent.map(({ words, tags, skipped }) => ({ words, tags, skipped })), [{ words: "Find the cheapest Fitbit", tags: [], skipped: [] }])
  at.box.type("Find the cheapest Fitbit ")
  at.pass(PAUSE)
  assert.equal(at.sent.length, 1, "a space more asks nothing")
})

test("typing on cuts the question under way, and its answer is dropped", async () => {
  const at = open()
  at.box.type("Find the cheapest Fitbit")
  at.pass(PAUSE)
  at.box.type("Find the cheapest Fitbit Air")
  assert.equal(at.stops(), 1)
  await at.answer(ALL)
  assert.equal(current(at.box.state()), undefined, "the old answer shows nothing")
  at.pass(PAUSE)
  assert.equal(at.sent.length, 2)
  await at.answer(ALL)
  assert.equal(current(at.box.state())!.part, "when")
  assert.equal(at.stops(), 1, "nothing is cut when nothing is under way")
})

test("taking an option asks nothing: the next part is already there, and the first chip is the ghost text", async () => {
  const at = open()
  at.box.type("Find the cheapest Fitbit Air")
  at.pass(PAUSE)
  await at.answer(ALL)
  for (const [part, first] of [["when", "by 15 January"], ["often", "every day"], ["how", "new, from NZ shops"], ["budget", "under $150"]] as const) {
    const row = current(at.box.state())!
    assert.equal(row.part, part)
    assert.equal(row.options.length, 3)
    assert.equal(ghost(at.box.state()), first)
    assert.equal(row.options[0].say, first)
    at.box.take(0)
    at.pass(PAUSE * 10)
  }
  assert.equal(current(at.box.state()), undefined)
  assert.equal(at.sent.length, 1, "four parts taken, and still the one question")
  assert.equal(sentence(at.box.state().words, at.box.state().tags), "Find the cheapest Fitbit Air, by 15 January, every day, new, from NZ shops, under $150")
  assert.equal(at.box.state().tags[0]!.by, "2027-01-15")

  // a tag tapped shows its three again, and taking another changes it; × opens the part again. Neither asks
  at.box.reopen("often")
  assert.deepEqual(current(at.box.state())!.options.map(option => option.say), ["every day", "twice a day", "every hour"])
  at.box.take(1)
  assert.equal(at.box.state().tags.find(tag => tag.part === "often")!.say, "twice a day")
  at.box.remove("how")
  assert.equal(current(at.box.state())!.part, "how")
  at.pass(PAUSE * 10)
  assert.equal(at.sent.length, 1)
  assert.deepEqual(at.box.picks().map(pick => [pick.part, pick.took]), [["when", "by 15 January"], ["budget", "under $150"], ["often", "twice a day"]])
})

test("skip asks once more after the pause, with what is in the box, and the chips dim meanwhile", async () => {
  const at = open()
  at.box.type("Find the cheapest Fitbit Air")
  at.pass(PAUSE)
  await at.answer(ALL)
  at.box.take(0)
  at.box.skip()
  assert.ok(at.box.state().waiting, "dimmed")
  assert.equal(ghost(at.box.state()), undefined)
  assert.equal(at.sent.length, 1, "not before the pause")
  at.pass(PAUSE)
  assert.deepEqual({ words: at.sent[1]!.words, tags: at.sent[1]!.tags, skipped: at.sent[1]!.skipped }, { words: "Find the cheapest Fitbit Air", tags: [{ part: "when", say: "by 15 January" }], skipped: ["often"] })
  await at.answer([ALL[1]!, ALL[3]!]) // the skipped part comes back all the same
  assert.ok(!at.box.state().waiting)
  assert.equal(current(at.box.state())!.part, "budget", "what was skipped is not asked again")
  assert.equal(at.sent.length, 2)
})

test("typing what was not suggested asks once more, and a plain answer is filled in as a tag without asking", async () => {
  const at = open()
  at.box.type("Order my usual groceries")
  at.pass(PAUSE)
  await at.answer([ask("when", "When", ["now", "tomorrow morning", "in 3 days"])])
  assert.equal(ghost(at.box.state()), "now")
  at.box.type("Order my usual groceries in 5 days, before lunch")
  assert.ok(at.box.state().waiting)
  assert.equal(current(at.box.state())!.part, "when", "the row stays, dimmed, until the answer")
  at.pass(PAUSE)
  assert.equal(at.sent.length, 2)
  await at.answer([ask("often", "How often", ["just once", "every week", "every 2 weeks"], { filled: true }), ALL[3]!])
  assert.deepEqual(at.box.state().tags.map(tag => [tag.part, tag.say]), [["often", "just once"]], "filled in, and tappable to change")
  assert.equal(current(at.box.state())!.part, "budget", "the chips go to the next real question")
  at.box.remove("often")
  assert.equal(current(at.box.state())!.part, "often", "taken out, it is asked like any other")
  assert.equal(at.sent.length, 2)
})

test("with no answer the box goes on as it is, and Start needs none", async () => {
  const at = open()
  at.box.type("Find the cheapest Fitbit Air")
  at.pass(PAUSE)
  await at.answer(null)
  assert.deepEqual({ ...at.box.state() }, { words: "Find the cheapest Fitbit Air", tags: [], open: [], waiting: false })
  assert.equal(sentence(at.box.state().words, []), "Find the cheapest Fitbit Air")
})
