// The group's yes, from end to end: a whole service for each person, with its own page, pretend hands and AI, and the
// meeting point between them in Cloudflare's local tool.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { after, before, test, type TestContext } from "node:test"
import type { Kept, Proof } from "../../engine/src/types.ts"
import { roomSays, verdict } from "../../engine/src/verify.ts"
import { startLocal, type Local } from "../../relay/test/local.ts"
import { answers } from "../src/brief.ts"
import { control, entries, number, pact, pretendHands, puppet, type Page } from "./scripted.ts"

let meeting: Local
before(async () => { meeting = await startLocal() })
after(async () => {
  await meeting?.stop()
  meeting?.remove()
})

export const SHOP = "https://shop.example/lamp"
const lamp = (price = "$31.00"): Page => ({
  title: "Lamp C",
  controls: [control("button", "Buy now", { at: [200, 300, 120, 40] })],
  words: ["Lamp C", price, "Order total", price],
})

/** These people, each on a Mac of their own, in one circle that the first started. */
export async function friends(t: TestContext, names: string[], pages: Record<string, () => Page> = {}, dishonest?: Parameters<typeof pact>[1] extends infer O ? O extends { dishonest?: infer D } ? D : never : never) {
  const people = []
  for (const name of names) {
    const ai = puppet(), hands = pretendHands(pages)
    const it = await pact(t, { brains: [ai.brain], hands, portal: meeting.at, name: false, ...names[people.length] === "Ben" && { dishonest } })
    await it.window.ask("me", { name })
    await it.window.ask("limits", { currency: "USD", oneCents: 10_000, monthCents: 50_000 })
    people.push({ ...it, ai, name })
  }
  return { people, ...await friends.join({ people }, "Friends") }
}

/** One more circle of these, started by the first. */
friends.join = async (f: { people: { name: string; window: Awaited<ReturnType<typeof pact>>["window"] }[] }, name: string) => {
  const { people } = f, [starter] = people
  const { circle } = await starter!.window.ask("newCircle", { name, me: { name: starter!.name, avatar: "fire" } })
  const mine = (all: import("../src/contract.ts").Circle[]) => all.find(c => c.id === circle)
  await starter!.window.view("circles", mine)
  const ids: Record<string, string> = {}
  for (const [i, who] of people.entries()) {
    if (!i) continue
    const { code } = await starter!.window.ask("invite", { circle })
    await who.window.ask("joinCircle", { code, me: { name: who.name, avatar: "fire" } })
    const asking = await starter!.window.view("circles", all => mine(all)?.asks?.length)
    await starter!.window.ask("letIn", { circle, id: mine(asking)!.asks![0]!.id, yes: true })
    for (const one of people.slice(0, i + 1)) await one.window.view("circles", all => mine(all)?.people.length === i + 1)
  }
  for (const one of mine(await starter!.window.view("circles"))!.people) ids[one.name] = one.id
  return { circle, ids }
}

/** The first of them opens a room with everyone, and everyone joins. */
export async function open(f: Awaited<ReturnType<typeof friends>>, rule: { by: "all" } | { by: "most" } | { by: "leader"; leader: string } = { by: "all" }, by = f.people[0]!) {
  const opener = by, others = f.people.filter(p => p !== by)
  const { room } = await opener!.window.ask("openRoom", { circle: f.circle, words: "A lamp for the hall", people: others.map(p => f.ids[p.name]!), rule, minutes: 120 })
  for (const who of others) {
    await who.window.view(`room/${room}`)
    await who.window.ask("room", { id: room, join: true })
  }
  for (const who of f.people) await who.window.view(`room/${room}`, r => r.people.every(p => p.state === "in"))
  return room
}

test("a job asked for in a room is one's own, and the room's view shows it to nobody else", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben"])
  const [ana, ben] = f.people
  const room = await open(f)
  await assert.rejects(ana!.window.ask("ask", { words: "Find a lamp", room: "no-such" }), /Join that room first/)
  const { job } = await ana!.window.ask("ask", { words: "Find a lamp", room })
  const view = await ana!.window.view(`room/${room}`, r => r.mine.jobs.length)
  assert.deepEqual([view.mine.jobs[0]!.id, view.mine.jobs[0]!.room], [job, room])
  assert.deepEqual((await ben!.window.view(`room/${room}`)).mine, { jobs: [], shares: {} })
  await ben!.window.ask("room", { id: room, leave: true })
  await assert.rejects(ben!.window.ask("ask", { words: "Find a lamp", room }), /Join that room first|over/)
})

