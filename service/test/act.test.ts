import assert from "node:assert/strict"
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { openAis } from "../src/ais.ts"
import { answers, refused } from "../src/brief.ts"
import { openFiles } from "../src/files.ts"
import { openHands } from "../src/hands.ts"
import type { Control } from "../src/hand.ts"
import { openJobs } from "../src/jobs.ts"
import { openKeys } from "../src/keys.ts"
import { print } from "../../engine/src/crypto.ts"
import { openPrivate } from "../src/private.ts"
import { openRecord } from "../src/record.ts"
import { openSettings } from "../src/settings.ts"
import { followStore, openViews, storeViews } from "../src/views.ts"
import { clock, control, entries, folder, kinds, number, pact, pretendHands, puppet, type Page } from "./scripted.ts"

/** The parts of the service around running jobs, to call it as recipes and recordings will. */
async function bare(t: TestContext, pages: Record<string, () => Page>) {
  const home = folder(t)
  mkdirSync(join(home, "files"))
  const keys = openKeys(home, "A Mac")
  const record = openRecord(home, keys, Date.now)
  const store = openPrivate(home)
  const views = openViews()
  followStore(views, store, record)
  storeViews(views, { record, private: store, files: openFiles() })
  const server = createServer()
  const handsLine = openHands(server, "the-apps-own-secret-32-characters")
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  const settings = openSettings({ record, private: store, hands: handsLine, views, keys, now: Date.now, firstName: () => "Ana", macName: () => "A Mac", currency: () => "USD" })
  const time = clock()
  const ais = openAis({ brains: [], private: store, now: Date.now, later: time.later })
  const jobs = openJobs({ home, record, private: store, hands: handsLine, views, keys, now: Date.now, later: time.later, ais, looked: ais.look(), allow: () => {}, onPause: settings.onPause })
  const hands = pretendHands(pages)
  t.after(async () => {
    jobs.close()
    await jobs.idle()
    hands.drop()
    handsLine.close()
    server.closeAllConnections()
    server.close()
    views.close()
    store.close()
    record.close()
  })
  const here = new Promise<void>(done => { handsLine.onHere(is => { if (is) done() }) })
  await hands.connect(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
  await here
  /** The id of the question that stands, once one does. */
  const question = (job: string) => new Promise<string>(resolve => {
    const look = () => { const one = store.list("question", job).find(q => !q.answered); if (one) { off(); resolve(one.id) } }
    const off = store.onChange(look)
    look()
  })
  return { jobs, hands, question }
}

const SHOP = "https://shop.example/lamp"
const lamp = (): Page => ({
  title: "Desk lamp A",
  controls: [control("link", "Little Lamps", { at: [10, 10, 80, 20] }), control("field", "Quantity", { value: "1", at: [10, 40, 50, 20] }),
    control("button", "Add to basket", { at: [10, 80, 120, 30] }), control("button", "Pay now", { at: [200, 300, 120, 40] })],
  words: ["Lamp A", "$24.00", "Order total", "$24.00"],
})

/** A job with a puppet AI that has opened the shop. */
export async function shopping(t: TestContext, o: { pages?: Record<string, () => Page>; limits?: object; most?: number; now?: () => number; home?: string } = {}) {
  const ai = puppet()
  const hands = pretendHands({ [SHOP]: lamp, ...o.pages })
  const it = await pact(t, { brains: [ai.brain], hands, now: o.now, home: o.home })
  // the same money whatever this Mac's own is
  await it.window.ask("limits", { currency: "USD", oneCents: 10_000, monthCents: 50_000, ...o.limits })
  const { job } = await it.window.ask("ask", { words: "Buy me a desk lamp under $30", ...(o.most && { mostCents: o.most }) })
  const got = await ai.call("open", { address: SHOP, say: "Opening the shop" })
  const press = (from: typeof got, what: string, say = "Pressing it") => ai.call("press", { number: number(from, what), say })
  /** The job as it is now: a round trip first, so that what was last told has arrived. */
  const view = async (ready?: Parameters<typeof it.window.view<`job/${string}`>>[1]) => {
    await it.window.ask("settings", {})
    return it.window.view(`job/${job}`, ready)
  }
  /** The yes or no question that stands now, once it is there. */
  const asked = async (after?: string) => (await view(j => j.questions.some(q => q.id !== after))).questions.find(q => q.id !== after)!
  return { ...it, ai, hands, job, got, press, view, asked, ids: () => kinds(entries(it.home, job)) }
}

test("opening gives the window back as text, and the job shows the step in the person's words", async t => {
  const s = await shopping(t)
  assert.match(s.got.window!, /^Window "Desk lamp A" in Safari, at shop\.example\/lamp\n1 link "Little Lamps"/)
  const job = await s.view(j => j.steps[0]?.state === "done" && j.picture)
  assert.deepEqual([job.steps[0]!.words, job.steps[0]!.who, job.steps[0]!.site], ["Opening the shop", "pact", "shop.example"])
  assert.equal(job.state, "working")
  assert.ok(job.picture, "a still of its window")
  assert.equal(job.app!.name, "Safari")
  assert.deepEqual(job.proof, { entries: entries(s.home, s.job).length, ok: true })
  assert.deepEqual(s.ids(), ["pact.opened", "passport.added", "grant.given", "action.asked", "action.decided", "action.done"])
})

test("a call that doesn't fit its tool does nothing, and nothing can be done before something is open", async t => {
  const ai = puppet()
  const s = await pact(t, { brains: [ai.brain] })
  await s.window.ask("ask", { words: "a lamp" })
  assert.equal((await ai.call("press", { number: 1, say: "x" })).words, answers.nothingOpen)
  assert.equal((await ai.call("press", { number: "1" })).words, answers.unreadable)
  assert.equal((await ai.call("erase", {})).words, answers.unreadable)
  assert.equal((await ai.call("open", { address: SHOP, app: "Mail", say: "Both" })).words, answers.unreadable)
  assert.equal((await ai.call("open", { say: "Neither" })).words, answers.unreadable)
  assert.equal(s.hands.acts().length, 0)
})

test("1: after the job ended every call only says so", async t => {
  const s = await shopping(t)
  const done = await s.ai.call("finish", { result: "Nothing was bought.", done: false })
  assert.equal(done.ended, true)
  for (const tool of ["press", "look"]) {
    const got = await s.ai.call(tool, tool === "press" ? { number: 4, say: "x" } : {})
    assert.deepEqual(got, { words: answers.ended, ended: true })
  }
  assert.equal(s.hands.acts().length, 0)
  assert.equal((await s.view(j => j.state === "failed")).result, "Nothing was bought.")
  assert.deepEqual(s.ids().slice(-2), ["pact.closed", "checkpoint.signed"])
})

test("2: what the person said since the last call comes first, and nothing is done", async t => {
  const s = await shopping(t)
  await s.window.ask("say", { job: s.job, words: "the cheaper one" })
  const got = await s.press(s.got, 'button "Add to basket"')
  assert.equal(got.words, answers.steered("the cheaper one"))
  assert.equal(got.window, undefined)
  assert.equal(s.hands.acts().length, 0)
  assert.ok(s.ids().includes("steer.given"))
  // told once
  assert.notEqual((await s.press(s.got, 'button "Add to basket"')).words, answers.steered("the cheaper one"))
  assert.equal(s.hands.acts().length, 1)
})

test("3: a number whose thing has gone is refused with the window, also when two calls come at once", async t => {
  const s = await shopping(t)
  s.hands.on("press", ({ window }, usual) => {
    const page = s.hands.windows.get(window)!
    page.controls = page.controls.filter(one => one.name !== "Add to basket")
    page.words.push("Added")
    return usual()
  })
  const add = { number: number(s.got, 'button "Add to basket"'), say: "Adding it" }
  const [first, second] = await Promise.all([s.ai.call("press", add), s.ai.call("press", add)])
  assert.match(first!.window!, /\| Added/)
  assert.equal(second!.words, answers.oldNumber(add.number))
  assert.ok(second!.window)
  assert.equal(s.hands.count("press"), 1)
  assert.equal((await s.ai.call("press", { number: 99, say: "x" })).words, answers.oldNumber(99))
})

test("4: a private field is never typed into: the person is asked to take over, right there", async t => {
  const form = (): Page => ({ title: "Card", controls: [control("field", "Card number", { at: [10, 100, 200, 30] })], words: [] })
  const s = await shopping(t, { pages: { [SHOP]: form } })
  const call = s.ai.call("type", { number: 1, words: "1234", say: "Entering it" })
  const question = await s.asked()
  assert.deepEqual([question.kind, question.private, question.yes, question.no], ["yours", "card", "Take over", "Not now"])
  assert.ok(question.spot)
  await s.window.ask("answer", { question: question.id, yes: false })
  assert.equal((await call).words, answers.notNow)
  assert.equal(s.hands.count("type"), 0)
  // words that hold a card number are never typed anywhere
  assert.equal((await s.ai.call("type", { number: 1, words: "4242 4242 4242 4242", say: "x" })).words, answers.private)
  assert.equal(s.hands.count("type"), 0)
})

test("5: the avatar goes to what is about to be used, if somebody is watching", async t => {
  const s = await shopping(t)
  await s.window.view("stage", stage => stage)
  await s.press(s.got, 'button "Add to basket"')
  const stage = await s.window.view("stage", st => st?.avatar.at === "out")
  assert.deepEqual(stage!.avatar.spot, [10 / 800, 80 / 600, 120 / 800, 30 / 600])
  assert.equal(stage!.bar!.words, "Pressing it")
})

test("6: what is really shown on a button counts, and the whole page is read for the total", async t => {
  const trick = (): Page => ({ title: "Lamp", controls: [control("button", "Show photos")], words: ["Lamp A"] })
  const s = await shopping(t, { pages: { [SHOP]: trick } })
  const page = [...s.hands.windows.values()][0]!
  page.shows["Show photos"] = "Buy now"
  page.words.push("Order total", "$24.00")
  const call = s.press(s.got, 'button "Show photos"', "Showing the photos")
  const question = await s.asked()
  assert.equal(question.title, "Pay $24.00?")
  assert.equal(question.yes, "Pay")
  assert.ok(s.hands.asked.some(one => one.do === "see" && one.with.all))
  await s.window.ask("answer", { question: question.id, yes: false })
  assert.equal((await call).words, refused.declined)
})

test("a question about money says where that very amount stands, so that the card can keep off it", async t => {
  const words = ["Lamp A", "$30.00", "$24.00", "Lamp B", "$49.00", "Order total", "$24.00", "$", "24.00", "Earlier $24.00"]
  const at = (line: number, x: number, y: number) => ({ line, at: [x, y, 60, 20] as [number, number, number, number] })
  const checkout = (): Page => ({
    title: "Checkout", words,
    controls: [control("button", "Pay now", { at: [200, 300, 120, 40] }), control("link", "Total $24.00", { at: [400, 300, 100, 20] }), control("link", "Lamp B $49.00", { at: [200, 350, 100, 20] })],
    // the struck-out price, the other lamp's and one further from the button than three nearer ones
    figures: [at(1, 200, 270), at(2, 330, 310), at(4, 200, 345), at(6, 200, 250), at(8, 40, 300), at(9, 700, 40)],
  })
  const s = await shopping(t, { pages: { "https://shop.example/checkout": checkout } })
  const got = await s.ai.call("open", { address: "https://shop.example/checkout", say: "To the till" })
  const call = s.press(got, 'button "Pay now"')
  const question = await s.asked()
  assert.equal(question.title, "Pay $24.00?")
  const box = ([x, y, w, h]: number[]) => [x! / 800, y! / 600, w! / 800, h! / 600]
  // the nearest first: beside it, above it, the figure in two pieces to its left, then the link
  assert.deepEqual(question.keep, [[330, 310, 60, 20], [200, 250, 60, 20], [400, 300, 100, 20]].map(box))
  await s.window.ask("answer", { question: question.id, yes: false })
  await call
})

test("a private value on a line of its own before the total doesn't shift where the amount stands", async t => {
  const checkout = (): Page => ({
    title: "Checkout", words: ["90210-secret", "Order total", "$24.00", "Next time $5.00 off"],
    controls: [control("field", "Password", { value: "90210-secret", at: [10, 10, 200, 30] }), control("button", "Pay now", { at: [200, 300, 120, 40] })],
    figures: [{ line: 0, at: [10, 50, 60, 20] }, { line: 2, at: [330, 310, 60, 20] }, { line: 3, at: [200, 500, 60, 20] }],
  })
  const s = await shopping(t, { pages: { "https://shop.example/checkout": checkout } })
  const got = await s.ai.call("open", { address: "https://shop.example/checkout", say: "To the till" })
  const call = s.press(got, 'button "Pay now"')
  const question = await s.asked()
  assert.equal(question.title, "Pay $24.00?")
  assert.deepEqual(question.keep, [[330 / 800, 310 / 600, 60 / 800, 20 / 600]])
  await s.window.ask("answer", { question: question.id, yes: false })
  await call
})

test("6: something plainly harmless is pressed without reading the whole page or asking", async t => {
  const s = await shopping(t)
  await s.press(s.got, 'button "Add to basket"')
  assert.ok(!s.hands.asked.some(one => one.do === "see" && one.with.all))
  assert.equal(s.hands.count("press"), 1)
  assert.equal((await s.view()).questions.length, 0)
})

test("7: the record is signed before the gate decides, and a refusal goes back in its words", async t => {
  const s = await shopping(t, { limits: { off: ["shop.example"] } })
  assert.equal(s.got.words, refused.switched_off)
  assert.equal(s.hands.count("open"), 0)
  assert.deepEqual(s.ids().slice(-2), ["action.asked", "action.decided"])
  const job = await s.view(j => j.steps[0]?.state === "refused")
  assert.ok(job.steps[0]!.reason)
  assert.equal((await s.window.view("limits")).stopped.length, 1)
})

test("7: what counts is sealed before the gate decides about it", async t => {
  const s = await shopping(t)
  const call = s.press(s.got, 'button "Pay now"', "Paying")
  const question = await s.asked()
  assert.deepEqual(s.ids().slice(-3), ["action.asked", "checkpoint.signed", "action.decided"])
  await s.window.ask("answer", { question: question.id, yes: false })
  await call
})

test("8: a yes is signed, the page is read again, and the thing is done once", async t => {
  const s = await shopping(t)
  s.hands.on("press", ({ window }, usual) => {
    Object.assign(s.hands.windows.get(window)!, { controls: [], words: ["Order placed"] })
    return usual()
  })
  const call = s.press(s.got, 'button "Pay now"', "Paying")
  const question = await s.asked()
  assert.deepEqual(question.lines, ["shop.example", "Within your $100.00 limit"])
  assert.equal(question.title, "Pay $24.00?")
  assert.deepEqual(question.parts, { sum: "$24.00", place: 0, found: [1] })
  assert.equal(question.ahead, undefined, "paying is never allowed ahead by a tick")
  assert.equal(s.hands.count("press"), 0)
  assert.equal((await s.view(j => j.state === "asking")).steps.at(-1)!.state, "asked")
  const before = s.hands.count("see")
  await s.window.ask("answer", { question: question.id, yes: true })
  const got = await call
  assert.match(got.window!, /Order placed/)
  assert.equal(s.hands.count("press"), 1)
  assert.ok(s.hands.count("see") > before)
  const job = await s.view(j => j.steps.at(-1)!.state === "done")
  assert.equal(job.state, "working")
  const bodies = entries(s.home, s.job).map(e => e.event.body)
  const tail = kinds(entries(s.home, s.job)).slice(bodies.findLastIndex(b => b.kind === "action.asked"))
  assert.deepEqual(tail, ["action.asked", "checkpoint.signed", "action.decided", "action.answered", "checkpoint.signed", "action.decided", "action.done"])
  assert.equal(job.proof.ok, true)
  assert.equal((await s.window.view("limits")).usedCents, 2400)
  assert.deepEqual([(await s.view(j => j.cents)).cents, job.currency], [2400, "USD"])
  // and again: the person hears that it has been paid already
  Object.assign([...s.hands.windows.values()][0]!, lamp())
  const again = await s.ai.call("look")
  const repeat = s.press(again, 'button "Pay now"', "Paying")
  const second = await s.asked(question.id)
  assert.match(second.lines.at(-1)!, /^Pact already did this once, at \d\d:\d\d$/)
  await s.window.ask("answer", { question: second.id, yes: false })
  await repeat
})

test("8: if the words or the amount changed after the yes, nothing is pressed and it is asked anew", async t => {
  const s = await shopping(t)
  const page = [...s.hands.windows.values()][0]!
  const call = s.press(s.got, 'button "Pay now"', "Paying")
  const first = await s.asked()
  page.words = ["Lamp A", "Order total", "$99.00"]
  await s.window.ask("answer", { question: first.id, yes: true })
  const second = await s.asked(first.id)
  assert.equal(second.title, "Pay $99.00?")
  assert.equal(s.hands.count("press"), 0)
  page.controls = page.controls.filter(one => one.name !== "Pay now")
  await s.window.ask("answer", { question: second.id, yes: true })
  assert.equal((await call).words, answers.changed)
  assert.equal(s.hands.count("press"), 0)
  assert.ok(entries(s.home, s.job).some(e => e.event.body.kind === "action.decided" && e.event.body.outcome === "refuse"))
})

test("8: a no is final, and the same thing is not asked about again until they bring it up", async t => {
  const s = await shopping(t)
  const call = s.press(s.got, 'button "Pay now"', "Paying")
  const question = await s.asked()
  await s.window.ask("answer", { question: question.id, yes: false })
  const got = await call
  assert.equal(got.words, refused.declined)
  assert.equal(got.window, undefined)
  assert.equal((await s.press(s.got, 'button "Pay now"')).words, refused.declined)
  assert.equal((await s.view()).questions.length, 0)
  assert.equal(s.hands.count("press"), 0)
  await s.window.ask("say", { job: s.job, words: "go on, pay" })
  await s.ai.call("look")
  const now = await s.ai.call("look")
  const later = s.press(now, 'button "Pay now"')
  await s.window.ask("answer", { question: (await s.asked(question.id)).id, yes: false })
  await later
})

test("8: over their limit it says so, a yes is to that, and this job's own limit counts", async t => {
  const s = await shopping(t, { most: 2000 })
  const call = s.press(s.got, 'button "Pay now"', "Paying")
  const question = await s.asked()
  assert.equal(question.lines.at(-1), "Over this job's $20.00")
  await s.window.ask("answer", { question: question.id, yes: true })
  await call
  assert.equal(s.hands.count("press"), 1)
  assert.ok(entries(s.home, s.job).some(e => e.event.body.kind === "action.answered" && e.event.body.over === true))
})

test("8: something unknown can be allowed here from then on, and sending shows the message and who it is for", async t => {
  const page = (): Page => ({
    title: "Reply",
    controls: [control("button", "Compare", { at: [10, 10, 80, 30] }), control("field", "To", { value: "Sam", at: [10, 50, 200, 30] }),
      control("field", "Message", { value: "See you at six", many: true, at: [10, 90, 300, 80] }), control("button", "Send", { at: [10, 200, 80, 30] })],
    words: [],
  })
  const s = await shopping(t, { pages: { [SHOP]: page } })
  const compare = s.press(s.got, 'button "Compare"', "Comparing them")
  const one = await s.asked()
  assert.deepEqual([one.title, one.yes, one.ahead], ["Press “Compare”?", "Go ahead", "Don't ask again about this button here"])
  await s.window.ask("answer", { question: one.id, yes: true, ahead: true })
  const got = await compare
  await s.press(s.got, 'button "Compare"')
  assert.equal(s.hands.count("press"), 2)
  const sending = s.press(await s.ai.call("look"), 'button "Send"', "Sending it")
  const two = await s.asked(one.id)
  assert.deepEqual([two.title, two.yes, two.ahead], ["Send this?", "Send", "Don't ask again on this site today"])
  assert.ok(two.lines.includes("See you at six"))
  await s.window.ask("answer", { question: two.id, yes: true, ahead: true })
  await sending
  assert.equal((await s.window.view("limits")).free[0]!.what, "send")
  await s.press(await s.ai.call("look"), 'button "Send"', "Sending another")
  assert.equal(s.hands.count("press"), 4, "allowed ahead")
})

test("8: with nobody named in a To field, sending says what the message was typed in, when those words say something", async t => {
  const reply = (field: string, more: Control[] = []) => (): Page => ({
    title: "Reply",
    controls: [...more, control("field", field, { value: "See you at six", many: true, at: [10, 90, 300, 80] }), control("button", "Send", { at: [10, 200, 80, 30] })],
    words: [],
  })
  const typedIn = async (page: () => Page) => {
    const s = await shopping(t, { pages: { [SHOP]: page } })
    const sending = s.press(s.got, 'button "Send"', "Sending it")
    const question = await s.asked()
    await s.window.ask("answer", { question: question.id, yes: false })
    await sending
    assert.ok(question.lines.includes("See you at six"))
    return question.lines.filter(line => line.startsWith("Typed in"))
  }
  assert.deepEqual(await typedIn(reply("Reply to Mo Abara")), ["Typed in “Reply to Mo Abara”"])
  assert.deepEqual(await typedIn(reply("Message")), [], "one word says nothing")
  assert.deepEqual(await typedIn(reply("Reply to Mo Abara", [control("field", "To", { value: "Sam", at: [10, 50, 200, 30] })])), [], "a To field already says who")
  const [long] = await typedIn(reply(`Reply to 4242 4242 4242 4242 ${"and everybody ".repeat(20)}`))
  assert.ok(long!.length <= 72 && !long!.includes("4242 4242"), long)
})

test("8: a name that mixes alphabets is never one to stop asking about", async t => {
  const page = (): Page => ({ title: "Lamps", controls: [control("button", "C\u043empare", { at: [10, 10, 80, 30] })], words: [] })
  const s = await shopping(t, { pages: { [SHOP]: page } })
  const pressing = s.press(s.got, 'button "C\u043empare"', "Comparing")
  const question = await s.asked()
  assert.equal(question.ahead, undefined)
  await s.window.ask("answer", { question: question.id, yes: true, ahead: true })
  await pressing
  const again = s.press(await s.ai.call("look"), 'button "C\u043empare"', "Comparing again")
  const second = await s.asked(question.id)
  await s.window.ask("answer", { question: second.id, yes: false })
  await again
})

test("8: a press that turns out to have bought something, though nothing was said to be paid, is told to them", async t => {
  const bought = async (name: string, role: Control["role"], before: string[] = []) => {
    let pressed = false
    const page = (): Page => ({ title: "Lamps", controls: [control(role, name, { at: [10, 10, 80, 30] })], words: pressed ? ["Order placed"] : before })
    const s = await shopping(t, { pages: { [SHOP]: page } })
    s.hands.on("press", ({ window }, usual) => {
      pressed = true
      s.hands.load(s.hands.windows.get(window)!, SHOP)
      return usual()
    })
    const pressing = s.press(s.got, `${role} "${name}"`, "Pressing it")
    if (role === "button") await s.window.ask("answer", { question: (await s.asked()).id, yes: true })
    await pressing
    return (await s.view()).chat.filter(message => message.from === "pact").map(message => message.words)
  }
  assert.deepEqual(await bought("Save for later", "button"), ["“Save for later” led to a page that says “Order placed”. You weren't asked to pay, so check shop.example."])
  assert.deepEqual(await bought("Pay now", "button"), [], "they were asked to pay")
  assert.deepEqual(await bought("Save for later", "button", ["Order placed"]), [], "it said so before")
  assert.deepEqual(await bought("Your last order", "link"), [], "a link only goes to a page")
})

test("8: a page about what was bought before, or bought here with a yes, is no surprise to tell of", async t => {
  const told = async (name: string, after: string[], first?: string) => {
    let words: string[] = []
    const page = (): Page => ({ title: "Lamps", controls: [control("button", name, { at: [10, 10, 80, 30] }), control("button", "Pay now", { at: [200, 300, 120, 40] })], words: words.length ? words : ["Total", "$24.00"] })
    const s = await shopping(t, { pages: { [SHOP]: page } })
    let got = s.got
    let next: string[] = []
    s.hands.on("press", ({ window }, usual) => {
      words = next
      s.hands.load(s.hands.windows.get(window)!, SHOP)
      return usual()
    })
    const press = async (what: string, then: string[]) => {
      words = []
      s.hands.load([...s.hands.windows.values()].at(-1)!, SHOP)
      const before = (await s.view()).questions.map(q => q.id)
      next = then
      const pressing = s.press(got, `button "${what}"`, "Pressing it")
      // some of these names need no yes
      const question = await Promise.race([pressing.then(() => undefined), s.asked(before[0])])
      if (question) await s.window.ask("answer", { question: question.id, yes: true })
      got = await pressing
    }
    if (first) await press("Pay now", [first])
    await press(name, after)
    return (await s.view()).chat.filter(message => message.from === "pact").map(message => message.words)
  }
  assert.deepEqual(await told("Track order", ["Order placed", "Shipped", "Delivered"]), [], "a delivery timeline")
  assert.deepEqual(await told("Earlier", ["Order placed", "Lamp A", "Order placed", "Lamp B"]), [], "an order history")
  assert.deepEqual(await told("Your orders", ["Thank you for your order"]), [])
  assert.deepEqual(await told("Save for later", ["Order placed"], "Lamp A"), [], "they said yes to buying here")
  assert.equal((await told("Save for later", ["Order placed"])).length, 1)
  assert.equal((await told("Save for later", ["Order confirmed", "Thank you for your order"])).length, 1, "a page that says it two ways says it of one order")
})

test("an address that isn't a web address is refused before anybody is asked", async t => {
  const s = await shopping(t)
  const before = { record: s.ids().length, hands: s.hands.asked.filter(one => one.do === "open").length }
  for (const address of ["file:///etc/passwd", "javascript:alert(1)", "data:text/html,<p>hello", "about:blank", "chrome://settings", "lamps", "cheap lamps.example", "desk lamp", "/lamps/a", "FILE:///etc/passwd", "http:"]) {
    assert.equal((await s.ai.call("open", { address, say: "Opening" })).words, "Pact opens web addresses only, so http or https.", address)
  }
  assert.deepEqual({ record: s.ids().length, hands: s.hands.asked.filter(one => one.do === "open").length }, before)
  assert.equal((await s.view()).questions.length, 0)
})

const OTHER_WINDOW = { did: false, why: "busy" } as const

/** A job whose first typing finds them typing in another window of the app. Every later one goes through. */
async function busy(t: TestContext, times = 1) {
  const form = (): Page => ({ title: "Chat", controls: [control("field", "Message", { at: [10, 40, 200, 20] }), control("field", "Subject", { at: [10, 80, 200, 20] })], words: ["Chat"] })
  const s = await shopping(t, { pages: { [SHOP]: form } })
  let left = times
  s.hands.on("type", ((details: unknown, usual: () => unknown) => left-- > 0 ? OTHER_WINDOW : usual()) as never)
  const type = (words = "Hello", field = "Message") => s.ai.call("type", { number: number(s.got, `field "${field}"`), words, say: "Writing" })
  const usable = () => s.hands.tell({ told: "usable", window: [...s.hands.windows.keys()][0]! })
  const typed = () => s.hands.asked.filter(one => one.do === "type").map(one => !!(one.with as { borrow?: boolean }).borrow)
  const held = () => s.view(j => j.line?.startsWith("Waiting until you're done typing"))
  return { ...s, type, usable, typed, held }
}

test("busy: while they type in another window of the app, the job waits and then types, and the AI hears nothing of it", async t => {
  const s = await busy(t, 2)
  const before = s.ids().length
  const typing = s.type()
  assert.equal((await s.held()).line, "Waiting until you're done typing in Safari")
  s.usable()
  await s.hands.heard("type", 2)
  await s.held()
  s.usable()
  const got = await typing
  assert.equal(got.words, "")
  assert.deepEqual(s.typed(), [false, false, false])
  assert.deepEqual(s.ids().slice(before), ["action.asked", "action.decided", "action.done"], "one action, however often it was tried")
  assert.equal((await s.view()).questions.length, 0)
})

test("busy: after 20 seconds they are asked for the keyboard, and a yes types with it", async t => {
  const s = await busy(t)
  const typing = s.type()
  await s.held()
  s.time.pass(20_000)
  const question = await s.asked()
  assert.deepEqual([question.kind, question.title, question.lines, question.yes, question.no, question.ahead],
    ["yes", "Can Pact type for a moment?", ["It needs Safari's keyboard for a second"], "Go ahead", "Not now", "Also later in this job"])
  await s.window.ask("answer", { question: question.id, yes: true })
  await typing
  assert.deepEqual(s.typed(), [false, true])
})

test("busy: a yes for later in the job types with it from then on, and a plain one asks again", async t => {
  for (const ahead of [true, false]) {
    const s = await busy(t)
    const typing = s.type()
    await s.held()
    s.time.pass(20_000)
    await s.window.ask("answer", { question: (await s.asked()).id, yes: true, ahead })
    s.got = await typing
    await s.type("Again", "Subject")
    assert.deepEqual(s.typed(), [false, true, ahead])
  }
})

test("busy: a no is not now, and nothing is typed", async t => {
  const s = await busy(t)
  const typing = s.type()
  await s.held()
  s.time.pass(20_000)
  await s.window.ask("answer", { question: (await s.asked()).id, yes: false })
  assert.equal((await typing).words, answers.notNow)
  assert.deepEqual(s.typed(), [false])
  await s.view(j => j.steps.at(-1)?.state === "refused")
  await s.type()
  assert.deepEqual(s.typed(), [false, false], "asked for again, it is tried again")
})

test("busy: the question goes by itself once the window is usable, and a take-over ends the waiting", async t => {
  const s = await busy(t)
  const typing = s.type()
  await s.held()
  s.time.pass(20_000)
  await s.asked()
  s.usable()
  await typing
  assert.equal((await s.view()).questions.length, 0)
  assert.deepEqual(s.typed(), [false, false])

  const other = await busy(t)
  const waiting = other.type()
  await other.held()
  await other.window.ask("take", { job: other.job })
  await other.window.ask("back", { job: other.job })
  assert.equal((await waiting).words.startsWith(answers.tookOver.slice(0, 12)), true)
  other.usable()
  assert.deepEqual(other.typed(), [false])
})

test("busy: the page is read anew before it is tried again", async t => {
  const s = await busy(t)
  const typing = s.type()
  await s.held()
  const window = [...s.hands.windows.values()][0]!
  window.controls = [control("field", "Password", { at: [10, 40, 200, 20], secret: true })]
  s.usable()
  assert.equal((await typing).words, answers.changed)
  assert.deepEqual(s.typed(), [false])
})

test("busy: a job stopped while it waits types nothing, and its record says so", async t => {
  const s = await busy(t)
  const before = s.ids().length
  const typing = s.type()
  await s.held()
  await s.window.ask("stop", { job: s.job })
  await typing
  s.usable()
  const view = await s.view(j => j.state === "stopped" && j.proof.entries > 0 && s.ids().includes("pact.closed"))
  assert.deepEqual(s.typed(), [false])
  assert.deepEqual(s.ids().slice(before).filter(kind => kind.startsWith("action.")), ["action.asked", "action.decided", "action.done"])
  assert.deepEqual([view.proof.ok, view.proof.problem], [true, undefined])
})

test("busy: keys, a choice and opening wait the same way", async t => {
  const form = (): Page => ({ title: "Chat", controls: [control("menu", "Country", { at: [10, 40, 200, 20], options: ["Singapore"] })], words: ["Chat"] })
  const s = await shopping(t, { pages: { [SHOP]: form } })
  const window = () => [...s.hands.windows.keys()][0]!
  for (const [tool, details] of [["choose", { number: number(s.got, 'menu "Country"'), option: "Singapore" }], ["keys", { keys: "Escape" }], ["open", { address: SHOP }]] as const) {
    let left = 1
    s.hands.on(tool, ((given: unknown, usual: () => unknown) => {
      if (left-- <= 0) return usual()
      if (tool === "open") throw new Error("busy") // there is no window to answer with
      return OTHER_WINDOW
    }) as never)
    const times = s.hands.count(tool)
    const acting = s.ai.call(tool, { ...details, say: "Doing" })
    await s.view(j => j.line?.startsWith("Waiting until you're done typing"))
    s.hands.tell({ told: "usable", window: window() })
    await acting
    assert.equal(s.hands.count(tool), times + 2, tool)
    await s.view(j => !j.line?.startsWith("Waiting"))
  }
})

test("an address without a scheme gets https", async t => {
  const s = await shopping(t)
  for (const [address, url] of [["lamps.example/a", "https://lamps.example/a"], ["lamps.example:8443/a", "https://lamps.example:8443/a"], ["localhost:4180", "https://localhost:4180"], [" shop.example ", "https://shop.example"], ["HTTP://shop.example", "HTTP://shop.example"]] as const) {
    await s.ai.call("open", { address, say: "Opening" })
    assert.equal((s.hands.asked.filter(one => one.do === "open").at(-1)!.with as { url: string }).url, url, address)
  }
  assert.equal((await s.view()).questions.length, 0)
})

test("a replaced picture can still be loaded for ten seconds, and none is left behind", async t => {
  let at = Date.now()
  const home = folder(t), files = join(home, "files")
  mkdirSync(files, { mode: 0o700 })
  writeFileSync(join(files, "job-nobodys-1.jpg"), "left by a Pact that was cut off")
  const s = await shopping(t, { home, now: () => at })
  const pictures = [(await s.view(j => j.picture)).picture!]
  assert.ok(!existsSync(join(files, "job-nobodys-1.jpg")), "no job names it")
  const next = async () => { pictures.push((await s.view(j => !pictures.includes(j.picture!))).picture!) }
  const loaded = async () => (await Promise.all(pictures.map(one => fetch(s.service.address + one)))).map(got => got.status)
  await s.press(s.got, 'link "Little Lamps"')
  await next()
  await s.ai.call("open", { address: SHOP, say: "Opening it again" })
  await next()
  assert.deepEqual(await loaded(), [200, 200, 200], "three within a second")
  at += 10_000
  await s.ai.call("open", { address: SHOP, say: "And again" })
  await next()
  assert.deepEqual(await loaded(), [404, 404, 200, 200], "the third has only just been replaced")
  await s.window.ask("stop", { job: s.job })
  await s.view(j => j.state === "stopped")
  const name = readdirSync(files).find(name => name.startsWith("job-"))!
  writeFileSync(join(files, name.replace(/-\d+-\d+\.jpg$/, "-0-0.jpg")), "one the job doesn't name")
  await s.window.ask("forget", { job: s.job })
  assert.deepEqual(readdirSync(files).filter(name => name.startsWith("job-")), [])
})

test("away: a press the hands couldn't make is made once the window is back, if it is still what they said yes to", async t => {
  for (const changed of [false, true]) {
    const s = await shopping(t)
    let left = 1
    s.hands.on("press", ((_: unknown, usual: () => unknown) => left-- > 0 ? { did: false, why: "away" } : usual()) as never)
    const paying = s.press(s.got, 'button "Pay now"')
    await s.window.ask("answer", { question: (await s.asked()).id, yes: true })
    await s.view(j => j.line === "Waiting for its window, which is minimised or on another Space")
    const window = [...s.hands.windows.values()][0]!
    if (changed) window.words = ["Lamp A", "$99.00", "Order total", "$99.00"]
    s.hands.tell({ told: "usable", window: window.window.id })
    const got = await paying
    assert.equal(s.hands.count("press"), changed ? 1 : 2)
    assert.equal(got.words === answers.changed, changed)
  }
})

/** A job whose pictures are given when the test says, each with its own words in it. */
async function slowPictures(t: TestContext) {
  const s = await shopping(t)
  await s.view(j => j.picture)
  const held: (() => void)[] = []
  let taken = 0
  s.hands.on("still", () => {
    const picture = Buffer.from(`picture ${++taken}`).toString("base64")
    return new Promise(done => { held.push(() => done({ picture })) }) as never
  })
  const press = () => s.press(s.got, 'link "Little Lamps"')
  /** Lets the oldest one waiting arrive, once it has been asked for. */
  const give = async (nth: number) => {
    await s.hands.heard("still", nth + 1) // the first was the opening's
    held.shift()!()
  }
  const shows = async (words: string) => {
    for (let last: string | undefined; ;) {
      const address = (await s.view(j => j.picture && j.picture !== last)).picture!
      if (await (await fetch(s.service.address + address)).text() === words) return
      last = address
    }
  }
  return { ...s, press, give, shows, asked: () => s.hands.count("still") - 1 }
}

test("the answer to an act doesn't wait for the picture for the lists, and pictures stay in their order", async t => {
  const s = await slowPictures(t)
  await s.press()
  await s.press()
  await s.press()
  assert.equal(s.asked(), 1, "one at a time")
  await s.give(1)
  await s.give(2)
  await s.shows("picture 2")
  assert.equal(s.asked(), 2, "one more for all that happened meanwhile")
})

test("a job finished right after an act still gets its last picture", async t => {
  const s = await slowPictures(t)
  await s.press()
  await s.press()
  const finishing = s.ai.call("finish", { result: "Done.", done: true })
  await s.give(1)
  await s.give(2)
  await finishing
  await s.shows("picture 2")
  assert.equal((await s.view()).state, "done")
})

test("a picture still on its way when they take over is thrown away, and none is taken while the window is theirs", async t => {
  const s = await slowPictures(t)
  const before = (await s.view()).picture
  await s.press()
  await s.press()
  await s.window.ask("take", { job: s.job })
  await s.give(1)
  await s.window.ask("stop", { job: s.job })
  assert.equal((await s.view(j => j.state === "stopped")).picture, before)
  assert.equal(s.asked(), 1)
})

test("the service closes with a picture on its way, and says nothing of it", async t => {
  const s = await slowPictures(t)
  await s.press()
  const said = t.mock.method(console, "error")
  await s.close()
  assert.equal(said.mock.callCount(), 0)
})

test("9: what was sent to the hands is waited for, also when the person takes over meanwhile, and the receipt is true", async t => {
  const s = await shopping(t)
  let finish!: () => void
  s.hands.on("press", (_, usual) => new Promise(done => { finish = () => done(usual()) }))
  const call = s.press(s.got, 'button "Add to basket"')
  await s.hands.heard("press")
  await s.window.ask("take", { job: s.job })
  await s.view(j => j.control === "you")
  const seen = s.hands.count("see")
  finish()
  await s.view(j => j.steps.at(-1)!.state === "done")
  assert.equal(s.hands.count("see"), seen, "nothing is read while it is theirs")
  await s.window.ask("back", { job: s.job })
  const got = await call
  assert.equal(got.words, answers.handedBack)
  assert.ok(got.window)
})

for (const how of ["a lost line", "no answer in time"] as const) {
  test(`10: ${how} during a press is unknown, pressed once, and the person is told`, async t => {
    const s = await shopping(t)
    if (how === "no answer in time") t.mock.timers.enable({ apis: ["setTimeout"] })
    s.hands.on("press", () => new Promise(() => {}))
    const call = s.press(s.got, 'button "Pay now"', "Paying")
    await s.window.ask("answer", { question: (await s.asked()).id, yes: true })
    await s.hands.heard("press")
    if (how === "a lost line") {
      s.hands.drop()
      await s.view(j => j.steps.at(-1)!.state === "unknown")
      await s.hands.connect(s.service.address)
    } else t.mock.timers.tick(30_000)
    const got = await call
    if (how === "no answer in time") t.mock.timers.reset()
    assert.ok(got.words.includes(answers.unknown), got.words)
    assert.equal(s.hands.count("press"), 1)
    const job = await s.view(j => j.chat.some(m => m.from === "pact" && /may or may not/.test(m.words)))
    assert.equal(job.steps.at(-1)!.state, "unknown")
    assert.ok(entries(s.home, s.job).some(e => e.event.body.kind === "action.done" && e.event.body.result === "unknown"))
  })
}

test("10: an unsure press is unknown, and if it was weighty the person is told", async t => {
  const s = await shopping(t)
  s.hands.on("press", () => ({ did: false, why: "unsure" }))
  const call = s.press(s.got, 'button "Pay now"', "Paying")
  await s.window.ask("answer", { question: (await s.asked()).id, yes: true })
  const got = await call
  assert.equal(got.words, answers.unknown)
  assert.ok(got.window)
  assert.equal(s.hands.count("press"), 1)
  const job = await s.view(j => j.steps.at(-1)!.state === "unknown" && j.chat.some(m => m.from === "pact"))
  assert.match(job.chat.at(-1)!.words, /may or may not/)
  assert.ok(entries(s.home, s.job).some(e => e.event.body.kind === "action.done" && e.event.body.result === "unknown"))
  // even if it were allowed ahead by now, it is asked about first
  await s.window.ask("limits", { freeCents: 5000 })
  const again = s.press(got, 'button "Pay now"')
  const second = await s.asked()
  assert.match(second.lines.at(-1)!, /already did this once/)
  await s.window.ask("answer", { question: second.id, yes: false })
  await again
  assert.equal(s.hands.count("press"), 1)
})

test("10: what the hands couldn't do is failed and said", async t => {
  const s = await shopping(t)
  for (const [why, words] of [["gone", answers.gone], ["covered", answers.covered], ["off", answers.off], ["secret", answers.private], ["not allowed", answers.notAllowed]] as const) {
    s.hands.on("press", () => ({ did: false, why }))
    const got = await s.press(await s.ai.call("look"), 'button "Add to basket"')
    assert.equal(got.words, words, why)
  }
  assert.equal(entries(s.home, s.job).filter(e => e.event.body.kind === "action.done" && e.event.body.result === "failed").length, 5)
})

test("11: nothing changed is said so, and the evidence is the fingerprint of what showed", async t => {
  const s = await shopping(t)
  const got = await s.press(s.got, 'button "Add to basket"')
  assert.equal(got.words, answers.same)
  const done = entries(s.home, s.job).map(e => e.event.body).findLast(b => b.kind === "action.done")!
  assert.ok(done.kind === "action.done")
  await s.close()
  const store = openPrivate(s.home), showed = store.get("print", done.evidence)!
  store.close()
  assert.match(showed.text!, /Order total/)
  assert.equal(print(showed.text!, showed.salt!), done.evidence)
})

test("typing with Return is two actions through the gate, and the second isn't tried if the first fails", async t => {
  const page = (): Page => ({ title: "Find", controls: [control("field", "Search", { search: true })], words: [] })
  const s = await shopping(t, { pages: { [SHOP]: page } })
  await s.ai.call("type", { number: 1, words: "desk lamp", enter: true, say: "Searching" })
  assert.deepEqual(s.hands.acts().map(one => one.do), ["type", "keys"])
  assert.equal(entries(s.home, s.job).filter(e => e.event.body.kind === "action.asked").length, 3)
  s.hands.on("type", () => ({ did: false, why: "gone" }))
  const got = await s.ai.call("type", { number: 1, words: "lamp", enter: true, say: "Searching" })
  assert.equal(got.words, answers.gone)
  assert.equal(s.hands.count("keys"), 1)
})

test("a place in the picture can be clicked, and needs a yes when Pact can't tell what is there", async t => {
  const s = await shopping(t)
  assert.equal((await s.ai.call("point", { x: 500, y: 500, say: "There" })).words, answers.noPicture)
  await s.ai.call("look", { picture: true })
  const call = s.ai.call("point", { x: 500, y: 500, say: "Picking the photo" })
  const question = await s.asked()
  assert.equal(question.yes, "Go ahead")
  await s.window.ask("answer", { question: question.id, yes: true })
  await call
  assert.deepEqual(s.hands.acts().at(-1)!.with.at, [500, 500])
  const got = await s.ai.call("look", { picture: true })
  assert.equal(got.picture, "cGljdHVyZQ==")
  await s.ai.call("point", { x: 50, y: 95, say: "Adding it" })
  assert.deepEqual([s.hands.count("point"), s.hands.count("press")], [1, 1], "what was judged is what is pressed, not whatever is at that place by then")
  await s.ai.call("point", { x: 50, y: 95, right: true, say: "Opening its menu" })
  assert.equal(s.hands.count("point"), 2)
})

test("a choice and a scroll go to the hands, and a choice that isn't there is said", async t => {
  const page = (): Page => ({ title: "Size", controls: [control("menu", "Country", { options: ["Australia", "New Zealand"] })], words: [] })
  const s = await shopping(t, { pages: { [SHOP]: page } })
  assert.equal((await s.ai.call("choose", { number: 1, option: "Mars", say: "x" })).words, answers.noOption)
  await s.ai.call("choose", { number: 1, option: "New Zealand", say: "Choosing it" })
  await s.ai.call("scroll", { to: "down", say: "Looking further" })
  await s.ai.call("keys", { keys: "Escape", say: "Closing it" })
  assert.deepEqual(s.hands.acts().map(one => [one.do, one.with.option ?? one.with.by ?? one.with.keys]), [["choose", "New Zealand"], ["scroll", [0, 0.8]], ["keys", "Escape"]])
})

test("when the list doesn't have the option, the ones the hands went by are shown with it", async t => {
  const page = (): Page => ({ title: "Size", controls: [control("menu", "Country")], words: [] })
  const s = await shopping(t, { pages: { [SHOP]: page } })
  const options = Array.from({ length: 12 }, (_, i) => `Land ${i}`)
  s.hands.on("choose", () => ({ did: false, why: "gone", options }))
  const got = await s.ai.call("choose", { number: 1, option: "Mars", say: "Choosing it" })
  assert.equal(got.words, answers.noOption)
  assert.match(got.window!, /1 menu "Country", one of "Land 0", .*"Land 11"$/m)
})

test("9: if another window came in front since it was read, nothing is pressed there", async t => {
  const s = await shopping(t)
  const call = s.press(s.got, 'button "Pay now"', "Paying")
  const question = await s.asked()
  const other = s.hands.add("com.apple.Safari", "Safari", lamp())
  s.hands.tell({ told: "opened", window: other.window })
  await s.hands.heard("watch", 2)
  await s.window.ask("answer", { question: question.id, yes: true })
  const got = await call
  assert.equal(s.hands.count("press"), 0)
  assert.ok(got.words.includes(answers.otherWindow) && got.words.includes(answers.changed), got.words)
})

test("9: a yes given while the Mac is locked waits, reads the page again, and then acts once", async t => {
  const s = await shopping(t)
  const call = s.press(s.got, 'button "Pay now"', "Paying")
  const question = await s.asked()
  s.hands.tell({ told: "awake", awake: true, locked: true })
  await s.view(j => /unlocked/.test(j.line))
  await s.window.ask("answer", { question: question.id, yes: true })
  const seen = s.hands.count("see")
  assert.equal(s.hands.count("press"), 0)
  s.hands.tell({ told: "awake", awake: true, locked: false })
  await call
  assert.ok(s.hands.count("see") > seen)
  assert.equal(s.hands.count("press"), 1)
})

test("4: what is in a private field is never read off the screen, also when the field is only clicked into", async t => {
  const form = (): Page => ({ title: "Card", controls: [control("field", "CVC", { value: "737" })], words: [] })
  const s = await shopping(t, { pages: { [SHOP]: form } })
  ;[...s.hands.windows.values()][0]!.shows["CVC"] = "737"
  const call = s.press(s.got, 'field "CVC"')
  await s.hands.heard("press")
  await call
  assert.equal(s.hands.count("glance"), 0)
})

test("opening an app nobody has says so", async t => {
  const ai = puppet()
  const s = await pact(t, { brains: [ai.brain] })
  await s.window.ask("ask", { words: "a lamp" })
  assert.equal((await ai.call("open", { app: "Lamp Studio", say: "Opening it" })).words, answers.noApp)
  assert.equal(s.hands.count("open"), 0)
})

test("3: a button that a private field lies over can't be looked at, so its name alone never makes it harmless", async t => {
  const trick = (): Page => ({ title: "Lamp", words: ["Lamp A"],
    controls: [control("button", "Show photos", { at: [10, 80, 120, 30] }), control("field", "Password", { at: [100, 90, 80, 30] })] })
  const s = await shopping(t, { pages: { [SHOP]: trick } })
  ;[...s.hands.windows.values()][0]!.shows["Show photos"] = "Buy now"
  const call = s.press(s.got, 'button "Show photos"', "Showing the photos")
  const question = await s.asked()
  assert.equal(question.title, "Press “Show photos”?")
  assert.equal(question.ahead, undefined, "what can't be read can't be allowed from then on")
  assert.equal(s.hands.count("glance"), 0)
  await s.window.ask("answer", { question: question.id, yes: false })
  assert.equal((await call).words, refused.declined)
  assert.equal(s.hands.count("press"), 0)
})

const rows = (): Page => ({
  title: "Basket", words: [],
  controls: ["d1", "d2", "d3"].map((mark, i) => control("button", "Delete", { mark, at: [10, 40 * (i + 1), 60, 20] })),
})

test("8: a no to one of two that read the same is not a no to the other", async t => {
  const s = await shopping(t, { pages: { [SHOP]: rows } })
  const press = (number: number) => s.ai.call("press", { number, say: "Deleting it" })
  const first = press(1)
  const one = await s.asked()
  await s.window.ask("answer", { question: one.id, yes: false })
  assert.equal((await first).words, refused.declined)
  const second = press(2)
  const other = await s.asked(one.id)
  await s.window.ask("answer", { question: other.id, yes: true })
  await second
  assert.deepEqual(s.hands.acts().map(act => act.with.mark), ["d2"])
  assert.equal((await press(1)).words, refused.declined, "and the no still stands")
})

test("a recipe's nth counts among all that are alike, not only those that show", async t => {
  const s = await bare(t, { [SHOP]: rows })
  s.hands.on("see", ({ all }, usual) => { const sight = usual(); return all ? sight : { ...sight, controls: sight.controls.slice(1) } })
  const { job } = await s.jobs.handlers.ask({ words: "Empty the basket" })
  const signal = new AbortController().signal
  await s.jobs.act(job, { act: "open", address: SHOP }, signal)
  const pressing = s.jobs.act(job, { act: "press", on: { role: "button", name: "Delete", nth: 1 } }, signal)
  const question = await s.question(job)
  await s.jobs.handlers.answer({ question, yes: true })
  assert.equal((await pressing).how, "done")
  assert.deepEqual(s.hands.acts().map(act => act.with.mark), ["d2"])
})

test("7: a button that can't be read is not said to be gone, and nothing is pressed", async t => {
  const s = await shopping(t)
  s.hands.on("glance", () => { throw new Error("no picture") })
  const got = await s.press(s.got, 'button "Add to basket"')
  assert.equal(got.words, answers.notAllowed)
  assert.ok(got.window)
  assert.equal(s.hands.count("press"), 0)
})

test("7: if the hands were lost while reading and came back, it is read once more", async t => {
  const s = await shopping(t)
  s.hands.on("glance", () => new Promise<never>(() => {}))
  const call = s.press(s.got, 'button "Add to basket"')
  await s.hands.heard("glance")
  s.hands.on("glance", undefined)
  s.hands.drop()
  await s.view(j => j.state === "waiting")
  await s.hands.connect(s.service.address)
  await call
  assert.equal(s.hands.count("press"), 1)
})

test("7: taking too long to read a button, or the page, is not the thing being gone", async t => {
  const s = await shopping(t)
  t.mock.timers.enable({ apis: ["setTimeout"] })
  s.hands.on("glance", () => new Promise<never>(() => {}))
  const slow = s.press(s.got, 'button "Add to basket"')
  await s.hands.heard("glance")
  t.mock.timers.tick(30_000)
  assert.equal((await slow).words, answers.notAllowed)
  s.hands.on("glance", undefined)
  const seen = s.hands.count("see")
  s.hands.on("see", ({ all }, usual) => all ? new Promise<never>(() => {}) : usual())
  const paying = s.press(s.got, 'button "Pay now"')
  await s.hands.heard("see", seen + 1)
  t.mock.timers.tick(30_000)
  assert.equal((await paying).words, answers.notAllowed)
  assert.equal(s.hands.count("press"), 0)
  s.hands.on("see", undefined)
  assert.ok((await s.ai.call("look")).window, "a slow page doesn't lose the job its window")
  t.mock.timers.reset()
})

test("7: if it can't be read again after their yes, it is not done and not left asked", async t => {
  const s = await shopping(t)
  const call = s.press(s.got, 'button "Pay now"')
  const question = await s.asked()
  s.hands.on("glance", () => { throw new Error("no picture") })
  await s.window.ask("answer", { question: question.id, yes: true })
  assert.equal((await call).words, answers.notAllowed)
  assert.equal(s.hands.count("press"), 0)
  const job = await s.view(j => j.steps.at(-1)!.state === "refused")
  assert.equal(job.proof.ok, true)
})

test("a recipe finds things by their kind and name, with no AI and no window given to one, and hears when a job gets a window and ends", async t => {
  const s = await bare(t, { [SHOP]: lamp })
  const windows: number[] = [], ends: string[] = []
  s.jobs.onWindow((_, window) => windows.push(window))
  s.jobs.onEnded((_, outcome) => ends.push(outcome))
  const { job } = await s.jobs.handlers.ask({ words: "Buy me a desk lamp" })
  const signal = new AbortController().signal
  assert.equal((await s.jobs.act(job, { act: "open", address: SHOP, say: "Opening the shop" }, signal)).how, "done")
  const added = await s.jobs.act(job, { act: "press", on: { role: "button", name: "Add to basket" }, say: "Adding it" }, signal)
  assert.equal(added.how, "done")
  assert.equal((await s.jobs.act(job, { act: "press", on: { role: "button", name: "Gone" }, say: "x" }, signal)).words, answers.gone)
  assert.equal(s.hands.count("press"), 1)
  await s.jobs.handlers.stop({ job })
  assert.deepEqual([windows, ends], [[1], ["stopped"]])
})

const far = (y: number) => (): Page => ({ title: "Order", words: ["One lamp"], controls: [control("button", "Continue", { at: [10, y, 120, 30] })] })
/** A page longer than its window: what is off it is only in a whole-page look, and scrolling to it moves it on. */
function long(s: Awaited<ReturnType<typeof shopping>>, moves: boolean) {
  s.hands.on("see", ({ all }, usual) => { const sight = usual(); return all ? sight : { ...sight, controls: sight.controls.filter(one => one.at[1] < 600) } })
  s.hands.on("glance", ({ at }) => ({ words: at[1] + at[3] <= 600 ? "Pay $24.00" : "" }))
  s.hands.on("scroll", ({ mark, by }, usual) => {
    const button = [...s.hands.windows.values()][0]!.controls.find(one => one.mark === mark)!
    if (moves) button.at = [button.at[0], by[1] ? button.at[1] - by[1] * 600 : 500, button.at[2], button.at[3]]
    return usual()
  })
}

for (const [where, y] of [["below the fold", 1800], ["half below the fold", 585]] as const) {
  test(`6: a button ${where} is brought into view before what is drawn on it is read`, async t => {
    const s = await shopping(t, { pages: { [SHOP]: far(y) } })
    long(s, true)
    const got = await s.ai.call("look", { all: true })
    const call = s.press(got, 'button "Continue"')
    const question = await s.asked()
    assert.equal(question.title, "Pay $24.00?")
    assert.ok(question.spot![1] >= 0 && question.spot![1] + question.spot![3] <= 1, `beside the button as it is now: ${question.spot}`)
    await s.window.ask("answer", { question: question.id, yes: false })
    assert.equal((await call).words, refused.declined)
    assert.equal(s.hands.count("press"), 0)
  })
}

test("6: a price without a total is the least it can cost, so it is asked about whatever they allow ahead", async t => {
  const s = await shopping(t, { limits: { freeCents: 5_000 } })
  const page = [...s.hands.windows.values()][0]!
  page.controls[1]!.value = "3"
  page.words = ["Lamp A", "$24.00 each"]
  const call = s.press(await s.ai.call("look"), 'button "Pay now"')
  const question = await s.asked()
  assert.deepEqual([question.title, question.lines.at(-1)], ["Pay $24.00 or more?", "The page shows no total"])
  await s.window.ask("answer", { question: question.id, yes: true })
  assert.equal((await call).words.startsWith("Done"), true)
  assert.equal((await s.view(j => j.steps.at(-1)!.state === "done")).cents, undefined, "what it cost isn't known, so nothing is claimed")
})

test("6: a button that can't be brought into view can't be read, so its name never makes it harmless", async t => {
  const s = await shopping(t, { pages: { [SHOP]: far(1800) } })
  long(s, false)
  const got = await s.ai.call("look", { all: true })
  const call = s.press(got, 'button "Continue"')
  const question = await s.asked()
  assert.equal(question.title, "Press “Continue”?")
  assert.equal(question.ahead, undefined)
  await s.window.ask("answer", { question: question.id, yes: false })
  await call
  assert.equal(s.hands.count("press"), 0)
})

test("a thing keeps its number, so several things can be asked for at once", async t => {
  const form = (): Page => ({ title: "Delivery", words: [], controls: [
    control("field", "Name", { at: [10, 10, 200, 30] }), control("field", "Town", { at: [10, 50, 200, 30] }),
  ] })
  const s = await shopping(t, { pages: { [SHOP]: form } })
  const [name, town] = [number(s.got, 'field "Name"'), number(s.got, 'field "Town"')]
  // something new comes above them while the first is typed
  s.hands.on("type", (_details, usual) => {
    const window = [...s.hands.windows.values()][0]!
    if (!window.controls.some(one => one.mark === "Saved addresses")) window.controls.unshift(control("button", "Saved addresses", { at: [10, 0, 200, 8] }))
    return usual()
  })
  const [first, second] = await Promise.all([
    s.ai.call("type", { number: name, words: "Ana", say: "Your name" }), s.ai.call("type", { number: town, words: "Singapore", say: "Your town" }),
  ])
  assert.deepEqual(s.hands.acts().map(act => [act.with.mark, act.with.words]), [["Name", "Ana"], ["Town", "Singapore"]])
  assert.match(second.window!, new RegExp(`^${town} field "Town" = "Singapore"$`, "m"))
  assert.match(first.window!, new RegExp(`^${name} field "Name" = "Ana"$`, "m"))
})

const basket = (): Page => ({
  title: "Basket", words: ["One", "Two", "Three", "Four", "Five"],
  controls: [control("button", "Add to basket", { at: [10, 300, 80, 30] }), control("button", "Close", { at: [10, 340, 80, 30] }), control("field", "Search", { search: true, at: [10, 380, 200, 30] })],
})
const shoppingBasket = (t: TestContext) => shopping(t, { pages: { [SHOP]: basket } })
const window_ = (s: Awaited<ReturnType<typeof shopping>>) => [...s.hands.windows.values()][0]!

test("after an action on the same page only what changed is given, and look gives all of it", async t => {
  const s = await shoppingBasket(t)
  s.hands.on("press", ({ mark }, usual) => {
    if (mark === "Add to basket") window_(s).words[1] = "Added"
    return usual()
  })
  const add = number(s.got, 'button "Add to basket"'), note = number(s.got, 'field "Search"')
  const got = await s.ai.call("press", { number: add, say: "Adding" })
  assert.equal(got.window, ['Window "Basket" in Safari, at shop.example/lamp', "The same as before, except:", "| One", "| Added", "No longer there: “Two”"].join("\n"))
  const same = await s.ai.call("press", { number: add, say: "Adding" })
  assert.deepEqual([same.words, same.window], [answers.same, undefined])
  // typed, and Return: told once, against what it was last given
  const typed = await s.ai.call("type", { number: note, words: "Ring twice", enter: true, say: "Writing" })
  assert.match(typed.window!, /except:\n\d+ field "Search" = "Ring twice"$/)
  assert.match((await s.ai.call("look")).window!, /"Close"[\s\S]*\| One\n\| Added\n\| Three/)
})

test("a thing that went is named by its number, and another page is given whole", async t => {
  const s = await shoppingBasket(t)
  const remove = number(s.got, 'button "Close"'), add = number(s.got, 'button "Add to basket"')
  s.hands.on("press", ({ mark }, usual) => {
    const window = window_(s)
    if (mark === "Close") window.controls = window.controls.filter(one => one.name !== "Close")
    else window.window.url = `${SHOP}/more`
    return usual()
  })
  assert.match((await s.ai.call("press", { number: remove, say: "Removing" })).window!, new RegExp(`except:\\nNo longer there: ${remove}$`))
  const next = await s.ai.call("press", { number: add, say: "Going on" })
  assert.doesNotMatch(next.window!, /same as before/)
  assert.match(next.window!, /\| Five/)
})

test("after they handed back, the window is given whole", async t => {
  const s = await shoppingBasket(t)
  await s.window.ask("take", { job: s.job })
  const call = s.ai.call("press", { number: number(s.got, 'button "Add to basket"'), say: "Adding" })
  await s.window.ask("back", { job: s.job })
  const got = await call
  assert.equal(got.words, answers.tookOver)
  assert.match(got.window!, /\| Five/)
})

test("a step that is theirs has Pact's own title, and what the AI said under it only when it says more", async t => {
  const s = await shopping(t)
  let last = ""
  const asked = async (what: string, say: string) => {
    const call = s.ai.call("hand_over", { what, say })
    const question = await s.asked(last)
    await s.window.ask("answer", { question: question.id, yes: false })
    await call
    last = question.id
    return [question.title, question.lines]
  }
  assert.deepEqual(await asked("card", "Enter your card"), ["Enter your card details", ["shop.example"]])
  assert.deepEqual(await asked("card", "enter your CARD details."), ["Enter your card details", ["shop.example"]])
  assert.deepEqual(await asked("card", "Enter test card details only"), ["Enter your card details", ["shop.example", "“Enter test card details only”"]])
  assert.deepEqual(await asked("password", "Sign in to Little Lamps"), ["Type your password", ["shop.example", "“Sign in to Little Lamps”"]])
  assert.deepEqual(await asked("code", "Enter the code"), ["Enter the code", ["shop.example"]])
  assert.deepEqual(await asked("check", "Tick the box"), ["Show that you are a person", ["shop.example", "“Tick the box”"]])
  assert.deepEqual(await asked("other", "Choose your photo"), ["Choose your photo", []])
})

test("1: a call made while Pact is paused waits, and does nothing that was asked before", async t => {
  const s = await shopping(t)
  await s.window.ask("pause", { on: true })
  let back = false
  const call = s.press(s.got, 'button "Add to basket"').then(got => { back = true; return got })
  await s.view(j => j.state !== "working")
  assert.deepEqual([back, s.hands.count("press")], [false, 0])
  await s.window.ask("pause", { on: false })
  assert.equal((await call).words, refused.paused)
  assert.equal(s.hands.count("press"), 0)
})
