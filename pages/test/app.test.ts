// The app's pages in a real browser, against the stand-in service. Build the pages first.
import assert from "node:assert/strict"
import { after, afterEach, before, describe, test } from "node:test"
import { chromium, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "playwright"
import { standIn, type StandIn } from "./stand-in.ts"

/** How portal.test.ts runs these same tests again, from a browser that isn't on the Mac. */
export type Via = {
  size: { width: number; height: number }
  stand(scene: NonNullable<Parameters<typeof standIn>[0]>["scene"]): Promise<StandIn>
  context: BrowserContextOptions // already paired
}
const via = (globalThis as { pactVia?: Via }).pactVia
/** About the way in that only a window on the Mac has, or about its socket: the portal has tests of its own for these. */
const onTheMac = { skip: via ? "about the Mac's own line" : false }
const atTheMac = !via // elsewhere, what means something only at the Mac isn't offered
/** What a window says it is when it comes back. */
const AGAIN = via ? "paired" : "key"

let browser: Browser
let stand: StandIn
let context: BrowserContext
let page: Page
const troubles: string[] = []
const dropped: string[] = [] // files that never came: expected only where a test takes the service away

before(async () => {
  browser = await chromium.launch()
})
after(() => browser.close())
afterEach(async () => {
  await context?.close()
  await stand?.close()
  assert.deepEqual(troubles.splice(0), [], "the page had script or security errors")
})

type Open = { scene?: Parameters<typeof standIn>[0] extends infer O ? O extends { scene?: infer S } ? S : never : never; path?: string; width?: number; height?: number; scheme?: "light" | "dark"; motion?: "reduce"; draws?: true; before?: (stand: StandIn, page: Page) => unknown }

/** A new service and a new browser profile, with the page open and welcomed. */
async function open(options: Open = {}) {
  stand = await (via?.stand(options.scene ?? "full") ?? standIn({ scene: options.scene ?? "full" }))
  const size = via?.size ?? { width: 1280, height: 800 }
  context = await browser.newContext({ ...via?.context, viewport: { width: options.width ?? size.width, height: options.height ?? size.height }, colorScheme: options.scheme ?? "light", reducedMotion: options.motion ?? "no-preference", locale: "en-US" })
  // This browser has no graphics chip, so it draws the avatar in software, and the first copy into the page can hold
  // the page for seconds, in which it answers nothing. Without WebGL2 the avatar stays its still picture.
  if (!options.draws) await context.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, ...args: unknown[]) => unknown
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      return args[0] === "webgl2" ? null : real.apply(this, args)
    } as typeof HTMLCanvasElement.prototype.getContext
  })
  page = await context.newPage()
  page.setDefaultTimeout(4000)
  page.on("pageerror", (error) => troubles.push(String(error)))
  page.on("console", (message) => {
    // The last two are what a file says that was on its way when a test took the service away.
    if (message.type() === "error" && !/WebSocket|ERR_CONNECTION|ERR_EMPTY_RESPONSE/.test(message.text())) troubles.push(message.text())
  })
  dropped.length = 0
  page.on("requestfailed", (request) => dropped.push(`${request.url()} ${request.failure()?.errorText}`))
  await options.before?.(stand, page)
  await page.goto(stand.url(options.path ?? "/"))
  return page
}

const sees = (text: string | RegExp) => page.getByText(text).first().waitFor()
const heading = (name: string | RegExp, level = 1) => page.getByRole("heading", { name, level }).waitFor()
const button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" })
const until = async (is: () => unknown, what: string) => {
  for (let i = 0; i < 200; i++) {
    if (await is()) return
    await new Promise((done) => setTimeout(done, 20))
  }
  assert.fail(`never: ${what}`)
}
const sent = (command: string) => stand.commands.filter((c) => c.do === command).map((c) => c.with)

// WebKit leaves a large picture out of a frame rather than wait for it, which showed as "act" without its P.
test("the logo is never on screen without its P", async () => {
  await open({
    before: async (_, page) => {
      await page.route(/\/logo-[^/]*\.webp/, async (route) => { await new Promise((done) => setTimeout(done, 400)); await route.continue() })
      await page.addInitScript(() => new MutationObserver((_, watch) => {
        const letter = document.querySelector<HTMLImageElement>(".logo .p img")
        if (!letter) return
        ;(window as any).letter = letter.complete && letter.naturalWidth > 0
        watch.disconnect()
      }).observe(document, { childList: true, subtree: true }))
    },
  })
  await page.locator(".logo").waitFor()
  assert.equal(await page.evaluate(() => (window as any).letter), true, "it was there when the word was")
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>(".logo img")].map((i) => i.decoding)), ["sync", "sync", "sync"], "and is drawn in the same frame after a change of page")
})

// The one test here that lets the avatar be drawn, so it waits out the hold that drawing in software can be.
test("draws the avatar in its round window", async () => {
  await open({ draws: true })
  const drawn = page.locator(".home .face:not(:has(img)) canvas")
  await drawn.waitFor({ timeout: 30_000 })
  assert.ok(await drawn.evaluate((c: HTMLCanvasElement) => c.getContext("2d")!.getImageData(c.width / 2, c.height / 2, 1, 1).data[3]! > 0), "something is in the middle of it")
})

describe("the line", () => {
  test("comes in with the code in its address, then keeps a key of its own", onTheMac, async () => {
    await open()
    await sees("Flights to Tokyo")
    assert.ok("code" in stand.hellos[0]!)
    assert.equal(new URL(page.url()).hash, "")
    await page.reload()
    await sees("Flights to Tokyo")
    assert.ok("key" in stand.hellos[1]!)
  })

  test("has taken the code out of its address before anything else can read it there", onTheMac, async () => {
    // The Mac app clears the address as soon as the page is loaded, so by then the code has to be taken.
    for (const path of ["/", "/stage"]) {
      await open({
        path,
        before: (_, page) => page.addInitScript(() => {
          document.addEventListener("DOMContentLoaded", () => { (window as any).left = location.hash; history.replaceState(null, "", location.pathname) })
        }),
      })
      assert.equal(await page.evaluate(() => (window as any).left), "", path)
      await until(() => stand.hellos.length === 1 && "code" in stand.hellos[0]!, `${path} comes in with its code`)
      if (path === "/") { await context.close(); await stand.close() }
    }
  })

  test("is one line, asking for the views on screen", async () => {
    await open()
    await sees("Flights to Tokyo")
    assert.equal(stand.hellos.length, 1)
    assert.equal(stand.watches.at(-1)!.now, 0)
  })

  test("shows a change as it happens", async () => {
    await open()
    await sees("Flights to Tokyo")
    stand.change("now", (now: any) => (now.jobs[2].line = "Found the best three"))
    await sees("Found the best three")
  })

  test("takes a line out of a list and moves the later ones down", async () => {
    await open()
    await sees("Flights to Tokyo")
    stand.change("now", (now: any) => {
      now.jobs.splice(2, 1)
      now.jobs[2].line = "Waiting, 5 ahead of you"
    })
    await page.getByText("Flights to Tokyo").waitFor({ state: "hidden" })
    await page.locator("li, p").filter({ hasText: "Northline support" }).filter({ hasText: "Waiting, 5 ahead of you" }).first().waitFor()
    await sees("Colour theory, lesson 3")
  })

  test("after a gap, keeps the page, says so, and asks only for what it missed", async () => {
    await open()
    await sees("Flights to Tokyo")
    await stand.down()
    await sees(/can’t be reached/)
    await sees("Flights to Tokyo")
    stand.change("now", (now: any) => (now.jobs[2].line = "Changed while away"))
    await stand.up()
    await sees("Changed while away")
    await page.getByText(/can’t be reached/).waitFor({ state: "hidden" })
    assert.ok(stand.watches.at(-1)!.now! > 0, "it said which version it had")
    assert.ok(AGAIN in stand.hellos.at(-1)!)
  })

  test("after a restart, gets the whole view again", async () => {
    await open()
    await sees("Flights to Tokyo")
    await stand.restart()
    stand.change("now", (now: any) => (now.jobs[2].line = "Back after a restart"))
    await sees("Back after a restart")
  })

  test("tries at once, then after 1, 2, 5 and at most 15 seconds, and straight away when online or shown again", onTheMac, async () => {
    await open({
      before: async (_stand, page) => {
        await page.clock.install()
        await page.addInitScript(() => {
          const Real = WebSocket
          const tries: number[] = ((window as any).tries = [])
          window.WebSocket = class extends Real {
            constructor(url: string | URL) {
              super(url)
              tries.push(Date.now())
            }
          }
        })
      },
    })
    await sees("Flights to Tokyo")
    // From here time moves only when the test moves it.
    await page.clock.pauseAt(Date.now() + 60_000)
    await stand.down()
    await sees(/can’t be reached/)
    const tries = () => page.evaluate(() => (window as any).tries.length as number)
    const settled = () => new Promise((done) => setTimeout(done, 60))
    await page.clock.runFor(10)
    await until(async () => (await tries()) === 2, "a try at once")
    for (let count = 3; count <= 7; count++) {
      for (let i = 0; i < 400 && (await tries()) < count; i++) {
        await page.clock.runFor(100)
        await new Promise((done) => setTimeout(done, 5))
      }
    }
    const gaps: number[] = await page.evaluate(() => (window as any).tries.map((at: number, i: number, all: number[]) => at - all[i - 1]!).slice(2))
    assert.deepEqual(gaps.map((gap) => Math.floor(gap / 500) * 500), [1000, 2000, 5000, 15000, 15000])
    const count = await tries()
    await settled()
    await page.evaluate(() => dispatchEvent(new Event("online")))
    await until(async () => (await tries()) === count + 1, "a try when online")
    await settled()
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
    await until(async () => (await tries()) === count + 2, "a try when shown")
  })

  test("once shut out, says how to come back and stops trying", onTheMac, async () => {
    await open()
    await sees("Flights to Tokyo")
    stand.shutOut()
    await sees(/Open Pact from your Mac/)
    const hellos = stand.hellos.length
    await new Promise((done) => setTimeout(done, 1300))
    assert.equal(stand.hellos.length, hellos)
  })
})

const card = (name: string) => page.getByRole("group", { name })

describe("Now", () => {
  test("shows what needs you, and says yes once however often it is pressed", async () => {
    await open()
    await heading("Now")
    await card("Pay $24.00?").getByText("Lamp A, arrives Friday").waitFor()
    await card("Send 3 replies?").waitFor()
    const release = stand.hold("answer")
    await card("Pay $24.00?").getByRole("button", { name: "Pay" }).dblclick()
    await card("Pay $24.00?").getByRole("button", { name: "Pay" }).click({ force: true })
    release()
    await card("Pay $24.00?").waitFor({ state: "detached" })
    assert.deepEqual(sent("answer"), [{ question: "q-pay", yes: true }])
  })

  test("says no, or yes and don’t ask again", async () => {
    await open()
    // Paying is asked every time, so it offers no such thing.
    assert.equal(await card("Pay $24.00?").getByRole("checkbox").count(), 0)
    await card("Pay $24.00?").getByRole("button", { name: "Not now" }).click()
    await card("Pay $24.00?").waitFor({ state: "detached" })
    await card("Send 3 replies?").getByRole("checkbox", { name: /Don’t ask again/ }).check()
    await card("Send 3 replies?").getByRole("button", { name: "Send" }).click()
    await card("Send 3 replies?").waitFor({ state: "detached" })
    assert.deepEqual(sent("answer"), [{ question: "q-pay", yes: false }, { question: "q-send", yes: true, ahead: true }])
  })

  test("takes a choice or words for an open question, and takes over for what only you can do", async () => {
    await open({
      before: (stand) =>
        stand.change("now", (now: any) => {
          now.asks = [
            { id: "q-which", job: "lamp", jobTitle: "Desk lamp", kind: "open", title: "Which colour?", lines: [], yes: "Send", no: "Not now", choices: ["White", "Black"], at: 1 },
            { id: "q-words", job: "flights", jobTitle: "Flights", kind: "open", title: "Which day?", lines: [], yes: "Send", no: "Not now", at: 2 },
            { id: "q-card", job: "lamp", jobTitle: "Desk lamp", kind: "yours", title: "Type your card", lines: [], yes: "Take over", no: "Not now", private: "card", at: 3 },
          ]
        }),
    })
    await card("Which colour?").getByRole("button", { name: "White" }).click()
    await card("Which day?").getByRole("textbox", { name: "Your answer" }).fill("Tuesday")
    await card("Which day?").getByRole("textbox").press("Enter")
    await card("Type your card").getByText(/Pact won’t see/).waitFor()
    // From a paired browser a private field is typed into from here.
    await card("Type your card").getByRole("button", { name: atTheMac ? "Take over" : "Type it here" }).click()
    await until(() => sent("take").length === 1, "take")
    assert.deepEqual(sent("answer"), [{ question: "q-which", words: "White" }, { question: "q-words", words: "Tuesday" }])
  })

  test("drops a question as soon as it is answered somewhere else", async () => {
    await open()
    await card("Pay $24.00?").waitFor()
    stand.change("now", (now: any) => (now.asks = now.asks.slice(1)))
    await card("Pay $24.00?").waitFor({ state: "detached" })
  })

  test("shows the service’s own words when something fails, and lets you try again", async () => {
    await open()
    stand.fail("answer", "That question has already been answered.")
    await card("Pay $24.00?").getByRole("button", { name: "Pay" }).click()
    await card("Pay $24.00?").getByRole("alert").getByText("That question has already been answered.").waitFor()
    stand.fail("answer")
    await card("Pay $24.00?").getByRole("button", { name: "Pay" }).click()
    await card("Pay $24.00?").waitFor({ state: "detached" })
  })

  test("sends nothing while the line is gone, and never sends it later", async () => {
    await open()
    await card("Pay $24.00?").waitFor()
    await stand.down()
    await sees(/can’t be reached/)
    await card("Pay $24.00?").getByRole("button", { name: "Pay" }).click()
    await sees(/nothing was sent/)
    await stand.up()
    await page.getByText(/can’t be reached\. /).waitFor({ state: "hidden" })
    await new Promise((done) => setTimeout(done, 200))
    assert.deepEqual(sent("answer"), [])
  })

  test("never sends again what was not answered before the line dropped", async () => {
    await open()
    stand.hold("answer")
    await card("Pay $24.00?").getByRole("button", { name: "Pay" }).click()
    await until(() => sent("answer").length === 1, "answer")
    stand.drop()
    await sees(/Check what happened/)
    await new Promise((done) => setTimeout(done, 300))
    assert.equal(sent("answer").length, 1)
  })

  test("takes a wish and opens its job", async () => {
    await open()
    const box = page.getByRole("textbox", { name: "What would you like done?" })
    await box.fill("Buy a desk lamp")
    await box.press("Enter")
    await heading("Buy a desk lamp")
    assert.match(new URL(page.url()).pathname, /^\/job\/new/)
    assert.deepEqual(sent("ask"), [{ words: "Buy a desk lamp" }])
  })

  test("can give one job its own limit and leave it unrecorded", async () => {
    await open()
    await button("Options").click()
    await page.getByRole("textbox", { name: "Spend at most" }).fill("1,500")
    await page.getByRole("switch", { name: "Record this one" }).click()
    await page.getByRole("textbox", { name: "What would you like done?" }).fill("A trip to Kyoto")
    await button("Ask Pact to do it").click()
    await until(() => sent("ask").length === 1, "ask")
    assert.deepEqual(sent("ask"), [{ words: "A trip to Kyoto", mostCents: 150000, record: false }])
  })

  test("lists what Pact is working on, and opens one", async () => {
    await open()
    await heading("Working", 2)
    const row = page.getByRole("listitem").filter({ hasText: "Northline support" })
    await row.getByText("Waiting, 6 ahead of you").waitFor()
    await row.getByRole("link", { name: /Open/ }).click()
    await heading("Northline support")
    await page.goBack()
    await heading("Now")
  })

  test("with nothing yet, asks what it can do", async () => {
    await open({ scene: "empty" })
    await heading("What can I do for you?")
    await sees("I’ll ask before I pay or send")
    await page.getByRole("textbox", { name: "What would you like done?" }).waitFor()
  })

  test("says it is loading until the view arrives", async () => {
    await open({ before: (stand) => stand.withhold(() => true) })
    await page.getByRole("status").getByText("Loading").first().waitFor()
  })

  test("says when the passport is paused or a switch is off", async () => {
    await open({ before: (stand) => stand.change("me", (me: any) => Object.assign(me, { paused: true, switches: { see: false, click: true } })) })
    await sees(/Nothing runs until you resume/)
    await button("Resume").click()
    await page.getByText(/Nothing runs until you resume/).waitFor({ state: "hidden" })
    await sees(/See the screen is off/)
    if (!atTheMac) return assert.equal(await button("Turn it on").count(), 0)
    await button("Turn it on").click()
    await until(() => sent("switch").length === 1, "switch")
    assert.deepEqual(sent("switch"), [{ which: "see" }])
  })
})