type Friends = Awaited<ReturnType<typeof friends>>

/** The first person's Pact is in the shop, at the point of buying, for this room. */
async function atTheShop(f: Friends, room: string, say = "Lamp C arrives Friday.") {
  const [ana] = f.people
  const runs = ana!.ai.brain.runs.length
  const { job } = await ana!.window.ask("ask", { words: "Buy the lamp", room })
  await ana!.ai.brain.ran(runs + 1)
  const got = await ana!.ai.call("open", { address: SHOP, say: "Opening the shop" })
  const bought = ana!.ai.call("press", { number: number(got, 'button "Buy now"'), say })
  const before = ana!.hands.count("press")
  const orders = () => ana!.hands.count("press") - before
  /** Ana's question of this kind, once it stands. */
  const question = async (title: RegExp) => (await ana!.window.view(`job/${job}`, j => j.questions.some(q => title.test(q.title)))).questions.find(q => title.test(q.title))!
  const press = async (title: RegExp = /^Pay/) => ana!.window.ask("answer", { question: (await question(title)).id, yes: true })
  const view = (who: Friends["people"][number], ready: (step: import("../src/contract.ts").GroupQuestion) => unknown = () => true) =>
    who.window.view(`room/${room}`, r => r.steps.length && ready(r.steps.at(-1)!)).then(r => r.steps.at(-1)!)
  const vote = async (who: Friends["people"][number], yes = true) => {
    const step = await view(who, q => q.state === "waiting" || q.state === "yes")
    await who.window.ask("vote", { room, step: step.step, yes })
  }
  return { job, bought, orders, question, press, view, vote }
}
const pause = (ms: number) => new Promise(done => setTimeout(done, ms))

test("in the shop, five people: Ana presses once, nothing is ordered before the fifth yes, and then once", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben", "Chi", "Dee", "Eli"], { [SHOP]: () => lamp() })
  const [ana, ...others] = f.people
  const room = await open(f)
  const s = await atTheShop(f, room)
  const card = await s.question(/^Pay/)
  assert.equal(card.kind, "room")
  assert.equal(card.title, "Pay $31.00?")
  assert.equal(card.yes, "Ask the room, then pay")
  assert.deepEqual(card.lines, ["shop.example", "The button says “Buy now”", "“Lamp C arrives Friday.”"])
  await pause(300)
  for (const who of others) assert.equal((await who.window.view(`room/${room}`)).steps.length, 0, "nobody is asked before her press")
  await s.press()
  for (const [i, who] of others.slice(0, 3).entries()) {
    await s.vote(who)
    await s.question(new RegExp(`^Waiting for ${3 - i} of 5`))
  }
  assert.equal(s.orders(), 0)
  const asked = await s.view(others[3]!)
  assert.deepEqual([asked.title, asked.lines], ["Pay $31.00?", card.lines])
  assert.ok(!JSON.stringify(asked).includes("limit"), "never a limit")
  await s.vote(others[3]!)
  await s.bought
  assert.equal(s.orders(), 1)
  assert.equal(s.orders(), 1)
  const job = await ana!.window.view(`job/${s.job}`, j => j.questions.length === 0)
  assert.ok(job.proof.ok)
  for (const who of f.people) await s.view(who, q => q.state === "done")
})

test("whose no: the room's is told as the room's, and one's own as one's own", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben"], { [SHOP]: () => lamp() })
  const [ana, ben] = f.people
  const room = await open(f)
  const s = await atTheShop(f, room)
  await s.press()
  await s.vote(ben!, false)
  await s.bought
  assert.equal(s.orders(), 0)
  const job = await ana!.window.view(`job/${s.job}`, j => j.steps.at(-1)?.state === "refused")
  assert.equal(job.steps.at(-1)!.reason, "The room said no")
  assert.ok(job.why.some(line => /room said no/i.test(line.words)), JSON.stringify(job.why))
  const second = await atTheShop(f, room)
  await ana!.window.ask("answer", { question: (await second.question(/^Pay/)).id, yes: false })
  await second.bought
  assert.equal((await ana!.window.view(`job/${second.job}`, j => j.steps.at(-1)?.state === "refused")).steps.at(-1)!.reason, "You said no")
  assert.equal((await ben!.window.view(`room/${room}`)).steps.length, 1, "the room was asked once")
})

