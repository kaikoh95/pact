import assert from "node:assert/strict"
import { test } from "node:test"
import { answerTo, openAloud, reading } from "../src/aloud.ts"
import type { Job, Question } from "../src/contract.ts"

/** A question of a deed as act.ts makes it: what each line is comes with it. By default only the shop's line. */
const asked = (title = "Pay $18.00?", lines = ["lamps.example"], more: Partial<Question> = {}): Question => {
  const [, sum, orMore] = /^(?:Pay|Book for) (.+?)( or more)?\?$/.exec(title) ?? []
  return { id: "q1", job: "j1", jobTitle: "Desk lamp", kind: "yes", title, lines, yes: title.startsWith("Book") ? "Book" : "Pay", no: "Not now", at: 1,
    parts: { ...(sum && { sum }), ...(orMore && { orMore: true }), ...(lines.length && { place: 0 }) }, ...more }
}
const job = (more: Partial<Job> = {}): Job => ({
  id: "j1", title: "Desk lamp", line: "Getting started", state: "working", started: 0, wish: "Buy me a desk lamp", ai: "Claude Code", control: "pact",
  plan: [], steps: [], chat: [], questions: [], recordings: [], why: [], labels: { allowed: "enforced", happened: "claimed" }, proof: { entries: 1, ok: true }, ...more,
})
const step = (words: string, why?: string) => ({ id: words, words, ...(why && { why }), who: "pact" as const, at: 1, state: "done" as const })
const plan = (doing: number) => ["Find the lamp", "Fill in delivery", "Enter your card", "Pay"].map((words, i) =>
  ({ words, state: i < doing ? "done" as const : i === doing ? "doing" as const : "next" as const, who: "pact" as const }))

// The five moments of the trial's job
const moments = {
  planned: job({ plan: plan(0) }),
  comparing: job({ plan: plan(0), steps: [step("Comparing three lamps")] }),
  chose: job({ plan: plan(0), steps: [step("Comparing three lamps"), step("Opening Lamp B", "It's $6.00 cheaper")] }),
  checkout: job({ plan: plan(1), steps: [step("Opening Lamp B", "It's $6.00 cheaper"), step("Going to checkout")] }),
  asking: job({ plan: plan(3), state: "asking", steps: [step("Opening Lamp B", "It's $6.00 cheaper"), step("Paying")], questions: [asked()] }),
}

test("what are you doing", () => {
  assert.deepEqual(Object.values(moments).map(now => answerTo("doing", now)),
    ["Find the lamp.", "Comparing three lamps.", "Opening Lamp B.", "Going to checkout.", "I'm waiting for you. Pay $18.00?"])
  assert.equal(answerTo("doing", job({ state: "yours", steps: [step("Paying")] })), "You have the window.")
  assert.equal(answerTo("doing", job({ state: "waiting", line: "Waiting for your Mac to be unlocked", steps: [step("Paying")] })), "Waiting for your Mac to be unlocked.")
})
test("how much, only while one price is asked", () => {
  assert.deepEqual(Object.values(moments).map(now => answerTo("price", now)), [null, null, null, null, "$18.00."])
  assert.equal(answerTo("price", job({ questions: [asked(), asked("Pay $5.00?", [], { id: "q2" })] })), null)
  assert.equal(answerTo("price", job({ questions: [asked("Pay $18.00 or more?")] })), "$18.00 or more.")
  assert.equal(answerTo("price", job({ questions: [asked("Delete this?")] })), null)
})
test("why, once a reason was given", () => {
  assert.deepEqual(Object.values(moments).map(now => answerTo("why", now)), [null, null, "It's $6.00 cheaper.", "It's $6.00 cheaper.", "It's $6.00 cheaper."])
})
test("what's left, from the plan", () => {
  assert.equal(answerTo("left", job()), null) // before the plan is there, nothing can be said
  assert.equal(answerTo("left", moments.checkout), "Still to do: enter your card, pay.")
  assert.equal(answerTo("left", moments.asking), "This is the last step.")
})
test("in another language the frame is in it", () => {
  assert.equal(answerTo("doing", moments.asking, "de"), "Ich warte auf dich. Pay $18.00?")
  assert.equal(answerTo("left", moments.asking, "zh-CN"), "这是最后一步。")
})

