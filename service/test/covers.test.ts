// What a yes or a no covers, and what is shown when it is asked.
import assert from "node:assert/strict"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { test, type TestContext } from "node:test"
import type { Got } from "../src/brains/brain.ts"
import { answers, refused } from "../src/brief.ts"
import { control, folder, number, pact, pretendHands, puppet, type Page } from "./scripted.ts"

const SITE = "https://shop.example/"

/** A job with a puppet AI that has opened the first page. */
async function job(t: TestContext, pages: Record<string, () => Page>, o: { limits?: object; address?: string; now?: () => number; own?: (address: string) => void } = {}) {
  const ai = puppet()
  const hands = pretendHands(pages)
  // a question that is still open is taken away with its job, before the service closes
  let stop = async () => {}
  t.after(() => stop())
  const it = await pact(t, { brains: [ai.brain], hands, ...(o.now && { now: o.now }) })
  o.own?.(it.service.address)
  await it.window.ask("limits", { currency: "USD", oneCents: 10_000, monthCents: 50_000, ...o.limits } as never)
  const { job } = await it.window.ask("ask", { words: "Buy me a desk lamp" })
  stop = async () => { await it.window.ask("stop", { job }).catch(() => {}) }
  const address = o.address ?? SITE
  const got = await ai.call("open", { address, say: "Opening" })
  const seen = new Set<string>()
  /** The question the call asks, or nothing if it is over without one. */
  async function asks(call: Promise<Got>) {
    let over = false
    const done = call.then(() => { over = true; return undefined })
    const question = it.window.view(`job/${job}`, j => over || j.questions.some(q => !seen.has(q.id))).then(j => j.questions.find(q => !seen.has(q.id)))
    const found = await Promise.race([done, question])
    if (found) seen.add(found.id)
    return found
  }
  const answer = (id: string, yes: boolean, ahead?: boolean) => it.window.ask("answer", { question: id, yes, ...(ahead && { ahead }) })
  const page = () => [...hands.windows.values()].at(-1)!
  const press = (what: string, from: Got = got) => ai.call("press", { number: number(from, what), say: "Pressing it" })
  return { ...it, ai, hands, job, got, asks, answer, page, press }
}

const lamp = (name = "Pay now", price = "$5.00"): Page => ({ title: "Lamp", url: SITE, words: ["Order total", price], controls: [control("button", name, { mark: "pay", at: [200, 300, 120, 40] })] })

test("a no holds when the button only counts down", async t => {
  const s = await job(t, { [SITE]: () => lamp("Pay now (29 s left)") })
  const first = s.press("button")
  await s.answer((await s.asks(first))!.id, false)
  await first
  s.page().controls[0]!.name = "Pay now (28 s left)"
  const got = await s.ai.call("look")
  const again = s.press("button", got)
  assert.equal((await s.asks(again))?.title, undefined, "asked again after a no")
  assert.equal((await again).words, refused.declined)
})

test("a no holds when the button is pointed at or reached with a key", async t => {
  const page = lamp()
  page.controls[0]!.focused = true
  const s = await job(t, { [SITE]: () => page })
  const first = s.press("button")
  await s.answer((await s.asks(first))!.id, false)
  await first
  await s.ai.call("look", { picture: true })
  for (const [i, call] of [() => s.ai.call("point", { x: 260, y: 320, say: "Paying" }), () => s.ai.call("keys", { keys: "space", say: "Paying" }), () => s.ai.call("keys", { keys: "Return", say: "Paying" })].entries()) {
    const again = call()
    assert.equal((await s.asks(again))?.title, undefined, `asked again after a no: ${i}`)
    assert.equal((await again).words, refused.declined)
  }
})

test("a payment that may have happened is not made again without asking, whatever makes it", async t => {
  const s = await job(t, { [SITE]: () => lamp() }, { limits: { freeCents: 1000 } })
  s.hands.on("press", () => ({ did: false, why: "unsure" }))
  await s.press("button")
  await s.ai.call("look", { picture: true })
  const q = await s.asks(s.ai.call("point", { x: 260, y: 320, say: "Paying" }))
  assert.match(q?.lines.join("\n") ?? "", /Pact already did this once, at /, `pressed ${s.hands.count("press")} times without a question`)
})

