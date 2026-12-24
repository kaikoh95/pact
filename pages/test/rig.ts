// One browser and one stand-in service for each test, for the tests of circles and rooms.
import assert from "node:assert/strict"
import { after, afterEach, before } from "node:test"
import { chromium, type Browser, type BrowserContext, type Page } from "playwright"
import { standIn, type Scene, type StandIn } from "./stand-in.ts"

export let browser: Browser
export let stand: StandIn
export let page: Page
let context: BrowserContext
const troubles: string[] = []

export function rig() {
  before(async () => { browser = await chromium.launch() })
  after(() => browser.close())
  afterEach(async () => {
    await context?.close()
    await stand?.close()
    assert.deepEqual(troubles.splice(0), [], "the page had script or security errors")
  })
}

export async function open(options: { scene?: Scene; path?: string; width?: number; height?: number; scheme?: "light" | "dark"; motion?: "reduce"; before?: (stand: StandIn) => unknown } = {}) {
  stand = await standIn({ scene: options.scene ?? "full" })
  context = await browser.newContext({ viewport: { width: options.width ?? 1280, height: options.height ?? 800 }, colorScheme: options.scheme ?? "light", reducedMotion: options.motion ?? "no-preference", locale: "en-US" })
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  page = await context.newPage()
  page.setDefaultTimeout(4000)
  page.on("pageerror", (error) => troubles.push(String(error)))
  page.on("console", (message) => {
    if (message.type() === "error" && !/WebSocket|ERR_CONNECTION|ERR_EMPTY_RESPONSE/.test(message.text())) troubles.push(message.text())
  })
  await options.before?.(stand)
  await page.goto(stand.url(options.path ?? "/"))
  return page
}

export const sees = (text: string | RegExp) => page.getByText(text).first().waitFor()
export const heading = (name: string | RegExp, level = 1) => page.getByRole("heading", { name, level }).waitFor()
export const button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" })
export const dialog = () => page.getByRole("dialog")
export const until = async (is: () => unknown, what: string) => {
  for (let i = 0; i < 200; i++) {
    if (await is()) return
    await new Promise((done) => setTimeout(done, 20))
  }
  assert.fail(`never: ${what}`)
}
export const sent = (command: string) => stand.commands.filter((c) => c.do === command).map((c) => c.with)