test("most of four: two yes and two no is no order, three yes with Ana's is one", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben", "Chi", "Dee"], { [SHOP]: () => lamp() })
  const [ana, ben, chi, dee] = f.people
  const room = await open(f, { by: "most" })
  const split = await atTheShop(f, room)
  await split.press()
  await split.vote(ben!)
  await split.vote(chi!, false)
  await split.vote(dee!, false)
  await split.bought
  assert.equal(split.orders(), 0)
  await ana!.window.ask("stop", { job: split.job })
  const three = await atTheShop(f, room)
  await three.press()
  await three.vote(ben!)
  await three.vote(chi!)
  await three.bought
  assert.equal(three.orders(), 1)
})

test("the price changes after three of five said yes: none of those count, and all are asked again, Ana first", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben", "Chi"], { [SHOP]: () => lamp() })
  const [ana, ben, chi] = f.people
  const room = await open(f)
  const s = await atTheShop(f, room)
  await s.press()
  await s.vote(ben!)
  const window = [...ana!.hands.windows.values()][0]!
  window.words = ["Lamp C", "$33.00", "Order total", "$33.00"]
  ana!.hands.tell({ told: "changed", window: window.window.id })
  const again = await s.question(/^Pay \$33\.00\?/)
  assert.equal(s.orders(), 0)
  assert.equal((await chi!.window.view(`room/${room}`, r => r.steps[0]?.state === "ended")).steps[0]!.why, "changed")
  assert.equal((await chi!.window.view(`room/${room}`)).steps.length, 1, "nothing new before Ana has said")
  await ana!.window.ask("answer", { question: again.id, yes: true })
  const next = await s.view(ben!, q => q.title === "Pay $33.00?" && Object.keys(q.answers).length) // her yes comes right after the question
  assert.deepEqual(Object.keys(next.answers), [f.ids.Ana])
  // and after the last yes, before it is pressed
  await s.vote(ben!)
  ana!.hands.on("see", (details, usual) => ({ ...usual(), words: ["Lamp C", "$35.00", "Order total", "$35.00"] }))
  await s.vote(chi!)
  await s.question(/^Pay \$35\.00\?/)
  assert.equal(s.orders(), 0)
  await s.press()
  await s.view(ben!, q => q.title === "Pay $35.00?")
  await s.vote(ben!)
  await s.vote(chi!)
  await s.bought
  assert.equal(s.orders(), 1)
  assert.equal(s.orders(), 1)
})

test("take it back while they are asked: no order, and the room sees that Ana's Pact took it back", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben"], { [SHOP]: () => lamp() })
  const [ana, ben] = f.people
  const room = await open(f)
  const s = await atTheShop(f, room)
  await s.press()
  const waiting = await s.question(/^Waiting for 1 of 2/)
  assert.deepEqual([waiting.yes, waiting.no], ["", "Take it back"])
  await s.view(ben!)
  await ana!.window.ask("answer", { question: waiting.id, yes: false })
  await s.bought
  assert.equal(s.orders(), 0)
  assert.equal((await s.view(ben!, q => q.state === "ended")).why, "withdrawn")
  assert.equal((await ana!.window.view(`job/${s.job}`, j => j.steps.at(-1)?.state === "refused")).steps.at(-1)!.reason, "You took it back")
})

test("signing in asks only its owner", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben"], { [SHOP]: () => ({ title: "Sign in", controls: [control("button", "Sign in")], words: ["Sign in"] }) })
  const [ana, ben] = f.people
  const room = await open(f)
  const { job } = await ana!.window.ask("ask", { words: "Sign in", room })
  const got = await ana!.ai.call("open", { address: SHOP, say: "Opening" })
  void ana!.ai.call("press", { number: number(got, 'button "Sign in"'), say: "Signing in" })
  const card = (await ana!.window.view(`job/${job}`, j => j.questions.length)).questions[0]!
  assert.deepEqual([card.kind, card.title], ["yes", "Sign in?"])
  assert.equal((await ben!.window.view(`room/${room}`)).steps.length, 0)
})

