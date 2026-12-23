import { after, before } from "node:test"
import { chromium } from "playwright"
import { serve } from "../serve.mjs"

const WAIT = 5000
let browser, server

export let origin

// The real drawing needs the graphics chip. Without these, a Mac draws every pixel on the processor.
const GRAPHICS = process.platform === "darwin" ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] : []

export function site({ standIn = true } = {}) {
  before(async () => {
    server = await serve({ port: 0, standIn })
    origin = `http://127.0.0.1:${server.address().port}`
    browser = await chromium.launch({ timeout: 20000, args: standIn ? [] : GRAPHICS })
  })
  after(async () => {
    await browser?.close()
    server?.closeAllConnections()
    server?.close()
  })
}

// A fresh page that records everything that would count against the site.
export async function open(t, { width = 1440, height = 900, standIn, ready = true, path = "/", clock, without, before, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...options })
  t.after(() => context.close())
  context.setDefaultTimeout(WAIT)
  const page = await context.newPage()
  page.problems = []
  page.requests = []
  page.on("console", message => ["error", "warning"].includes(message.type()) && page.problems.push(message.text()))
  page.on("pageerror", error => page.problems.push(error.message))
  page.on("request", request => page.requests.push(request.url()))
  await page.addInitScript(mode => {
    window.standIn = mode
    window.violations = []
    document.addEventListener("securitypolicyviolation", event => window.violations.push(event.violatedDirective))
  }, standIn)
  for (const script of [before].flat()) if (script) await page.addInitScript(script)
  if (clock) await page.clock.install()
  if (without) await page.route(without, route => route.abort())
  await page.goto(origin + path)
  if (ready && options.javaScriptEnabled !== false) await state(page, "intro", { ready: true })
  return page
}

export async function state(page, name, { ready = false } = {}) {
  const loaded = ready ? ":root:not(.loading) " : ""
  await page.locator(`${loaded}#stage[data-state="${name}"]`).waitFor({ state: "attached" })
}

export const pick = (page, name = "Ember") => page.getByRole("button", { name, exact: true }).click()
export const button = (page, name) => page.getByRole("button", { name, exact: true })
export const calls = (page, name) => page.evaluate(wanted => window.calls.filter(call => call[0] === wanted).map(call => call[1]), name)
// The page hears of a change to the system's settings a frame later.
export const told = (page, name, value) => page.waitForFunction(([name, value]) => window.calls.filter(call => call[0] === name).at(-1)?.[1] === value, [name, value])
