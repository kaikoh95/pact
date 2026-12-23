// All of it together: the real service in a process of its own, the pretend shop, the stand-in hands, and a person
// who clicks and types in Pact's real page. The pages have to be built first: npx vite build pages
import assert from "node:assert/strict"
import { fork } from "node:child_process"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, type TestContext } from "node:test"
import { chromium, type Browser, type Page } from "playwright"
import { openShop } from "../../shop/serve.ts"
import type { Got } from "../src/brains/brain.ts"
import type { Job } from "../src/contract.ts"
import { openHands } from "./browser-hand.ts"
import { openWindow, scripted, type Script, type Scripted } from "./scripted.ts"
import type { Config, Down, Up } from "./together-service.ts"

const secret = "the-apps-own-secret-32-characters"
const built = new URL("../../pages/dist/index.html", import.meta.url)

let launched: Promise<Browser> | undefined
after(async () => { await (await launched)?.close() })

/** The service's process, with the test's AI on the other end of it. */
async function serve(config: Config, brain: Scripted | undefined) {
  const child = fork(new URL("./together-service.ts", import.meta.url), [JSON.stringify(config)])
  const gone = new Promise<void>(done => child.once("exit", () => done()))
  const down = (message: Down) => { if (child.connected) child.send(message) }
  const calls = new Map<number, (got: Got) => void>()
  const runs: ReturnType<Scripted["run"]>[] = []
  let ids = 0
  const ready = await new Promise<{ address: string; code: string }>((done, fail) => {
    child.once("exit", code => fail(new Error(`the service ended with ${code}`)))
    child.on("message", (message: Up) => {
      if ("ready" in message) done(message.ready)
      else if ("got" in message) { calls.get(message.got)!(message.value); calls.delete(message.got) }
      else if ("tell" in message) runs[message.tell]!.tell(message.words)
      else if ("stop" in message) void runs[message.stop]!.stop()
      else runs[message.run] = brain!.run({
        job: message.job, brief: message.brief, wish: message.wish, model: message.model,
        news: value => down({ news: message.run, value }),
        use: (tool, details) => new Promise<Got>(got => {
          const use = ++ids
          calls.set(use, got)
          down({ use, run: message.run, tool, details })
        }),
      })
    })
  })
  /** As a crash would: at once, with nothing tidied away. */
  async function kill() {
    child.kill("SIGKILL")
    for (const run of runs) void run.stop()
    await gone
  }
  return { ...ready, kill }
}

export type Question = {
  title: string
  lines: string[]
  yes(): Promise<void> // the button that goes on, whatever it says
  no(): Promise<void>
}

/** The next question a window shows, read from the page. */
export async function questionOn(page: Page): Promise<Question> {
  const next = page.locator("main .ask:not([data-seen])").first()
  await next.waitFor({ timeout: 30_000 }) // a whole recipe can run before it asks
  const card = (await next.elementHandle())!
  await card.evaluate(element => element.setAttribute("data-seen", ""))
  const buttons = await card.$$(".ask-buttons button")
  return {
    title: await card.$eval(".ask-title", element => element.textContent!),
    lines: await card.$$eval(".ask-line", all => all.map(element => element.textContent!)),
    yes: () => buttons.at(-1)!.click(),
    no: () => buttons[0]!.click(),
  }
}

/** o.fresh: nothing is set up yet, so the page opens on the first step of set-up.
 *  o.unseen: no window of the person's is open, where the page is not what is being tried. */
export async function together(t: TestContext, o: { ai?: Script | Scripted; without?: "ai"; home?: string; fresh?: boolean; unseen?: boolean } = {}) {
  assert.ok(existsSync(built), "build the pages first: npx vite build pages")
  const browser = await (launched ??= chromium.launch({ headless: true }))
  const home = o.home ?? mkdtempSync(join(tmpdir(), "pact-together-"))
  const brain = o.without === "ai" ? undefined : typeof o.ai === "function" ? scripted(o.ai) : o.ai ?? scripted(async () => {})
  const shop = await openShop(0)
  const config = (port: number): Config => ({ home, port, secret, ai: brain && { id: brain.id, name: brain.name, local: brain.local } })

  let service = await serve(config(0), brain)
  const used = service.code // the code the first window came in with: it works no more
  let side = await openWindow(service.address, service.code) // for setting up and for reading; the person uses the page
  let hands = await openHands({ line: service.address, secret, browser })
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" })
  const page = await context.newPage()
  page.setDefaultTimeout(30_000) // a busy Mac is slow, and nothing here tries how slow
  const troubles: string[] = []
  page.on("pageerror", error => troubles.push(String(error)))
  page.on("console", message => { if (message.type() === "error" && !/WebSocket|ERR_CONNECTION/.test(message.text())) troubles.push(`${message.text()} at ${message.location().url}`) })

  t.after(async () => {
    side.close()
    await context.close()
    await service.kill()
    await hands.close()
    await shop.close()
    if (!o.home) rmSync(home, { recursive: true, force: true })
    assert.deepEqual(troubles, [], "the page had script or security errors")
  })

  /** A way in, with a code that works once, as the Mac app hands one out. */
  const door = async () => (await side.ask("door", {})).address
  /** Set-up's parts that are not the page's: the Mac has connected and the person has a name. */
  await side.view("me", me => me.mac.hands)
  await side.ask("me", { name: "Ana" })
  if (!o.fresh) {
    if (brain) await side.ask("ai", { id: brain.id, use: true })
    await side.ask("limits", { currency: "USD", oneCents: 10_000, monthCents: 50_000 })
    await side.ask("me", { setUp: "done" })
  }
  /** The code in the address works once, so the page is waited for until it has been let in. */
  const enter = async () => {
    if (o.unseen) return
    await page.goto(await door())
    await page.locator("main h1").first().waitFor()
  }
  await enter()

  const view = (job: string, ready?: (job: Job) => unknown) => side.view(`job/${job}`, ready)

  return {
    shop, page, home, view, door, brain, used, secret,
    get hands() { return hands },
    get window() { return side },
    get address() { return service.address },

    /** Typed into the page's own box. */
    async ask(words: string, more: { most?: string } = {}): Promise<Job> {
      if (new URL(page.url()).pathname !== "/") await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Now" }).click()
      if (more.most !== undefined) {
        await page.getByRole("button", { name: "Options" }).click()
        await page.getByRole("textbox", { name: "Spend at most" }).fill(more.most)
      }
      const box = page.getByRole("textbox", { name: "What would you like done?" })
      await box.fill(words)
      await box.press("Enter")
      await page.waitForURL(/\/job\//)
      return view(new URL(page.url()).pathname.split("/")[2]!)
    },
    /** The next question the page shows that hasn't been taken from it yet. */
    question: () => questionOn(page),
    ended: (job: string) => view(job, j => j.state === "done" || j.state === "stopped" || j.state === "failed"),
    kill: () => service.kill(),
    /** Started again over the same folder and port, as the app would. The Mac's windows went with the old hands. */
    async again(more: { without?: "ai" } = {}) {
      const port = Number(new URL(service.address).port)
      await service.kill()
      side.close()
      await hands.close()
      service = await serve(more.without === "ai" ? { ...config(port), ai: undefined } : config(port), brain)
      side = await openWindow(service.address, service.code)
      hands = await openHands({ line: service.address, secret, browser })
      await side.view("me", me => me.mac.hands)
      await enter()
    },
  }
}
export type Together = Awaited<ReturnType<typeof together>>