test("after a payment, the same amount at the same place is asked about, also from another button", async t => {
  const two = (): Page => ({ title: "Lamp", url: SITE, words: ["Order total", "$5.00"], controls: [
    control("button", "Pay now", { at: [10, 10, 120, 30] }), control("button", "Buy it", { at: [10, 60, 120, 30] })] })
  const s = await job(t, { [SITE]: two }, { limits: { freeCents: 1000 } })
  await s.press('button "Pay now"')
  const q = await s.asks(s.press('button "Buy it"'))
  assert.match(q?.lines.join("\n") ?? "", /Pact already did this once, at /, "paid twice without a question")
  assert.equal(s.hands.count("press"), 1)
})

test("numbers that tell two buttons apart still do", async t => {
  const two = (): Page => ({ title: "Lamps", url: SITE, words: [], controls: [
    control("button", "Delete lamp 1", { at: [10, 10, 120, 30] }), control("button", "Delete lamp 2", { at: [10, 60, 120, 30] })] })
  const s = await job(t, { [SITE]: two })
  const first = s.press('button "Delete lamp 1"')
  await s.answer((await s.asks(first))!.id, false)
  await first
  assert.ok(await s.asks(s.press('button "Delete lamp 2"')), "a no to one was taken for a no to the other")
})

// ---------- What is shown ----------

const mail = (more: Record<string, string> = {}, words = "See you at six."): Page => ({ title: "New message", url: SITE, words: [], controls: [
  control("field", "To", { value: "mo@example.test", at: [10, 10, 300, 20] }),
  ...Object.entries(more).map(([name, value], i) => control("field", name, { value, at: [320, 10 + 30 * i, 100, 20] })),
  control("field", "Message", { many: true, value: words, at: [10, 40, 300, 200] }), control("button", "Send", { at: [10, 300, 80, 30] })] })

test("sending says everybody it goes to, and a copy added after the yes is asked anew", async t => {
  const s = await job(t, { [SITE]: () => mail({ Cc: "ana@example.test", Bcc: "" }) })
  const call = s.press('button "Send"')
  const q = (await s.asks(call))!
  assert.deepEqual(q.lines.filter(line => /example/.test(line) && !line.startsWith("shop")), ["To mo@example.test", "Copy to ana@example.test"])
  assert.deepEqual(q.parts!.to!.map(i => q.lines[i]), ["To mo@example.test", "Copy to ana@example.test"])
  assert.equal(q.lines[q.parts!.place!], "shop.example")
  assert.equal(q.parts!.sum, undefined)
  s.page().controls[2]!.value = "boss@example.test"
  await s.answer(q.id, true)
  assert.ok((await s.asks(call))?.lines.includes("Hidden copy to boss@example.test"))
  assert.equal(s.hands.count("press"), 0)
})

test("a message too long to show says how much more there is, and a change there is asked anew", async t => {
  const long = "Dear Mo. ".repeat(500)
  const s = await job(t, { [SITE]: () => mail({}, long) })
  const call = s.press('button "Send"')
  const q = (await s.asks(call))!
  assert.ok(q.lines.includes(`It goes on for ${long.trim().length - 4000} more letters. The rest is on the page.`), q.lines.slice(-2).join(" | "))
  s.page().controls[1]!.value = `${long}I resign.`
  await s.answer(q.id, true)
  assert.ok(await s.asks(call), "sent with another end on the same yes")
  assert.equal(s.hands.count("press"), 0)
})

const booking = (): Page => ({ title: "Book a visit", url: SITE, words: ["Visits take thirty minutes."], controls: [
  control("choice", "Monday 4 January at 09:40", { mark: "early", at: [10, 10, 40, 20] }), control("choice", "Monday 4 January at 14:30", { mark: "late", at: [60, 10, 40, 20] }),
  control("field", "Your name", { at: [10, 40, 200, 20] }), control("field", "Party size", { at: [10, 70, 50, 20] }), control("field", "Clinic", { value: "Brindle Lane", at: [10, 100, 200, 20] }),
  control("button", "Book appointment", { at: [10, 140, 160, 30] })] })