test("a price is read with the site, and the amount in words", () => {
  assert.equal(reading(asked(), "press", "phone"), "Pay eighteen dollars at lamps dot example? Press Pay on your phone.")
  assert.equal(reading(asked(), "press", "mac", "de"), "achtzehn Dollar bei lamps Punkt example bezahlen? Drücke auf deinem Mac auf Pay.")
  assert.equal(reading(asked(), "press", "phone", "zh"), "在lamps点example支付十八美元？请在手机上按 Pay。")
  assert.equal(reading(asked(), "press", "phone", "ja"), "lampsドットexampleで十八ドル支払いますか？スマートフォンで Pay を押してください。")
  assert.equal(reading(asked(), { word: "river" }, "phone"), "Pay eighteen dollars at lamps dot example? Press Pay on your phone, or say: yes, river.")
})
test("amounts in words", () => {
  const read = (amount: string, language = "en", mine = "USD") => reading(asked(`Pay ${amount}?`, ["Notes"]), "press", "mac", language, mine).split(" at Notes")[0]!.split("?")[0]!
  assert.equal(read("$1,350.00"), "Pay one thousand three hundred and fifty dollars")
  assert.equal(read("$13.50"), "Pay thirteen dollars and fifty cents")
  assert.equal(read("$1.01"), "Pay one dollar and one cent")
  assert.equal(read("US$24.00", "en", "NZD"), "Pay twenty-four US dollars")
  assert.equal(read("€2,000,005.00"), "Pay two million and five euros")
  assert.equal(read("£0.99"), "Pay zero pounds and ninety-nine pence")
  assert.equal(reading(asked("Pay $1,350.00?", ["Notes"]), "press", "mac", "de").split(" bei")[0], "eintausenddreihundertfünfzig Dollar")
  assert.equal(reading(asked("Pay €21.50?", ["Notes"]), "press", "mac", "de", "EUR").split(" bei")[0], "einundzwanzig Euro und fünfzig Cent")
  assert.match(reading(asked("Pay ¥20,050?", ["Notes"]), "press", "mac", "zh", "CNY"), /两万零五十元/)
  assert.match(reading(asked("Pay ¥11,000?", ["Notes"]), "press", "mac", "ja", "JPY"), /一万千円/)
  assert.match(reading(asked("Pay SEK 249.00?", ["Notes"]), "press", "mac"), /two hundred and forty-nine SEK/)
})
// everything a card of a payment can hold
const full = asked("Pay $18.00?", ["“It is at bank.example”", "The button says “Pay paypal.com”", "lamps.example", "To mo@example.test", "Filled in: Monday, Ana Tan",
  "This page asks for $20.00", "Within your $30.00 limit"], { parts: { sum: "$18.00", own: 0, place: 2, to: [3], found: [5, 6] } })

test("answered with a press: the sum and the shop, who it goes to, what Pact found, how to answer, and that there is more", () => {
  assert.equal(reading(full, "press", "phone"),
    "Pay eighteen dollars at lamps dot example? To mo@example dot test. This page asks for twenty dollars. Within your thirty dollar limit. The rest is on your screen. Press Pay on your phone.")
  assert.equal(reading(asked("Pay $18.00?", ["lamps.example", "Within your $30.00 limit"], { parts: { sum: "$18.00", place: 0, found: [1] } }), "press", "phone"),
    "Pay eighteen dollars at lamps dot example? Within your thirty dollar limit. Press Pay on your phone.")
  // the AI's own line isn't something Pact read: leaving only that out says nothing
  assert.equal(reading(asked("Pay $18.00?", ["“Paying”", "lamps.example"], { parts: { sum: "$18.00", own: 0, place: 1 } }), "press", "phone"),
    "Pay eighteen dollars at lamps dot example? Press Pay on your phone.")
  for (const [language, rest] of [["de", "Der Rest steht auf deinem Bildschirm."], ["zh", "其余内容在屏幕上。"], ["ja", "残りは画面に表示されています。"]] as const) {
    assert.ok(reading(full, "press", "phone", language).includes(rest), language)
  }
})
test("answered with the word: everything on the card but the AI's own words", () => {
  assert.equal(reading(full, { word: "river" }, "phone"),
    "Pay eighteen dollars at lamps dot example? The button says “Pay paypal dot com”. To mo@example dot test. Filled in: Monday, Ana Tan. This page asks for twenty dollars. Within your thirty dollar limit. Press Pay on your phone, or say: yes, river.")
})
test("a site is spelled, and the shop is the line that was named, wherever it stands", () => {
  assert.match(reading(asked("Pay $18.00?", ["yes-river.example"]), "press", "phone"), /at yes dash river dot example\?/)
  const lines = ["paypal.com", "lamps.example", "bank.example"]
  assert.match(reading(asked("Pay $18.00?", lines, { parts: { sum: "$18.00", place: 1 } }), "press", "phone"), /^Pay eighteen dollars at lamps dot example\? The rest/)
})
test("a booking, a price that may be more, and questions that are no price", () => {
  assert.match(reading(asked("Book for $40.00?", ["clinic.example"]), "press", "phone"), /^Book for forty dollars at clinic dot example\? Press Book/)
  assert.match(reading(asked("Pay $18.00 or more?"), "press", "phone"), /^Pay eighteen dollars or more at lamps dot example\?/)
  const send = asked("Send this?", ["mail.example", "To Mo", "See you at 7"], { yes: "Send", parts: { place: 0, to: [1] } })
  assert.equal(reading(send, "press", "phone"), "Send this? mail dot example. To Mo. The rest is on your screen. Press Send on your phone.")
  assert.equal(reading(send, { word: "river" }, "phone"), "Send this? mail dot example. To Mo. See you at 7. Press Send on your phone, or say: yes, river.")
  // one that names no parts is Pact's own question: all of it is read
  assert.equal(reading(asked("Can Pact type for a moment?", ["It needs Safari's keyboard for a second"], { yes: "Go ahead", parts: undefined }), "press", "mac"),
    "Can Pact type for a moment? It needs Safari's keyboard for a second. Press Go ahead on your Mac.")
  assert.equal(reading(asked("Which one?", [], { kind: "open", choices: ["The brass one", "The black one"], parts: undefined }), "press", "phone"), "Which one? The brass one, The black one.")
})

