// The same pages from a browser that isn't on the Mac: through a meeting point on this Mac and the seal. First what only
// the portal does, then every test of app.test.ts again, at the size of a large phone.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test, type TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { chromium, type Browser } from "playwright"
import { build } from "vite"
import { reachOf } from "../../service/src/reach.ts"
import { startLocal } from "../../relay/test/local.ts"
import { codeFor, changed, macAt } from "../../relay/test/visit.ts"
import { standIn } from "./stand-in.ts"
import type { Via } from "./app.test.ts"

const built = mkdtempSync(join(tmpdir(), "pact-portal-pages-"))
const home = mkdtempSync(join(tmpdir(), "pact-portal-home-"))
await build({ configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)), mode: "portal", logLevel: "silent", build: { outDir: built } })
const local = await startLocal({ main: fileURLToPath(new URL("../../relay/test/unlimited.ts", import.meta.url)), assets: built })
after(async () => {
  await local.stop()
  local.remove()
  for (const one of [built, home]) rmSync(one, { recursive: true, force: true })
})

export const SIZE = { width: 440, height: 956 }

/** One browser is paired, once, the way a person does it. Every test starts from what it then had stored. */
async function paired() {
  const mac = macAt(local.at, { home })
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ viewport: SIZE })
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

// ---------- What only the portal does ----------