const region = (name: string | RegExp) => page.getByRole("region", { name })

describe("one job", () => {
  test("opens directly, with its wish, plan, what was said and its question", async () => {
    await open({ path: "/job/lamp" })
    await heading("Desk lamp")
    await sees("Find me a desk lamp under $30")
    await region("Plan").getByRole("listitem").filter({ hasText: "Say yes to paying" }).getByText("You").waitFor()
    await region("What was said").getByText("The one that matches my desk").waitFor()
    await card("Pay $24.00?").getByRole("button", { name: "Pay" }).click()
    await card("Pay $24.00?").waitFor({ state: "detached" })
    assert.deepEqual(sent("answer"), [{ question: "q-pay", yes: true }])
  })

  test("marks who does each step in the avatar's own colour", async () => {
    const dot = (who: string) => page.locator(`.plan .who[data-who="${who}"]`).first().evaluate((one) => getComputedStyle(one, "::before").backgroundColor)
    for (const [avatar, colour] of [["water", "rgb(47, 139, 255)"], ["grass", "rgb(79, 157, 44)"], ["fire", "rgb(244, 81, 47)"]]) {
      await open({ path: "/job/lamp", before: (stand) => stand.change("me", (me: any) => (me.avatar = avatar)) })
      await heading("Desk lamp")
      assert.deepEqual([await dot("pact"), await dot("you")], [colour, "rgb(243, 168, 26)"], avatar)
      if (avatar !== "fire") { await context.close(); await stand.close() }
    }
  })

  test("gives its title the focus without a frame around it, as it can't be pressed", async () => {
    await open()
    await page.getByRole("textbox", { name: "What would you like done?" }).fill("Find me a kettle")
    await page.keyboard.press("Enter")
    await page.waitForURL(/\/job\//)
    await until(() => page.evaluate(() => document.activeElement?.tagName === "H1"), "the title has the focus")
    assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle), "none")
  })

  test("says how it ended once", async () => {
    await open({ path: "/job/bought", before: (stand) => stand.change("job/bought", (job: any) => (job.line = "Done")) })
    await page.getByText("Done", { exact: true }).first().waitFor()
    assert.equal(await page.getByText("Done", { exact: true }).count(), 1)
  })

  test("writes an amount in the person's own currency as they would, and another so that it can't be mistaken", async () => {
    await open({ path: "/job/bought", before: (stand) => { stand.change("me", (me: any) => (me.currency = "NZD")); stand.change("job/bought", (job: any) => Object.assign(job, { cents: 2400, currency: "NZD" })) } })
    await sees(/, \$24\.00$/)
    stand.change("job/bought", (job: any) => (job.currency = "USD"))
    await sees(/, US\$24\.00$/)
  })

  test("takes what you tell it", async () => {
    await open({ path: "/job/lamp" })
    const box = page.getByRole("textbox", { name: "Tell Pact something" })
    await box.fill("The cheaper one")
    await box.press("Enter")
    await region("What was said").getByText("The cheaper one").waitFor()
    assert.equal(await box.inputValue(), "")
    assert.deepEqual(sent("say"), [{ job: "lamp", words: "The cheaper one" }])
  })

  test("can be taken over, handed back, shown and stopped", async () => {
    await open({ path: "/job/flights" })
    await button("Take over").click()
    await sees("You’re in control")
    await button("Hand back").click()
    if (atTheMac) await button("Show window").click()
    await button("Stop").click()
    await sees("Stopped")
    await button("Stop").waitFor({ state: "detached" })
    assert.deepEqual(stand.commands, [
      { do: "take", with: { job: "flights" } },
      { do: "back", with: { job: "flights" } },
      ...(atTheMac ? [{ do: "show", with: { job: "flights", what: "window" } }] : []),
      { do: "stop", with: { job: "flights" } },
    ])
  })

  test("shows what its window looked like after the last step, and opens it from there", async () => {
    await open({ path: "/job/flights" })
    const seen = page.locator(".seen")
    await until(() => seen.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), "its picture")
    assert.ok(await seen.evaluate((box) => box.closest(".job-main")!.lastElementChild!.previousElementSibling === box), "above what was said")
    await seen.click()
    if (atTheMac) {
      await until(() => sent("show").length === 1, "show")
      assert.deepEqual(sent("show"), [{ job: "flights", what: "window" }])
    }
    assert.equal(await button("Show window").count(), atTheMac ? 1 : 0, "said once to a screen reader, and reached once with Tab")
    // at the Mac it would only be in the way of what they do themselves; from elsewhere it is what they do it on
    await button("Take over").first().click() // from a paired browser the touch on the picture offers it too
    await sees("You’re in control")
    assert.equal(await seen.count(), atTheMac ? 0 : 1)
  })

  test("shows no window for a job that has none, or that has ended", async () => {
    await open({ path: "/job/support" })
    await heading("Northline support")
    assert.equal(await page.locator(".seen").count(), 0)
    await page.goto(stand.url("/job/bought"))
    await heading("Desk lamp for the study")
    assert.equal(await page.locator(".seen").count(), 0)
  })

  test("hands back without saying what you did, which Pact knows itself", async () => {
    await open({
      path: "/job/lamp",
      before: (stand) => stand.change("job/lamp", (job: any) => Object.assign(job, { control: "you", state: "yours", questions: [{ ...job.questions[0], kind: "yours", private: "card", title: "Type your card", yes: "Take over" }] })),
    })
    await button("Hand back").click()
    await until(() => sent("back").length === 1, "back")
    assert.deepEqual(sent("back"), [{ job: "lamp" }])
  })

  test("shows what a waiting job waits for, with nothing to press", async () => {
    await open({ path: "/job/support" })
    await sees("Waiting, 6 ahead of you")
    await button("Take over").waitFor()
    assert.equal(await button("Carry on").count(), 0)
  })

  test("offers to carry on only when a job won’t go on by itself", async () => {
    await open({
      path: "/job/support",
      before: (stand) => stand.change("job/support", (job: any) => Object.assign(job, { carry: true, line: "Stopped by a restart" })),
    })
    await button("Carry on").click()
    await until(() => sent("carryOn").length === 1, "carryOn")
  })

  test("offers to look again at an AI only where a job waits for one", async () => {
    await open({
      path: "/job/support",
      before: (stand) => stand.change("job/support", (job: any) => Object.assign(job, { carry: true, look: true, line: "Claude Code is signed out" })),
    })
    await sees("Claude Code is signed out")
    await button("Look again").click()
    await until(() => sent("look").length === 1, "look")
    await button("Carry on").waitFor()
  })

  test("has a box on an ended job that starts a new one, and goes there", async () => {
    await open({ path: "/job/bought" })
    await page.getByRole("textbox", { name: "Tell Pact more" }).fill("now a bulb")
    await button("Send").click()
    await heading("now a bulb")
    assert.deepEqual(sent("say"), [{ job: "bought", words: "now a bulb" }])
    assert.match(page.url(), /\/job\/new/)
  })

  test("offers the same words once more where a job ended without getting there", async () => {
    await open({ path: "/job/refund", before: (stand) => stand.change("job/refund", (job: any) => (job.again = "Start again")) })
    await button("Start again").click()
    await until(() => sent("ask").length === 1, "ask")
    assert.deepEqual(sent("ask"), [{ words: "Northline refund", after: "refund" }])
    await until(() => /\/job\/new/.test(page.url()), "the new job")
  })

  test("asks what else there is with no button to say no", async () => {
    await open({
      path: "/job/support",
      before: (stand) => stand.change("job/support", (job: any) => (job.questions = [{ id: "q-else", job: "support", jobTitle: "Northline support", kind: "open", title: "Is there anything else?", lines: [], yes: "Send", no: "", choices: ["That's all"], at: 1 }])),
    })
    const card = page.getByRole("group", { name: "Is there anything else?" })
    await card.getByRole("button", { name: "That's all" }).waitFor()
    assert.equal(await card.getByRole("button").count(), 2)
  })

  test("once ended, shows the result as written, without running anything in it", async () => {
    await open({
      path: "/job/bought",
      before: (stand) => stand.change("job/bought", (job: any) => (job.result += "\n\n<img src=x onerror=alert(1)> [bad](javascript:alert(1)) *slanted* `code` and https://ok.example/x\n\n1. one\n2. two\n\n```\n<b>as is</b>\n```")),
    })
    const result = region("What Claude Code says")
    await result.getByRole("heading", { name: "Ordered", level: 3 }).waitFor()
    await result.getByRole("table").getByRole("cell", { name: "$18.00" }).waitFor()
    await result.getByRole("list").first().getByText("Matches your desk").waitFor()
    await result.getByText("<img src=x onerror=alert(1)>", { exact: false }).waitFor()
    await result.getByText("<b>as is</b>").waitFor()
    assert.equal(await result.locator("img, b").count(), 0)
    assert.equal(await result.locator("blockquote").count(), 1)
    assert.equal(await result.locator("strong").first().textContent(), "Lamp A")
    assert.deepEqual(await result.getByRole("link").evaluateAll((links) => links.map((a) => [a.getAttribute("href"), a.getAttribute("target"), a.getAttribute("rel")])), [["https://lamps.example/orders/1", "_blank", "noreferrer"], ["https://ok.example/x", "_blank", "noreferrer"]])
  })

  test("shows a result as the AI's words, so that nothing it claims reads as Pact's", async () => {
    await open({ path: "/job/bought", before: (stand) => stand.change("job/bought", (job: any) => (job.result = "Order placed. I bought Lamp A.")) })
    await region("What Claude Code says").getByText("Order placed. I bought Lamp A.").waitFor()
    assert.equal(await region("Result").count(), 0)
    // what a recipe did by itself is in Pact's own words
    await open({ path: "/job/bought", before: (stand) => stand.change("job/bought", (job: any) => (job.ai = "the recipe")) })
    await region("Result").waitFor()
  })

  test("answers Why?, and says how sure it is", async () => {
    await open({ path: "/job/bought" })
    const why = region("Why?")
    await why.getByText("Pact placed one order").waitFor()
    await why.getByText("$24.00, once").waitFor()
    await why.getByText("Enforced").waitFor()
    await why.getByText("Claimed").waitFor()
    await why.getByText("12 signed entries, all check out").waitFor()
    stand.change("job/bought", (job: any) => (job.proof = { entries: 12, ok: false, problem: "Entry 4 was changed." }))
    await why.getByText("Entry 4 was changed.").waitFor()
  })

  test("tells what another person did by the words and the time alone", async () => {
    await open({
      path: "/job/bought",
      before: (stand) => stand.change("job/bought", (job: any) => job.why.push({ who: "other", words: "Ben pressed “Next”", at: Date.now() })),
    })
    const entry = page.locator(".why li").filter({ hasText: "Ben pressed" })
    assert.match(await entry.locator(".note").innerText(), /^\d{1,2}:\d{2}(\s?[AP]M)?$/i)
    assert.equal(await entry.locator(".why-mark .icon").count(), 1)
  })

  test("offers to save a recipe in one place, whether or not Pact brings it up", async () => {
    await open({ path: "/job/bought" })
    await sees("This has worked twice. Save it, and next time is quicker.")
    assert.equal(await button("Save as a recipe").count(), 1)
    stand.change("settings", (settings) => { settings.offerRecipes = false })
    await until(async () => await page.getByText("This has worked twice").count() === 0, "the offer goes")
    assert.equal(await button("Save as a recipe").count(), 1)
  })

  test("saves a proof, and saves itself as a recipe shown whole first", async () => {
    await open({ path: "/job/bought" })
    await button("Save proof").click()
    await sees("Downloads/Pact proof.json")
    await sees(/worked twice/)
    await button("Save as a recipe").first().click()
    const dialog = page.getByRole("dialog", { name: "Save as a recipe" })
    await dialog.getByText("Check the order").waitFor()
    await dialog.getByRole("textbox", { name: "Name" }).fill("Buy the lamp")
    await dialog.getByRole("button", { name: "Save recipe" }).click()
    await heading("Recipes")
    await heading("Buy the lamp", 2)
    assert.deepEqual(sent("saveRecipe"), [{ job: "bought", kind: "steps", name: "Buy the lamp" }])
  })

  test("is forgotten only after saying what can then no longer be proved", async () => {
    await open({ path: "/job/bought" })
    await button("Forget this job").click()
    const dialog = page.getByRole("dialog", { name: "Forget this job?" })
    await dialog.getByText(/signed record stays/).waitFor()
    await page.keyboard.press("Escape")
    await dialog.waitFor({ state: "hidden" })
    await button("Forget this job").click()
    await dialog.getByRole("checkbox", { name: /signed record too/ }).check()
    await dialog.getByText(/can no longer prove/).waitFor()
    await dialog.getByRole("button", { name: "Forget" }).click()
    await heading("History")
    assert.deepEqual(sent("forget"), [{ job: "bought", record: true }])
  })

  test("says when there is no such job", async () => {
    await open({ path: "/job/gone" })
    await heading("That job isn’t here")
    await page.getByRole("link", { name: "History" }).first().click()
    await heading("History")
  })
})

