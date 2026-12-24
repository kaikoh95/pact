// A second yes, in three real browsers: the Mac's window, the owner's phone and Mia's, over the local meeting point.
// PACT_SHOTS: a folder to leave pictures in.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { chromium, type Browser, type Page } from "playwright"
import { build } from "vite"
import { startLocal } from "../../relay/test/local.ts"
import { control, number, pact, pretendHands, puppet } from "../../service/test/scripted.ts"

const built = mkdtempSync(join(tmpdir(), "pact-second-pages-"))
await build({ configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)), mode: "portal", logLevel: "silent", build: { outDir: built } })
const local = await startLocal({ main: fileURLToPath(new URL("../../relay/test/unlimited.ts", import.meta.url)), assets: built })
let chrome: Browser
before(async () => { chrome = await chromium.launch() })
after(async () => {
  await chrome.close()
  await local.stop()
  local.remove()
  rmSync(built, { recursive: true, force: true })
})

const SHOP = "https://shop.example/lamp"
const PHONE = { width: 375, height: 812 }, DESK = { width: 1280, height: 860 }

async function shoot(page: Page, name: string) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, `${name} is wider than its window`)
  if (process.env.PACT_SHOTS) await page.screenshot({ path: join(process.env.PACT_SHOTS, `${name}.png`), animations: "disabled" })
}

test("set up in Limits, the owner's phone says yes, Mia says yes, and only the Mac can take it away", async t => {
  const ai = puppet()
  const hands = pretendHands({ [SHOP]: () => ({ title: "Desk lamp C", controls: [control("button", "Pay now", { at: [200, 300, 120, 40] })], words: ["Lamp C", "Order total", "$31.00"] }) })
  const mac = await pact(t, { brains: [ai.brain], hands, portal: local.at })
  await mac.window.ask("limits", { currency: "USD", oneCents: 3000, monthCents: 100_000 })
  await mac.window.ask("me", { setUp: "done" })
  const troubles: string[] = []
  async function open(address: string, viewport = DESK) {
    const context = await chrome.newContext({ viewport, locale: "en-US", permissions: ["clipboard-read", "clipboard-write"] })
    t.after(() => context.close())
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on("pageerror", error => troubles.push(String(error)))
    await page.goto(address)
    return page
  }
  const sees = (page: Page, words: string | RegExp) => page.getByText(words).first().waitFor()
  const press = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).click()

  const desk = await open((await mac.window.ask("door", {})).address)
  await desk.getByRole("link", { name: "Limits" }).click()
  await desk.getByLabel("Their name").fill("Mia")
  await desk.getByLabel("Above this amount").fill("30")
  await press(desk, "Invite")
  await press(desk, "Copy link")
  await sees(desk, "Copied")
  await shoot(desk, "mac-invite")
  const mia = await open(await desk.evaluate(() => navigator.clipboard.readText()), PHONE)
  await press(desk, "They match")
  await sees(mia, "Nothing is waiting for you")
  await press(desk, "Done")
  await sees(desk, /Mia says yes as well/)
  await shoot(desk, "mac-limits")

  const phone = await open(`${local.at}/#pair=${(await mac.window.ask("code", { what: "mine" })).code.split("#pair=")[1]}`, PHONE)
  const asks = (await mac.window.view("browsers", view => view?.asks?.length))!.asks!
  await mac.window.ask("pair", { id: asks[0]!.id, yes: true })
  await sees(phone, /Now|What/)

  const { job } = await mac.window.ask("ask", { words: "Buy me a desk lamp" })
  const got = await ai.call("open", { address: SHOP, say: "Opening the shop" })
  const paying = ai.call("press", { number: number(got, 'button "Pay now"'), say: "Paying" })
  await phone.goto(`${local.at}/job/${job}`)
  await phone.locator(".ask .btn.go").click()
  await sees(phone, "Waiting for Mia")
  await sees(phone, /^Since /)
  await phone.getByRole("button", { name: "Take it back" }).waitFor()
  assert.equal(hands.acts().length, 0)
  await shoot(phone, "owner-waiting-phone")

  await sees(mia, "$31.00")
  for (const words of ["shop.example", "Ana’s Pact calls it: Buy me a desk lamp"]) await sees(mia, words)
  assert.ok(!(await mia.locator("body").innerText()).includes("Lamp C"), "nothing from the page")
  await shoot(mia, "mia-waiting-375-light")
  await mia.emulateMedia({ colorScheme: "dark" })
  await shoot(mia, "mia-waiting-375-dark")
  await mia.setViewportSize(DESK)
  await shoot(mia, "mia-waiting-1280-dark")
  await mia.emulateMedia({ colorScheme: "light" })
  await shoot(mia, "mia-waiting-1280-light")
  await press(mia, "Say yes")
  await paying
  assert.equal(hands.acts().length, 1)
  await sees(mia, "Nothing is waiting for you")

  await phone.goto(`${local.at}/limits`)
  await phone.getByLabel("New amount").fill("40")
  await press(phone, "Change")
  await sees(phone, /Over \$40(\.00)?, Mia says yes as well/) // from the phone as from the Mac
  await shoot(phone, "owner-limits-phone")
  await phone.getByLabel("New amount").fill("20")
  await press(phone, "Change")
  await sees(desk, /\$20\.00/)

  await press(desk, "Stop asking for a second yes")
  await sees(desk, "Mia then no longer says yes as well. Purchases over $20.00 ask only you.")
  await shoot(desk, "mac-remove")
  await press(desk, "Remove")
  await desk.getByLabel("Their name").waitFor()
  await sees(mia, "This Mac removed this browser")
  assert.deepEqual(troubles, [])
})