test("what Pact remembers in a room stays with that circle, and nothing from outside comes in", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben"])
  const [ana] = f.people
  const room = await open(f)
  const brief = async (words: string, more: { room?: string } = {}) => {
    const runs = ana!.ai.brain.runs.length
    const { job } = await ana!.window.ask("ask", { words, ...more })
    await ana!.ai.brain.ran(runs + 1)
    return { job, text: ana!.ai.brain.runs.at(-1)!.brief }
  }
  /** What is remembered is said in that job, and then the job is put away. */
  const remember = async (job: string, words: string) => {
    assert.equal((await ana!.ai.call("remember", { words })).words, answers.remembered)
    await ana!.window.ask("stop", { job })
  }
  await remember((await brief("I like tea")).job, "I like tea")
  const inside = await brief("I like brass better than black", { room })
  assert.ok(!inside.text.includes("tea"), "what was said outside circles isn't brought in")
  await remember(inside.job, "I like brass better than black")
  const next = await brief("A lamp", { room })
  assert.ok(next.text.includes("brass"))
  await ana!.window.ask("stop", { job: next.job })
  // another circle of the same two
  const family = await friends.join(f, "Family")
  const { room: other } = await ana!.window.ask("openRoom", { circle: family.circle, words: "Home", people: [family.ids.Ben!], rule: { by: "all" }, minutes: 60 })
  await f.people[1]!.window.view(`room/${other}`)
  await f.people[1]!.window.ask("room", { id: other, join: true })
  await ana!.window.view(`room/${other}`, r => r.people.every(p => p.state === "in"))
  const elsewhere = await brief("A lamp at home", { room: other })
  assert.ok(!elsewhere.text.includes("brass") && !elsewhere.text.includes("tea"))
  await ana!.window.ask("stop", { job: elsewhere.job })
  const last = await brief("A lamp")
  assert.ok(last.text.includes("tea") && !last.text.includes("brass"), "and outside, nothing from a circle")
})

test("a crash right after the press: unknown for everyone, one order, and not tried again", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben"], { [SHOP]: () => lamp() })
  const [ana, ben] = f.people
  const room = await open(f)
  const s = await atTheShop(f, room)
  ana!.hands.on("press", () => new Promise<never>(() => {}))
  await s.press()
  await s.vote(ben!)
  await ana!.hands.heard("press")
  await ana!.close()
  const back = await pact(t, { home: ana!.home, portal: meeting.at, name: false })
  for (const window of [ben!.window, back.window]) {
    await window.view(`room/${room}`, r => r.steps[0]?.state === "unknown")
  }
  await pause(500)
  assert.equal(s.orders() + back.hands.count("press"), 1)
  const done = entries(ana!.home, s.job).flatMap(e => e.event.body.kind === "action.done" ? [e.event.body.result] : [])
  assert.deepEqual(done, ["done", "unknown"], "the shop was opened, and nobody knows of the press")
})

test("nobody presses early: while \"begun\" isn't back from the Mac that keeps the order, nothing is ordered", { timeout: 60_000 }, async t => {
  // Ben's Mac keeps the order, and keeps back that Ana's Pact has begun
  const f = await friends(t, ["Ana", "Ben"], { [SHOP]: () => lamp() }, { drops: event => event.body.kind === "step.begun" })
  const [ana, ben] = f.people
  const room = await open(f, { by: "all" }, ben!)
  const s = await atTheShop(f, room)
  await s.press()
  const from = Date.now()
  await s.vote(ben!)
  const got = await s.bought
  assert.ok(Date.now() - from >= 10_000)
  assert.match(got.words, /Ben’s Mac hasn’t answered\. Nothing was done\./)
  assert.equal(s.orders(), 0)
  assert.equal((await s.view(ben!, q => q.state === "ended")).why, "withdrawn")
  await ana!.window.view(`job/${s.job}`, j => j.questions.length === 0)
})