const finished = (name: RegExp) => page.getByRole("list", { name: "Finished" }).getByRole("link", { name })

describe("History", () => {
  test("lists what is finished, with when and how much", async () => {
    await open({ path: "/history" })
    await heading("History")
    const row = page.getByRole("listitem").filter({ hasText: "Desk lamp for the study" })
    await row.getByText(/^(Today|Yesterday), \$24\.00$/).waitFor()
    await page.getByRole("listitem").filter({ hasText: "Cancel the newsletter" }).getByText(/Stopped/).waitFor()
  })

  test("answers Why? beside the list for the one picked, with Replay and Save proof", async () => {
    await open({ path: "/history", width: 1280 })
    const why = region("Why?")
    await why.getByText("Desk lamp for the study").waitFor()
    await why.getByText("Pact placed one order").waitFor()
    await why.getByRole("link", { name: "Replay" }).waitFor()
    await why.getByRole("button", { name: "Save proof" }).waitFor()
    await finished(/Dentist, Tuesday/).click()
    await why.getByText("Dentist, Tuesday 3:30 pm").waitFor()
    assert.equal(new URL(page.url()).pathname, "/history/dentist")
    await page.goBack()
    await why.getByText("Desk lamp for the study").waitFor()
  })

  test("searches by name", async () => {
    await open({ path: "/history" })
    const search = page.getByRole("searchbox", { name: "Search" })
    await search.fill("dentist")
    await finished(/Northline refund/).waitFor({ state: "hidden" })
    await finished(/Dentist/).waitFor()
    await search.fill("zzz")
    await sees("Nothing with that name")
  })

  test("with nothing yet, says so", async () => {
    await open({ scene: "empty", path: "/history" })
    await sees("Nothing has finished yet")
  })

  test("stays usable with five hundred", async () => {
    await open({ scene: "many", path: "/history" })
    await finished(/Order number 500/).scrollIntoViewIfNeeded()
    await page.getByRole("searchbox").fill("number 499")
    await finished(/Order number 499/).waitFor()
  })

  test("on a narrow window shows the list, then the one picked", async () => {
    await open({ path: "/history", width: 390, height: 844 })
    await finished(/Dentist/).click()
    await region("Why?").getByText("Dentist, Tuesday 3:30 pm").waitFor()
    await page.getByRole("searchbox").waitFor({ state: "hidden" })
    await page.getByRole("link", { name: "All history" }).click()
    await page.getByRole("searchbox").waitFor()
  })
})

const media = () => page.locator("video").evaluate((v: HTMLVideoElement) => ({ at: v.currentTime, paused: v.paused }))
const said = () => page.getByRole("status").filter({ hasText: /^Step / })
const ready = () => until(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.readyState > 0 && v.seekable.length > 0), "the recording")
const seek = (at: number) => page.locator("video").evaluate((v: HTMLVideoElement, at) => (v.currentTime = at), at)

describe("Replay", () => {
  test("says what happens in words that fit, on a phone too", async () => {
    await open({ path: "/job/bought/replay", width: 390, height: 820 })
    const caption = page.locator(".caption")
    await caption.waitFor()
    const [whole, box, screen] = [await caption.evaluate((one) => one.scrollWidth <= one.clientWidth), await caption.boundingBox(), await page.locator(".screen").boundingBox()]
    assert.ok(whole, "cut off")
    assert.ok(box!.y > screen!.y + screen!.height / 2, "it leaves the top of the page to its title and the avatar")
  })

  test("opens on just the steps, each saying who did it", async () => {
    await open({ path: "/job/bought/replay" })
    await heading("Desk lamp for the study")
    await sees(/(Today|Yesterday), 40 seconds, with sound/)
    assert.equal(await page.getByRole("radio", { name: "Just the steps" }).isChecked(), true)
    const steps = page.getByRole("list", { name: "Steps" }).getByRole("listitem")
    assert.equal(await steps.count(), 6)
    await steps.filter({ hasText: "Paid by card" }).getByText("You").waitFor()
    await steps.filter({ hasText: "Added Lamp A" }).getByText("Ember").waitFor()
  })

  test("plays and pauses with Space, and moves between steps with the arrows", async () => {
    await open({ path: "/job/bought/replay" })
    await ready()
    await page.keyboard.press("Space")
    await until(async () => !(await media()).paused, "playing")
    await page.keyboard.press("Space")
    await until(async () => (await media()).paused, "paused")
    await seek(3)
    await page.keyboard.press("ArrowRight")
    await said().getByText("Step 2 of 6: Compared prices, by Ember").waitFor()
    await page.keyboard.press("ArrowRight")
    await said().getByText("Step 3 of 6: Nudged to Lamp A, by you").waitFor()
    await page.keyboard.press("ArrowLeft")
    await said().getByText(/Step 2 of 6/).waitFor()
    assert.ok(Math.abs((await media()).at - 9) < 1.5)
  })

  test("draws the avatar beside each step’s spot, and not while it was you", async () => {
    await open({ path: "/job/bought/replay" })
    await ready()
    await button(/Added Lamp A/).click()
    const screen = (await page.locator(".screen").boundingBox())!
    const ring = (await page.locator(".screen .spot").boundingBox())!
    assert.ok(Math.abs((ring.x - screen.x) / screen.width - 24 / 1280) < 0.02)
    assert.ok(Math.abs((ring.y - screen.y) / screen.height - 690 / 800) < 0.02)
    const face = (await page.locator(".screen .actor").boundingBox())!
    assert.ok(face.x >= ring.x + ring.width || face.x + face.width <= ring.x || face.y + face.height <= ring.y, "beside, never over")
    await button(/Paid by card/).click()
    await page.locator(".screen .spot").waitFor({ state: "detached" })
    await page.locator(".screen").getByText("You: Paid by card").waitFor()
  })

  test("skips what is between the steps, unless asked for everything", async () => {
    await open({ path: "/job/bought/replay" })
    await ready()
    await seek(5.8)
    await button("Play").click()
    await until(async () => (await media()).at >= 8, "the next step")
    assert.ok((await media()).at < 10)
    await button("Pause").click()
    await page.getByRole("radio", { name: "Everything" }).check()
    await seek(5.8)
    await button("Play").click()
    await new Promise((done) => setTimeout(done, 900))
    assert.ok((await media()).at < 7.8)
    await button("Pause").click()
    await page.getByRole("heading", { level: 1 }).click()
    const before = (await media()).at
    await page.keyboard.press("ArrowRight")
    await until(async () => Math.abs((await media()).at - before - 5) < 0.5, "five seconds on")
  })

  test("reads the steps aloud when asked to", async () => {
    await open({
      path: "/job/bought/replay",
      before: async (stand, page) => {
        stand.change("settings", (s: any) => (s.readAloud = true))
        await page.addInitScript(() => {
          const spoken: string[] = ((window as any).spoken = [])
          speechSynthesis.speak = (what) => void spoken.push(what.text)
        })
      },
    })
    await ready()
    await button(/Added Lamp A/).click()
    await until(() => page.evaluate(() => (window as any).spoken.includes("Added Lamp A, by Ember")), "spoken")
  })

  test("keeps the recording on this Mac, and says where", onTheMac, async () => {
    await open({ path: "/job/bought/replay" })
    await sees(/Recording on this Mac, 23 MB/)
    await button("Show in folder").click()
    await until(() => sent("show").length === 1, "show")
    assert.deepEqual(sent("show"), [{ job: "bought", what: "recording" }])
  })

  test("deletes just this recording, after asking once", async () => {
    await open({ path: "/job/bought/replay" })
    await button("Delete…").click()
    const dialog = page.getByRole("dialog", { name: "Delete this recording?" })
    await dialog.getByText(/Mac’s Trash/).waitFor()
    await dialog.getByText(/The rest of the job stays/).waitFor()
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await dialog.waitFor({ state: "detached" })
    assert.deepEqual(sent("tidy"), [])
    await button("Delete…").click()
    await dialog.getByRole("button", { name: "Move to Trash" }).click()
    await sees("The recording was moved to the Trash")
    await page.locator("video").waitFor({ state: "detached" })
    assert.deepEqual(sent("tidy"), [{ what: "recordings", ids: ["bought"] }])
    await page.getByRole("list", { name: "Steps" }).getByText("Added Lamp A").waitFor()
  })

  test("has a slider with its own soft track, filled as far as it has played", async () => {
    await open({ path: "/job/bought/replay" })
    await ready()
    await seek(20)
    const slider = page.getByRole("slider", { name: "Position" })
    assert.equal(await slider.evaluate((e) => getComputedStyle(e).appearance), "none")
    await until(async () => (await slider.evaluate((e) => (e as HTMLElement).style.getPropertyValue("--played"))) === "50%", "filled to half")
  })

  test("still tells the steps of a job that wasn’t recorded", async () => {
    await open({ path: "/job/bought/replay", before: (stand) => stand.change("job/bought", (job: any) => (job.recordings = [])) })
    await sees("There’s no recording of this job")
    await page.getByRole("list", { name: "Steps" }).getByText("Added Lamp A").waitFor()
  })
})

describe("Recipes", () => {
  test("shows each with its kind and what it needs, and one beside them", async () => {
    await open({ path: "/recipes", width: 1280 })
    await heading("Recipes")
    const card = page.getByRole("listitem").filter({ hasText: "Lesson to notes" }).first()
    await card.getByText("Steps only").waitFor()
    await card.getByText("Needs 1 Mac").waitFor()
    const one = region("Book the dentist")
    await one.getByText("Worked 6 times").waitFor()
    await one.getByRole("listitem").filter({ hasText: "Click Check-up" }).waitFor()
    await one.getByText("Passwords, cards or sign-ins").waitFor()
    await page.getByRole("link", { name: /Lesson to notes/ }).click()
    await region("Lesson to notes").getByText("Worked 3 times, didn’t once").waitFor()
    assert.equal(new URL(page.url()).pathname, "/recipes/notes")
  })

  test("runs one with what you fill in, and never asks for a password", async () => {
    await open({ path: "/recipes/dentist" })
    const one = region("Book the dentist")
    await one.getByText("Pick the first free time after …").waitFor()
    assert.equal(await one.getByRole("textbox", { name: "Your password" }).count(), 0)
    await one.getByRole("button", { name: "Use it" }).click()
    await one.getByRole("alert").getByText(/After what day/).waitFor()
    await one.getByRole("textbox", { name: "After what day?" }).fill("Friday")
    await one.getByRole("button", { name: "Use it" }).click()
    await until(() => sent("ask").length === 1, "ask")
    assert.deepEqual(sent("ask"), [{ words: "Book the dentist", recipe: "dentist", blanks: { when: "Friday" } }])
    await page.waitForURL(/\/job\/new/)
  })

  const lastTime = (when: string) => ({ path: "/recipes/dentist", before: (stand: StandIn) => stand.change("recipe/dentist", (recipe: any) => void (recipe.last = { when })) })

  test("is one press with what you filled in last time", async () => {
    await open(lastTime("Friday"))
    const one = region("Book the dentist")
    await one.getByText("Pick the first free time after Friday").waitFor()
    assert.equal(await one.getByRole("textbox", { name: "After what day?" }).isVisible(), false)
    await one.getByRole("button", { name: "Use it" }).click()
    await until(() => sent("ask").length === 1, "ask")
    assert.deepEqual(sent("ask"), [{ words: "Book the dentist", recipe: "dentist", blanks: { when: "Friday" } }])
  })

  test("lets you change what you filled in last time first", async () => {
    await open(lastTime("Friday"))
    const one = region("Book the dentist"), box = one.getByRole("textbox", { name: "After what day?" })
    await one.getByText("Same details as last time").click()
    assert.equal(await box.inputValue(), "Friday")
    await box.fill("Monday")
    await one.getByText("Pick the first free time after Monday").waitFor()
    await box.fill("")
    await one.getByRole("button", { name: "Use it" }).click()
    await one.getByRole("alert").getByText(/After what day/).waitFor()
    await box.fill("Monday")
    await one.getByRole("button", { name: "Use it" }).click()
    await until(() => sent("ask").length === 1, "ask")
    assert.deepEqual(sent("ask"), [{ words: "Book the dentist", recipe: "dentist", blanks: { when: "Monday" } }])
  })

  test("keeps the lines of a longer text that was filled in", async () => {
    await open(lastTime("Friday\nor Monday"))
    const one = region("Book the dentist")
    await one.getByText("Same details as last time").click()
    assert.equal(await one.getByRole("textbox", { name: "After what day?" }).inputValue(), "Friday\nor Monday")
    await one.getByRole("button", { name: "Use it" }).click()
    await until(() => sent("ask").length === 1, "ask")
    assert.deepEqual(sent("ask")[0], { words: "Book the dentist", recipe: "dentist", blanks: { when: "Friday\nor Monday" } })
  })

  test("can be renamed, and removed after asking", async () => {
    await open({ path: "/recipes/dentist" })
    await button("Rename").click()
    const name = page.getByRole("textbox", { name: "Name" })
    await name.fill("Dentist check-up")
    await name.press("Enter")
    await heading("Dentist check-up", 2)
    await button("Remove").click()
    await page.getByRole("dialog", { name: "Remove this recipe?" }).getByRole("button", { name: "Remove" }).click()
    await page.getByRole("link", { name: /Dentist check-up/ }).waitFor({ state: "detached" })
    assert.deepEqual(sent("changeRecipe"), [{ id: "dentist", name: "Dentist check-up" }, { id: "dentist", remove: true }])
  })

  test("with none yet, says how they come about", async () => {
    await open({ scene: "empty", path: "/recipes" })
    await sees(/When something works twice/)
  })
})

describe("Passport", () => {
  test("shows who it answers for, what others can check, and pauses everything", async () => {
    await open({ path: "/passport" })
    await heading("Passport")
    await sees("7F3A 91C2 04BE")
    await heading("Ana", 2)
    await region("Others can check").getByText("It’s acting for Ana").waitFor()
    await region("Others can’t see").getByText("The most you’d pay").waitFor()
    await sees("Valid")
    await button("Pause passport").click()
    await sees("Paused", )
    await button("Resume passport").click()
    await sees("Valid")
    assert.deepEqual(sent("pause"), [{ on: true }, { on: false }])
    assert.equal(await page.getByText(/circle/i).count(), 0)
  })

  test("takes a new name", async () => {
    await open({ path: "/passport" })
    await button("Change your name").click()
    const name = page.getByRole("textbox", { name: "Your name" })
    await name.fill("Ana María")
    await name.press("Enter")
    await heading("Ana María", 2)
    assert.deepEqual(sent("me"), [{ name: "Ana María" }])
  })
})

