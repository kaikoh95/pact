// A lamp bought as on a phone, with the real hands on a real window: the person takes over from the phone, taps the
// card's fields on the live picture, types into the private field and says yes to Pay. PhoneBenchTests.swift runs
// this: it holds the window and the hands, and says where on the window a field is. Build the pages first.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { fileURLToPath } from "node:url"
import { chromium, type Page } from "playwright"
import { build } from "vite"
import { startLocal } from "../../../relay/test/local.ts"
import { cleanup } from "../../../service/src/direct.ts"
import type { Got } from "../../../service/src/brains/brain.ts"
import { start } from "../../../service/src/main.ts"
import { clock, number, openWindow, scripted, type Script } from "../../../service/test/scripted.ts"
import { openShop } from "../../../shop/serve.ts"

const pictures = process.argv[2]!
const secret = "the-apps-own-secret-32-characters"
const buyer = { "Full name": "Ana Tan", Address: "1 Lamp Street", "Town or city": "Singapore", Postcode: "049123", Email: "ana@example.test" }
const card = [["Card number", "4242424242424242"], ["Expiry (MM/YY)", "12/30"], ["Security code", "123"]] as const

const lines = createInterface(process.stdin)[Symbol.asyncIterator]()
const say = (message: object) => process.stdout.write(`${JSON.stringify(message)}\n`)
const heard = async () => (await lines.next()).value as string
const began = Date.now()
const mark = (what: string) => say({ say: "step", what, at: (Date.now() - began) / 1000 })

const built = mkdtempSync(join(tmpdir(), "pact-buy-pages-")), home = mkdtempSync(join(tmpdir(), "pact-buy-home-"))
await build({ configFile: fileURLToPath(new URL("../../vite.config.ts", import.meta.url)), mode: "portal", logLevel: "silent", build: { outDir: built } })
const local = await startLocal({ assets: built })
const shop = await openShop(0)
say({ say: "shop", url: `${shop.address}/lamps/a` })
await heard() // the window is there

