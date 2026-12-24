// Someone else, in two real browsers without a screen: the Mac's window and a friend's, over the local meeting point.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { chromium, type Browser, type Page } from "playwright"
import { build } from "vite"
import { startLocal } from "../../relay/test/local.ts"
import { control, pact, pretendHands, puppet } from "../../service/test/scripted.ts"

const built = mkdtempSync(join(tmpdir(), "pact-friend-pages-"))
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

test("the owner lets Ben watch, both see who is there, and End shows him out", async t => {
  const ai = puppet()
  const hands = pretendHands({ [SHOP]: () => ({ title: "Desk lamp C", controls: [control("button", "Pay now", { at: [200, 300, 120, 40] })], words: ["Lamp C", "Order total", "$31.00"] }) })
  const mac = await pact(t, { brains: [ai.brain], hands, portal: local.at })
  await mac.window.ask("me", { setUp: "done" })
  const troubles: string[] = []
  async function open(address: string, viewport: { width: number; height: number }) {
    const context = await chrome.newContext({ viewport, locale: "en-US", permissions: ["clipboard-read", "clipboard-write"] })
    t.after(() => context.close())
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on("pageerror", error => troubles.push(String(error)))
    await page.goto(address)
    return page
  }
  const sees = (page: Page, words: string | RegExp) => page.getByText(words).first().waitFor()
  const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click()

  const { job } = await mac.window.ask("ask", { words: "Buy me a desk lamp" })
  await ai.call("open", { address: SHOP, say: "Opening the shop" })
  const desk = await open((await mac.window.ask("door", {})).address, { width: 1280, height: 860 })
  await desk.getByRole("link", { name: "Limits" }).waitFor() // it is let in, and keeps its key
  await desk.goto(new URL(`/job/${job}`, desk.url()).href)
  await sees(desk, "You asked")
  await press(desk, "Let someone in")
  await desk.getByLabel("Their name").fill("Ben")
  // both are off until the owner sets them, and without either there is no code
  assert.deepEqual([await desk.getByLabel("They may watch").isChecked(), await desk.getByLabel("They may take control").isChecked()], [false, false])
  assert.equal(await desk.getByRole("button", { name: "Show a code" }).getAttribute("aria-disabled"), "true")
  await desk.getByLabel("They may watch").check()
  await press(desk, "Show a code")
  await press(desk, "Copy link")
  await sees(desk, "Copied")

  const ben = await open(await desk.evaluate(() => navigator.clipboard.readText()), { width: 375, height: 812 })
  await press(desk, "They match")
  await sees(ben, "Ana’s Pact")
  await sees(ben, /Ana let you watch until/)
  assert.equal(await ben.getByRole("button", { name: "Take control" }).count(), 0, "watching is not control")
  assert.ok(!(await ben.locator("body").innerText()).includes("lamp"), "nothing of the wish")
  assert.equal(await ben.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "his page is no wider than his phone")
  await press(desk, "Done")
  await sees(desk, "Ben is watching")

  await press(desk, "End")
  await sees(ben, "Your visit is over")
  await desk.getByText("Ben is watching").waitFor({ state: "detached" })
  assert.deepEqual(troubles, [])
})