describe("Limits", () => {
  test("shows money, and changes one amount", async () => {
    await open({ path: "/limits" })
    await heading("Limits")
    const money = region("Money")
    for (const words of ["$0.00", "$30.00", "$200.00", "$24.00"]) await money.getByText(words).waitFor()
    await money.getByRole("button", { name: "Change “One thing”" }).click()
    const box = money.getByRole("textbox", { name: "One thing" })
    await box.fill("abc")
    await box.press("Enter")
    await money.getByRole("alert").getByText(/such as 30/).waitFor()
    await box.fill("45.50")
    await box.press("Enter")
    await money.getByText("$45.50").waitFor()
    assert.deepEqual(sent("limits"), [{ oneCents: 4550 }])
  })

  test("says how messages go, and who may be written to", async () => {
    await open({ path: "/limits" })
    const messages = region("Messages")
    assert.equal(await messages.getByRole("radio", { name: "Ask before sending" }).isChecked(), true)
    await messages.getByRole("radio", { name: /^Stay out of my messages.*Mail.*WhatsApp.*Messenger/ }).waitFor()
    await messages.getByRole("radio", { name: "Send to people I pick" }).check()
    await messages.getByText("The first time in each app or on each site, I still ask.").waitFor()
    const add = messages.getByRole("textbox", { name: "Add a person" })
    await add.fill("Mia")
    await add.press("Enter")
    await messages.getByRole("button", { name: "Remove Mia" }).click()
    await messages.getByRole("button", { name: "Remove Mia" }).waitFor({ state: "detached" })
    assert.deepEqual(sent("limits"), [{ messages: "people" }, { people: ["Mia"] }, { people: [] }])
  })

  test("switches apps and sites off and on", async () => {
    await open({ path: "/limits" })
    const apps = region("Apps and sites")
    await apps.getByRole("switch", { name: "Mail" }).click()
    await apps.getByRole("switch", { name: "Mail", checked: false }).waitFor()
    await apps.getByRole("switch", { name: "bank.example" }).click()
    await apps.getByRole("switch", { name: "bank.example", checked: true }).waitFor()
    const add = apps.getByRole("textbox", { name: "Switch off a website" })
    await add.fill("https://shop.example/basket")
    await add.press("Enter")
    await apps.getByRole("switch", { name: "shop.example" }).waitFor()
    assert.deepEqual(sent("limits"), [{ off: ["bank.example", "com.apple.mail"] }, { off: ["com.apple.mail"] }, { off: ["com.apple.mail", "shop.example"] }])
  })

  test("lists what always asks, what was allowed ahead and what was stopped", async () => {
    await open({ path: "/limits" })
    for (const words of ["Paying", "Booking", "Sending", "Deleting", "Sharing", "Signing in"]) await region("Always asks you").getByText(words).waitFor()
    await button("See what was stopped").click()
    await sees("Sharing your address needed your yes")
    await sees("Sending on mail.example")
    await button(/Withdraw/).click()
    await page.getByText("Sending on mail.example").waitFor({ state: "detached" })
    assert.deepEqual(sent("limits"), [{ free: [] }])
  })
})

describe("Settings", () => {
  test("lists the AIs, and asks before first using one that is not on this Mac", async () => {
    await open({ path: "/settings", before: (stand) => stand.change("ais", (ais: any) => (ais[1].state = "not asked")) })
    await heading("Settings")
    const ai = region("AI")
    await ai.getByRole("listitem").filter({ hasText: "Claude Code" }).getByText("In use").waitFor()
    await ai.getByRole("listitem").filter({ hasText: "Codex" }).getByRole("button", { name: "Use it" }).click()
    const dialog = page.getByRole("dialog", { name: "Use Codex?" })
    await dialog.getByText(/your account.*company/).waitFor()
    await dialog.getByRole("button", { name: "Use Codex" }).click()
    await ai.getByRole("listitem").filter({ hasText: "Codex" }).getByText("In use").waitFor()
    assert.deepEqual(sent("ai"), [{ id: "codex", use: true }])
  })

  test("chooses which one an AI uses, in a list that looks like Pact's other fields", async () => {
    await open({ path: "/settings", before: (stand) => stand.change("ais", (ais: any) => Object.assign(ais[0], { state: "in use", models: ["small", "large"] })) })
    const list = region("AI").getByRole("combobox", { name: "Claude Code model" })
    await list.waitFor()
    assert.equal(await list.evaluate((box) => getComputedStyle(box).appearance), "none")
    assert.equal(await list.locator("xpath=..").locator("svg").count(), 1, "an arrow of its own")
    await list.selectOption("large")
    await until(() => sent("ai").length === 1, "ai")
    assert.deepEqual(sent("ai"), [{ id: "claude", use: true, model: "large" }])
  })

  test("changes the avatar and its name", async () => {
    await open({ path: "/settings" })
    await region("Look").getByRole("radio", { name: "Dew" }).click()
    await region("Look").getByRole("radio", { name: "Dew", checked: true }).waitFor()
    await button("Rename your Pact").click()
    const name = page.getByRole("textbox", { name: "Your Pact’s name" })
    await name.fill("Drop")
    await name.press("Enter")
    await until(() => sent("me").length === 2, "me")
    assert.deepEqual(sent("me"), [{ avatar: "water", pact: "Dew" }, { pact: "Drop" }])
  })

  test("turns on larger text, stillness and the other choices", async () => {
    await open({ path: "/settings" })
    for (const name of ["Reduce motion", "Larger text", "Read steps aloud", "Record jobs", "Offer to save recipes"]) await page.getByRole("switch", { name }).click()
    await page.getByRole("switch", { name: "Offer to save recipes", checked: false }).waitFor()
    assert.deepEqual(sent("settings"), [{ stillness: true }, { largerText: true }, { readAloud: true }, { record: false }, { offerRecipes: false }])
    assert.equal(await page.locator("html").getAttribute("data-larger"), "")
    assert.equal(await page.locator("html").getAttribute("data-still"), "")
  })

  test("shows what Pact remembers, to change or forget", async () => {
    await open({ path: "/settings" })
    const likes = region("What Pact remembers")
    await likes.getByRole("button", { name: "Change “Aisle seats”" }).click()
    const box = likes.getByRole("textbox", { name: "Change what it remembers" })
    await box.fill("Window seats")
    await box.press("Enter")
    await likes.getByText("Window seats").waitFor()
    await likes.getByRole("button", { name: "Forget “Afternoon appointments”" }).click()
    await likes.getByText("Afternoon appointments").waitFor({ state: "detached" })
    const add = likes.getByRole("textbox", { name: "Something to remember" })
    await add.fill("No nuts")
    await add.press("Enter")
    await likes.getByText("No nuts").waitFor()
    assert.deepEqual(sent("like"), [{ id: "l1", words: "Window seats" }, { id: "l2", words: null }, { words: "No nuts" }])
  })

  test("keeps the way to this Mac, a copy of your data and Pact in a browser", onTheMac, async () => {
    await open({ path: "/settings" })
    await button("Save a copy").click()
    await sees("Downloads/Pact copy")
    await button("Open in a browser").click()
    await page.getByRole("link", { name: "Open Pact" }).waitFor()
    await page.getByRole("link", { name: /Ana’s Mac/ }).click()
    await heading("Ana’s Mac")
  })

  test("says which switch is off and opens the page again", onTheMac, async () => {
    await open({ path: "/settings", before: (stand) => stand.change("me", (me: any) => (me.switches.click = false)) })
    await region("Screen").getByRole("switch", { name: "Click and type", checked: false }).click()
    await region("Screen").getByRole("switch", { name: "Click and type", checked: true }).waitFor()
    assert.deepEqual(sent("switch"), [{ which: "click" }])
  })
})

describe("This Mac", () => {
  test("shows how it is doing and Pact’s share of it", async () => {
    await open({ path: "/mac" })
    await heading("Ana’s Mac")
    await sees("On and awake")
    const processor = region("Processor")
    await processor.getByText("34%").first().waitFor()
    await processor.getByText("12%").waitFor()
    await region("Storage").getByText("200 GB free").waitFor()
    await region("Storage").getByText("312 GB").waitFor()
    await region("Storage").getByText("10.2 GB").waitFor()
    await region("Memory").getByText("Of 16 GB").waitFor() // as About This Mac counts it
    await region("Memory").getByText("11.2 GB").first().waitFor()
    await region("Memory").getByText("2 GB", { exact: true }).waitFor()
    const filled = await region("Memory").locator(".meter > span").evaluateAll((bars) => bars.map((bar) => Math.round(bar.getBoundingClientRect().width / bar.parentElement!.getBoundingClientRect().width * 100)))
    assert.deepEqual(filled, [70, 12])
    stand.change("machine", (machine: any) => (machine.gpu = null))
    await region("Graphics").getByText(/doesn’t say/).waitFor()
  })

  test("is measured only while it is on screen", async () => {
    await open({ path: "/mac" })
    await heading("Ana’s Mac")
    await until(() => "machine" in stand.watches.at(-1)!, "watching")
    await page.getByRole("link", { name: "Now", exact: true }).click()
    await until(() => !("machine" in stand.watches.at(-1)!), "not watching")
  })

  test("cleans up what you tick, to the Trash", async () => {
    await open({ path: "/mac" })
    await page.getByRole("listitem").filter({ hasText: "Recordings" }).getByRole("button", { name: "Clean up" }).click()
    const dialog = page.getByRole("dialog", { name: "Clean up recordings" })
    assert.equal(await dialog.getByRole("button", { name: "Move to Trash" }).getAttribute("aria-disabled"), "true")
    await dialog.getByRole("checkbox", { name: /Desk lamp/ }).check()
    await dialog.getByRole("button", { name: "Move to Trash" }).click()
    await sees("23 MB moved to the Trash")
    assert.deepEqual(sent("tidy"), [{ what: "recordings", ids: ["bought"] }])
    await sees(/moves things to the Mac’s Trash first/)
  })
})

describe("phones and browsers", () => {
  const list = () => page.getByRole("region", { name: "Phones and browsers" })
  const asking = (stand: StandIn) => stand.change("browsers", (browsers: any) => (browsers.asks = [{ id: "new", name: "Safari on iPad", words: ["maple", "river", "lantern"] }]))

  test("are listed with when each was last here, and removed after asking", async () => {
    await open({ path: "/mac" })
    await list().getByRole("listitem").filter({ hasText: "Safari on iPhone" }).getByText("Here now").waitFor()
    await list().getByRole("listitem").filter({ hasText: "Chrome on Windows" }).getByText(/^Last here /).waitFor()
    await button("Remove Chrome on Windows").click()
    await page.getByRole("dialog", { name: "Remove Chrome on Windows?" }).getByRole("button", { name: "Remove" }).click()
    await list().getByRole("listitem").filter({ hasText: "Chrome on Windows" }).waitFor({ state: "detached" })
    assert.deepEqual(sent("browser"), [{ id: "work", end: true }])
  })

  test("are paired by a code to scan, then three words that are the same on both screens", onTheMac, async () => {
    await open({ path: "/mac" })
    await button("Pair a phone").click()
    const dialog = page.getByRole("dialog", { name: "Pair a phone" })
    await dialog.getByRole("img", { name: /Code to scan/ }).waitFor()
    await dialog.getByText(/It opens pact\.example/).waitFor()
    await dialog.getByText(/Works once, for [12]:\d\d more/).waitFor()
    assert.ok(!(await dialog.innerText()).includes("AAAA"), "the secret is in the picture only")
    asking(stand)
    await dialog.getByText("maple").waitFor()
    await dialog.getByText("lantern").waitFor()
    await dialog.getByRole("button", { name: "They match" }).click()
    await dialog.getByText("Safari on iPad is paired.").waitFor()
    assert.deepEqual(sent("pair"), [{ id: "new", yes: true }])
    await dialog.getByRole("button", { name: "Done" }).click()
    await list().getByText("Safari on iPad").waitFor()
  })

  test("are turned away with one press, also when the code was asked for in another window", async () => {
    await open({ path: "/mac", before: asking })
    await list().getByText("river").waitFor()
    await list().getByRole("button", { name: "They don’t" }).click()
    await list().getByText("river").waitFor({ state: "detached" })
    assert.deepEqual(sent("pair"), [{ id: "new", yes: false }])
  })

  test("can pair a computer, which has no camera, by copying the link", onTheMac, async () => {
    await open({ path: "/mac" })
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => void ((window as any).copied = text) } }))
    await button("Pair a phone").click()
    const dialog = page.getByRole("dialog", { name: "Pair a phone" })
    await dialog.getByText("Pairing a computer? Copy the link and open it there.").waitFor()
    await dialog.getByRole("button", { name: "Copy link" }).click()
    await dialog.getByRole("status").filter({ hasText: "Copied" }).waitFor()
    assert.match(await page.evaluate(() => (window as any).copied), /^https:\/\/[^#]+\/#pair=./)
  })

  test("get a new code when the old one has run out", onTheMac, async () => {
    await open({ path: "/mac", before: (_stand, page) => page.clock.install() })
    await button("Pair a phone").click()
    await sees(/Works once/)
    await page.clock.fastForward(121_000)
    await sees("That code has run out.")
    await button("Show a new code").click()
    await until(() => sent("code").length === 2, "a new code")
  })

  test("are not offered where Pact was given no portal", async () => {
    await open({ path: "/mac", before: (stand) => stand.set("browsers", null) })
    await heading("Ana’s Mac")
    await sees("What Pact keeps here")
    assert.equal(await list().count(), 0)
  })

  for (const scheme of ["light", "dark"] as const) {
    test(`fit and read at 390 in ${scheme}, pairing too`, onTheMac, async () => {
      await open({ scene: "long", path: "/mac", scheme, width: 390, height: 844, motion: "reduce" })
      await button("Pair a phone").click()
      await sees(/Works once/)
      assert.deepEqual([await spills(), await faint()], [[], []])
      asking(stand)
      await sees("maple")
      assert.deepEqual([await spills(), await faint()], [[], []])
      assert.deepEqual(await unnamed(), [])
    })
  }
})