test("booking shows what was chosen and typed, and anything filled in that changes is asked anew", async t => {
  const s = await job(t, { [SITE]: booking })
  s.hands.on("press", ({ mark }) => {
    const hit = s.page().controls.find(one => one.mark === mark)
    if (hit?.role === "choice") hit.on = true
    return { did: true, how: "press" }
  })
  await s.press('choice "Monday 4 January at 14:30"')
  await s.ai.call("type", { number: number(s.got, 'field "Your name"'), words: "Ana Tan", say: "Typing" })
  await s.ai.call("type", { number: number(s.got, 'field "Party size"'), words: "2", say: "Typing" })
  const call = s.press('button "Book appointment"')
  const q = (await s.asks(call))!
  assert.deepEqual(q.lines, ["“Pressing it”", "shop.example", "Filled in: Monday 4 January at 14:30, Ana Tan, Party size 2"])
  s.page().controls[4]!.value = "Harbour Road"
  await s.answer(q.id, true)
  assert.ok(await s.asks(call), "booked on a yes to another clinic")
  assert.equal(s.hands.count("press"), 1)
})

const one = (name: string, words: string[] = [], role: "button" | "link" = "button"): Page => ({ title: "Page", url: SITE, words, controls: [control(role, name, { at: [10, 10, 200, 30] })] })

test("the button's own words are shown when they say more than the title", async t => {
  const said = async (name: string, words: string[] = []) => {
    const s = await job(t, { [SITE]: () => one(name, words) })
    const q = (await s.asks(s.press("button")))!
    return q.lines.filter(line => line.startsWith("The button says"))
  }
  assert.deepEqual(await said("Delete my account"), ["The button says “Delete my account”"])
  for (const plain of ["Delete", "Send", "Sign in"]) assert.deepEqual(await said(plain), [], plain)
  for (const plain of ["Pay $24.00", "Pay now", "Place your order"]) assert.deepEqual(await said(plain, ["Order total", "$24.00"]), [], plain)
})

test("an AI's words are one line, in quotation marks, straight under the title", async t => {
  const s = await job(t, { [SITE]: () => one("Delete") })
  const q = (await s.asks(s.ai.call("press", { number: number(s.got, "button"), say: "Removing the “old” draft", why: "You don't need it any more" })))!
  assert.deepEqual(q.lines, ["“Removing the 'old' draft. You don't need it any more”", "shop.example"])
})

test("an AI's words that say no more than the title are left out, and its reason stays", async t => {
  const first = async (name: string, say: string, words: string[] = [], why?: string) => {
    const s = await job(t, { [SITE]: () => one(name, words) })
    return (await s.asks(s.ai.call("press", { number: number(s.got, "button"), say, ...(why && { why }) })))!.lines[0]
  }
  const total = ["Order total", "$24.00"]
  for (const plain of ["Paying", "Placing the order", "Paying $24.00"]) assert.equal(await first("Pay now", plain, total), "shop.example", plain)
  assert.equal(await first("Reserve", "Booking the appointment"), "shop.example")
  assert.equal(await first("Send", "Sending your reply"), "shop.example")
  assert.equal(await first("Pay now", "Paying for Lamp B", total), "“Paying for Lamp B”")
  assert.equal(await first("Pay now", "Paying $9.00", total), "“Paying $9.00”", "another amount than the page's is worth knowing")
  assert.equal(await first("Pay now", "Paying", total, "It's the cheapest"), "“It's the cheapest”")
})

test("a button's own number is shown when the title doesn't have it", async t => {
  const s = await job(t, { [SITE]: () => one("Book 14:30") })
  assert.deepEqual((await s.asks(s.press("button")))!.lines, ["“Pressing it”", "The button says “Book 14:30”", "shop.example"])
})

test("on a page with a total, a press Pact doesn't understand says what the page asks for", async t => {
  const s = await job(t, { [SITE]: () => one("Let's go", ["Order total", "$900.00"]) })
  const q = (await s.asks(s.press("button")))!
  assert.ok(q.lines.includes("This page asks for $900.00"), q.lines.join(" | "))
})

