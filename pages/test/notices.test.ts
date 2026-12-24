// "Pact needs you" in the portal: offered, turned on by a press, and shown by the page's worker. No browser here may
// look up any name, and the subscribing is pretended, so nothing is said to any push service.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test, type TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { chromium, type Browser, type Page } from "playwright"
import { build } from "vite"
import { startLocal } from "../../relay/test/local.ts"
import { codeFor, changed, macAt } from "../../relay/test/visit.ts"
import { newPushKeys } from "../../service/src/push.ts"
import type { Question, Views } from "../../service/src/contract.ts"
import { standIn, type StandIn } from "./stand-in.ts"

const built = mkdtempSync(join(tmpdir(), "pact-notices-pages-"))
const home = mkdtempSync(join(tmpdir(), "pact-notices-home-"))
await build({ configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)), mode: "portal", logLevel: "silent", build: { outDir: built } })
const local = await startLocal({ main: fileURLToPath(new URL("../../relay/test/unlimited.ts", import.meta.url)), assets: built })
after(async () => {
  await local.stop()
  local.remove()
  for (const one of [built, home]) rmSync(one, { recursive: true, force: true })
})

// The full Chromium: the headless shell never allows notices.
const launch = () => chromium.launch({ channel: "chromium", args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"] })

async function paired() {
  const mac = macAt(local.at, { home })
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext()
    const page = await context.newPage()
    const { code } = await codeFor(mac.portal)
    await page.goto(`${local.at}/#pair=${code}`)
    await changed(mac.portal, () => mac.portal.asks().length)
    mac.portal.answer(mac.portal.asks()[0]!.id, true)
    await page.getByRole("heading", { name: "Looking for your Mac" }).or(page.locator(".rail")).first().waitFor()
    return await context.storageState({ indexedDB: true })
  } finally {
    await browser.close()
    mac.close()
  }
}
const storageState = await paired()
const KEY = newPushKeys().public
const ENDPOINT = "http://127.0.0.1:1/pretend"

/** The browser's own subscribing, pretended. The page keeps a note of what it asked for. */
function pretend(answer: NotificationPermission) {
  const w = window as any
  const read = () => JSON.parse(localStorage.getItem("test.subscription") ?? "null")
  const of = (kept: { endpoint: string; key: number[] } | null) => kept && {
    endpoint: kept.endpoint, options: { applicationServerKey: new Uint8Array(kept.key).buffer },
    unsubscribe: async () => (localStorage.removeItem("test.subscription"), true),
  }
  w.asked = 0
  let permission: NotificationPermission = (localStorage.getItem("test.permission") as NotificationPermission) ?? "default"
  Object.defineProperty(Notification, "permission", { get: () => permission })
  Notification.requestPermission = async () => {
    w.asked++
    w.pressed = navigator.userActivation.isActive
    localStorage.setItem("test.permission", (permission = answer))
    return permission
  }
  PushManager.prototype.getSubscription = async () => of(read()) as never
  PushManager.prototype.subscribe = async (o) => {
    localStorage.setItem("test.subscription", JSON.stringify({ endpoint: "http://127.0.0.1:1/pretend", key: [...new Uint8Array(o!.applicationServerKey as ArrayBuffer)] }))
    return of(read()) as never
  }
}

describe("notices", () => {
  let browser: Browser
  before(async () => { browser = await launch() })
  after(() => browser.close())

  async function open(t: TestContext, path = "/", o: { answer?: NotificationPermission; userAgent?: string; change?(stand: StandIn): void } = {}) {
    const stand = await standIn({ portal: { at: local.at, home } })
    t.after(() => stand.close())
    stand.change<NonNullable<Views["browsers"]>>("browsers", view => void (view.push = KEY))
    o.change?.(stand)
    const context = await browser.newContext({ storageState, locale: "en-US", ...(o.userAgent && { userAgent: o.userAgent }) })
    t.after(() => context.close())
    await context.addInitScript(pretend, o.answer ?? "granted")
    const page = await context.newPage()
    page.setDefaultTimeout(5000)
    const troubles: string[] = []
    page.on("pageerror", error => troubles.push(String(error)))
    page.on("console", message => { if (message.type() === "error" && !/WebSocket|ERR_CONNECTION/.test(message.text())) troubles.push(message.text()) })
    t.after(() => assert.deepEqual(troubles, [], "the page had script or security errors"))
    await page.goto(`${local.at}${path}`)
    await page.locator(".rail").waitFor()
    return { stand, context, page }
  }
  const told = (stand: StandIn) => stand.commands.filter(one => one.do === "notices").map(one => one.with)
  const until = async (what: () => unknown, why: string) => {
    for (const end = Date.now() + 5000; !(await what()); await new Promise(done => setTimeout(done, 20))) assert.ok(Date.now() < end, `never: ${why}`)
  }
  const asked = (page: Page) => page.evaluate(() => (window as any).asked as number)
  const scopes = (page: Page) => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map(one => [new URL(one.scope).pathname.slice(0, 3), new URL((one.active ?? one.installing ?? one.waiting)!.scriptURL).pathname]))
  const offer = (page: Page) => page.getByText("Pact can tell you when it needs you")

  test("asks for nothing as a page opens, and is turned on and off by a press in Settings", async t => {
    const { page, stand } = await open(t, "/settings")
    const toggle = page.getByRole("switch", { name: "Tell me when Pact needs me" })
    await toggle.waitFor()
    assert.deepEqual([await asked(page), await scopes(page)], [0, []])
    assert.equal(await toggle.getAttribute("aria-checked"), "false")
    await toggle.click()
    await until(() => told(stand).length, "the Mac is told")
    assert.deepEqual(told(stand), [{ endpoint: ENDPOINT }])
    assert.deepEqual([await asked(page), await page.evaluate(() => (window as any).pressed)], [1, true])
    assert.deepEqual(await scopes(page), [["/n/", "/notices.js"]])
    const key = await page.evaluate(() => JSON.parse(localStorage.getItem("test.subscription")!).key as number[])
    assert.equal(Buffer.from(key).toString("base64url"), KEY)
    await until(async () => (await toggle.getAttribute("aria-checked")) === "true", "on")
    // The next time, the Mac is told the address again, without anybody being asked.
    await page.reload()
    await until(() => told(stand).length === 2, "told again")
    assert.equal(await asked(page), 0)
    await until(async () => (await toggle.getAttribute("aria-checked")) === "true", "still on")
    await toggle.click()
    await until(() => told(stand).length === 3, "off")
    assert.deepEqual(told(stand)[2], { endpoint: null })
    await until(() => page.evaluate(() => localStorage.getItem("test.subscription") === null), "unsubscribed")
  })

  test("says where to allow them when the browser was told no", async t => {
    const { page, stand } = await open(t, "/settings", { answer: "denied" })
    await page.getByRole("switch", { name: "Tell me when Pact needs me" }).click()
    await page.getByText("Allow notices for Pact in this browser’s settings").waitFor()
    assert.deepEqual(told(stand), [])
  })

  test("is offered once, after a question that was missed", async t => {
    const { page, stand } = await open(t)
    await offer(page).waitFor() // the question was asked before this page was looked at
    assert.equal(await asked(page), 0)
    await page.locator(".notice").filter({ has: offer(page) }).getByRole("button", { name: "Not now" }).click()
    await offer(page).waitFor({ state: "detached" })
    await page.reload()
    await page.getByRole("heading", { name: /Needs you/ }).waitFor()
    assert.equal(await offer(page).count(), 0)
    assert.deepEqual(told(stand), [])
  })

  test("can be turned on from the offer, and isn't offered for a question that was seen as it came", async t => {
    const { page, stand } = await open(t, "/", { change: stand => stand.change<Views["now"]>("now", now => void (now.asks = [])) })
    await page.getByRole("heading", { name: "Working" }).waitFor()
    stand.change<Views["now"]>("now", now => void now.asks.push({ id: "q", job: "lamp", jobTitle: "Desk lamp", kind: "yes", title: "Buy it?", lines: [], yes: "Buy", no: "Don’t", at: Date.now() } satisfies Question))
    await page.getByText("Buy it?").waitFor()
    assert.equal(await offer(page).count(), 0)
    await page.reload() // now it was there before the page
    await offer(page).waitFor()
    await page.getByRole("button", { name: "Turn on notices" }).click()
    await until(() => told(stand).length, "told")
    await offer(page).waitFor({ state: "detached" })
  })

  test("on an iPhone that isn't on the Home Screen says how to add it, and asks for nothing", async t => {
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
    const { page } = await open(t, "/settings", { userAgent: iphone })
    await page.getByText("add Pact to your Home Screen").waitFor()
    await page.getByText("You pair it once more there.").waitFor()
    assert.equal(await page.getByRole("switch", { name: "Tell me when Pact needs me" }).count(), 0)
    assert.equal(await asked(page), 0)
  })

  test("a window of the Mac's own says when it can't be seen, so that a phone is told instead", async t => {
    const stand = await standIn()
    t.after(() => stand.close())
    const context = await browser.newContext()
    t.after(() => context.close())
    const page = await context.newPage()
    await page.goto(stand.url("/"))
    await page.locator(".rail").waitFor()
    await until(() => stand.watches.length, "watching")
    assert.equal(stand.hidden, false)
    const turn = (to: string) => page.evaluate(to => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => to })
      document.dispatchEvent(new Event("visibilitychange"))
    }, to)
    await turn("hidden")
    await until(() => stand.hidden, "hidden")
    assert.ok(Object.keys(stand.watches.at(-1)!).includes("now"), "a window on the Mac keeps watching")
    await turn("visible")
    await until(() => !stand.hidden, "shown again")
  })

  test("an empty push shows exactly “Pact needs you”, a second adds none, and opening the page takes it away", async t => {
    const stand = await standIn({ portal: { at: local.at, home } })
    t.after(() => stand.close())
    stand.change<NonNullable<Views["browsers"]>>("browsers", view => void (view.push = KEY))
    const context = await browser.newContext({ storageState })
    t.after(() => context.close())
    await context.grantPermissions(["notifications"], { origin: local.at })
    await context.addInitScript(() => {
      PushManager.prototype.getSubscription = async () => null
      PushManager.prototype.subscribe = async () => ({ endpoint: "http://127.0.0.1:1/pretend" }) as never
    })
    const page = await context.newPage()
    await page.goto(`${local.at}/settings`)
    const cdp = await context.newCDPSession(page)
    let registration = ""
    cdp.on("ServiceWorker.workerRegistrationUpdated", event => { registration = event.registrations.find(one => !one.isDeleted)?.registrationId ?? registration })
    await cdp.send("ServiceWorker.enable")
    await page.getByRole("switch", { name: "Tell me when Pact needs me" }).click()
    await until(() => told(stand).length && registration, "registered")
    const shown = () => page.evaluate(async () => {
      const all = await Promise.all((await navigator.serviceWorker.getRegistrations()).map(one => one.getNotifications()))
      return all.flat().map(one => [one.title, one.body])
    })
    const push = () => cdp.send("ServiceWorker.deliverPushMessage", { origin: local.at, registrationId: registration, data: "" })
    await push()
    await until(async () => (await shown()).length, "shown")
    await push()
    await new Promise(done => setTimeout(done, 500))
    assert.deepEqual(await shown(), [["Pact needs you", ""]])
    await page.reload()
    await until(async () => !(await shown()).length, "taken away")
  })
})