test("take it back after the last yes and before it begins: no order, and the room sees it", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben"], { [SHOP]: () => lamp() })
  const [ana, ben] = f.people
  const room = await open(f)
  const s = await atTheShop(f, room)
  await s.press()
  await s.view(ben!)
  // Ana's Mac takes its time over reading the page again
  let release!: () => void
  const slow = new Promise<void>(done => { release = done })
  const before = ana!.hands.count("see")
  ana!.hands.on("see", async (_, usual) => { await slow; return usual() })
  await s.vote(ben!)
  await ana!.hands.heard("see", before + 1)
  const waiting = await s.question(/^Waiting for/)
  await ana!.window.ask("answer", { question: waiting.id, yes: false })
  release()
  await s.bought
  assert.equal(s.orders(), 0)
  assert.equal((await s.view(ben!, q => q.state === "ended")).why, "withdrawn")
  assert.equal((await ana!.window.view(`job/${s.job}`, j => j.steps.at(-1)?.state === "refused")).steps.at(-1)!.reason, "You took it back")
})

test("checked: one's own can't be, and one wrong outweighs two right", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben", "Chi", "Dee"], { [SHOP]: () => lamp() })
  const [ana, ben, chi, dee] = f.people
  const room = await open(f)
  const s = await atTheShop(f, room)
  await s.press()
  for (const who of [ben!, chi!, dee!]) await s.vote(who)
  await s.bought
  const { step } = await s.view(ana!, q => q.state === "done")
  await assert.rejects(ana!.window.ask("check", { room, step, right: true }))
  for (const [who, right] of [[ben!, true], [chi!, false], [dee!, true]] as const) {
    await s.view(who, q => q.state === "done")
    await who.window.ask("check", { room, step, right })
  }
  for (const who of f.people) {
    const seen = await s.view(who, q => Object.keys(q.checked).length === 3)
    assert.equal(seen.disputed, true)
  }
})

test("while the Mac that keeps the order sleeps, a job of one's own goes on", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben"], { [SHOP]: () => lamp() })
  const [ana, ben] = f.people
  const room = await open(f)
  await ana!.close()
  await ben!.window.view(`room/${room}`, r => /Waiting for Ana’s Mac/.test(r.trouble?.words ?? ""))
  const { job } = await ben!.window.ask("ask", { words: "Buy the lamp" })
  await ben!.ai.brain.ran(1)
  const got = await ben!.ai.call("open", { address: SHOP, say: "Opening the shop" })
  const bought = ben!.ai.call("press", { number: number(got, 'button "Buy now"'), say: "Buying it" })
  const card = (await ben!.window.view(`job/${job}`, j => j.questions.length)).questions[0]!
  await ben!.window.ask("answer", { question: card.id, yes: true })
  await bought
  assert.equal(ben!.hands.count("press"), 1)
})

test("while the room has it nothing is needed from them: the job is waiting and says for how many", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben", "Chi"], { [SHOP]: () => lamp() })
  const [ana, ben, chi] = f.people
  const room = await open(f)
  const s = await atTheShop(f, room)
  await s.press()
  const at = async (line: string) => {
    const job = await ana!.window.view(`job/${s.job}`, j => j.line === line)
    assert.equal(job.state, "waiting")
    assert.equal(job.questions.at(-1)!.no, "Take it back", "it can still be taken back where the job is")
    const now = await ana!.window.view("now", n => n.jobs.some(one => one.id === s.job && one.line === line))
    assert.deepEqual(now.asks, [], "nothing needs them")
  }
  await at("Waiting for 2 of 3")
  await s.vote(ben!)
  await at("Waiting for 1 of 3")
  await s.vote(chi!)
  await s.bought
  assert.equal(s.orders(), 1)
})

const OVER = "The room is over, so nobody can say yes. Start this again outside the room."