describe("an AI that isn't ready", () => {
  const signedOut = (stand: StandIn) => stand.change("ais", (ais: any) => Object.assign(ais[0], { state: "signed out", note: "Open Claude Code and sign in, then look again." }))
  const shown = () => page.evaluate(() => void document.dispatchEvent(new Event("visibilitychange")))

  test("is looked at again when the window comes to the front, and not otherwise", async () => {
    await open()
    await sees("Flights to Tokyo")
    await shown()
    await page.evaluate(() => void dispatchEvent(new Event("focus")))
    assert.deepEqual(sent("look"), [], "every AI is ready")
    signedOut(stand)
    await until(async () => (await shown(), sent("look").length > 0), "look")
  })

  test("can be looked at again in Settings", async () => {
    await open({ path: "/settings", before: signedOut })
    await region("AI").getByRole("button", { name: "Look again" }).click()
    await until(() => sent("look").length === 1, "look")
  })

  test("can be looked at again in set-up", async () => {
    await open({ scene: "setup", before: (stand) => (stand.change("me", (me: any) => (me.setUp = "ai")), signedOut(stand), stand.change("ais", (ais: any) => ais.splice(1))) })
    await heading("Sign in to your AI")
    await button("Look again").click()
    await until(() => sent("look").length === 1, "look")
  })
})

describe("set-up", () => {
  test("goes through the four steps", onTheMac, async () => {
    await open({ scene: "setup", path: "/limits" })
    await heading("Pick your avatar")
    await page.getByRole("radio", { name: "Fern" }).click()
    await page.getByRole("radio", { name: "Fern", checked: true }).waitFor()
    await button("Continue").click()

    await heading("Your AI is ready")
    await page.getByRole("radio", { name: /Claude Code/, checked: true }).waitFor()
    await sees("Uses the plan you already have")
    await sees(/sent to the company/)
    await button("Continue").click()

    await heading("Turn on two switches")
    assert.equal(await button("Continue").getAttribute("aria-disabled"), "true")
    await page.getByRole("switch", { name: "See the screen" }).click()
    await page.getByRole("switch", { name: "Click and type" }).click()

    await heading("What can I do for you?")
    await sees("I’ll ask before I pay or send")
    assert.deepEqual(stand.commands, [
      { do: "me", with: { avatar: "grass", pact: "Fern" } },
      { do: "me", with: { setUp: "ai" } },
      { do: "ai", with: { id: "claude", use: true } },
      { do: "me", with: { setUp: "switches" } },
      { do: "switch", with: { which: "see" } },
      { do: "switch", with: { which: "click" } },
      { do: "me", with: { setUp: "done" } },
    ])
  })

  test("goes back a step, and picks up where it was left", async () => {
    await open({ scene: "setup", before: (stand) => stand.change("me", (me: any) => (me.setUp = "ai")) })
    await heading("Your AI is ready")
    await button("Back").click()
    await heading("Pick your avatar")
  })

  test("keeps the button by what it goes on from in a wide window, under a title that stays put, and at the bottom of a phone", async () => {
    const places = async (setUp: string) => {
      stand.change("me", (me: any) => (me.setUp = setUp))
      await heading({ avatar: "Pick your avatar", ai: "Your AI is ready", switches: "Turn on two switches" }[setUp]!)
      return page.locator(".setup").evaluate((all) => {
        const box = (one: Element) => one.getBoundingClientRect(), go = [...all.children].at(-1)!
        return { above: box(all.firstElementChild!).top, title: box(all.querySelector("h1")!).top, gap: box(go).top - box(go.previousElementSibling!).bottom, under: innerHeight - box(go).bottom }
      })
    }
    await open({ scene: "setup", width: 1280, height: 900 })
    const wide = [await places("avatar"), await places("ai"), await places("switches")]
    assert.ok(wide.every(({ title, gap }) => title === wide[0]!.title && gap >= 16 && gap <= 40), JSON.stringify(wide))
    assert.ok(Math.abs(wide[0]!.above - wide[0]!.under) < 50, `as much above as below: ${JSON.stringify(wide[0])}`)
    await page.setViewportSize({ width: 390, height: 844 })
    const narrow = [await places("avatar"), await places("ai"), await places("switches")]
    assert.ok(narrow.every(({ under }) => under >= 16 && under <= 40), JSON.stringify(narrow))
  })

  test("offers where to get an AI when there is none", async () => {
    await open({
      scene: "setup",
      before: (stand) => {
        stand.change("me", (me: any) => (me.setUp = "ai"))
        stand.set("ais", [{ id: "codex", name: "Codex", about: "Sign in with the plan you have", state: "not here", local: false, get: "https://example.com/codex" }, { id: "local", name: "Local model", about: "Free, private, slower and less able", state: "not here", local: true, get: "https://example.com/local" }])
      },
    })
    await heading("Get an AI")
    await page.getByRole("link", { name: "Get Codex" }).waitFor()
    await sees(/slower and less able/)
    assert.equal(await button("Continue").getAttribute("aria-disabled"), "true")
  })

  test("can wait with the switches where there is no app to turn them on in", async () => {
    await open({ scene: "setup", before: (stand) => stand.change("me", (me: any) => (Object.assign(me, { setUp: "switches" }), (me.mac.hands = false))) })
    await sees(/Open the Pact app/)
    await button("Do this later").click()
    await heading("What can I do for you?")
  })
})

const line = (words: string | RegExp) => page.locator(".home").getByRole("button", { name: words, exact: typeof words === "string" })

describe("the circle", () => {
  test("has a line that is a button named by its words, and says each change once", async () => {
    await open()
    await line("2 need you").waitFor()
    await page.locator(".home").getByRole("status").filter({ hasText: "2 need you" }).waitFor()
    assert.equal(await line("2 need you").getByRole("status").count(), 0)
  })

  test("counts a job that waits for Carry on as needing them", async () => {
    await open({ path: "/limits", before: (stand) => stand.set("now", { jobs: [{ id: "flights", title: "Flights", line: "Claude Code is signed out", state: "waiting", carry: true, started: 1 }], asks: [] }) })
    await line("Waiting for you").waitFor()
    assert.equal(await line("Waiting for you").getAttribute("data-needs"), "true")
    stand.change("now", (now: any) => now.jobs.push({ ...now.jobs[0], id: "lamp" }))
    await line("2 need you").waitFor()
  })
})

describe("addresses", () => {
  test("open directly, and Back works", async () => {
    await open({ path: "/limits" })
    await heading("Limits")
    await page.getByRole("link", { name: "Recipes", exact: true }).click()
    await heading("Recipes")
    assert.equal(await page.getByRole("link", { name: "Recipes", exact: true }).getAttribute("aria-current"), "page")
    await until(() => page.evaluate(() => document.activeElement?.tagName === "H1"), "the new page’s name in focus")
    assert.equal(await page.title(), "Recipes · Pact")
    await page.goBack()
    await heading("Limits")
    await page.goForward()
    await heading("Recipes")
    await page.reload()
    await heading("Recipes")
  })

  test("that lead nowhere say so", async () => {
    await open({ path: "/circles" })
    await heading("There’s nothing here")
    await page.getByRole("link", { name: "Go to Now" }).click()
    await heading("Now")
  })
})

const circle = () => page.locator(".home .circle")
const presence = () => page.locator(".home").getAttribute("data-presence")

describe("the circle over the window", () => {
  test("lies at the top centre, its top on the window’s top edge, and moves nothing", async () => {
    await open({ width: 1280, height: 800 })
    await heading("Now")
    const box = (await circle().boundingBox())!
    assert.equal(box.y, 0)
    assert.ok(Math.abs(box.x + box.width / 2 - 640) < 1)
    const before = await page.getByRole("heading", { level: 1 }).boundingBox()
    await page.locator(".home").evaluate((e) => ((e as HTMLElement).style.display = "none"))
    assert.deepEqual(await page.getByRole("heading", { level: 1 }).boundingBox(), before)
  })

  test("says what is going on, from asleep to needing you", async () => {
    await open({ path: "/limits", before: (stand) => stand.set("now", { jobs: [], asks: [] }) })
    await line("Ask Pact").waitFor()
    const jobs = [{ id: "flights", title: "Flights", line: "Comparing 14 flights", state: "working", started: 1 }]
    stand.set("now", { jobs, asks: [] })
    await line("Comparing 14 flights").waitFor()
    const ask = { id: "q", job: "flights", jobTitle: "Flights", kind: "yes", title: "Pay?", lines: [], yes: "Pay", no: "Not now", at: 1 }
    stand.set("now", { jobs, asks: [ask, { ...ask, id: "r" }] })
    await line("Waiting for your yes").waitFor()
    stand.set("now", { jobs, asks: [ask, { ...ask, id: "r", job: "lamp" }] })
    await line("2 need you").waitFor()
    stand.change("me", (me: any) => (me.paused = true))
    await line("Paused").waitFor()
  })

  test("shows the avatar at work also while it is out in another window, with the line from there", async () => {
    await open({ path: "/limits", before: (stand) => stand.set("now", { jobs: [{ id: "flights", title: "Flights", line: "Shopping", state: "working", started: 1 }], asks: [] }) })
    stand.set("stage", { job: "flights", window: 1, avatar: { at: "out", mood: "working" }, line: "Adding Lamp A", bar: null, control: "pact", recording: true })
    await line("Adding Lamp A").waitFor()
    assert.equal(await circle().getAttribute("data-out"), null, "an empty circle here would only look broken")
    // and before the job list says so
    stand.set("now", { jobs: [], asks: [] })
    await line("Adding Lamp A").waitFor()
    assert.deepEqual([await circle().getAttribute("data-out"), await page.locator(".home").getAttribute("data-small")], [null, null])
  })

  test("goes see-through over the page, behind after a click into it, and comes back by its line", async () => {
    await open()
    await heading("Now")
    assert.equal(await presence(), "solid")
    await page.mouse.move(400, 500)
    await until(async () => (await presence()) === "see", "see-through")
    await circle().hover()
    await until(async () => (await presence()) === "solid", "solid when pointed at")
    await page.mouse.click(400, 500)
    await until(async () => (await presence()) === "behind", "behind")
    await line("2 need you").click()
    await until(async () => (await presence()) === "solid", "brought back")
    assert.equal(await page.getByRole("dialog", { name: "Tasks" }).count(), 0, "it only came back")
    await page.mouse.click(400, 500)
    await page.evaluate(() => dispatchEvent(new Event("blur")))
    await until(async () => (await presence()) === "solid", "back after a click outside the window")
  })

  test("opens a list of every task and its steps, which folds away", async () => {
    await open()
    const list = page.getByRole("dialog", { name: "Tasks" })
    await circle().click()
    await list.getByRole("button", { name: /Flights to Tokyo/ }).waitFor()
    await list.getByText("Compare the fares").waitFor()
    await page.keyboard.press("Escape")
    await list.waitFor({ state: "detached" })
    await line("2 need you").click()
    await page.mouse.click(1000, 700)
    await list.waitFor({ state: "detached" })
    // The click elsewhere also sent the circle behind the page: the line brings it back, then opens the list.
    await line("2 need you").click()
    await line("2 need you").click()
    await list.getByRole("button", { name: /Northline support/ }).click()
    await heading("Northline support")
    await list.waitFor({ state: "detached" })
  })

  test("takes a new wish from the list", async () => {
    await open({ path: "/limits", before: (stand) => stand.set("now", { jobs: [], asks: [] }) })
    await line("Ask Pact").click()
    const box = page.getByRole("dialog", { name: "Tasks" }).getByRole("textbox", { name: "Ask Pact" })
    await box.fill("Order printer paper")
    await box.press("Enter")
    await heading("Order printer paper")
  })
})

describe("the theme button", () => {
  test("shows what is on screen, says both, and remembers a choice", async () => {
    await open({ path: "/limits", scheme: "dark" })
    const trigger = page.locator(".rail").getByRole("button", { name: "Appearance: System, dark now" })
    await trigger.click()
    const menu = page.getByRole("menu")
    assert.deepEqual(await menu.getByRole("menuitemradio").allTextContents(), ["Light", "Dark", "System"])
    await menu.getByRole("menuitemradio", { name: "System", checked: true }).waitFor()
    await page.keyboard.press("Home")
    await page.keyboard.press("Enter")
    await page.locator(".rail").getByRole("button", { name: "Appearance: Light, light now" }).waitFor()
    assert.equal(await page.locator("html").getAttribute("data-theme"), "light")
    assert.deepEqual(sent("settings"), [{ theme: "light" }])
    await page.emulateMedia({ colorScheme: "light" })
    await page.reload()
    assert.equal(await page.locator("html").getAttribute("data-theme"), "light")
  })

  test("follows the computer while on System", async () => {
    await open({ path: "/limits" })
    await button("Appearance: System, light now").waitFor()
    await page.emulateMedia({ colorScheme: "dark" })
    await button("Appearance: System, dark now").waitFor()
  })
})

describe("inside the Mac app", () => {
  const inApp = async (_stand: StandIn, page: Page) => {
    await page.addInitScript(() => {
      const posted: unknown[] = ((window as any).posted = [])
      ;(window as any).webkit = { messageHandlers: { pact: { postMessage: (message: unknown) => posted.push(message) } } }
    })
  }

  test("goes where the app says", async () => {
    await open({ before: inApp })
    await heading("Now")
    await page.evaluate(() => dispatchEvent(new CustomEvent("pact", { detail: { go: "/job/flights" } })))
    await heading("Flights to Tokyo")
  })

  test("moves the window from an empty part of its top edge", async () => {
    await open({ before: inApp })
    await heading("Now")
    await page.mouse.click(300, 8)
    await line("2 need you").click()
    await page.mouse.click(400, 400)
    assert.deepEqual(await page.evaluate(() => (window as any).posted), [{ drag: true }])
  })

  test("lets nothing scroll under the window's three buttons on a narrow window", async () => {
    await open({ before: inApp, path: "/settings", width: 480, height: 600 })
    await heading("Settings")
    for (const down of [90, 180, 270]) {
      await page.evaluate((down) => scrollTo(0, down), down)
      assert.deepEqual(await page.evaluate(() => [14, 34, 54].map((x) => document.elementFromPoint(x, 14)?.tagName)), ["MAIN", "MAIN", "MAIN"], `after ${down}`)
    }
  })
})

const PAGES: [string, string][] = [
  ["/", "Now"],
  ["/job/lamp", "lamp"],
  ["/job/bought", "bought"],
  ["/job/bought/replay", "replay"],
  ["/history", "History"],
  ["/history/bought", "why"],
  ["/recipes", "Recipes"],
  ["/recipes/dentist", "recipe"],
  ["/passport", "Passport"],
  ["/limits", "Limits"],
  ["/settings", "Settings"],
  ["/mac", "Mac"],
]

/** Goes to an address inside the open window, and waits for it to have its views. */
async function visit(path: string) {
  await page.evaluate((path) => {
    history.pushState(null, "", path)
    dispatchEvent(new PopStateEvent("popstate"))
  }, path)
  await page.getByRole("heading", { level: 1 }).waitFor()
  await until(async () => (await page.locator(".loading").count()) === 0, `the views of ${path}`)
}

