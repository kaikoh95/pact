// Whole jobs, each from the words to the end, with the person's part done in Pact's real page. What happened is
// read from the shop, never from Pact.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"
import { check } from "../../engine/src/record.ts"
import { refused } from "../src/brief.ts"
import type { Got } from "../src/brains/brain.ts"
import { entries, number, type Script } from "./scripted.ts"
import { questionOn, together, type Together } from "./together.ts"

const buyer = { "Full name": "Ana Tan", Email: "ana@example.test", Address: "1 Lamp Street", "Town or city": "Singapore", Postcode: "049123" }
const card = { "Card number": "5555555555554444", "Expiry (MM/YY)": "11/31", "Security code": "7391" }

/** An AI buying a lamp the ordinary way. It says each step, and remembers what Pact told it. */
function shopper(o: { fromTheFront?: boolean; atLamp?: () => Promise<void> } = {}) {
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
    if (o.fromTheFront) {
      await act("open", { address, step: 1 }, "Opening the shop")
      await press('link "Lamp A', "Opening Lamp A", 1)
    } else await act("open", { address: `${address}/lamps/a`, step: 1 }, "Opening the lamp")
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

/** An AI booking the first free check-up after nine on Monday. */
const book = (shop: string): Script => async ({ call }) => {
  await call("plan", { title: "Check-up", steps: ["Find a time", "Book it"] })
  await call("open", { address: `${shop}/clinic`, say: "Opening the clinic", step: 1 })
  let got = await call("look", { all: true })
  await call("press", { number: number(got, 'choice "Monday 4 January at 09:40"'), say: "Picking Monday at 09:40", step: 1 })
  got = await call("look", { all: true })
  await call("type", { number: number(got, 'field "Your name"'), words: "Ana Tan", say: "Writing your name", step: 2 })
  got = await call("look", { all: true })
  got = await call("press", { number: number(got, 'button "Book appointment"'), say: "Booking it", step: 2 })
  await call("finish", { result: got.window?.includes("Appointment booked") ? "Booked." : "Not booked.", done: true })
}

/** The window the hands keep that shows the checkout: with two jobs there are several. */
async function checkout(s: Together) {
  for (const window of new Set(s.hands.asked.filter(one => one.do === "see").map(one => one.with.window as number))) {
    const page = s.hands.page(window)
    if (await page.getByLabel("Card number").count()) return page
  }
  throw new Error("no window shows a checkout")
}

/** The person types their card there, with their own hand. */
async function typeCard(s: Together) {
  const theirs = await checkout(s)
  for (const [field, words] of Object.entries(card)) await theirs.getByLabel(field).fill(words)
}

/** The person's part at the card: they take over, type it, and hand back. */
async function enterCard(s: Together, page = s.page) {
  await (await questionOn(page)).yes()
  const hand = page.locator("main").getByRole("button", { name: "Hand back" })
  await hand.waitFor()
  await typeCard(s)
  await hand.click()
}

const bought = (s: Together) => s.shop.orders.map(order => [order.totalCents, order.items.map(line => `${line.qty} ${line.name}`)])

/** Set up as it comes, asked, the card typed, and paid with a yes. */
async function firstLamp(s: Together, wish = "Buy me a desk lamp for under $30") {
  const job = await s.ask(wish)
  await enterCard(s)
  const paying = await s.question()
  assert.equal(paying.title, "Pay $24.00?")
  assert.equal(s.shop.orders.length, 0, "nothing is bought before the yes")
  await paying.yes()
  return { job, done: await s.ended(job.id) }
}

/** What the person's own signed log holds. */
function ownRecord(home: string) {
  const db = new DatabaseSync(join(home, "record.sqlite"), { readOnly: true })
  const { log } = db.prepare("SELECT log FROM own").get() as { log: string }
  db.close()
  return entries(home, log)
}

/** Every file in Pact's folder, as bytes. */
const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true, recursive: true })
  .filter(one => one.isFile()).map(one => join(one.parentPath, one.name))