test("the room is closed while a job waits for it: the job says so and offers to start again outside", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben"], { [SHOP]: () => lamp() })
  const [ana] = f.people
  const room = await open(f)
  const s = await atTheShop(f, room)
  await s.press()
  await s.question(/^Waiting for 1 of 2/)
  await ana!.window.ask("room", { id: room, close: true })
  const job = await ana!.window.view(`job/${s.job}`, j => j.state === "stopped")
  assert.ok(job.result?.includes(OVER), job.result)
  assert.equal(job.again, "Start this again outside the room")
  assert.deepEqual(job.questions, [])
  assert.equal(s.orders(), 0)
  const next = await ana!.window.ask("ask", { words: job.wish, after: job.id })
  assert.equal((await ana!.window.view(`job/${next.job}`)).room, undefined)
})

test("the room is over before their own press: the card goes and the job says the same", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben"], { [SHOP]: () => lamp() })
  const [ana, ben] = f.people
  const room = await open(f, { by: "all" }, ben)
  const s = await atTheShop(f, room)
  await s.question(/^Pay/)
  await ben!.window.ask("room", { id: room, close: true })
  const job = await ana!.window.view(`job/${s.job}`, j => j.state === "stopped")
  assert.ok(job.result?.includes(OVER), job.result)
  assert.equal(s.orders(), 0)
})

/** What happens while "begun" is on its way, or right after it is in: every way out says that it wasn't done. */
const ways: { name: string; held?(f: Friends, s: Shop): unknown; released?(f: Friends, s: Shop): unknown; hands?(ana: Friends["people"][number]): void }[] = [
  { name: "their limit is lowered", held: f => f.people[0]!.window.ask("limits", { oneCents: 100 }) },
  { name: "they take the window", held: (f, s) => f.people[0]!.window.ask("take", { job: s.job }) },
  { name: "they stop the job", held: (f, s) => f.people[0]!.window.ask("stop", { job: s.job }) },
  { name: "the window closes", held: f => {
    const { hands } = f.people[0]!, window = [...hands.windows.keys()][0]!
    hands.windows.delete(window)
    hands.tell({ told: "gone", window })
    return new Promise(done => setTimeout(done, 200))
  } },
  { name: "they take it back", held: async (f, s) => f.people[0]!.window.ask("answer", { question: (await s.question(/^Waiting for/)).id, yes: false }) },
  { name: "the app never takes it, and they stop the job", hands: ana => ana.hands.on("press", () => ({ did: false, why: "busy" })), released: async (f, s) => {
    await f.people[0]!.hands.heard("press", 1)
    await f.people[0]!.window.ask("stop", { job: s.job })
  } },
  { name: "the app is away, and then can't be read", hands: ana => ana.hands.on("press", () => ({ did: false, why: "away" })), released: async f => {
    const [ana] = f.people
    await ana!.hands.heard("press", 1)
    ana!.hands.on("see", () => ({}) as never) // what comes back is nothing
    await new Promise(done => setTimeout(done, 200))
    ana!.hands.tell({ told: "usable", window: [...ana!.hands.windows.keys()][0]! })
  } },
]
type Shop = Awaited<ReturnType<typeof atTheShop>>

for (const way of ways) {
  test(`begun and then not pressed: ${way.name}`, { timeout: 60_000 }, async t => {
    let release!: () => void, reached!: () => void, open_ = false
    const gate = new Promise<void>(done => { release = () => { open_ = true; done() } })
    const arrived = new Promise<void>(done => { reached = done })
    const f = await friends(t, ["Ana", "Ben"], { [SHOP]: () => lamp() }, {
      holds: event => { if (open_ || event.body.kind !== "step.begun") return; reached(); return gate },
    })
    const [ana, ben] = f.people
    const room = await open(f, { by: "all" }, ben!)
    const s = await atTheShop(f, room)
    way.hands?.(ana!)
    await s.press()
    await s.vote(ben!)
    await arrived
    await way.held?.(f, s)
    release()
    await way.released?.(f, s)
    await s.bought.catch(() => {})
    for (const who of f.people) await s.view(who, q => q.state === "failed")
    assert.equal(s.orders(), way.hands ? 1 : 0, way.hands ? "asked once, and the app did nothing" : "no order")
  })
}

