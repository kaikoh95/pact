// One whole job from a phone: the service as the app starts it, a scripted AI, the stand-in hands and the pretend shop,
// with the person reaching it only through the portal. Build the Mac's pages first, for the service.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { build } from "vite"
import { startLocal } from "../../relay/test/local.ts"
import type { Got } from "../../service/src/brains/brain.ts"
import { start } from "../../service/src/main.ts"
import { openHands } from "../../service/test/browser-hand.ts"
import { clock, number, openWindow, scripted, type Script } from "../../service/test/scripted.ts"
import { openShop } from "../../shop/serve.ts"

const secret = "the-apps-own-secret-32-characters"
const buyer = { "Full name": "Ana Tan", Email: "ana@example.test", Address: "1 Lamp Street", "Town or city": "Singapore", Postcode: "049123" }

test("a job is asked for, answered and watched to its end from a phone", async t => {
  const built = mkdtempSync(join(tmpdir(), "pact-job-pages-")), home = mkdtempSync(join(tmpdir(), "pact-job-home-"))
  await build({ configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)), mode: "portal", logLevel: "silent", build: { outDir: built } })
  const local = await startLocal({ assets: built })
  const shop = await openShop(0)
  const browser = await chromium.launch()
  let address = ""
  const buy: Script = async ({ call }) => {
    let got: Got
    const act = async (tool: string, details: object, say: string) => (got = await call(tool, { ...details, say }))
    const press = (what: string, say: string) => act("press", { number: number(got, what) }, say)
    await call("plan", { title: "Desk lamp", steps: ["Find the lamp", "Fill in delivery", "Enter your card", "Pay"], yours: [3] })
    await act("open", { address: `${address}/lamps/a` }, "Opening the lamp")
    await press('button "Add to basket"', "Adding it to the basket")
    await press('link "Checkout"', "Going to checkout")
    got = await call("look", { all: true })
    for (const [field, words] of Object.entries(buyer)) await act("type", { number: number(got, `field "${field}"`), words }, `Filling in ${field}`)
    await act("choose", { number: number(got!, 'menu "Country"'), option: "Singapore" }, "Choosing Singapore")
    await call("hand_over", { what: "card", say: "Enter your card details", step: 3 })
    got = await call("look", { all: true })
    await press('button "Pay now"', "Paying")
    await call("finish", { result: got!.window!.includes("Order placed") ? "Order placed." : "Not placed.", done: got!.window!.includes("Order placed") })
  }
  const brain = scripted(buy)
  const service = await start({ home, port: 0, secret, brains: [brain], later: clock().later, portal: local.at })
  const mac = await openWindow(service.address, service.code)
  const hands = await openHands({ line: service.address, secret, browser })
  t.after(async () => {
    mac.close()
    await service.close()
    await hands.close()
    await browser.close()
    await shop.close()
    await local.stop()
    local.remove()
    for (const one of [built, home]) rmSync(one, { recursive: true, force: true })
  })
  address = shop.address
  await mac.view("me", me => me.mac.hands)
  await mac.ask("ai", { id: brain.id, use: true })
  await mac.ask("me", { name: "Ana", setUp: "done" })
  await mac.ask("limits", { currency: "USD", oneCents: 10_000, monthCents: 50_000 })

  const phone = await (await browser.newContext({ viewport: { width: 440, height: 956 } })).newPage()
  phone.setDefaultTimeout(30_000) // the whole suite runs beside it
  const { code } = await mac.ask("code", { what: "mine" })
  await phone.goto(code)
  const asked = (await mac.view("browsers", view => view!.asks?.length))!.asks![0]!
  await mac.ask("pair", { id: asked.id, yes: true })

  const box = phone.getByRole("textbox", { name: "What would you like done?" })
  await box.fill("Buy me lamp A")
  await box.press("Enter")
  await phone.getByRole("heading", { level: 1, name: "Desk lamp" }).waitFor()
  // Its question, once it comes to the card. The page's own "Take over" would stop it anywhere.
  await phone.locator(".ask").getByRole("button", { name: "Type it here" }).click()
  await phone.getByText("You’re in control").first().waitFor()
  // The card is typed on the phone, into the field the caret is in on the Mac, where a finger on the picture puts it.
  const window = hands.page(hands.asked.find(one => one.do === "see")!.with.window)
  const here = phone.locator(".live-private input")
  for (const [label, words] of [["Card number", "4242424242424242"], ["Expiry (MM/YY)", "12/30"], ["Security code", "123"]] as const) {
    await window.getByLabel(label).focus()
    await here.fill(words)
    await phone.getByRole("button", { name: "Put it in" }).click()
    await window.waitForFunction(value => (document.activeElement as HTMLInputElement).value === value, words)
    assert.equal(await here.inputValue(), "")
  }
  await phone.getByRole("button", { name: "Hand back" }).click()

  const pay = phone.getByRole("group", { name: "Pay $24.00?" })
  await pay.waitFor()
  assert.equal(shop.orders.length, 0, "nothing is bought before the yes")
  // The window as it is now has come down the line to the phone.
  await phone.locator(".seen img").evaluate((img: HTMLImageElement) => img.decode())
  assert.match(await phone.locator(".seen img").getAttribute("src") ?? "", /^blob:/)
  await pay.getByRole("button", { name: "Pay" }).click()

  await phone.getByRole("region", { name: /^(Result|What .+ says)$/ }).getByText("Order placed.").waitFor()
  assert.deepEqual(brain.failed, [])
  assert.deepEqual(shop.orders.map(order => order.totalCents), [2400])
})