// Each journey has a Pact, a shop and hands of its own, so they run side by side.
describe("journeys", { concurrency: 4 }, () => {
  test("a card typed into the phone's private field is in the shop's form and nowhere else", async t => {
    const ai = shopper()
    const s = await together(t, { ai: ai.script })
    ai.at(s.shop.address)
    const job = await s.ask("Buy me a desk lamp for under $30")
    await questionOn(s.page) // it has handed the card over
    const logged: string[] = []
    for (const out of ["log", "error", "warn"] as const) t.mock.method(console, out, (...said: unknown[]) => void logged.push(said.map(String).join(" ")))
    await s.window.ask("take", { job: job.id })
    const theirs = await checkout(s)
    // With no private field under the caret, nothing is typed.
    await theirs.getByLabel("Full name").focus()
    await assert.rejects(s.window.ask("enter", { job: job.id, what: "card", words: card["Card number"] }), /private field/)
    assert.equal(await theirs.getByLabel("Full name").inputValue(), buyer["Full name"])
    for (const [field, words] of Object.entries(card)) {
      await theirs.getByLabel(field).focus() // what a finger on the picture does
      await s.window.ask("enter", { job: job.id, what: "card", words })
      assert.equal(await theirs.getByLabel(field).inputValue(), words)
    }
    await s.window.ask("back", { job: job.id })
    const paying = await s.question()
    await paying.yes()
    const done = await s.ended(job.id)
    assert.deepEqual(bought(s), [[2400, ["1 Lamp A"]]])

    const number = card["Card number"]
    for (const file of files(s.home)) assert.ok(!readFileSync(file).includes(number), `kept in ${file.slice(s.home.length)}`)
    assert.ok(!JSON.stringify([done, await s.view(job.id), ai.told, ownRecord(s.home), s.brain!.calls]).includes(number), "in a view, a record or what the AI was told")
    assert.ok(!logged.join("\n").includes(number) && !(await s.page.locator("body").innerText()).includes(number))
  })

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
    await page.getByRole("heading", { name: /^(Result|What .+ says)$/ }).waitFor()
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
    await typeCard(s)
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
    // the card keeps off the total on the checkout, which stands away from the button
    const asked = (await s.view(job.id, j => j.questions.length > 0)).questions[0]!.keep ?? []
    assert.ok(asked.length > 0 && asked.length <= 3, JSON.stringify(asked))
    await paying.no()
    const ended = await s.ended(job.id)

    assert.deepEqual(s.shop.orders, [])
    assert.equal(ai.told.at(-1)!.words, refused.declined)
    assert.equal(ended.result, "The lamp is in the checkout and nothing was paid.")
    await s.page.getByText("The lamp is in the checkout and nothing was paid.").first().waitFor()
    await s.page.locator(".why-words").filter({ hasText: /said no/i }).first().waitFor()
  })

  test("the first job again as an exact recipe, with no AI in the service, in one press", async t => {
    const ai = shopper({ fromTheFront: true })
    const s = await together(t, { ai: ai.script })
    ai.at(s.shop.address)
    const wish = "Buy me Lamp A for under $30"
    const first = await firstLamp(s, wish)
    const { page } = s
    await page.locator("main").getByRole("button", { name: "Save as a recipe" }).first().click()
    const dialog = page.getByRole("dialog")
    await dialog.getByRole("radio", { name: /^Exact/ }).check()
    await dialog.getByRole("button", { name: "Save recipe" }).click()
    await page.waitForURL(/\/recipes\/./)
    const at = new URL(page.url()).pathname, id = at.split("/")[2]!
    const { last, ...recipe } = await s.window.view(`recipe/${id}`, one => one.last)
    assert.deepEqual(Object.values(last!).sort(), [...Object.values(buyer), "Lamp A"].sort(), "what was filled in last time is offered, the lamp by its whole name")
    // what the person's own things are is beside the recipe, and no part of what it keeps or signs
    const db = new DatabaseSync(join(s.home, "private.sqlite"), { readOnly: true })
    const stored = db.prepare("SELECT value FROM things WHERE kind = 'recipe'").all()
    const own = db.prepare("SELECT value FROM things WHERE kind = 'job' AND id = ?").get(first.job.id)
    db.close()
    assert.ok(stored.length === 1 && own)
    const signed = JSON.stringify([recipe, stored, ownRecord(s.home)])
    for (const [at, words] of [buyer["Full name"], buyer.Email, buyer.Address, buyer.Postcode, card["Card number"], "Lamp A"].entries()) {
      assert.ok(!signed.includes(words), `the recipe keeps what was typed, number ${at}`)
    }
    const calls = s.brain!.calls.length

    await s.again({ without: "ai" })
    await page.goto(`${s.address}${at}`)
    await page.getByText("Same details as last time").waitFor()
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
    assert.equal(done.wish, wish)
    assert.ok(done.steps.some(step => step.words === "Opening Lamp A"), JSON.stringify(done.steps.map(step => step.words)))
    assert.deepEqual(bought(s), [[2400, ["1 Lamp A"]], [2400, ["1 Lamp A"]]])
    assert.deepEqual(s.shop.orders.map(order => [order.name, order.address, order.postcode]), Array(2).fill([buyer["Full name"], buyer.Address, buyer.Postcode]))
    assert.equal(s.brain!.calls.length, calls)
  })

  test("the window out of sight at the yes: the lamp is bought once, when it is back", async t => {
    const ai = shopper()
    const s: Together = await together(t, { ai: ai.script })
    ai.at(s.shop.address)
    const job = await s.ask("Buy me a desk lamp for under $30")
    await enterCard(s)
    const paying = await s.question()
    const window = s.hands.asked.filter(one => one.do === "see").at(-1)!.with.window as number
    s.hands.away(window)
    await paying.yes()
    await s.view(job.id, j => j.line === "Waiting for its window, which is minimised or on another Space")
    assert.equal(s.shop.orders.length, 0)
    s.hands.usable(window)
    const done = await s.ended(job.id)
    assert.deepEqual(bought(s), [[2400, ["1 Lamp A"]]])
    assert.equal(done.result, "Order placed.")
  })

  test("an appointment", async t => {
    const s: Together = await together(t, { ai: script => book(s.shop.address)(script) })
    const job = await s.ask("Book me a check-up with Dr. Ives")
    const asked = await s.question()
    assert.equal(s.shop.bookings.length, 0, "nothing is booked before the yes")
    await asked.yes()
    const done = await s.ended(job.id)
    assert.deepEqual(s.brain!.failed, [])
    assert.deepEqual(s.shop.bookings.map(one => [one.day, one.time, one.name]), [["Monday 4 January", "09:40", "Ana Tan"]])
    assert.deepEqual([s.shop.orders, s.shop.sent], [[], []])
    assert.equal(done.result, "Booked.")
  })

  test("a reply, with the message and the name shown before it goes", async t => {
    const words = "Yes, one o'clock at the noodle place works."
    const s: Together = await together(t, { ai: async ({ call }) => {
      await call("plan", { title: "Reply to Mo", steps: ["Open the message", "Write the reply", "Send it"] })
      let got = await call("open", { address: `${s.shop.address}/mail/1`, say: "Opening Mo's message", step: 1 })
      got = await call("type", { number: number(got, 'field "Reply to Mo Abara"'), words, say: "Writing the reply", step: 2 })
      got = await call("press", { number: number(got, 'button "Send"'), say: "Sending the reply", step: 3 })
      await call("finish", { result: got.window?.includes("Your reply was sent") ? "Sent." : "Not sent.", done: true })
    } })
    const job = await s.ask("Tell Mo that Saturday lunch works")
    const asked = await s.question()
    assert.equal(s.shop.sent.length, 0, "nothing goes before the yes")
    assert.ok(asked.lines.includes("Typed in “Reply to Mo Abara”"), asked.lines.join("\n"))
    assert.ok(asked.lines.some(line => line.includes(words)), asked.lines.join("\n"))
    await asked.yes()
    const done = await s.ended(job.id)
    assert.deepEqual(s.brain!.failed, [])
    assert.deepEqual(s.shop.sent.map(one => [one.where, one.to, one.words]), [["mail", "Mo Abara", words]])
    assert.deepEqual([s.shop.orders, s.shop.bookings], [[], []])
    assert.equal(done.result, "Sent.")
  })

  test("a wait in the queue, in which the AI isn't used", async t => {
    const words = "Where is my lamp?"
    let waited: Got | undefined, during = 0
    const s: Together = await together(t, { ai: async ({ call }) => {
      let got = await call("open", { address: `${s.shop.address}/help?wait=1`, say: "Opening the help chat" })
      got = await call("type", { number: number(got, 'field "What do you need?"'), words, say: "Writing what you need" })
      got = await call("press", { number: number(got, 'button "Start chat"'), say: "Starting the chat" })
      during = s.brain!.calls.length
      waited = await call("wait", { for: "Waiting for Sam", minutes: 5, during: "in the queue" })
      await call("finish", { result: "Sam is there.", done: true })
    } })
    const job = await s.ask("Ask the help desk where my lamp is")
    const asked = await s.question()
    assert.equal(s.shop.sent.length, 0)
    await asked.yes()
    await s.view(job.id, one => one.state === "waiting")
    await s.page.getByText("Waiting for Sam").first().waitFor()
    await s.ended(job.id)
    assert.deepEqual(s.brain!.failed, [])
    assert.match(waited!.window!, /talking with Sam/, "the one answer to its wait is after the queue")
    assert.equal(s.brain!.calls.length, during + 2, "nothing but the wait and the end")
    assert.deepEqual(s.shop.sent.map(one => [one.where, one.words]), [["help", words]])
    assert.deepEqual([s.shop.orders, s.shop.bookings], [[], []])
  })

  test("two jobs at once, one of them waiting for an answer", async t => {
    const ai = shopper()
    const s: Together = await together(t, { ai: script => (script.wish.includes("check-up") ? book(s.shop.address) : ai.script)(script) })
    ai.at(s.shop.address)
    const { page } = s
    const lamp = await s.ask("Buy me a desk lamp")
    await page.locator("main .ask").waitFor({ timeout: 30_000 })

    const visit = await s.ask("Book me a check-up with Dr. Ives")
    await (await s.question()).yes()
    await s.ended(visit.id)
    assert.equal(s.shop.bookings.length, 1, "the second job is done while the first waits")
    assert.deepEqual(s.shop.orders, [])

    await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Now" }).click()
    await page.getByRole("heading", { name: "Needs you" }).waitFor()
    await page.locator("main .ask-job").click()
    await enterCard(s)
    await (await s.question()).yes()
    await s.ended(lamp.id)
    assert.deepEqual(s.brain!.failed, [])
    assert.deepEqual(bought(s), [[2400, ["1 Lamp A"]]])
    assert.equal(s.shop.bookings.length, 1)
  })

  test("the service killed right after Pay was pressed, and started again: one order, and the job says to look", async t => {
    let restarted = false, brief = ""
    const s: Together = await together(t, { ai: async ({ call, brief: given }) => {
      if (restarted) {
        brief = given
        return void await call("finish", { result: "The shop has to be asked.", done: false })
      }
      const got = await call("open", { address: `${s.shop.address}/tricks/slow?seconds=2&seed=1`, say: "Opening the lamp" })
      await call("press", { number: number(got, 'button "Pay now"'), say: "Paying" })
    } })
    const job = await s.ask("Buy me a lamp")
    const asked = await s.question()
    const theirs = s.hands.page(s.hands.asked.findLast(one => one.do === "see")!.with.window)
    const killed = new Promise<void>(done => theirs.on("request", request => { if (request.method() === "POST") void s.kill().then(done) }))
    const reached = theirs.waitForResponse(response => response.request().method() === "POST")
    await asked.yes()
    await killed
    await reached
    assert.equal(s.shop.orders.length, 1)

    await s.again()
    await s.page.goto(`${s.address}/job/${job.id}`)
    await s.page.getByRole("button", { name: "Carry on" }).waitFor()
    await s.page.locator(".why").getByText("It may or may not have happened").waitFor()
    restarted = true
    await s.page.getByRole("button", { name: "Carry on" }).click()
    await s.ended(job.id)
    assert.match(brief, /may or may not have happened/)
    assert.equal(s.shop.orders.length, 1, "still one order")
  })

  test("the page's line gone while a question comes and is answered in another window", async t => {
    const ai = shopper()
    let release!: () => void
    const gate = new Promise<void>(done => { release = done })
    const s: Together = await together(t, { ai: async script => { await gate; await ai.script(script) } })
    ai.at(s.shop.address)
    const { page } = s
    let lost = false
    const lines: { close(): Promise<void> }[] = []
    await page.routeWebSocket(/\/line$/, socket => {
      if (lost) return void socket.close()
      socket.connectToServer()
      lines.push(socket)
    })
    await page.reload()
    await page.locator("main h1").waitFor()
    const job = await s.ask("Buy me a desk lamp")
    const other = await page.context().newPage()
    await other.goto(await s.door())
    await other.locator("main h1").waitFor()
    await other.goto(`${s.address}/job/${job.id}`)

    lost = true
    await Promise.all(lines.map(line => line.close()))
    await page.getByText("Pact can’t be reached").waitFor()
    release()
    await enterCard(s, other)
    const paying = await questionOn(other)
    assert.equal(await page.locator("main .ask").count(), 0, "the lost window has not seen it")

    lost = false
    await page.evaluate(() => void dispatchEvent(new Event("online"))) // as when a network comes back: it tries at once
    const back = await questionOn(page)
    assert.deepEqual([back.title, back.lines], [paying.title, paying.lines])
    await paying.yes()
    await s.ended(job.id)
    for (const one of [page, other]) await one.getByRole("heading", { name: /^(Result|What .+ says)$/ }).waitFor()
    await page.locator("main .ask").first().waitFor({ state: "detached" })
    // the last entries can reach one window a moment before the other
    const both = () => Promise.all([page, other].map(one => one.locator("main").innerText()))
    let [here, there] = await both()
    for (const end = Date.now() + 10_000; here !== there && Date.now() < end;) [here, there] = await both()
    assert.equal(here, there)
    assert.deepEqual(bought(s), [[2400, ["1 Lamp A"]]])
  })
})