test("when Mia leaves, the owner is told on every page", async t => {
  const mac = await pact(t, { portal: local.at })
  await mac.window.ask("me", { setUp: "done" })
  const context = await chrome.newContext({ viewport: PHONE, locale: "en-US" })
  t.after(() => context.close())
  const mia = await context.newPage()
  mia.setDefaultTimeout(8000)
  const desk = await context.newPage()
  desk.setDefaultTimeout(8000)
  await desk.goto((await mac.window.ask("door", {})).address)
  await mia.goto((await mac.window.ask("code", { what: "second", cents: 3000, name: "Mia" })).code)
  const asks = (await mac.window.view("browsers", view => view?.asks?.length))!.asks!
  await mac.window.ask("pair", { id: asks[0]!.id, yes: true })
  await mia.getByRole("button", { name: "Stop answering for Ana" }).click()
  await mia.getByRole("button", { name: "Stop", exact: true }).click()
  await desk.getByText(/Mia no longer answers for you/).first().waitFor()
  await desk.getByRole("link", { name: "History" }).click()
  await desk.getByText(/Mia no longer answers for you/).first().waitFor()
  await desk.getByRole("link", { name: "Change it in Limits" }).click()
  await desk.getByText(/Purchases over \$30\.00 wait/).waitFor()
  await shoot(desk, "mac-left")
  await desk.getByRole("button", { name: "Stop asking for a second yes" }).click()
  await desk.getByText(/no longer answers/).first().waitFor({ state: "detached" })
})

test("with Ana's Mac off, Mia's page says so, and carries on when it is back", async t => {
  const mac = await pact(t, { portal: local.at })
  const context = await chrome.newContext({ viewport: PHONE, locale: "en-US" })
  t.after(() => context.close())
  const mia = await context.newPage()
  mia.setDefaultTimeout(15_000)
  await mia.goto((await mac.window.ask("code", { what: "second", cents: 3000, name: "Mia" })).code)
  const asks = (await mac.window.view("browsers", view => view?.asks?.length))!.asks!
  await mac.window.ask("pair", { id: asks[0]!.id, yes: true })
  await mia.getByRole("heading", { name: "Nothing is waiting for you" }).waitFor()
  await mac.close()
  await mia.reload()
  await mia.getByRole("heading", { name: "Ana’s Mac is away" }).waitFor()
  await shoot(mia, "mia-mac-away")
  const again = await pact(t, { home: mac.home, portal: local.at, name: false })
  await mia.getByRole("heading", { name: "Nothing is waiting for you" }).waitFor()
  await again.close()
})
