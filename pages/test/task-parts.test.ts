import assert from "node:assert/strict"
import { test } from "node:test"
import type { TaskAsk } from "../../service/src/contract.ts"
import { promised, startTask, told } from "../src/app/start-task.ts"
import { current, ghost, openTaskBox, PAUSE, sentence, type Tag } from "../src/app/task-parts.ts"

const ask = (part: TaskAsk["part"], label: string, says: [string, string, string], more: Partial<TaskAsk> = {}): TaskAsk => ({ part, label, options: says.map(say => ({ say })) as TaskAsk["options"], ...more })
const JAN_15 = new Date(2027, 0, 15, 23, 59).getTime()
const ALL = [
  { ...ask("when", "By when", ["by 15 January", "this week", "by end of January"]), options: [{ say: "by 15 January", by: JAN_15 }, { say: "this week" }, { say: "by end of January" }] as TaskAsk["options"] },
  ask("often", "How often", ["every day", "twice a day", "every hour"]),
  ask("how", "How", ["new, from NZ shops", "new or refurbished", "any shop that ships here"]),
  ask("budget", "Budget", ["under $150", "under $200", "no limit, just tell me"]),
]

function open() {
  const sent: { words: string; tags: { part: string; say: string }[]; skipped: string[]; id: string; answer(parts: TaskAsk[] | null): void }[] = []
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

test("each part shows as it lands, placeholders stand for what is on its way, and typing on cancels all of it", async () => {
  const at = open()
  at.box.type("Find the cheapest Fitbit")
  assert.equal(at.box.state().asking, null, "nothing is asked during the pause")
  at.pass(PAUSE)
  assert.equal(at.box.state().asking, "when", "placeholders for the first part, from the moment it is asked")
  const first = at.sent[0]!.id
  at.box.landed("another window's", [ALL[0]!])
  assert.equal(current(at.box.state()), undefined)
  at.box.landed(first, [ALL[0]!])
  assert.equal(current(at.box.state())!.part, "when")
  assert.equal(ghost(at.box.state()), "by 15 January", "the first row is ready to take while the rest is on its way")
  assert.equal(at.box.state().asking, null)
  at.box.take(0)
  assert.equal(at.box.state().asking, "often", "taken before the next part is here: its placeholders show")
  at.box.landed(first, [ALL[0]!, ALL[1]!])
  assert.equal(current(at.box.state())!.part, "often")

  at.box.type("Find the cheapest Fitbit Air")
  assert.equal(at.stops(), 1, "the one under way is stopped")
  assert.equal(at.box.state().asking, null, "and the placeholders go until the next pause")
  at.box.landed(first, ALL)
  await at.answer(ALL)
  assert.deepEqual(at.box.state().open.map(one => one.part), ["often"], "nothing more of the old answer lands")
  at.pass(PAUSE)
  assert.equal(at.box.state().asking, "often")
  assert.notEqual(at.sent[1]!.id, first)
  await at.answer(ALL.slice(1))
  assert.deepEqual([current(at.box.state())!.part, at.box.state().asking, at.box.state().waiting], ["often", null, false])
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
  assert.equal(at.box.state().tags[0]!.by, JAN_15)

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
  await at.answer([ALL[1]!, ALL[3]!])
  assert.ok(!at.box.state().waiting)
  assert.equal(current(at.box.state())!.part, "budget", "what was skipped is not asked again")
  assert.equal(at.sent.length, 2)
})

test("typing what was not suggested asks once more, and a plain answer is filled in as a tag without asking", async () => {
  const at = open()
  at.box.type("Order my usual groceries")
  at.pass(PAUSE)
  await at.answer([ask("when", "When to run task", ["now", "tomorrow morning", "in 3 days"])])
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
  assert.deepEqual({ ...at.box.state() }, { words: "Find the cheapest Fitbit Air", tags: [], open: [], waiting: false, asking: null, place: true })
  assert.equal(sentence(at.box.state().words, []), "Find the cheapest Fitbit Air")
})

const tag = (part: Tag["part"], say: string, more: Partial<Tag> = {}): Tag => ({ part, say, label: part, options: [{ say }, { say }, { say }], ...more })
const NINE = new Date(2027, 0, 5, 9, 0).getTime()
function mac() {
  const sent: [string, any][] = []
  return { sent, ask: async (command: string, details: unknown) => (sent.push([command, details]), command === "promise" ? { promise: "p1", sentence: "", first: NINE } : command === "ask" ? { job: "j1" } : undefined) }
}

test("a promise gets only the checked meanings of the tags: a date, a rhythm as the engine holds it, cents, and tell from the words", () => {
  const twice = { each: "hour", n: 12 } as const
  assert.deepEqual(
    promised({ what: "Find the cheapest Fitbit Air. Tell me when it's under $150.", tags: [tag("when", "by 15 January", { by: JAN_15 }), tag("often", "twice a day", { every: twice }), tag("how", "new, from NZ shops"), tag("budget", "under $150", { cents: 15000 })] }),
    { give: { what: "Find the cheapest Fitbit Air, new, from NZ shops", by: JAN_15, every: twice, tell: "it's under $150", budgetCents: 15000 } },
  )
  assert.deepEqual(
    promised({ what: "Tidy my downloads", tags: [tag("when", "tomorrow morning", { first: NINE }), tag("often", "every Monday", { every: { each: "week", day: 1 } })] }),
    { give: { what: "Tidy my downloads", every: { each: "week", day: 1 }, first: NINE } },
  )
  assert.deepEqual(promised({ what: "Watch the queue", tags: [tag("often", "every 10 minutes", { every: { each: "minute", n: 10 } })] }), { give: { what: "Watch the queue", every: { each: "minute", n: 10 } } })
  assert.deepEqual(promised({ what: "Send the invoice", tags: [tag("when", "tomorrow morning", { first: NINE }), tag("often", "just once")] }), { give: { what: "Send the invoice", by: NINE, first: NINE } })
  assert.equal(promised({ what: "Watch the price", tags: [tag("when", "by 15 January", { by: JAN_15 }), tag("budget", "under $150", { cents: 15000 })], mostCents: 9000 })!.give.budgetCents, 9000)
})

test("words alone never reach the promise command: a rhythm that wasn't checked on the Mac is never sent", async () => {
  const words = [tag("when", "by 15 January"), tag("often", "every hour"), tag("budget", "under $150")]
  assert.equal(promised({ what: "Watch the price", tags: words }), undefined)
  const job = mac()
  assert.deepEqual(await startTask({ what: "Watch the price", tags: words }, job.ask), { job: "j1" })
  assert.deepEqual(job.sent, [["ask", { words: "Watch the price, by 15 January, every hour, under $150" }]])
  const dated = mac()
  await startTask({ what: "Watch the price", tags: [tag("when", "by 15 January", { by: JAN_15 }), tag("often", "every hour")] }, dated.ask)
  assert.deepEqual(dated.sent, [["promise", { what: "Watch the price", by: JAN_15 }]])
  const paid = mac()
  await startTask({ what: "Order my usual groceries", tags: [tag("budget", "under $150", { cents: 15000 })] }, paid.ask)
  assert.deepEqual(paid.sent, [["ask", { words: "Order my usual groceries, under $150", mostCents: 15000 }]])
})

test("a promise is started with its one command, and says which job it is and when it looks first", async () => {
  const at = mac()
  const got = await startTask({ what: "Find the cheapest Fitbit Air", tags: [tag("when", "by 15 January", { by: JAN_15 }), tag("often", "every hour", { every: { each: "hour" } })] }, at.ask)
  assert.deepEqual(got, { job: "p1", promise: { first: NINE } })
  assert.deepEqual(at.sent, [["promise", { what: "Find the cheapest Fitbit Air", by: JAN_15, every: { each: "hour" } }]])
})

test("a part the words already say is understood, and not said twice", async () => {
  const typed = { what: "Check the passport office queue every 10 minutes today", tags: [tag("when", "today", { by: JAN_15 }), tag("often", "every 10 minutes", { every: { each: "minute", n: 10 } }), tag("how", "on the official website")] }
  assert.deepEqual(promised(typed), { give: { what: "Check the passport office queue every 10 minutes today, on the official website", by: JAN_15, every: { each: "minute", n: 10 } } })
  assert.equal(sentence(typed.what, typed.tags), "Check the passport office queue every 10 minutes today, on the official website")
})

test("tell comes from the words, and the task is what stands before it", () => {
  assert.deepEqual(told("Find the cheapest Fitbit Air and tell me when it is under $150."), { what: "Find the cheapest Fitbit Air", tell: "it is under $150" })
  assert.deepEqual(told("Watch the PS5 price, let me know as soon as it drops"), { what: "Watch the PS5 price", tell: "it drops" })
  assert.deepEqual(told("Tell me when the PS5 is under $600"), { what: "Tell me when the PS5 is under $600", tell: "the PS5 is under $600" })
  assert.deepEqual(told("Tell me a joke"), { what: "Tell me a joke" })
})

test("the place for suggestions is there from the first question on, through skip, none and typing on, until the box is empty", async () => {
  const at = open(), place = () => at.box.state().place
  at.box.type("Find the cheapest Fitbit")
  assert.equal(place(), false, "not while they still write the first words")
  at.pass(PAUSE)
  assert.equal(place(), true)
  await at.answer([ALL[3]!])
  at.box.skip()
  assert.equal(place(), true, "skipped")
  at.pass(PAUSE)
  await at.answer([])
  assert.deepEqual([place(), current(at.box.state()), at.box.state().waiting], [true, undefined, false], "none")
  at.box.type("Find the cheapest Fitbit Air")
  assert.equal(place(), true, "typing on")
  at.pass(PAUSE)
  await at.answer([ALL[0]!])
  at.box.take(0)
  assert.deepEqual([place(), current(at.box.state()), at.box.state().waiting], [true, undefined, false], "the last chip taken")
  at.box.type("Find")
  assert.equal(place(), true)
  at.box.type("")
  assert.equal(place(), true, "a tag is still there")
  at.box.clear()
  assert.equal(place(), false)
})