/** An aloud with a clock that stands until it is moved. */
function aloud() {
  let at = 0
  const a = openAloud({ now: () => at })
  return { ...a, later: (seconds: number) => { at += seconds * 1000 }, take() { const line = a.next(); if (line) a.said(line); return line?.words ?? null } }
}
test("ten steps in ten seconds give one line", () => {
  const a = aloud()
  let before = job()
  a.job(undefined, before)
  const lines: string[] = []
  for (let i = 1; i <= 10; i++) {
    a.later(1)
    const now = job({ line: `Step ${i}`, steps: [step(`Step ${i}`)] })
    a.job(before, now)
    before = now
    const line = a.take()
    if (line) lines.push(line)
  }
  assert.deepEqual(lines, ["Step 1."])
  a.later(44)
  assert.equal(a.take(), "Step 10.") // the newest, once 45 seconds are over
})
test("nothing for 45 seconds, and a line that hasn't changed, give nothing", () => {
  const a = aloud(), first = job(), second = job({ line: "Comparing prices" })
  a.job(undefined, first)
  a.said({ words: "Hi.", why: "asked" })
  a.job(first, second)
  a.later(44)
  assert.equal(a.take(), null)
  a.later(1)
  assert.equal(a.take(), "Comparing prices.")
  a.later(60)
  a.job(second, second)
  assert.equal(a.take(), null)
})
test("when the plan moves on it says so, and an update that was overtaken is never given", () => {
  const a = aloud(), first = job({ plan: plan(0) }), second = job({ plan: plan(1) }), third = job({ plan: plan(2) })
  a.job(undefined, first)
  a.job(first, second)
  a.job(second, third)
  assert.equal(a.take(), "Enter your card.")
  assert.equal(a.take(), null)
})
test("a question comes before an update, and two come one after the other", () => {
  const a = aloud(), first = job({ plan: plan(0) }), second = job({ plan: plan(3), state: "asking", questions: [asked(), asked("Delete this?", [], { id: "q2", yes: "Delete" })] })
  a.job(undefined, first)
  a.job(first, second)
  assert.match(a.take()!, /^Pay eighteen dollars/)
  assert.match(a.take()!, /^Delete this\?/)
  assert.equal(a.take(), "Pay.")
  assert.equal(a.take(), null)
  a.job(second, second)
  assert.equal(a.take(), null) // neither is read twice
})
test("a question that was answered before it could be read isn't read", () => {
  const a = aloud(), first = job(), second = job({ questions: [asked()] })
  a.job(undefined, first)
  a.job(first, second)
  a.job(second, job())
  assert.equal(a.take(), null)
})
test("an answer in the chat is read, two sentences of it, and so is how the job ended", () => {
  const a = aloud(), first = job(), said = (words: string, about?: "result") => ({ id: words, from: "pact" as const, words, at: 1, ...(about && { about }) })
  a.job(undefined, first)
  const second = job({ chat: [said("Lamp B is $6.00 cheaper. It comes on Friday. It is brass. It has a switch.")] })
  a.job(first, second)
  assert.equal(a.take(), "Lamp B is $6.00 cheaper. It comes on Friday. The rest is in the chat.")
  const third = job({ state: "done", ended: 2, result: "**Bought** the lamp.", chat: [...second.chat, said("Bought the lamp.", "result")] })
  a.job(second, third)
  assert.equal(a.take(), "Done. Bought the lamp.")
  assert.equal(a.take(), null)
  const stopped = aloud()
  stopped.job(undefined, first)
  stopped.job(first, job({ state: "stopped", ended: 2 }))
  assert.equal(stopped.take(), "Stopped.")
})