describe("the portal", () => {
  let browser: Browser
  before(async () => { browser = await chromium.launch() })
  after(() => browser.close())

  /** A browser of a test's own: paired already, or with nothing stored. */
  async function open(t: TestContext, path = "/", o: { paired?: boolean; size?: { width: number; height: number } } = {}) {
    const context = await browser.newContext({ viewport: o.size ?? SIZE, locale: "en-US", ...(o.paired !== false && { storageState }) })
    t.after(() => context.close())
    const page = await context.newPage()
    page.setDefaultTimeout(5000)
    const asked: string[] = [], troubles: string[] = []
    page.on("request", (request) => asked.push(request.url()))
    page.on("websocket", (socket) => asked.push(socket.url()))
    page.on("pageerror", (error) => troubles.push(String(error)))
    page.on("console", (message) => { if (message.type() === "error" && !/WebSocket|ERR_CONNECTION/.test(message.text())) troubles.push(message.text()) })
    t.after(() => assert.deepEqual(troubles, [], "the page had script or security errors"))
    await page.goto(`${local.at}${path}`)
    const sees = (words: string | RegExp) => page.getByText(words).first().waitFor()
    const heading = (name: string | RegExp) => page.getByRole("heading", { level: 1, name }).waitFor()
    return { context, page, asked, sees, heading }
  }
  async function standing(t: TestContext) {
    const stand = await standIn({ portal: { at: local.at, home } })
    t.after(() => stand.close())
    return stand
  }

  test("is paired by opening the code's address: the code leaves it at once, both sides show the same words, and it is kept", async t => {
    const mine = mkdtempSync(join(tmpdir(), "pact-portal-new-"))
    const mac = macAt(local.at, { home: mine })
    t.after(() => { mac.close(); rmSync(mine, { recursive: true, force: true }) })
    const { code } = await codeFor(mac.portal)
    const { page, asked, heading } = await open(t, `/#pair=${code}`, { paired: false })
    await heading("Check the three words")
    assert.equal(new URL(page.url()).hash, "", "gone from the address")
    await changed(mac.portal, () => mac.portal.asks().length)
    const theirs = mac.portal.asks()[0]!
    assert.deepEqual(await page.locator(".words span").allInnerTexts(), theirs.words)
    assert.match(theirs.name, /^Chrome on /)
    mac.portal.answer(theirs.id, true)
    await page.locator(".rail").waitFor() // paired, and on the line to this Mac
    await page.reload()
    await page.locator(".rail").waitFor()
    assert.ok(asked.every((url) => !url.includes(code) || url === `${local.at}/#pair=${code}`), "the code goes to no server")
  })

  test("says plainly that a code is no good, or that no Mac is paired, with a way to find out more", async t => {
    const none = await open(t, "/", { paired: false })
    await none.heading("No Mac is paired with this browser")
    assert.equal(await none.page.getByRole("link", { name: "What Pact is" }).getAttribute("href"), "https://pact-landing.kaikoh.io/")
    const junk = await open(t, "/#pair=nonsense", { paired: false })
    await junk.sees("That isn’t a code from Pact.")
    const mine = mkdtempSync(join(tmpdir(), "pact-portal-old-"))
    const mac = macAt(local.at, { home: mine })
    t.after(() => { mac.close(); rmSync(mine, { recursive: true, force: true }) })
    const { code } = await codeFor(mac.portal)
    const first = await open(t, `/#pair=${code}`, { paired: false })
    await first.heading("Check the three words")
    const second = await open(t, `/#pair=${code}`, { paired: false })
    await second.sees(/used or too old/)
  })

  test("tells somebody who was invited what it is and where to open it, and sends the code nowhere", async t => {
    const code = "A".repeat(86)
    const { context, page, asked, sees, heading } = await open(t, `/#join=${code}`, { paired: false })
    await context.grantPermissions(["clipboard-read", "clipboard-write"])
    await heading("You’re invited to a circle")
    assert.equal(new URL(page.url()).hash, "", "gone from the address")
    for (const words of [/does things on your Mac/, /Open it in Pact on a Mac: Circles, then “I have an invitation”/, "It works once.", "Get Pact"]) await sees(words)
    assert.equal(await page.getByRole("link").count(), 0)
    await page.getByRole("button", { name: "Copy link" }).click()
    await sees("Copied")
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `${local.at}/#join=${code}`)
    await page.waitForTimeout(500)
    assert.deepEqual(asked.filter((url) => url.startsWith("ws")), [], "no line to anything")
    assert.ok(asked.every((url) => !url.includes(code) || url === `${local.at}/#join=${code}`), "the code goes to no server")
    assert.equal(await page.evaluate((code) => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state]).includes(code), code), false)
    await page.reload()
    await heading("No Mac is paired with this browser")
  })

  test("says when an invitation's link is not one", async t => {
    const { page, heading } = await open(t, "/#join=nonsense", { paired: false })
    await heading("That isn’t an invitation from Pact")
    assert.equal(await page.getByRole("button", { name: "Copy link" }).count(), 0)
  })

  test("says the Mac is away, keeps the last page marked as old, and comes back by itself", async t => {
    const away = await open(t)
    await away.heading("Your Mac is away")
    const stand = await standing(t)
    await away.sees("Flights to Tokyo")
    await stand.down()
    await away.sees("Your Mac can’t be reached. What you see is old. Trying again.")
    await away.sees("Flights to Tokyo")
    await stand.up()
    await away.page.getByText(/can’t be reached/).waitFor({ state: "hidden" })
  })

  test("offers nothing that can only be done at the Mac, on any page", async t => {
    const refused: string[] = []
    const reach = reachOf("mine")
    for (const scene of ["full", "setup"] as const) {
      const mine = mkdtempSync(join(tmpdir(), "pact-portal-offers-"))
      t.after(() => rmSync(mine, { recursive: true, force: true }))
      const mac = macAt(local.at, { home: mine })
      const { code } = await codeFor(mac.portal)
      const { page } = await open(t, `/#pair=${code}`, { paired: false, size: { width: 1280, height: 900 } })
      await changed(mac.portal, () => mac.portal.asks().length)
      mac.portal.answer(mac.portal.asks()[0]!.id, true)
      await changed(mac.portal, () => mac.portal.list().length)
      mac.close()
      const stand = await standIn({ scene, portal: { at: local.at, home: mine } })
      t.after(() => stand.close())
      // Every place that would turn a switch on is there to be seen.
      stand.change("me", (me: any) => (me.switches = { see: false, click: false }))
      const paths = scene === "setup" ? ["/"] : ["/", "/job/flights", "/job/bought", "/history", "/settings", "/mac", "/passport", "/recipes"]
      const controls = () => page.locator("button:visible, [role=switch]:visible, .seen:visible")
      const load = async (path: string) => {
        await page.goto(`${local.at}${path}`)
        await page.getByRole("heading").first().waitFor()
        await page.waitForFunction(() => !document.querySelector("[aria-busy=true]"))
      }
      for (const path of paths) {
        await load(path)
        const count = await controls().count()
        for (let i = 0; i < count; i++) {
          const before = stand.commands.length
          await controls().nth(i).dispatchEvent("click", undefined, { timeout: 500 }).catch(() => {}) // pressed even if something lies over it
          await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
          // Loading again costs a new line, so only after a press that changed what is there.
          const changedIt = stand.commands.length > before || new URL(page.url()).pathname !== path || (await page.locator("dialog[open], [role=menu]:visible").count()) > 0 || (await controls().count()) !== count
          if (changedIt) await load(path)
        }
      }
      await load("/")
      refused.push(...stand.commands.filter((command) => !reach.may(command.do as never, command.with)).map((command) => command.do))
      await stand.close()
    }
    assert.deepEqual([...new Set(refused)], [])
  })

  test("shows how the Mac's switches stand, and says where to change them", async t => {
    const stand = await standing(t)
    stand.change("me", (me: any) => (me.switches = { see: true, click: false }))
    const { page, sees } = await open(t, "/settings")
    await sees("Change this on your Mac.")
    const screen = page.getByRole("region", { name: "Screen" })
    await screen.getByRole("listitem").filter({ hasText: "See the screen" }).getByText("On", { exact: true }).waitFor()
    await screen.getByRole("listitem").filter({ hasText: "Click and type" }).getByText("Off", { exact: true }).waitFor()
    assert.equal(await screen.getByRole("switch").count(), 0)
    assert.equal(await page.getByRole("button", { name: "Open in a browser" }).count(), 0)
    await page.goto(`${local.at}/`)
    await sees("Click and type is off, so Pact can’t do things for you. Change this on your Mac.")
  })

  test("asks for a file that isn't there once, and shows it if it is there on a new line", async t => {
    const stand = await standing(t)
    stand.lost.add("sky")
    const { page, sees } = await open(t, "/job/flights")
    await sees("Flights to Tokyo")
    while (!stand.fetched.includes("sky")) await new Promise((done) => setImmediate(done))
    await new Promise((done) => setTimeout(done, 500)) // silence is what is measured
    assert.equal(stand.fetched.filter((name) => name === "sky").length, 1)
    stand.lost.clear()
    await stand.down()
    await stand.up()
    await page.locator(".seen img").waitFor({ timeout: 8000 })
    assert.equal(stand.fetched.filter((name) => name === "sky").length, 2)
  })

  test("says when the Mac is locked", async t => {
    const stand = await standing(t)
    stand.change("me", (me: any) => (me.mac.awake = false))
    const { sees } = await open(t)
    await sees("Ana’s Mac is asleep or locked. Jobs wait until it wakes.")
  })

  test("says when the Mac has removed it, and keeps none of its keys", async t => {
    const mine = mkdtempSync(join(tmpdir(), "pact-portal-removed-"))
    const mac = macAt(local.at, { home: mine })
    t.after(() => { mac.close(); rmSync(mine, { recursive: true, force: true }) })
    const { code } = await codeFor(mac.portal)
    const { page, heading } = await open(t, `/#pair=${code}`, { paired: false })
    await changed(mac.portal, () => mac.portal.asks().length)
    mac.portal.answer(mac.portal.asks()[0]!.id, true)
    await changed(mac.portal, () => mac.portal.list()[0]?.here)
    mac.portal.end(mac.portal.list()[0]!.id)
    await heading("This Mac removed this browser")
    await page.reload()
    await heading("No Mac is paired with this browser")
  })

  test("watches nothing while the page is hidden, and keeps its line", async t => {
    const stand = await standing(t)
    const { page, sees } = await open(t, "/mac")
    await sees("What Pact keeps here")
    assert.ok("machine" in stand.watches.at(-1)!)
    const hellos = stand.hellos.length
    const see = (state: string) => page.evaluate((state) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })
      document.dispatchEvent(new Event("visibilitychange"))
    }, state)
    await see("hidden")
    while (Object.keys(stand.watches.at(-1)!).length) await new Promise((done) => setImmediate(done))
    await see("visible")
    while (!("machine" in stand.watches.at(-1)!)) await new Promise((done) => setImmediate(done))
    assert.equal(stand.hellos.length, hellos, "it is the same line")
  })

  test("says so when a command isn't answered in 5 seconds", async t => {
    const stand = await standing(t)
    stand.hold("answer")
    const { page, sees } = await open(t)
    await sees("Flights to Tokyo")
    const before = Date.now() // on a busy Mac the click is told of late
    await page.getByRole("group", { name: "Pay $24.00?" }).getByRole("button", { name: "Pay" }).click()
    await page.getByText("Your Mac hasn’t answered yet.").waitFor({ timeout: 8000 })
    assert.ok(Date.now() - before > 4000, "not before it has been a while")
  })

  test("chooses among several Macs at the top, by their names", async t => {
    const stand = await standing(t)
    const mine = mkdtempSync(join(tmpdir(), "pact-portal-two-"))
    t.after(() => rmSync(mine, { recursive: true, force: true }))
    const { page, sees } = await open(t)
    await sees("Flights to Tokyo")
    assert.equal(await page.getByRole("button", { name: /Which Mac/ }).count(), 0, "one Mac needs no choice")
    const mac = macAt(local.at, { home: mine })
    const { code } = await codeFor(mac.portal)
    await page.goto(`${local.at}/#pair=${code}`)
    await changed(mac.portal, () => mac.portal.asks().length)
    mac.portal.answer(mac.portal.asks()[0]!.id, true)
    await changed(mac.portal, () => mac.portal.list().length)
    mac.close()
    const second = await standIn({ portal: { at: local.at, home: mine } }) // the second Mac, with the keys it just paired with
    t.after(() => second.close())
    second.change("me", (me: any) => (me.mac.name = "Studio Mac"))
    await page.getByRole("button", { name: "Which Mac: Studio Mac" }).click()
    await page.getByRole("menuitemradio", { name: "Ana’s Mac" }).click()
    await page.getByRole("button", { name: "Which Mac: Ana’s Mac" }).waitFor()
    while (stand.hellos.length < 2) await new Promise((done) => setImmediate(done)) // back on the first Mac's line
  })

  test("answers with the strict headers, loads nothing from anywhere else, and has no inline script", async t => {
    await standing(t)
    for (const path of ["/", "/job/lamp", "/anything"]) {
      const response = await fetch(`${local.at}${path}`)
      const policy = response.headers.get("content-security-policy")!
      for (const part of ["default-src 'none'", "script-src 'self'", "connect-src 'self'", "img-src 'self' blob:", "media-src blob:", "frame-ancestors 'none'"]) assert.ok(policy.split("; ").includes(part), `${path}: ${part}`)
      assert.deepEqual([response.headers.get("x-content-type-options"), response.headers.get("referrer-policy")], ["nosniff", "no-referrer"])
      // The page itself may use the microphone, for voice. Nothing it might frame may.
      assert.equal(response.headers.get("permissions-policy"), "camera=(), microphone=(self), geolocation=()")
      assert.doesNotMatch(await response.text(), /<script(?![^>]*src=)/)
    }
    const { asked, sees } = await open(t)
    await sees("Flights to Tokyo")
    const here = new URL(local.at).host
    assert.deepEqual(asked.filter((url) => !url.startsWith("blob:") && new URL(url).host !== here), [])
  })

  test("is not loaded on the Mac", async t => {
    const stand = await standIn({})
    t.after(() => stand.close())
    const context = await browser.newContext()
    t.after(() => context.close())
    const page = await context.newPage()
    const files: string[] = []
    page.on("request", (request) => files.push(new URL(request.url()).pathname))
    await page.goto(stand.url("/"))
    await page.getByText("Flights to Tokyo").first().waitFor()
    const code = files.filter((file) => file.endsWith(".js"))
    assert.ok(code.length)
    for (const file of code) {
      const words = await (await fetch(`${stand.address}${file}`)).text()
      // What only the portal's way in holds: the seal's labels, the store of keys and its own screens.
      for (const sign of ["pact/1 pass", "indexedDB", "Check the three words", "salty"]) assert.ok(!words.includes(sign), `${file} holds ${sign}`)
    }
    assert.ok(files.every((file) => !/portal/.test(file)), files.join())
  })
})
;(globalThis as { pactVia?: Via }).pactVia = {
  size: SIZE,
  stand: (scene) => standIn({ ...scene && { scene }, portal: { at: local.at, home } }),
  context: { storageState },
}
assert.ok(storageState.origins[0]?.origin === local.at)
await import("./app.test.ts")