const buy: Script = async ({ call }) => {
  let got: Got
  const act = async (tool: string, details: object, words: string) => {
    got = await call(tool, { ...details, say: words })
    mark(`the AI: ${words}${got!.words && ` — ${got!.words}`}`)
    return got
  }
  const press = (what: string, words: string) => act("press", { number: number(got, what) }, words)
  await call("plan", { title: "Desk lamp", steps: ["Find the lamp", "Fill in delivery", "Enter your card", "Pay"], yours: [3] })
  await act("open", { address: `${shop.address}/lamps/a` }, "Opening the lamp")
  // A browser that is asked for the first time takes a moment to say what is in its page.
  for (let i = 0; i < 5 && !JSON.stringify(got!).includes("Add to basket"); i++) got = await call("look", { all: true })
  await press('button "Add to basket"', "Adding it to the basket")
  await press('link "Checkout"', "Going to checkout")
  // The window is smaller than the checkout: the whole page is looked at before each thing on it.
  const all = async () => (got = await call("look", { all: true }))
  for (const [field, words] of Object.entries(buyer)) {
    const type = async () => act("type", { number: number(await all(), `field "${field}"`), words }, `Filling in ${field}`)
    await type()
    // A field half out of the window is left alone as covered: scrolled into view and tried once more.
    if (got!.words.includes("covers that")) {
      await act("scroll", { to: "down", much: 0.3 }, "Scrolling to the rest of the form")
      await type()
    }
    assert.ok(!got!.words.includes("covers that"), `${field} stayed covered`)
  }
  await act("choose", { number: number(await all(), 'menu "Country"'), option: "Singapore" }, "Choosing Singapore")
  await call("hand_over", { what: "card", say: "Enter your card details", step: 3 })
  got = await call("look", { all: true })
  await press('button "Pay now"', "Paying")
  const bought = got!.window?.includes("Order placed") ?? false
  await call("finish", { result: bought ? "Order placed." : "Not placed.", done: bought })
}
const brain = scripted(buy)
const service = await start({ home, port: 0, secret, brains: [brain], later: clock().later, portal: local.at })
const mac = await openWindow(service.address, service.code)
const browser = await chromium.launch()
let shown: Page | undefined
try {
  say({ say: "service", address: service.address, secret })
  await mac.view("me", me => me.mac.hands)
  await mac.ask("ai", { id: brain.id, use: true })
  await mac.ask("me", { name: "Ana", setUp: "done" })
  await mac.ask("limits", { currency: "USD", oneCents: 10_000, monthCents: 50_000 })

  const context = await browser.newContext({ viewport: { width: 440, height: 956 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
  const phone = shown = await context.newPage()
  phone.setDefaultTimeout(30_000)
  let taken = 0
  const picture = async (name: string) => {
    await phone.screenshot({ path: join(pictures, `${++taken}-${name}.png`) })
  }
  const { code } = await mac.ask("code", { what: "mine" })
  await phone.goto(code)
  const asked = (await mac.view("browsers", view => view!.asks?.length))!.asks![0]!
  await mac.ask("pair", { id: asked.id, yes: true })
  const box = phone.getByRole("textbox", { name: "What would you like done?" })
  await box.fill("Buy me lamp A")
  await box.press("Enter")
  await phone.getByRole("heading", { level: 1, name: "Desk lamp" }).waitFor()
  mark("asked on the phone")

  const here = phone.locator(".ask").getByRole("button", { name: "Type it here" })
  await here.waitFor({ timeout: 60_000 })
  await picture("it-asks-for-the-card")
  await here.click()
  const screen = phone.locator(".live-screen[data-fingers]")
  await screen.waitFor()
  mark("the window is theirs, with the live picture")
  const cdp = await context.newCDPSession(phone)
  const touch = async (type: "touchStart" | "touchMove" | "touchEnd", at?: [number, number]) => {
    const r = (await screen.boundingBox())!
    await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ x: r.x + at[0] * r.width, y: r.y + at[1] * r.height }] : [] })
  }
  const field = phone.locator(".live-private input")
  for (const [label, words] of card) {
    await screen.scrollIntoViewIfNeeded()
    let at: [number, number] | undefined
    for (let tries = 0; !at; tries++) {
      assert.ok(tries < 8, `${label} never came into view`)
      await phone.waitForTimeout(900) // a picture that shows the window as it is now
      say({ say: "want", name: label })
      const [x, y] = (await heard()).split(" ").map(Number) as [number, number]
      if (y > 0.04 && y < 0.96) at = [x, y]
      else {
        // A stroke up scrolls on, as on the phone's own pages.
        const up = y >= 0.96
        await touch("touchStart", [0.5, up ? 0.8 : 0.3])
        for (let i = 1; i <= 5; i++) await touch("touchMove", [0.5, (up ? 0.8 : 0.3) + (up ? -0.1 : 0.1) * i])
        await touch("touchEnd")
        mark(`a stroke ${up ? "up" : "down"} on the picture`)
      }
    }
    // The picture clear of the header above and the bar below, as a person scrolls it there.
    await screen.evaluate((one) => window.scrollBy({ top: one.getBoundingClientRect().top - 220, behavior: "instant" }))
    await phone.waitForTimeout(300)
    const r = (await screen.boundingBox())!
    const there = await phone.evaluate(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest(".live-screen"), [r.x + at[0] * r.width, r.y + at[1] * r.height])
    assert.ok(there, `something lies over the picture at the tap: the picture is at ${Math.round(r.y)}`)
    await touch("touchStart", at)
    await touch("touchEnd")
    mark(`tapped ${label} on the picture`)
    await phone.waitForTimeout(900) // the caret has arrived
    await field.fill(words)
    await phone.getByRole("button", { name: "Put it in" }).click()
    await phone.getByText("It’s in the field.").waitFor()
    assert.equal(await field.inputValue(), "")
    mark(`${label} is in`)
    if (label === "Card number") await picture("the-card-number-is-in")
  }
  await phone.waitForTimeout(900)
  await screen.scrollIntoViewIfNeeded()
  await picture("all-three-are-in")
  await phone.getByRole("button", { name: "Hand back" }).click()
  const pay = phone.getByRole("group", { name: "Pay $24.00?" })
  await pay.waitFor()
  assert.equal(shop.orders.length, 0, "nothing is bought before the yes")
  await pay.scrollIntoViewIfNeeded()
  await picture("pay")
  await pay.getByRole("button", { name: "Pay" }).click()
  await phone.getByRole("region", { name: "Result" }).getByText("Order placed.").waitFor()
  await picture("bought")
  assert.deepEqual(brain.failed, [])
  assert.deepEqual(shop.orders.map(order => order.totalCents), [2400])
  say({ say: "done" })
} catch (error) {
  await shown?.screenshot({ path: join(pictures, "failed.png") }).catch(() => {})
  mark(`the private field says: ${await shown?.locator(".live-private").innerText().catch(() => "-")}`)
  say({ say: "failed", why: `${String(error).slice(0, 200)} ${brain.failed.map(String).join(" ").slice(0, 500)}` })
} finally {
  await browser.close()
  mac.close()
  await service.close()
  await shop.close()
  await local.stop()
  local.remove()
  for (const one of [built, home]) rmSync(one, { recursive: true, force: true })
  cleanup()
  process.exit(0)
}
