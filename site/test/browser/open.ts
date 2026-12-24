// One build, one server and one browser for the run, and ways of driving a page that don't depend on time or load.
// The page's clock stands still: its timers and frames move only by clock.runFor. Nothing here waits on real time.
import assert from "node:assert/strict"
import { build as bundle } from "esbuild"
import { mkdtemp, rm } from "node:fs/promises"
import type { Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { chromium, type Browser, type Page } from "playwright"
import { build } from "../../build.ts"
import { serve, STAND_IN } from "../../serve.ts"

const DRAWING = "**/journey-*.js"
const NOON = Date.UTC(2026, 0, 1, 12)

let folder: string, server: Server, browser: Browser, standIn: string, origin: string

export async function start(): Promise<void> {
  folder = await mkdtemp(join(tmpdir(), "pact-browser-"))
  await build(folder, undefined, STAND_IN)
  server = await serve({ port: 0, root: folder })
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const made = await bundle({
    entryPoints: [fileURLToPath(new URL("stand-in.ts", import.meta.url))],
    bundle: true,
    format: "esm",
    target: "es2022",
    write: false,
  })
  standIn = made.outputFiles[0]!.text
  browser = await chromium.launch({
    args:
      process.platform === "darwin"
        ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
        : ["--enable-unsafe-swiftshader"],
  })
}

export async function stop(): Promise<void> {
  await browser?.close()
  server?.closeAllConnections()
  server?.close()
  if (folder) await rm(folder, { recursive: true, force: true })
}

export interface Opening {
  viewport?: { width: number; height: number }
  reducedMotion?: boolean
  scripts?: boolean
  /** The stand-in, the real drawing, or one whose request is never answered. */
  drawing?: "stand-in" | "real" | "never"
  /** What Math.random gives, every time. */
  random?: number
  init?: () => void
}

// What went wrong on each page, as it happened.
const problems = new WeakMap<Page, string[]>()

/** A new page in a context of its own, loaded and at rest. Without scripts there is no clock to hold. */
export async function open(t: TestContext, opening: Opening = {}): Promise<Page> {
  const { scripts = true, drawing = "stand-in", random, init } = opening
  const context = await browser.newContext({
    viewport: opening.viewport ?? { width: 390, height: 844 },
    reducedMotion: opening.reducedMotion ? "reduce" : "no-preference",
    javaScriptEnabled: scripts,
  })
  // Closing it also ends a wait that the test's time limit has given up on.
  t.after(() => context.close())
  const page = await context.newPage()
  const seen: string[] = []
  problems.set(page, seen)
  page.on("pageerror", error => seen.push(`page: ${error.message}`))
  page.on("console", message => {
    if (message.type() === "error" || message.type() === "warning")
      seen.push(`${message.type()}: ${message.text()}`)
  })
  page.on("request", request => {
    const url = request.url()
    if (!url.startsWith(`${origin}/`) && !url.startsWith("data:") && !url.startsWith("blob:"))
      seen.push(`request: ${url}`)
  })

  let routed = false
  if (drawing !== "real")
    await page.route(DRAWING, async route => {
      routed = true
      if (drawing === "stand-in")
        await route.fulfill({ contentType: "text/javascript", body: standIn })
    })

  if (scripts) {
    await page.addInitScript(() =>
      addEventListener("securitypolicyviolation", event =>
        console.error(`refused by the rules: ${event.violatedDirective} ${event.blockedURI}`),
      ),
    )
    if (random !== undefined)
      await page.addInitScript(value => {
        Math.random = () => value
      }, random)
    if (init) await page.addInitScript(init)
    await page.clock.install({ time: NOON })
    await page.clock.pauseAt(NOON + 1000)
  }

  await page.goto(`${origin}/`, { waitUntil: drawing === "never" ? "commit" : "load" })
  if (scripts) {
    if (drawing === "never") await page.locator(":root[data-started]").waitFor()
    else await page.locator(':root:not(.loading) #stage[data-state="intro"]').waitFor()
  }
  await page.evaluate(() => document.fonts.ready.then(() => {}))
  if (scripts && drawing !== "real")
    assert.ok(routed, "the request for the drawing was answered by the test")
  return page
}

/** Nothing went wrong on the page but what was expected: each complaint the browser or the page is meant to make has to come, once. */
export function clean(page: Page, ...expected: RegExp[]): void {
  const left = [...problems.get(page)!]
  for (const complaint of expected) {
    const i = left.findIndex(problem => complaint.test(problem))
    assert.ok(i >= 0, `the complaint ${complaint} never came`)
    left.splice(i, 1)
  }
  assert.deepEqual(left, [])
}

/** Lets the page's time go by until something is true. How much went by isn't known afterwards. The test's time limit ends it. */
export async function until<A>(page: Page, test: (arg: A) => boolean, arg?: A): Promise<void> {
  while (!(await page.evaluate(test as (arg: unknown) => boolean, arg))) await page.clock.runFor(20)
}

// Moves the page at once, and comes back when the page has been told of it.
const scroll = (page: Page, move: { by: number } | { top: number } | { past: string }) =>
  page.evaluate(
    move =>
      new Promise<void>(done => {
        const from = scrollY
        const heard = () => done()
        addEventListener("scroll", heard, { once: true })
        if ("by" in move) scrollBy({ top: move.by, behavior: "instant" })
        else if ("top" in move) scrollTo({ top: move.top, behavior: "instant" })
        else
          scrollTo({
            top: document.querySelector(move.past)!.getBoundingClientRect().top + scrollY + 2,
            behavior: "instant",
          })
        if (scrollY !== from) return
        removeEventListener("scroll", heard)
        done()
      }),
    move,
  )

export const by = (page: Page, px: number) => scroll(page, { by: px })
export const jump = (page: Page, top: number) => scroll(page, { top })
/** A leap to just past the first screen. */
export const jumpPast = (page: Page) => scroll(page, { past: "#after" })

export const state = (page: Page) => page.locator("#stage").getAttribute("data-state")
export const calls = (page: Page) => page.evaluate(() => window.calls)