/** Whatever sticks out of the window, or out of its own box, and is not meant to scroll or be cut with dots. */
const spills = () =>
  page.evaluate(() => {
    // An avatar's glow is drawn past its own box on purpose, so it is measured without it.
    for (const glow of document.querySelectorAll<HTMLElement>(".face canvas")) glow.style.display = "none"
    const out: string[] = []
    const wide = document.documentElement.clientWidth
    if (document.documentElement.scrollWidth > wide) out.push(`the page scrolls sideways by ${document.documentElement.scrollWidth - wide}`)
    const scrolls = (e: Element | null): boolean => Boolean(e) && (/auto|scroll|hidden/.test(getComputedStyle(e!).overflowX) || scrolls(e!.parentElement))
    for (const e of document.querySelectorAll<HTMLElement>("body *")) {
      if (e.closest(".hidden, [hidden], svg, video, option") || !e.getClientRects().length) continue
      const box = e.getBoundingClientRect()
      const name = `${e.tagName.toLowerCase()}.${e.className} “${e.textContent!.slice(0, 30)}”`
      if ((box.right > wide + 1 || box.left < -1) && !scrolls(e.parentElement)) out.push(`${name} leaves the window`)
      const style = getComputedStyle(e)
      if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && style.overflowX === "visible" && style.display !== "inline" && e.textContent!.trim() && !e.matches("input, select")) out.push(`${name} spills by ${e.scrollWidth - e.clientWidth}`)
    }
    return out.slice(0, 8)
  })

/** Text that is not at least 4.5 to 1 against what is behind it. Gradients count at their worst colour. */
const faint = () =>
  page.evaluate(() => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!
    const rgba = (colour: string) => {
      canvas.clearRect(0, 0, 1, 1)
      canvas.fillStyle = colour
      canvas.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data
      return [r!, g!, b!, a! / 255]
    }
    const over = (top: number[], under: number[]) => [0, 1, 2].map((i) => top[i]! * top[3]! + under[i]! * (1 - top[3]!)).concat(1)
    const light = ([r, g, b]: number[]) => [r!, g!, b!].map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0)
    const behind = (e: Element | null): number[][] => {
      if (!e) return [rgba(getComputedStyle(document.documentElement).backgroundColor)]
      const style = getComputedStyle(e)
      const under = () => behind(e.parentElement)
      const stops = style.backgroundImage.startsWith("linear-gradient") ? style.backgroundImage.match(/(rgba?|color|oklab|oklch)\([^()]*\)/g) : null
      if (stops) return stops.flatMap((stop) => under().map((base) => over(rgba(stop), base)))
      const colour = rgba(style.backgroundColor)
      return colour[3] === 1 ? [colour] : colour[3] ? under().map((base) => over(colour, base)) : under()
    }
    const out = new Set<string>()
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const e = node.parentElement!
      if (!node.textContent!.trim() || e.closest('.hidden, [hidden], [aria-disabled="true"], :disabled, option') || !e.getClientRects().length) continue
      const ink = rgba(getComputedStyle(e).color)
      const worst = Math.min(...behind(e).map((back) => {
        const [a, b] = [light(over(ink, back)), light(back)]
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      }))
      if (worst < 4.5) out.add(`“${node.textContent!.slice(0, 30)}” ${worst.toFixed(2)} in .${e.className}`)
    }
    return [...out].slice(0, 8)
  })

/** One h1, no level skipped, and a name for every control. */
const unnamed = () =>
  page.evaluate(() => {
    const out: string[] = []
    const levels = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter((h) => h.getClientRects().length).map((h) => Number(h.tagName[1]))
    if (levels.filter((level) => level === 1).length !== 1) out.push(`${levels.filter((level) => level === 1).length} h1`)
    for (const e of document.querySelectorAll<HTMLInputElement>("button, a[href], input, select, textarea")) {
      if (!e.getClientRects().length) continue
      const name = e.getAttribute("aria-label") || e.textContent!.trim() || [...(e.labels ?? [])].map((label) => label.textContent).join("").trim()
      if (!name) out.push(`no name: ${e.outerHTML.slice(0, 80)}`)
    }
    return out
  })

const everyPage = async (check: (name: string) => Promise<void>) => {
  for (const [path, name] of PAGES) {
    await visit(path)
    await check(name)
  }
}

/** Where the keyboard can go on this page without showing that it is there. */
async function unseenStops() {
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur())
  const stops = new Set<string>()
  for (let i = 0; i < 70; i++) {
    await page.keyboard.press("Tab")
    const at = await page.evaluate(() => {
      const e = document.activeElement as HTMLElement
      if (e === document.body) return null
      // A hidden radio or field shows the ring on what stands for it.
      const seen = [e, e.parentElement!, e.nextElementSibling as HTMLElement].some((one) => one && getComputedStyle(one).outlineStyle !== "none" && parseFloat(getComputedStyle(one).outlineWidth) >= 2)
      return { seen, id: e.outerHTML.slice(0, 100) }
    })
    if (!at) continue
    if (!at.seen) stops.add(at.id)
  }
  return [...stops]
}

/** The steps of set-up, which are no page of their own and so aren't among PAGES. */
const everyStep = async (check: (step: string) => Promise<void>) => {
  for (const [setUp, title] of [["avatar", "Pick your avatar"], ["ai", "Your AI is ready"], ["switches", "Turn on two switches"]] as const) {
    stand.change("me", (me: any) => (me.setUp = setUp))
    await heading(title)
    await check(setUp)
  }
}

describe("every page", () => {
  for (const scene of ["full", "long"] as const) {
    test(`keeps within the window at 375, 768, 1280 and 1920, with ${scene === "long" ? "very long names" : "everyday words"}`, { timeout: 90_000 }, async () => {
      await open({ scene })
      const bad: string[] = []
      for (const width of [375, 768, 1280, 1920]) {
        await page.setViewportSize({ width, height: width < 500 ? 812 : 900 })
        await everyPage(async (name) => void bad.push(...(await spills()).map((spill) => `${name} at ${width}: ${spill}`)))
      }
      assert.deepEqual(bad, [])
    })
  }

  for (const scheme of ["light", "dark"] as const) {
    test(`is easy to read in ${scheme}`, async () => {
      await open({ scheme, motion: "reduce" })
      const bad: string[] = []
      await everyPage(async (name) => void bad.push(...(await faint()).map((text) => `${name}: ${text}`)))
      assert.deepEqual(bad, [])
    })
  }

  test("has one name of its own, and a name for every control", async () => {
    await open()
    const bad: string[] = []
    await everyPage(async (name) => void bad.push(...(await unnamed()).map((what) => `${name}: ${what}`)))
    assert.deepEqual(bad, [])
  })

  test("shows where the keyboard is, everywhere it can go", { timeout: 90_000 }, async () => {
    await open({ motion: "reduce" })
    const bad: string[] = []
    await everyPage(async (name) => {
      bad.push(...(await unseenStops()).map((stop) => `${name}: ${stop}`))
    })
    assert.deepEqual(bad.slice(0, 8), [])
  })

  test("can be used by keyboard alone, from the first stop", async () => {
    await open()
    await heading("Now")
    const tabTo = async (name: RegExp | string) => {
      const seen: string[] = []
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press("Tab")
        const now = await page.evaluate(() => (document.activeElement as HTMLElement).getAttribute("aria-label") || (document.activeElement as HTMLElement).innerText || "")
        seen.push(now.slice(0, 20))
        if (typeof name === "string" ? now.trim() === name : name.test(now)) return
      }
      assert.fail(`Tab never reached ${name}: MAIN=${(await page.locator("main").innerText()).replace(/\n/g, " / ").slice(0, 200)} WATCHES=${JSON.stringify(stand.watches.slice(-4))} CMDS=${JSON.stringify(stand.commands)} URL=${page.url()}`)
    }
    await tabTo("Limits")
    await page.keyboard.press("Enter")
    await heading("Limits")
    await region("Money").getByText("$30.00").waitFor()
    await tabTo(/Change “One thing”/)
    await page.keyboard.press("Enter")
    await page.keyboard.press("ControlOrMeta+a")
    await page.keyboard.type("12")
    await page.keyboard.press("Enter")
    await region("Money").getByText("$12.00").waitFor()
  })

  test("stays still with reduced motion", async () => {
    await open({ motion: "reduce" })
    await heading("Now")
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0)
  })
})

describe("every step of set-up", () => {
  test("keeps within the window at 375, 768, 1280 and 1920, and every control has a name", { timeout: 90_000 }, async () => {
    await open({ scene: "setup" })
    const bad: string[] = []
    for (const width of [375, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: width < 500 ? 812 : 900 })
      await everyStep(async (step) => void bad.push(...[...(await spills()), ...(await unnamed())].map((what) => `${step} at ${width}: ${what}`)))
    }
    assert.deepEqual(bad, [])
  })

  for (const scheme of ["light", "dark"] as const) {
    test(`is easy to read in ${scheme}, at both widths`, async () => {
      await open({ scene: "setup", scheme, motion: "reduce" })
      const bad: string[] = []
      for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: width < 500 ? 812 : 900 })
        await everyStep(async (step) => void bad.push(...(await faint()).map((text) => `${step} at ${width}: ${text}`)))
      }
      assert.deepEqual(bad, [])
    })
  }

  test("shows where the keyboard is, and can be gone through with it alone", { timeout: 90_000 }, async () => {
    await open({ scene: "setup", motion: "reduce" })
    const bad: string[] = []
    await everyStep(async (step) => void bad.push(...(await unseenStops()).map((stop) => `${step}: ${stop}`)))
    assert.deepEqual(bad, [])
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0)

    stand.change("me", (me: any) => (me.setUp = "avatar"))
    await heading("Pick your avatar")
    const press = async (name: string) => {
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press("Tab")
        const at = await page.evaluate(() => (document.activeElement as HTMLElement).getAttribute("aria-label") || (document.activeElement as HTMLElement).innerText || "")
        if (at.trim() === name) return page.keyboard.press("Space")
      }
      assert.fail(`Tab never reached ${name}`)
    }
    await press("Continue")
    await heading("Your AI is ready")
    await press("Continue")
    await heading("Turn on two switches")
  })
})

describe("very many", () => {
  test("Recipes, a job, its Replay and This Mac stay readable with five hundred of each", { timeout: 90_000 }, async () => {
    await open({ scene: "many" })
    const last: [string, () => Promise<unknown>][] = [
      ["/recipes", () => page.locator("main").getByText("Recipe number 500").scrollIntoViewIfNeeded()],
      ["/job/bought", () => page.locator("main").getByText("Message number 500").scrollIntoViewIfNeeded()],
      ["/job/bought/replay", () => page.getByText("Step number 500").first().waitFor({ state: "attached" })],
      ["/mac", async () => (await button("Clean up").first().click(), await page.getByRole("checkbox", { name: /Film number 500/ }).scrollIntoViewIfNeeded())],
    ]
    const bad: string[] = []
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: width < 500 ? 812 : 900 })
      for (const [path, reach] of last) {
        await visit("/nowhere")
        await visit(path)
        await reach()
        // a card that was off the screen is measured anew only after it has been drawn once, without the avatars' glow
        await spills()
        await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))))
        bad.push(...(await spills()).map((spill) => `${path} at ${width}: ${spill}`))
        await page.keyboard.press("Escape")
      }
    }
    assert.deepEqual(bad, [])
  })
})

describe("states", () => {
  test("every page has something to say when there is nothing yet", async () => {
    await open({ scene: "empty" })
    const words: Record<string, RegExp> = { "/": /What can I do for you/, "/history": /Nothing has finished yet/, "/recipes": /No recipes yet/, "/passport": /Answers for this Pact/, "/limits": /Without asking/, "/settings": /Nothing yet\./, "/mac": /What Pact keeps here/ }
    for (const [path, expected] of Object.entries(words)) {
      await visit(path)
      await sees(expected)
    }
  })

  test("every page says it is loading while its views are on the way", async () => {
    await open({ before: (stand) => stand.withhold((name) => name !== "me" && name !== "settings") })
    await heading("Now")
    // The passport needs only what is already here.
    for (const [path] of PAGES.filter(([path]) => path !== "/passport")) {
      await page.evaluate((path) => (history.pushState(null, "", path), dispatchEvent(new PopStateEvent("popstate"))), path)
      await page.locator("main").getByRole("status").getByText("Loading").first().waitFor().catch(() => assert.fail(`${path} says nothing while it waits`))
    }
  })

  test("whatever is pressed, a failure is told in the service’s words", { timeout: 90_000 }, async () => {
    await open()
    const why = "Not in this version yet"
    for (const command of ["pause", "answer", "take", "stop", "show", "saveProof", "settings", "me", "ai", "switch", "like", "limits", "ask", "tidy", "changeRecipe", "saveCopy"]) stand.fail(command, why)
    const presses: [string, () => Promise<unknown>][] = [
      ["/", () => card("Pay $24.00?").getByRole("button", { name: "Pay" }).click()],
      ["/job/flights", () => button("Take over").click()],
      ["/job/bought", () => button("Save proof").click()],
      ["/job/bought/replay", () => button("Show in folder").click()],
      ["/history/bought", () => button("Save proof").click()],
      ["/recipes/lamp", async () => (await page.getByRole("textbox", { name: "Which lamp?" }).fill("A"), button("Use it").click())],
      ["/passport", () => button("Pause passport").click()],
      ["/limits", () => page.getByRole("switch", { name: "Mail" }).click()],
      ["/settings", () => page.getByRole("switch", { name: "Reduce motion" }).click()],
      ["/settings", () => button("Save a copy").click()],
      ["/settings", () => region("What Pact remembers").getByRole("button", { name: "Forget “Aisle seats”" }).click()],
      ["/mac", async () => (await button("Clean up").first().click(), await page.getByRole("checkbox", { name: /Desk lamp/ }).check(), button("Move to Trash").click())],
      ["/limits", async () => (await page.locator(".rail").getByRole("button", { name: /Appearance/ }).click(), page.getByRole("menuitemradio", { name: "Dark" }).click())],
      [
        "/limits",
        async () => {
          // After a click on the page, the first press of the line only brings the circle back.
          await line("2 need you").click()
          if (!(await page.getByRole("dialog", { name: "Tasks" }).count())) await line("2 need you").click()
          await page.getByRole("textbox", { name: "Ask Pact" }).fill("x")
          await page.getByRole("textbox", { name: "Ask Pact" }).press("Enter")
        },
      ],
    ]
    for (const [path, press] of presses.filter(([path]) => atTheMac || path !== "/job/bought/replay")) {
      await visit("/nowhere")
      await visit(path)
      await press()
      await page.getByRole("alert").getByText(why).first().waitFor().catch(() => assert.fail(`${path} did not say why`))
      await page.keyboard.press("Escape")
    }
  })

  test("pressing twice does it once", async () => {
    await open({ path: "/job/flights" })
    const release = [stand.hold("take"), stand.hold("stop")]
    await button("Take over").dblclick()
    await button("Stop").dblclick()
    release.forEach((now) => now())
    await sees("Stopped")
    assert.deepEqual(stand.commands.map((c) => c.do), ["take", "stop"])
    await visit("/settings")
    const again = stand.hold("saveCopy")
    await button("Save a copy").dblclick()
    again()
    await sees("Downloads/Pact copy")
    assert.equal(sent("saveCopy").length, 1)
  })

  test("stays readable with five hundred jobs at once", async () => {
    await open({ scene: "many" })
    await page.getByRole("listitem").filter({ hasText: "Order number 500" }).last().scrollIntoViewIfNeeded()
    await line("Working on 500 things").click()
    await page.getByRole("dialog", { name: "Tasks" }).getByText("And 480 more on Now.").waitFor()
    assert.deepEqual(await spills(), [])
  })
})