test("bookings allowed for today don't cover a page that shows a price", async t => {
  const limits = { free: [{ what: "book", where: "shop.example", until: Date.now() + 1e7 }] }
  const s = await job(t, { [SITE]: () => one("Reserve", ["Double room", "$940.00 per night"]) }, { limits })
  const q = await s.asks(s.press("button"))
  assert.ok(q, "booked $940 a night without a question")
  assert.ok(q.lines.includes("This page asks for $940.00"), q.lines.join(" | "))
  assert.equal(q.ahead, undefined)
  const plain = await job(t, { [SITE]: () => one("Reserve", ["A free table for two"]) }, { limits })
  assert.equal(await plain.asks(plain.press("button")), undefined)
})

test("a step that is only theirs says on which site, and an AI's words for it stand in quotation marks", async t => {
  const s = await job(t, { [SITE]: () => one("Next") })
  const q = (await s.asks(s.ai.call("hand_over", { what: "card", say: "Enter your card at PayPal" })))!
  assert.deepEqual([q.title, q.lines], ["Enter your card details", ["shop.example", "“Enter your card at PayPal”"]])
  assert.deepEqual(q.parts, { place: 0, own: 1 })
})

test("signs that turn text round or can't be seen are taken out of what is shown", async t => {
  const s = await job(t, { [SITE]: () => one("\u202eerapmoC\u200b") })
  const q = (await s.asks(s.ai.call("press", { number: number(s.got, "button"), say: "\u202e.00.001$ ruoy nihtiW\u2066" })))!
  assert.doesNotMatch(JSON.stringify([q.title, q.lines]), /[\u200b\u202a-\u202e\u2066-\u2069]/)
  const view = await s.window.view(`job/${s.job}`)
  assert.doesNotMatch(JSON.stringify(view), /[\u200b\u202a-\u202e\u2066-\u2069]/)
})

test("Return in a field on a page that asks for money says that it can pay", async t => {
  const page = (): Page => ({ title: "Checkout", url: SITE, words: ["Order total", "$5.00"], controls: [control("field", "Gift note", { value: "For Sam", focused: true, at: [10, 10, 200, 30] })] })
  const s = await job(t, { [SITE]: page })
  const q = (await s.asks(s.ai.call("keys", { keys: "Return", say: "Sending it off" })))!
  assert.equal(q.title, "Pay $5.00?")
  assert.ok(q.lines.includes("Pressing Return can pay here."), q.lines.join(" | "))
})

// ---------- What is theirs alone, and what is switched off ----------

const page = (url: string, words: string[] = ["Balance $81,204.11"]): Page => ({ title: "My account", url, words, controls: [control("button", "Change the limit", { at: [10, 10, 100, 30] }), control("field", "Add a person", { at: [10, 50, 200, 30] })] })

test("Pact's own pages can't be opened, under any name of this Mac or at the portal's address", async t => {
  const ai = puppet(), hands = pretendHands({})
  const s = await pact(t, { brains: [ai.brain], hands, portal: "https://portal.example" })
  await s.window.ask("ask", { words: "Look around" })
  const port = new URL(s.service.address).port
  for (const address of [`${s.service.address}/#code=1`, `localhost:${port}/limits`, `http://127.1:${port}/`, `http://[::1]:${port}/`, `http://0.0.0.0:${port}/`, `http://pact.localhost.:${port}/`, "https://portal.example/jobs"]) {
    assert.equal((await ai.call("open", { address, say: "Opening" })).words, answers.ownPages, address)
  }
  assert.equal((await ai.call("open", { app: "Pact", say: "Opening" })).words, answers.ownPages)
  assert.equal(hands.count("open"), 0)
})

