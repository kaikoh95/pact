// What a yes or a no covers, and what is shown when it is asked.
import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import type { Got } from "../src/brains/brain.ts"
import { refused } from "../src/brief.ts"
import { control, number, pact, pretendHands, puppet, type Page } from "./scripted.ts"

const SITE = "https://shop.example/"

/** A job with a puppet AI that has opened the first page. */
async function job(t: TestContext, pages: Record<string, () => Page>, o: { limits?: object; address?: string; now?: () => number } = {}) {
  const ai = puppet()
  const hands = pretendHands(pages)
  // a question that is still open is taken away with its job, before the service closes
  let stop = async () => {}
  t.after(() => stop())
  const it = await pact(t, { brains: [ai.brain], hands, ...(o.now && { now: o.now }) })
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