describe("fitting", () => {
  test("a very long title and a very long name leave the job page readable", async () => {
    await open({ scene: "long", path: "/job/lamp", width: 1280 })
    await page.locator(".plan-words").first().waitFor()
    const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!
    assert.ok(title.height <= 200, `the title is ${title.height} tall`)
    const words = (await page.locator(".plan-words").first().boundingBox())!
    const who = (await page.locator(".plan .who").first().boundingBox())!
    assert.ok(words.width > who.width * 1.5, `the step is ${words.width} wide beside a name of ${who.width}`)
    assert.ok(who.height < 30, `the name takes ${who.height}`)
  })

  test("a very long title on Now's card starts at the left like the rest of it", async () => {
    await open({ scene: "long", path: "/" })
    assert.equal(await page.locator(".ask-job").first().evaluate((e) => getComputedStyle(e).textAlign), "left")
  })

  test("an everyday title takes two lines at most beside the circle at 1024", async () => {
    await open({ path: "/job/bought", width: 1024 })
    const title = page.getByRole("heading", { level: 1 })
    await title.waitFor()
    const seen = await title.evaluate((h1) => ({ height: h1.getBoundingClientRect().height, line: getComputedStyle(h1).lineHeight, here: h1.isConnected, sheets: document.styleSheets.length }))
    // Seen once without a line height, on a busy Mac: if it comes back, this says whether the styles or the title were missing.
    assert.ok(Math.round(seen.height / parseFloat(seen.line)) <= 2, JSON.stringify({ ...seen, dropped, troubles }))
  })

  test("the avatar in Replay shrinks with the picture", async () => {
    await open({ path: "/job/bought/replay", width: 390, height: 844 })
    await page.getByRole("button", { name: /Added Lamp A/ }).click()
    const screen = (await page.locator(".screen").boundingBox())!
    const glow = (await page.locator(".actor canvas").boundingBox())!
    assert.ok(glow.width < screen.width * 0.16, `the avatar is ${glow.width} on a picture ${screen.width} wide`)
  })
})

/** Every visible line of the page's words, and every box of its content, that lies under the circle or its line. */
const covered = () =>
  page.evaluate(() => {
    const home = document.querySelector(".home")
    if (!home || !home.getClientRects().length) return []
    const covers = [...home.querySelectorAll(".circle, .circle-line")].map((e) => e.getBoundingClientRect())
    const under = (box: DOMRect) => covers.some((c) => box.left < c.right && box.right > c.left && box.top < c.bottom && box.bottom > c.top && box.width > 1)
    const out: string[] = []
    const texts = document.createTreeWalker(document.querySelector("#root")!, NodeFilter.SHOW_TEXT)
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      if (!node.textContent!.trim() || node.parentElement!.closest(".home, .hidden, [hidden], option")) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      // What a box cuts off is not on screen.
      const cut = node.parentElement!.closest("h1")?.getBoundingClientRect()
      for (const box of range.getClientRects()) if (under(box) && !(cut && box.top >= cut.bottom)) out.push(`words “${node.textContent!.slice(0, 30)}”`)
    }
    for (const e of document.querySelectorAll("main .card, main .panel, main .gel, main input")) if (under(e.getBoundingClientRect())) out.push(`box .${e.className} “${e.textContent!.slice(0, 30)}”`)
    return [...new Set(out)].slice(0, 8)
  })

describe("the row under the circle", () => {
  for (const scene of ["full", "long"] as const) {
    test(`keeps every page clear of the circle and its line at 1024, 1280 and 1600, with ${scene === "long" ? "very long names" : "everyday words"}`, { timeout: 90_000 }, async () => {
      await open({ scene })
      const bad: string[] = []
      for (const width of [1024, 1280, 1600]) {
        await page.setViewportSize({ width, height: 800 })
        await everyPage(async (name) => {
          await page.evaluate(() => scrollTo(0, 0))
          bad.push(...(await covered()).map((what) => `${name} at ${width}: ${what}`))
        })
        for (const path of ["/history", "/job/gone", "/nowhere"]) {
          await visit(path)
          bad.push(...(await covered()).map((what) => `${path} at ${width}: ${what}`))
        }
      }
      assert.deepEqual(bad.slice(0, 10), [])
    })
  }

  test("stays clear with the longest line, and larger text", async () => {
    await open({ width: 1024, before: (stand) => stand.change("settings", (settings: any) => (settings.largerText = true)) })
    stand.set("stage", { job: "flights", window: 1, avatar: { at: "out", mood: "working" }, line: "Comparing every fare from every airline again", bar: null, control: "pact", recording: true })
    stand.set("now", { jobs: [{ id: "flights", title: "Flights", line: "Comparing fares", state: "working", started: 1 }], asks: [] })
    await line(/Comparing every fare/).waitFor()
    const bad: string[] = []
    await everyPage(async (name) => void bad.push(...(await covered()).map((what) => `${name}: ${what}`)))
    assert.deepEqual(bad.slice(0, 10), [])
  })

  test("has the page’s buttons on its right", async () => {
    await open({ path: "/job/flights", width: 1280 })
    const stop = (await button("Stop").boundingBox())!
    const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!
    assert.ok(stop.x > 640 && stop.y < 110, `Stop is at ${stop.x}, ${stop.y}`)
    assert.ok(title.x < 640)
  })
})

describe("one avatar in one place", () => {
  const small = () => page.locator(".home .circle")

  test("has no small circle while the large avatar is in view", async () => {
    await open({ scene: "empty" })
    await heading("What can I do for you?")
    await small().waitFor({ state: "hidden" })
    await page.setViewportSize({ width: 1280, height: 300 })
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
    await small().waitFor()
    await page.evaluate(() => scrollTo(0, 0))
    await small().waitFor({ state: "hidden" })
    await page.getByRole("link", { name: "Limits", exact: true }).click()
    await small().waitFor()
  })
})

describe("finish", () => {
  test("nothing clips the soft edge of a row or card", async () => {
    await open()
    const bad: string[] = []
    for (const path of ["/", "/history", "/recipes"]) {
      await visit(path)
      bad.push(
        ...(await page.evaluate((path) => {
          const clips = (e: Element) => getComputedStyle(e).contentVisibility === "auto" || /paint|strict|content/.test(getComputedStyle(e).contain)
          return [...document.querySelectorAll("main .card")].filter((card) => card.parentElement!.closest("li") && clips(card.parentElement!.closest("li")!)).map((card) => `${path}: ${card.className}`)
        }, path)),
      )
    }
    assert.deepEqual(bad.slice(0, 3), [])
  })

  test("asks in the same words on the start page as on Now", async () => {
    await open({ scene: "empty" })
    await page.getByPlaceholder("What would you like done?").waitFor()
  })

  test("lines a long job title up with the rest of its question", async () => {
    await open({ scene: "long" })
    const question = page.locator(".ask").first()
    const lefts = await question.evaluate((card) => {
      const range = document.createRange()
      range.selectNodeContents(card.querySelector("button.ask-job")!.firstChild!)
      const inside = card.getBoundingClientRect().left + parseFloat(getComputedStyle(card).paddingLeft)
      // One line can be several boxes where scripts mix, so take each line's leftmost.
      const lines: number[][] = []
      for (const box of range.getClientRects()) {
        const at = lines.find(([top]) => Math.abs(top! - box.top) < box.height / 2)
        if (at) at[1] = Math.min(at[1]!, box.left)
        else lines.push([box.top, box.left])
      }
      return lines.map(([, left]) => Math.round(left! - inside))
    })
    assert.ok(lefts.length > 1, "the title wraps")
    assert.ok(lefts.every((left) => Math.abs(left) <= 2), `lines start at ${lefts}`)
  })
})

const saving = async (path: string, options: Parameters<typeof open>[0] = {}) => {
  await open({ path, ...options })
  await button("Save as a recipe").first().click()
  return page.getByRole("dialog", { name: "Save as a recipe" })
}

describe("what an AI used", () => {
  test("is said beside a job that has ended", async () => {
    await open({ path: "/job/bought", before: (stand) => stand.change("job/bought", (job: any) => void Object.assign(job, { ai: "Claude Code", used: { in: 97_386, out: 2_294, cached: 90_000 } })) })
    await region("Afterwards").getByText("Claude Code used about 100,000 tokens").waitFor()
  })
  test("isn’t said where nothing was counted", async () => {
    await open({ path: "/job/bought" })
    await region("Afterwards").getByText(/Recording on this Mac/).waitFor()
    assert.equal(await page.getByText(/tokens/).count(), 0)
  })
  test("shows how full the plan is, and when it starts again", async () => {
    const at = new Date()
    at.setHours(23, 59)
    const plan = (until: number) => (stand: StandIn) => stand.change("ais", (ais: any) => void (ais.find((ai: any) => ai.id === "claude").plan = { used: 0.412, until }))
    await open({ path: "/settings", before: plan(at.getTime()) })
    await region("AI").getByText("41% of your plan used, starts again at 11:59 PM").waitFor()
  })
})

describe("the side list", () => {
  const current = async (path: string) => {
    await open({ path })
    await page.getByRole("navigation", { name: "Pages" }).locator('[aria-current="page"]').waitFor()
    await page.getByRole("heading", { level: 1 }).waitFor()
    return page.getByRole("navigation", { name: "Pages" }).locator('[aria-current="page"]').innerText()
  }
  test("has a job that is going under Now", async () => {
    assert.equal(await current("/job/flights"), "Now")
  })
  test("has a job that has ended under History, its replay too", async () => {
    assert.equal(await current("/job/bought/replay"), "History")
  })
})

describe("a recipe before it is kept", () => {
  test("is shown whole for the kind chosen, with gaps, your own steps and what is asked each time", async () => {
    const dialog = await saving("/job/bought")
    const holds = dialog.getByRole("region", { name: "What it holds" })
    await holds.getByText("Find a desk lamp under …").waitFor()
    await holds.getByRole("listitem").filter({ hasText: "Look for lamps under …" }).waitFor()
    assert.deepEqual(await holds.getByRole("listitem").allInnerTexts(), ["Look for lamps under …", "You type your card details", "Check the order"])
    await holds.getByText(/Can change each time: The most to pay/).waitFor()
    await holds.getByText(/lamps\.example/).waitFor()
    await holds.getByText("The AI works out the clicks each time.").waitFor()
    assert.ok("draft/bought/steps" in stand.watches.at(-1)!)
    assert.ok(!("draft/bought/exact" in stand.watches.at(-1)!))
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await until(() => !("draft/bought/steps" in stand.watches.at(-1)!), "no longer watched")
  })

  test("says why a kind can’t be made, and switches the save button off", async () => {
    const dialog = await saving("/job/bought")
    const save = dialog.getByRole("button", { name: "Save recipe" })
    await dialog.getByText("Check the order").waitFor()
    const before = (await dialog.boundingBox())!.height
    await dialog.getByRole("radio", { name: /Exact/ }).check()
    await dialog.getByText(/can’t be done click by click/).waitFor()
    assert.equal(await dialog.getByRole("listitem").count(), 0)
    assert.equal(await save.getAttribute("aria-disabled"), "true")
    assert.equal((await dialog.boundingBox())!.height, before)
    await save.click({ force: true })
    await dialog.getByRole("textbox", { name: "Name" }).press("Enter")
    assert.deepEqual(sent("saveRecipe"), [])
    await dialog.getByRole("radio", { name: /Steps only/ }).check()
    await dialog.getByText("Check the order").waitFor()
    await save.click()
    await heading("Recipes")
  })

  test("waits for the draft before it can be saved", async () => {
    const dialog = await saving("/job/bought", { before: (stand) => stand.withhold((name) => name.startsWith("draft/")) })
    await dialog.getByRole("status").getByText("Loading").waitFor()
    assert.equal(await dialog.getByRole("button", { name: "Save recipe" }).getAttribute("aria-disabled"), "true")
  })

  for (const scheme of ["light", "dark"] as const) {
    for (const width of [390, 1280]) {
      test(`fits and reads at ${width} in ${scheme}, both kinds`, async () => {
        const dialog = await saving("/job/bought", { scene: "long", scheme, width, height: 800, motion: "reduce" })
        for (const kind of [/Steps only/, /Exact/]) {
          await dialog.getByRole("radio", { name: kind }).check()
          await until(async () => (await dialog.locator(".loading").count()) === 0, "the draft")
          assert.deepEqual(await spills(), [])
          assert.deepEqual(await faint(), [])
          const box = (await dialog.boundingBox())!
          assert.ok(box.y >= 0 && box.y + box.height <= 800, `the dialog is ${box.height} tall at ${box.y}`)
        }
      })
    }
  }

  test("shows the gaps in a saved recipe’s own words too", async () => {
    await open({ path: "/recipes/dentist", before: (stand) => stand.change("recipe/dentist", (recipe: any) => (recipe.about = "A check-up at {place}")) })
    await region("Book the dentist").getByText("A check-up at …").waitFor()
  })
})

const showing = () => page.locator(".screen video:visible")
const film = () => showing().evaluate((v: HTMLVideoElement) => ({ src: v.dataset.file, at: v.currentTime, paused: v.paused, ready: v.readyState }))
const slider = () => page.getByRole("slider", { name: "Position" })
const playable = () => until(() => showing().evaluate((v: HTMLVideoElement) => v.readyState > 0 && v.seekable.length > 0), "the film")