test("the proof: it carries the room's part of this yes, and whoever has only the proof can check it", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben", "Chi"], { [SHOP]: () => lamp() })
  const [ana, ben, chi] = f.people
  const room = await open(f)
  // something else this group was asked, which is nobody's business in the next job's proof
  const other = await atTheShop(f, room)
  await other.press()
  await other.vote(ben!, false)
  await other.bought
  await ana!.window.ask("stop", { job: other.job })
  const s = await atTheShop(f, room)
  await s.press()
  await s.vote(ben!)
  await s.vote(chi!)
  await s.bought
  await s.view(ana!, q => q.state === "done")
  const [first, second] = (await ana!.window.view(`room/${room}`)).steps.map(q => q.step)
  const { file } = await ana!.window.ask("saveProof", { job: s.job })
  const text = readFileSync(file, "utf8"), proof = JSON.parse(text) as Proof
  const checked = verdict(proof)
  assert.equal(checked.ok, true, checked.lines.join(" "))

  const whole = proof.room!.flatMap(e => "event" in e ? [e.event.body] : [])
  const hidden = proof.room!.filter(e => !("event" in e))
  assert.ok(whole.every(body => !("step" in body) || (typeof body.step === "string" ? body.step : body.step.id) === second))
  assert.ok(hidden.length >= 3 && hidden.every(e => "step" in e && e.step === first && Object.keys(e).length === 3), "only their places")
  assert.ok(checked.lines.includes(`${hidden.length} more entries are about other things this group was asked.`), checked.lines.join(" "))
  assert.ok(!text.includes(other.job), "nothing of the other job")

  const kept = JSON.parse(readFileSync(join(ana!.home, "kept.json"), "utf8")) as Kept
  assert.match(verdict(proof, kept).lines.join(" "), /matches your kept copy/)
  assert.equal(verdict(proof, kept).ok, true)
  // a kept copy that never heard of one of them
  const bens = kept.devices.filter(d => d.id !== kept.devices[0]!.id).at(-1)!
  assert.equal(verdict(proof, { ...kept, devices: kept.devices.filter(d => d.key !== bens.key) }).ok, false)

  const changed = (change: (p: any) => void) => {
    const copy = structuredClone(proof)
    change(copy)
    return verdict(copy).ok
  }
  const inRoom = (kind: string) => (p: { room: any[] }) => p.room.find(e => e.event?.body.kind === kind).event.body
  const heard = (p: { entries: any[] }) => p.entries.find(e => e.event.body.kind === "step.heard").event.body
  // and where each record is as it was signed, the two still have to be about the same thing
  const mismatched = (change: (job: any[]) => void, room = proof.room!, copy?: Kept) => {
    const entries = structuredClone(proof.entries) as any[]
    change(entries)
    return typeof roomSays(entries, room, copy)
  }
  const of = (job: any[], kind: string) => job.find(e => e.event.body.kind === kind && (kind !== "action.asked" || e.event.body.action.step !== undefined))
  assert.equal(mismatched(() => {}), "object")
  for (const [what, change] of Object.entries<(job: any[]) => void>({
    "another action than the room was asked about": job => of(job, "action.asked").hash = "a".repeat(64),
    "another meaning": job => of(job, "action.asked").event.body.action.meaning = "send",
    "another place": job => of(job, "action.asked").event.body.action.where.site = "evil.example",
    "another amount": job => of(job, "action.asked").event.body.action.money.cents = 1,
    "heard somewhere this record never was": job => of(job, "step.heard").event.body.seen.head = "a".repeat(64),
  })) assert.equal(mismatched(change), "string", what)
  const log = kept.rooms!.at(-1)!.log
  assert.equal(mismatched(() => {}, proof.room, { ...kept, checkpoints: [{ log, n: 2, head: "a".repeat(64) }] }), "string", "the room was rewritten")

  assert.equal(changed(p => inRoom("step.answered")(p).yes = false), false, "an answer")
  assert.equal(changed(p => inRoom("step.asked")(p).step.money.cents++), false, "the amount the room read")
  assert.equal(changed(p => heard(p).yes = false), false, "what the gate heard")
  assert.equal(changed(p => delete p.room), false, "without the room's part")
  assert.equal(changed(p => p.room.pop()), true, "its last entry is one that came after")
  assert.equal(changed(p => p.room.splice(2, 1)), false, "one left out of the middle")
  assert.equal(changed(p => p.room = p.room.slice(0, p.room.findIndex((e: any) => e.event?.body.kind === "step.begun"))), false, "cut before it began")
})