test("a window that turns out to be Pact's own gives the AI nothing, and nothing is pressed or typed there", async t => {
  let own = ""
  const s = await job(t, { [SITE]: () => page(own) }, { own: address => { own = `${address}/limits` } })
  assert.equal(s.got.window?.includes("81,204"), false, s.got.window)
  assert.match(s.got.window!, /This is Pact's own/)
  assert.equal((await s.ai.call("type", { words: "Eve", say: "Adding" })).words, answers.ownPages)
  assert.equal((await s.ai.call("keys", { keys: "Return", say: "Saving" })).words, answers.ownPages)
  assert.equal((await s.ai.call("scroll", { to: "down", say: "Looking" })).words, answers.ownPages)
  assert.equal(s.hands.acts().length, 0)
})

test("a window that went to Pact's own page since the AI looked is not typed into", async t => {
  let here = ""
  const s = await job(t, { [SITE]: () => page(SITE, []) }, { own: address => { here = address } })
  const id = s.page().window.id
  s.page().window.url = `${here}/limits`
  s.hands.tell({ told: "changed", window: id })
  await s.window.ask("settings", {})
  assert.equal((await s.ai.call("keys", { keys: "Tab", say: "Moving" })).words, answers.ownPages)
  assert.equal(s.hands.acts().length, 0)
})

for (const [name, limits, address, words] of [
  ["a switched off site", { off: ["bank.example"] }, "https://bank.example/account", refused.switched_off],
  ["a site for messages while Pact stays out of them", { messages: "never" }, "https://web.whatsapp.com/", refused.messages_off],
] as const) {
  test(`${name} is not read for the AI, however it got there`, async t => {
    const s = await job(t, { "https://short.example/x": () => page(address) }, { limits, address: "https://short.example/x" })
    assert.doesNotMatch(s.got.window ?? "", /81,204|Change the limit/, s.got.window)
    assert.ok((s.got.window ?? s.got.words).includes(words), s.got.window)
    assert.equal((await s.ai.call("keys", { keys: "Tab", say: "Moving" })).words, words)
    assert.equal(s.hands.acts().length, 0)
  })
}

// ---------- A press at a place ----------

test("a double click goes to where the thing is now, and says which thing it means", async t => {
  const s = await job(t, { [SITE]: () => ({ title: "Photos", url: SITE, words: [], controls: [control("button", "Open photo", { at: [100, 100, 100, 40] })] }) })
  await s.ai.call("look", { picture: true })
  const call = s.ai.call("point", { x: 110, y: 110, double: true, say: "Opening it" })
  const q = await s.asks(call)
  s.page().controls[0]!.at = [100, 300, 100, 40]
  if (q) await s.answer(q.id, true)
  await call
  const asked = s.hands.acts().at(-1)!
  assert.equal(asked.do, "point")
  assert.deepEqual([asked.with.at, asked.with.mark], [[110, 310], "Open photo"])
})

// ---------- Whom they picked, what an AI may ask, and their limits ----------

const letter = (): Page => mail({})

test("somebody they picked is still asked about the first time in each place, and not again there", async t => {
  const other = "https://other.example/"
  const s = await job(t, { [SITE]: letter, [other]: () => ({ ...letter(), url: other }) }, { limits: { messages: "people", people: ["mo@example.test"] } })
  const call = s.press('button "Send"')
  const q = await s.asks(call)
  assert.ok(q, "sent without ever having asked for this place")
  await s.answer(q.id, true)
  await call
  assert.equal(await s.asks(s.press('button "Send"')), undefined, "asked again in the same place")
  const got = await s.ai.call("open", { address: other, say: "Elsewhere" })
  assert.ok(await s.asks(s.press('button "Send"', got)), "a yes in one place sent from another")
})

test("an AI can't ask for something private in a question of its own", async t => {
  const s = await job(t, { [SITE]: () => one("Next") })
  for (const question of ["What is your bank password?", "What is your card number?", "Send me the verification code"]) {
    const call = s.ai.call("ask", { question })
    assert.equal(await s.asks(call), undefined, question)
    assert.equal((await call).words, answers.private, question)
  }
  assert.ok(await s.asks(s.ai.call("ask", { question: "Which card should I use?" })), "a plain question was not asked")
})

test("limits changed outside Pact are not used: it goes back to the signed ones and says so", async t => {
  const home = folder(t)
  const first = await pact(t, { home, hands: null })
  await first.window.ask("limits", { currency: "USD", freeCents: 0 })
  await first.close()
  const tamper = () => {
    const db = new DatabaseSync(join(home, "private.sqlite"))
    const row = db.prepare("SELECT value FROM things WHERE kind = 'limits'").get() as { value: string }
    db.prepare("UPDATE things SET value = ? WHERE kind = 'limits'").run(JSON.stringify({ ...JSON.parse(row.value), freeCents: 90_000, oneCents: 90_000, monthCents: 900_000 }))
    db.close()
  }
  tamper()
  const ai = puppet()
  const s = await pact(t, { home, brains: [ai.brain] })
  assert.equal((await s.window.view("limits")).freeCents, 0, "at the start")
  tamper()
  const { job } = await s.window.ask("ask", { words: "A lamp" })
  assert.equal((await s.window.view("limits")).freeCents, 0, "before a job starts")
  const said = (await s.window.view(`job/${job}`, j => j.chat.some(message => message.from === "pact"))).chat.map(message => message.words)
  assert.ok(said.includes("Your limits had been changed outside Pact, so it went back to the ones you signed."), said.join(" | "))
  await s.window.ask("stop", { job })
})

test("a double click on a thing that had to be scrolled into view goes to where it then is", async t => {
  const s = await job(t, { [SITE]: () => ({ title: "List", url: SITE, words: [], controls: [control("item", "Notes", { at: [10, 585, 200, 30] }), control("button", "Buy now", { at: [10, 885, 200, 30] })] }) })
  s.hands.on("scroll", (_details, usual) => {
    for (const one of s.page().controls) one.at = [one.at[0], one.at[1] - 300, one.at[2], one.at[3]]
    return usual()
  })
  await s.ai.call("look", { picture: true })
  const call = s.ai.call("point", { x: 100, y: 592, double: true, say: "Opening notes" })
  if (await s.asks(call)) return
  assert.deepEqual(s.hands.acts().findLast(one => one.do === "point")!.with.at, [100, 292])
})

test("what moves by itself on a page doesn't ask again, and what somebody fills in does", async t => {
  const page = (): Page => ({ title: "Visit", url: SITE, words: [], controls: [
    control("field", "Address and search", { value: SITE, search: true, at: [10, 0, 400, 20] }), control("slider", "Seek", { value: "0:00", at: [10, 30, 200, 10] }),
    control("tab", "Photo 1", { on: true, at: [10, 50, 50, 20] }), control("tab", "Photo 2", { at: [70, 50, 50, 20] }),
    control("box", "Send me reminders", { on: true, at: [10, 80, 20, 20] }), control("button", "Book appointment", { at: [10, 140, 160, 30] })] })
  for (const ticks of [false, true]) {
    const s = await job(t, { [SITE]: page })
    // every look finds the page moved on
    let turn = 0
    s.hands.on("see", (_details, usual) => {
      turn++
      const [bar, slider, one, two, box] = s.page().controls
      bar!.value = `${SITE}#${turn}`
      slider!.value = `0:${turn}`
      one!.on = turn % 2 === 0
      two!.on = turn % 2 === 1
      return usual()
    })
    const call = s.press('button "Book appointment"')
    const q = (await s.asks(call))!
    if (ticks) s.page().controls[4]!.on = false
    await s.answer(q.id, true)
    assert.equal(!!await s.asks(call), ticks, ticks ? "booked on a yes to another tick" : "asked again about what only moved")
    assert.equal(s.hands.count("press"), ticks ? 0 : 1)
  }
})

test("what was chosen stays filled in when the page changes its own address", async t => {
  const s = await job(t, { [SITE]: booking })
  s.hands.on("press", ({ mark }) => {
    const hit = s.page().controls.find(one => one.mark === mark)
    if (hit?.role === "choice") hit.on = true
    s.page().window.url = `${SITE}day/4`
    return { did: true, how: "press" }
  })
  await s.press('choice "Monday 4 January at 14:30"')
  s.hands.on("type", ({ mark, words }) => {
    s.page().controls.find(one => one.mark === mark)!.value = words
    s.page().window.url = `${SITE}day/4/name`
    return { did: true, how: "keys" }
  })
  await s.ai.call("type", { number: number(s.got, 'field "Your name"'), words: "Ana Tan", say: "Typing" })
  const q = (await s.asks(s.press('button "Book appointment"')))!
  assert.ok(q.lines.includes("Filled in: Monday 4 January at 14:30, Ana Tan"), q.lines.join(" | "))
})