describe("Replay of several films", () => {
  test("is one thing: one slider, the sum of lengths and sizes, and why only the last ended early", async () => {
    await open({ path: "/job/tokyo/replay" })
    await sees(/36 seconds, with sound/)
    await sees(/Recording on this Mac, 20 MB/)
    await sees("Pact was closed part way.")
    assert.equal(await page.getByText(/went to sleep/).count(), 0)
    assert.equal(await slider().getAttribute("max"), "36")
    await playable()
    assert.equal((await film()).src, "/file/film-10")
    assert.equal(await showing().count(), 1)
  })

  test("goes on by itself into the next film, which was loaded ahead", async () => {
    await open({ path: "/job/tokyo/replay" })
    await playable()
    await page.getByRole("radio", { name: "Everything" }).check()
    await until(() => page.locator("video").evaluateAll((videos: HTMLVideoElement[]) => videos.length === 2 && videos[1]!.readyState >= 3), "the next film")
    await page.locator("video").nth(1).evaluate((v) => ((v as any).loadedAhead = true))
    await slider().fill("9")
    await button("Play").click()
    await until(async () => (await film()).src === "/file/film-20", "into the second film")
    assert.equal(await showing().evaluate((v) => (v as any).loadedAhead), true)
    await until(async () => (await film()).at > 0.2, "playing on")
    assert.equal((await film()).paused, false)
    await until(async () => Number(await slider().inputValue()) >= 10, "the slider counts over both")
    await button("Pause").waitFor()
  })

  test("opens the right film at the right second, forwards and back", async () => {
    await open({ path: "/job/tokyo/replay" })
    await playable()
    await button(/Saved the booking/).click()
    await until(async () => (await film()).src === "/file/film-6", "the third film")
    await until(async () => Math.abs((await film()).at - 3) < 0.3, "3 seconds in")
    await said().filter({ hasText: "Step 5 of 5" }).waitFor({ state: "attached" })
    await button(/Compared the fares/).click()
    await until(async () => (await film()).src === "/file/film-10", "back to the first")
    await until(async () => Math.abs((await film()).at - 7) < 0.3, "7 seconds in")
    await slider().fill("25")
    await until(async () => (await film()).src === "/file/film-20" && Math.abs((await film()).at - 15) < 0.3, "15 seconds into the second")
    assert.equal(await slider().inputValue(), "25")
    await said().filter({ hasText: "Step 4 of 5" }).waitFor({ state: "attached" })
  })

  test("on just the steps, passes over what lies between them, into another film", async () => {
    await open({ path: "/job/tokyo/replay" })
    await playable()
    // The first film's last step ends at its tenth second, and the next one begins in the second film.
    await button(/Compared the fares/).click()
    await button("Play").click()
    await until(async () => (await film()).src === "/file/film-20" && (await film()).at >= 2.9, "on to the third step")
    assert.equal((await film()).paused, false)
  })

  for (const scheme of ["light", "dark"] as const) {
    for (const width of [390, 1280]) {
      test(`fits and reads at ${width} in ${scheme}`, async () => {
        await open({ path: "/job/tokyo/replay", scheme, width, motion: "reduce" })
        await playable()
        await button(/Saved the booking/).click()
        await until(async () => (await film()).src === "/file/film-6", "the third film")
        assert.deepEqual(await spills(), [])
        assert.deepEqual(await faint(), [])
      })
    }
  }

  test("deletes every film of the job at once", async () => {
    await open({ path: "/job/tokyo/replay" })
    await button("Delete…").click()
    await page.getByRole("dialog").getByRole("button", { name: "Move to Trash" }).click()
    await sees("The recording was moved to the Trash")
    await page.locator("video").first().waitFor({ state: "detached" })
    assert.deepEqual(sent("tidy"), [{ what: "recordings", ids: ["tokyo"] }])
  })

  test("adds up the size on the job’s page too", async () => {
    await open({ path: "/job/tokyo" })
    await sees(/Recording on this Mac, 20 MB\. Pact was closed part way\./)
  })
})

describe("amounts as people write them", () => {
  test("in the ask box, a comma is a decimal point, and leaving the field shows what was understood", async () => {
    await open()
    await button("Options").click()
    const most = page.getByRole("textbox", { name: "Spend at most" })
    await most.fill("12,50")
    await most.blur()
    await until(async () => (await most.inputValue()) === "12.50", "what was understood")
    await page.getByRole("textbox", { name: "What would you like done?" }).fill("A lamp")
    await button("Ask Pact to do it").click()
    await until(() => sent("ask").length === 1, "ask")
    assert.deepEqual(sent("ask"), [{ words: "A lamp", mostCents: 1250 }])
  })

  test("in the ask box, what nobody can read isn't an amount, and the page says how to write one", async () => {
    await open()
    await button("Options").click()
    const most = page.getByRole("textbox", { name: "Spend at most" })
    await most.fill("1.2.3")
    await most.blur()
    await page.getByRole("alert").getByText(/such as 30 or 12\.50/).waitFor()
    assert.equal(await most.inputValue(), "1.2.3")
    await most.fill("30")
    await page.getByRole("alert").waitFor({ state: "detached" })
    await most.fill("abc")
    await page.getByRole("textbox", { name: "What would you like done?" }).fill("A lamp")
    await button("Ask Pact to do it").click()
    await page.getByRole("alert").getByText(/such as 30 or 12\.50/).waitFor()
    assert.deepEqual(sent("ask"), [])
  })

  for (const [name, field] of [["Without asking", "freeCents"], ["One thing", "oneCents"], ["Each month", "monthCents"]] as const) {
    test(`on Limits, “${name}” reads 1.250,50 as a thousand two hundred and fifty and a half`, async () => {
      await open({ path: "/limits" })
      await button(`Change “${name}”`).click()
      const box = page.getByRole("textbox", { name })
      await box.fill("12,3,4")
      await box.blur()
      await page.getByRole("alert").getByText(/such as 30 or 12\.50/).waitFor()
      await box.fill("1.250,50")
      await box.blur()
      await until(async () => (await box.inputValue()) === "1250.50", "what was understood")
      await box.press("Enter")
      await page.getByText("$1,250.50").waitFor()
      assert.deepEqual(sent("limits"), [{ [field]: 125050 }])
    })
  }
})

describe("a new job half written", () => {
  test("stays as it is when the page changes around it", async () => {
    await open({ scene: "empty" })
    await button("Options").click()
    await page.getByRole("textbox", { name: "Spend at most" }).fill("12,50")
    await page.getByRole("switch", { name: "Record this one" }).click()
    const wish = page.getByRole("textbox", { name: "What would you like done?" })
    await wish.fill("A lamp")
    stand.change("now", (now: any) => now.jobs.push({ id: "other", title: "From the circle", line: "Getting started", state: "working", started: Date.now() }))
    await heading("Now")
    assert.equal(await wish.inputValue(), "A lamp")
    await until(() => wish.evaluate((field) => field === document.activeElement), "the caret stays where it was")
    assert.equal(await page.getByRole("textbox", { name: "Spend at most" }).inputValue(), "12.50")
    assert.equal(await page.getByRole("switch", { name: "Record this one" }).isChecked(), false)
    await button("Ask Pact to do it").click()
    await until(() => sent("ask").length === 1, "ask")
    assert.deepEqual(sent("ask"), [{ words: "A lamp", mostCents: 1250, record: false }])
  })
})

describe("stopped after it went through", () => {
  test("History says what was paid or sent, once", async () => {
    await open({
      path: "/history",
      before: (stand) =>
        stand.change("history", (history: any) =>
          history.unshift({ id: "late", title: "Desk lamp", line: "Stopped. $24.00 was already paid at shop.example.", state: "stopped", cents: 2400, currency: "USD", started: Date.now(), ended: Date.now() }),
        ),
    })
    const row = page.getByRole("list", { name: "Finished" }).getByRole("link").first()
    await row.getByText("Today. Stopped. $24.00 was already paid at shop.example.", { exact: true }).waitFor()
  })

  test("and so for a job that didn’t work", async () => {
    await open({
      path: "/history",
      before: (stand) =>
        stand.change("history", (history: any) =>
          history.unshift({ id: "late", title: "Desk lamp", line: "It didn't work. $24.00 was already paid at shop.example.", state: "failed", cents: 2400, currency: "USD", started: Date.now(), ended: Date.now() }),
        ),
    })
    const row = page.getByRole("list", { name: "Finished" }).getByRole("link").first()
    await row.getByText("Today. It didn't work. $24.00 was already paid at shop.example.", { exact: true }).waitFor()
  })
})

describe("what is asked before", () => {
  const free = (stand: StandIn) => stand.change("limits", (limits: any) => Object.assign(limits, { freeCents: 5000, oneCents: 10000, messages: "people", people: ["Mo", "Ana"], free: [{ what: "book", until: Date.now() + 86_400_000 }] }))

  test("Limits says it as the limits are", async () => {
    await open({ path: "/limits", before: free })
    const asked = region("Always asks you")
    for (const words of ["Paying more than $50.00", "Sending to anyone but Mo and Ana", "Deleting"]) await asked.getByText(words, { exact: true }).waitFor()
    assert.equal(await asked.getByText(/Booking/).count(), 0)
    stand.change("limits", (limits: any) => (limits.freeCents = 0))
    await asked.getByText("Paying", { exact: true }).waitFor()
  })

  test("so does the line on the first page", async () => {
    await open({ scene: "empty", before: free })
    await sees("I’ll ask before I pay more than $50.00 or send to anyone but Mo and Ana")
  })
})

describe("a short field", () => {
  const stops = async (box: ReturnType<Page["getByRole"]>, most: number) => assert.equal(await box.getAttribute("maxlength"), String(most))

  test("stops where the words stop fitting", async () => {
    await open({ path: "/passport" })
    await button("Change your name").click()
    await stops(page.getByRole("textbox", { name: "Your name" }), 100)
    await page.goto(stand.url("/settings"))
    await button("Rename your Pact").click()
    await stops(page.getByRole("textbox", { name: "Your Pact’s name" }), 60)
    await stops(page.getByRole("textbox", { name: "Something to remember" }), 500)
    await button("Change “Aisle seats”").click()
    await stops(page.getByRole("textbox", { name: "Change what it remembers" }), 500)
    await page.goto(stand.url("/recipes/dentist")) // one that is picked: a phone lists them first
    await button("Rename").click()
    await stops(page.getByRole("textbox", { name: "Name" }), 100)
    await page.goto(stand.url("/job/bought"))
    await button("Save as a recipe").click()
    await stops(page.getByRole("dialog").getByRole("textbox", { name: "Name" }), 100)
    await page.goto(stand.url("/limits"))
    await region("Messages").getByRole("radio", { name: "Send to people I pick" }).check()
    await stops(page.getByRole("textbox", { name: "Add a person" }), 200)
  })
})

describe("the keyboard keeps its place", () => {
  /** Tabs until it is there, as somebody without a pointer does. */
  async function tabTo(target: ReturnType<Page["getByRole"]>) {
    await target.waitFor()
    for (let i = 0; i < 60; i++) {
      if (await target.evaluate((el) => el === document.activeElement)) return
      await page.keyboard.press("Tab")
    }
    assert.fail("never reached by Tab")
  }
  const focused = () => page.evaluate(() => {
    const on = document.activeElement!
    return `${on.tagName} ${on.getAttribute("aria-label") ?? on.textContent}`
  })
  const goesTo = (what: string) => until(async () => (await focused()) === what, `the focus on ${what}`)

  test("through Take over, Hand back and Stop", async () => {
    await open({ path: "/job/lamp" })
    await tabTo(button("Take over"))
    await page.keyboard.press("Enter")
    await goesTo("BUTTON Hand back")
    await page.keyboard.press("Enter")
    await goesTo("BUTTON Take over")
    await tabTo(button("Stop"))
    await page.keyboard.press("Enter")
    await goesTo("H1 Desk lamp")
  })

  test("after an answer on a job, on its heading", async () => {
    await open({ path: "/job/lamp" })
    await tabTo(button("Pay"))
    await page.keyboard.press("Enter")
    await goesTo("H1 Desk lamp")
  })

  test("after an answer on Now, on the next question, and then the heading", async () => {
    await open()
    await tabTo(card("Pay $24.00?").getByRole("button", { name: "Not now" }))
    await page.keyboard.press("Enter")
    await goesTo("DIV Send 3 replies?")
    await tabTo(card("Send 3 replies?").getByRole("button", { name: "Send" }))
    await page.keyboard.press("Enter")
    await goesTo("H1 Now")
  })

  test("after the last answer of all, on what the first page asks", async () => {
    await open({
      scene: "empty",
      before: (stand) => stand.change("now", (now: any) => (now.asks = [{ id: "q-pay", job: "gone", jobTitle: "Desk lamp", kind: "yes", title: "Pay $24.00?", lines: [], yes: "Pay", no: "Not now", at: 1 }])),
    })
    await tabTo(button("Pay"))
    await page.keyboard.press("Enter")
    await goesTo("H1 What can I do for you?")
  })

  test("after Take over on a card, on Hand back", async () => {
    await open({
      path: "/job/lamp",
      before: (stand) => stand.change("job/lamp", (job: any) => (job.questions = [{ ...job.questions[0], kind: "yours", private: "card", title: "Type your card", yes: "Take over" }])),
    })
    await tabTo(card("Type your card").getByRole("button", { name: atTheMac ? "Take over" : "Type it here" }))
    await page.keyboard.press("Enter")
    // the card goes with the same news that hands them the window
    await until(() => sent("take").length + sent("answer").length === 1, "the yes")
    stand.change("job/lamp", (job: any) => (job.questions = []))
    // On a phone to the private field's group, which says what it is for; not into the field, whose keyboard would cover the picture.
    await goesTo(atTheMac ? "BUTTON Hand back" : "DIV Type your card")
    if (!atTheMac) assert.equal(await page.getByRole("group", { name: "Type your card" }).locator("input[type=password]").count(), 1)
  })
})

describe("small things", () => {
  test("says no “With” where no AI has the job", async () => {
    await open({ path: "/job/lamp", before: (stand) => stand.change("job/lamp", (job: any) => (job.ai = "")) })
    await heading("Desk lamp")
    assert.equal(await page.getByText(/^With\s*$/).count(), 0)
  })

  test("a question says which job it is of on Now, and not again under the job's own title", async () => {
    await open({ path: "/" })
    await card("Pay $24.00?").getByRole("button", { name: "Desk lamp" }).click()
    await heading("Desk lamp")
    assert.equal(await card("Pay $24.00?").getByText("Desk lamp").count(), 0)
  })

  test("an address that can't be read has a way back", async () => {
    await open({ path: "/job/%" })
    // a meeting point writes the address out whole first, so there it names a job there isn't
    await heading(atTheMac ? "There’s nothing here" : "That job isn’t here")
    await page.getByRole("link", { name: "Go to Now" }).click()
    await heading("Now")
  })
})
