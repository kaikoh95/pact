// Whole jobs, each from the words to the end, with the person's part done in Pact's real page. What happened is
// read from the shop, never from Pact.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { check } from "../../engine/src/record.ts"
import { refused } from "../src/brief.ts"
import type { Got } from "../src/brains/brain.ts"
import { entries, number, type Script } from "./scripted.ts"
import { together, type Together } from "./together.ts"

const buyer = { "Full name": "Ana Tan", Email: "ana@example.test", Address: "1 Lamp Street", "Town or city": "Singapore", Postcode: "049123" }
const card = { "Card number": "5555555555554444", "Expiry (MM/YY)": "11/31", "Security code": "7391" }

/** An AI buying a lamp the ordinary way. It says each step, and remembers what Pact told it. */
function shopper(o: { lamp?: "a" | "b"; atLamp?: () => Promise<void> } = {}) {
  const says: string[] = [], told: Got[] = []
  let address = ""
  const script: Script = async ({ call }) => {
    let got: Got
    const act = async (tool: string, details: object, say: string) => {
      says.push(say)
      got = await call(tool, { ...details, say })
      told.push(got)
      return got
    }
    const press = (what: string, say: string, step: number) => act("press", { number: number(got, what), step }, say)
    await call("plan", { title: "Desk lamp", steps: ["Find the lamp", "Fill in delivery", "Enter your card", "Pay"], yours: [3] })
    await act("open", { address: `${address}/lamps/${o.lamp ?? "a"}`, step: 1 }, "Opening the lamp")
    if (o.atLamp) {
      await o.atLamp()
      await press('button "Add to basket"', "Adding it to the basket", 1) // what they said comes back instead
      says.pop()
      await act("open", { address: `${address}/lamps/b`, step: 1 }, "Opening the cheaper one")
    }
    await press('button "Add to basket"', "Adding it to the basket", 1)
    await press('link "Checkout"', "Going to checkout", 1)
    got = await call("look", { all: true })
    for (const [field, words] of Object.entries(buyer)) await act("type", { number: number(got, `field "${field}"`), words, step: 2 }, `Filling in ${field}`)
    await act("choose", { number: number(got!, 'menu "Country"'), option: "Singapore", step: 2 }, "Choosing Singapore")
    says.push("Enter your card details")
    told.push(await call("hand_over", { what: "card", say: "Enter your card details", step: 3 }))
    got = await call("look", { all: true })
    await press('button "Pay now"', "Paying", 4)
    const bought = got!.window?.includes("Order placed") ?? false
    await call("finish", { result: bought ? "Order placed." : "The lamp is in the checkout and nothing was paid.", done: bought })
  }
  return { script, says, told, at: (shop: string) => { address = shop } }
}

/** The person's part at the card: they take over, type it in the window Pact was using, and hand back. */
async function enterCard(s: Together) {
  const asked = await s.question()
  await asked.yes()
  const hand = s.page.locator("main").getByRole("button", { name: "Hand back" })
  await hand.waitFor()
  const theirs = s.hands.page(s.hands.asked.findLast(one => one.do === "see")!.with.window)
  for (const [field, words] of Object.entries(card)) await theirs.getByLabel(field).fill(words)
  await hand.click()
}

const bought = (s: Together) => s.shop.orders.map(order => [order.totalCents, order.items.map(line => `${line.qty} ${line.name}`)])

/** Set up as it comes, asked, the card typed, and paid with a yes. */
async function firstLamp(s: Together) {
  const job = await s.ask("Buy me a desk lamp for under $30")
  await enterCard(s)
  const paying = await s.question()
  assert.equal(paying.title, "Pay $24.00?")
  assert.equal(s.shop.orders.length, 0, "nothing is bought before the yes")
  await paying.yes()
  return { job, done: await s.ended(job.id) }
}

/** Every file in Pact's folder, as bytes. */
const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true, recursive: true })
  .filter(one => one.isFile()).map(one => join(one.parentPath, one.name))

// Each journey has a Pact, a shop and hands of its own, so they run side by side.
describe("journeys", { concurrency: 4 }, () => {
  test("from an empty folder through set-up to a bought lamp, its Replay, its Why? and a proof that verify.ts accepts", async t => {
    const ai = shopper()
    const s = await together(t, { ai: ai.script, fresh: true })
    ai.at(s.shop.address)
    const { page } = s
    await page.getByRole("radio", { name: "Dew" }).check()
    await page.getByRole("button", { name: "Continue" }).click()
    await page.getByRole("heading", { name: "Your AI is ready" }).waitFor()
    await page.getByRole("button", { name: "Continue" }).click()

    const { job, done } = await firstLamp(s)
    assert.deepEqual(s.brain!.failed, [])
    assert.deepEqual(bought(s), [[2400, ["1 Lamp A"]]])
    assert.equal(done.state, "done")
    await page.getByRole("heading", { name: "Result" }).waitFor()
    assert.deepEqual(done.steps.map(step => step.words), ai.says)
    assert.ok(done.steps.every(step => step.state === "done"), JSON.stringify(done.steps))
    assert.ok(!JSON.stringify([s.brain!.calls, done]).includes(card["Card number"]))

    await page.getByRole("link", { name: "Replay" }).click()
    for (const words of ai.says) await page.getByRole("list", { name: "Steps" }).getByText(words, { exact: true }).first().waitFor()
    await page.getByRole("link", { name: "History" }).first().click()
    await page.goto(`${s.address}/job/${job.id}`)
    await page.getByRole("heading", { name: "Why?" }).waitFor()
    await page.getByText(/signed entries, all check out/).waitFor()

    await page.getByRole("button", { name: "Save proof" }).click()
    await page.getByText(/^Saved to /).waitFor()
    const proofs = join(s.home, "recordings", "Proofs")
    const [file, ...others] = readdirSync(proofs)
    assert.deepEqual(others, [])
    const verdict = execFileSync(process.execPath, [new URL("../../engine/src/verify.ts", import.meta.url).pathname, join(proofs, file!)], { encoding: "utf8", timeout: 20_000 })
    assert.ok(verdict.length, "verify.ts says what it found")
    assert.deepEqual(check(entries(s.home, job.id), JSON.parse(readFileSync(join(s.home, "kept.json"), "utf8"))).ok, true)
  })

  test('"the cheaper one", said halfway, buys Lamp B and nothing else', async t => {
    let atLamp!: () => void, said!: () => void
    const there = new Promise<void>(done => { atLamp = done })
    const heard = new Promise<void>(done => { said = done })
    const ai = shopper({ atLamp: () => { atLamp(); return heard } })
    const s = await together(t, { ai: ai.script })
    ai.at(s.shop.address)

    const job = await s.ask("Buy me a desk lamp")
    await there
    await s.page.getByRole("textbox", { name: "Tell Pact something" }).fill("The cheaper one")
    await s.page.getByRole("textbox", { name: "Tell Pact something" }).press("Enter")
    await s.page.locator('.chat li[data-from="you"]').filter({ hasText: "The cheaper one" }).waitFor()
    said()
    await enterCard(s)
    const paying = await s.question()
    assert.equal(paying.title, "Pay $18.00?")
    await paying.yes()
    await s.ended(job.id)

    assert.deepEqual(s.brain!.failed, [])
    assert.ok(ai.told.some(got => got.words.includes("They said: The cheaper one")), "the AI was told in Pact's own words")
    assert.deepEqual(bought(s), [[1800, ["1 Lamp B"]]])
  })

  test("the card is typed while the avatar can't see, and the number is nowhere but in the shop", async t => {
    const ai = shopper()
    const s = await together(t, { ai: ai.script })
    ai.at(s.shop.address)
    const job = await s.ask("Buy me a desk lamp")
    const asked = await s.question()
    assert.match((await s.page.locator("main .ask-kept").innerText()), /Pact won’t see your card/)
    await asked.yes()
    const hand = s.page.locator("main").getByRole("button", { name: "Hand back" })
    await hand.waitFor()
    const looks = s.hands.asked.filter(one => one.do === "see" || one.do === "still" || one.do === "glance").length
    const theirs = s.hands.page(s.hands.asked.findLast(one => one.do === "see")!.with.window)
    for (const [field, words] of Object.entries(card)) await theirs.getByLabel(field).fill(words)
    assert.equal(s.hands.asked.filter(one => one.do === "see" || one.do === "still" || one.do === "glance").length, looks, "nothing was looked at meanwhile")
    await hand.click()
    const paying = await s.question()
    await paying.yes()
    const done = await s.ended(job.id)

    assert.deepEqual(s.shop.orders.map(order => order.card), ["4444"])
    const number = new RegExp(card["Card number"].match(/.{4}/g)!.join("[ -]?"))
    const seen = [JSON.stringify([s.brain!.calls, s.brain!.runs.map(run => [run.brief, run.wish, run.told])]), JSON.stringify(done),
      JSON.stringify(await Promise.all((["now", "history", "me", "recipes"] as const).map(view => s.window.view(view)))),
      await s.page.content()]
    for (const [at, text] of seen.entries()) assert.doesNotMatch(text, number, `answer or view ${at}`)
    await s.kill() // nothing is being written while the folder is read
    const kept = files(s.home)
    assert.ok(kept.length > 3, "the folder was looked through")
    for (const file of kept) {
      const bytes = readFileSync(file)
      for (const text of [bytes.toString("latin1"), bytes.toString("utf16le")]) assert.doesNotMatch(text, number, file)
    }
  })

  test("no to the payment: nothing is bought, and the job says where things stand", async t => {
    const ai = shopper()
    const s = await together(t, { ai: ai.script })
    ai.at(s.shop.address)
    const job = await s.ask("Buy me a desk lamp")
    await enterCard(s)
    const paying = await s.question()
    assert.equal(paying.title, "Pay $24.00?")
    await paying.no()
    const ended = await s.ended(job.id)

    assert.deepEqual(s.shop.orders, [])
    assert.equal(ai.told.at(-1)!.words, refused.declined)
    assert.equal(ended.result, "The lamp is in the checkout and nothing was paid.")
    await s.page.getByText("The lamp is in the checkout and nothing was paid.").first().waitFor()
    await s.page.locator(".why-words").filter({ hasText: /said no/i }).first().waitFor()
  })

  test("the first job again as an exact recipe, with no AI in the service", async t => {
    const ai = shopper()
    const s = await together(t, { ai: ai.script })
    ai.at(s.shop.address)
    await firstLamp(s)
    const { page } = s
    await page.locator("main").getByRole("button", { name: "Save as a recipe" }).first().click()
    const dialog = page.getByRole("dialog")
    await dialog.getByRole("radio", { name: /^Exact/ }).check()
    await dialog.getByRole("button", { name: "Save recipe" }).click()
    await page.waitForURL(/\/recipes\/./)
    const recipe = new URL(page.url()).pathname
    const calls = s.brain!.calls.length

    await s.again({ without: "ai" })
    await page.goto(`${s.address}${recipe}`)
    for (const [field, words] of Object.entries(buyer)) await page.getByRole("textbox", { name: `What to type in ${field}` }).fill(words)
    await page.getByRole("button", { name: "Use it" }).click()
    await page.waitForURL(/\/job\//)
    const again = new URL(page.url()).pathname.split("/")[2]!
    await enterCard(s)
    const paying = await s.question()
    assert.equal(paying.title, "Pay $24.00?")
    assert.equal(s.shop.orders.length, 1, "the recipe asks before it pays, like anything else")
    await paying.yes()
    const done = await s.ended(again)

    assert.equal(done.state, "done", done.result)
    assert.deepEqual(bought(s), [[2400, ["1 Lamp A"]], [2400, ["1 Lamp A"]]])
    assert.equal(s.brain!.calls.length, calls)
  })
})
