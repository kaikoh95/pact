// Fingers, the keyboard and the private field, from a paired browser that is a phone: real touches in Chromium on the
// live picture, over a real local meeting point, and what reaches the service. Build the pages first.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { after, before, describe, type TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { chromium, type Browser, type BrowserContext, type CDPSession, type Page } from "playwright"
import { build } from "vite"
import { cleanup } from "../../service/src/direct.ts"
import { buildCamera, camera } from "../../relay/test/camera.ts"
import { startLocal, type Local } from "../../relay/test/local.ts"
import { changed, codeFor, macAt } from "../../relay/test/visit.ts"
import { standIn } from "./stand-in.ts"

const folder = mkdtempSync(join(tmpdir(), "pact-fingers-"))
const home = join(folder, "home")
mkdirSync(home)
let program: string, browser: Browser, local: Local, paired: Awaited<ReturnType<BrowserContext["storageState"]>>
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 }

before(async () => {
  program = buildCamera(folder)
  await build({ configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)), mode: "portal", logLevel: "silent", build: { outDir: join(folder, "portal") } })
  local = await startLocal({ assets: join(folder, "portal") })
  browser = await chromium.launch()
  const mac = macAt(local.at, { home })
  const { code } = await codeFor(mac.portal)
  const context = await browser.newContext(PHONE)
  const page = await context.newPage()
  await page.goto(`${local.at}/#pair=${code}`)
  await changed(mac.portal, () => mac.portal.asks().length)
  mac.portal.answer(mac.portal.asks()[0]!.id, true)
  await changed(mac.portal, () => mac.portal.list().length)
  await page.locator(".rail").waitFor()
  paired = await context.storageState({ indexedDB: true })
  await context.close()
  mac.close()
})
after(async () => {
  await browser.close()
  await local.stop()
  local.remove()
  rmSync(folder, { recursive: true, force: true })
  cleanup() // a direct line that closed before it opened still holds the library's threads
})

type At = [x: number, y: number] // shares of the picture
type Stand = Awaited<ReturnType<typeof standIn>>

async function open(t: TestContext, control = true) {
  const source = camera(program)
  const stand = await standIn({ portal: { at: local.at, home }, camera: source.hands })
  const context = await browser.newContext({ ...PHONE, storageState: paired })
  t.after(async () => { await context.close(); source.stop(); await stand.close() })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const troubles: string[] = []
  page.on("pageerror", (error) => troubles.push(String(error)))
  t.after(() => assert.deepEqual(troubles, []))
  await page.goto(`${local.at}/job/flights`)
  const picture = page.locator(".live-screen canvas")
  await picture.waitFor()
  if (control) {
    await page.getByRole("button", { name: "Take over" }).click()
    await page.locator(".live-screen[data-fingers]").waitFor()
  }
  await picture.scrollIntoViewIfNeeded()
  const cdp = await context.newCDPSession(page)
  return { stand, page, cdp, picture, finger: await fingerOn(page, cdp) }
}

/** Real touches: each call moves the fingers there are, at places given as shares of the picture as it shows. */
async function fingerOn(page: Page, cdp: CDPSession) {
  const place = async ([x, y]: At) => {
    const box = (await page.locator(".live-screen").boundingBox())!
    return { x: box.x + x * box.width, y: box.y + y * box.height }
  }
  const send = async (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", ...at: At[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: await Promise.all(at.map(async (one, id) => ({ ...(await place(one)), id }))) })
  return Object.assign(send, {
    async tap(at: At) {
      await send("touchStart", at)
      await send("touchEnd")
    },
  })
}
const sent = (stand: Stand) => stand.commands.filter((one) => ["touch", "keys", "enter"].includes(one.do))
async function fingers(stand: Stand, count: number) {
  for (const end = Date.now() + 8000; sent(stand).length < count; ) {
    assert.ok(Date.now() < end, `only ${sent(stand).length} of ${count} arrived`)
    await new Promise((done) => setTimeout(done, 20))
  }
  return sent(stand).map((one) => (one.with as { finger: any }).finger)
}
const near = (got: At, want: At) => assert.ok(Math.abs(got[0] - want[0]) <= 0.02 && Math.abs(got[1] - want[1]) <= 0.02, `${got} is not ${want}`)
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms)) // a finger that rests, which is what is tested

/** The page's text and all it has put by. */
const everythingKept = (page: Page) => page.evaluate(async () => {
      let all = document.body.innerText + JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise<IDBDatabase>((done) => { const open = indexedDB.open(name!); open.onsuccess = () => done(open.result) })
        for (const store of db.objectStoreNames) {
          const values = await new Promise<unknown[]>((done) => { const got = db.transaction(store).objectStore(store).getAll(); got.onsuccess = () => done(got.result) })
          all += JSON.stringify(values)
        }
        db.close()
      }
      return all
    })

describe("fingers on the live picture", () => {
  test("do nothing but offer to take over while Pact is in control; after that the first tap arrives", async t => {
    const { stand, page, finger } = await open(t, false)
    await finger.tap([0.5, 0.5])
    await page.getByText("Take over to use your finger here.").waitFor()
    assert.deepEqual(sent(stand), [])
    await page.locator(".live-offer").getByRole("button", { name: "Take over" }).click()
    await page.locator(".live-screen[data-fingers]").waitFor()
    await page.locator(".live-screen").scrollIntoViewIfNeeded()
    await finger.tap([0.5, 0.5])
    const [one] = await fingers(stand, 1)
    near(one.tap, [0.5, 0.5])
    assert.ok((sent(stand)[0]!.with as { picture: number }).picture > 0)
  })

  test("tap, double tap, stroke, hold and drag, and holding still are what the Mac has for them", async t => {
    const { stand, finger } = await open(t)
    await finger.tap([0.2, 0.3])
    await finger.tap([0.2, 0.3])
    await fingers(stand, 2)
    await pause(350)
    await finger("touchStart", [0.5, 0.7])
    for (const y of [0.6, 0.5, 0.4]) await finger("touchMove", [0.5, y])
    await finger("touchEnd")
    await fingers(stand, 3)
    await finger("touchStart", [0.2, 0.2])
    await pause(550)
    await finger("touchMove", [0.8, 0.6])
    await finger("touchEnd")
    await finger("touchStart", [0.6, 0.4])
    await pause(550)
    await finger("touchEnd")
    // A stroke is told as often as the screen draws, so it may be several.
    let got = await fingers(stand, 5)
    for (const end = Date.now() + 8000; !got.some((one) => one.hold); got = await fingers(stand, got.length + 1)) assert.ok(Date.now() < end, JSON.stringify(got))
    near(got[0].tap, [0.2, 0.3])
    assert.equal(got[0].again, undefined)
    assert.equal(got[1].again, true)
    near(got[2].scroll, [0.5, 0.7])
    assert.ok(got.slice(2).filter((one) => one.scroll).every((one) => one.by[1] > 0 && Math.abs(one.by[0]) < 0.02))
    const rest = got.filter((one) => !one.tap && !one.scroll)
    near(rest[0].drag, [0.2, 0.2])
    near(rest[0].to, [0.8, 0.6])
    near(rest[1].hold, [0.6, 0.4])
  })

  test("two fingers zoom the picture and the Mac never hears of them; a tap then lands where it points", async t => {
    const { stand, page, picture, finger } = await open(t)
    await finger("touchStart", [0.4, 0.5], [0.6, 0.5])
    await finger("touchMove", [0.3, 0.5], [0.7, 0.5])
    await finger("touchEnd")
    assert.match(await picture.evaluate((canvas) => canvas.style.transform), /scale\(2/)
    assert.deepEqual(sent(stand), [])
    // Twice as large about the middle: the point a quarter along what shows is three eighths along the picture.
    await finger.tap([0.25, 0.5])
    const [one] = await fingers(stand, 1)
    near(one.tap, [0.375, 0.5])
    await finger("touchStart", [0.1, 0.5], [0.12, 0.5])
    await finger("touchMove", [0, 0.5], [1, 0.5])
    await finger("touchEnd")
    assert.match(await picture.evaluate((canvas) => canvas.style.transform), /scale\(6\)/)
    await page.setViewportSize({ width: 844, height: 390 })
    await page.waitForFunction(() => !document.querySelector<HTMLCanvasElement>(".live-screen canvas")!.style.transform)
  })

  test("a third finger, a call coming in and turning the phone leave nothing pressed", async t => {
    const { stand, page, finger } = await open(t)
    await finger("touchStart", [0.5, 0.5])
    await finger("touchStart", [0.5, 0.5], [0.6, 0.6])
    await finger("touchStart", [0.5, 0.5], [0.6, 0.6], [0.7, 0.7])
    await finger("touchEnd")
    await finger("touchStart", [0.5, 0.5])
    await finger("touchCancel")
    await finger("touchStart", [0.5, 0.5])
    await pause(550)
    await finger("touchCancel")
    await finger("touchStart", [0.5, 0.5])
    await page.setViewportSize({ width: 844, height: 390 })
    await page.waitForFunction(() => window.innerWidth === 844)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    await finger("touchEnd")
    await page.locator(".live-screen").evaluate((screen) => screen.scrollIntoView({ block: "start" }))
    await finger.tap([0.1, 0.3])
    const got = await fingers(stand, 1)
    near(got[0].tap, [0.1, 0.3])
    assert.equal(got.length, 1)
  })

  test("a mouse is as on a Mac: a click, a right click, a drag at once and the wheel", async t => {
    const { stand, page } = await open(t)
    const box = (await page.locator(".live-screen").boundingBox())!
    const at = (x: number, y: number) => [box.x + x * box.width, box.y + y * box.height] as const
    await page.mouse.click(...at(0.2, 0.3))
    await page.mouse.click(...at(0.4, 0.3), { button: "right" })
    await page.mouse.move(...at(0.2, 0.5))
    await page.mouse.down()
    await page.mouse.move(...at(0.7, 0.6), { steps: 3 })
    await page.mouse.up()
    await fingers(stand, 3)
    await page.mouse.move(...at(0.5, 0.5))
    await page.mouse.wheel(0, 120)
    const [click, right, drag, wheel] = await fingers(stand, 4)
    near(click.tap, [0.2, 0.3])
    near(right.hold, [0.4, 0.3])
    near(drag.drag, [0.2, 0.5])
    near(drag.to, [0.7, 0.6])
    near(wheel.scroll, [0.5, 0.5])
    assert.ok(wheel.by[1] > 0)
  })

  test("the keyboard sends what changed: words in any alphabet, one back, a correction, and Return", async t => {
    const { stand, page } = await open(t)
    await page.getByRole("button", { name: "Keyboard" }).click()
    const field = page.getByRole("textbox", { name: "Keyboard for the Mac" })
    await page.keyboard.insertText("Hi 你好")
    await page.keyboard.press("Backspace")
    await page.keyboard.press("Enter")
    await fingers(stand, 3)
    await field.focus()
    await page.keyboard.insertText("teh")
    await field.evaluate((area: HTMLTextAreaElement) => {
      area.value = area.value.replace("teh", "the")
      area.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await page.keyboard.insertText("👨‍👩‍👧")
    for (const end = Date.now() + 8000; sent(stand).length < 6; await pause(20)) assert.ok(Date.now() < end, JSON.stringify(sent(stand)))
    assert.deepEqual(sent(stand).map((one) => { const { job: _, ...keys } = one.with as Record<string, unknown>; return keys }), [
      { words: "Hi 你好" }, { back: 1 }, { key: "Return" }, { words: "teh" }, { back: 2, words: "he" }, { words: "👨‍👩‍👧" },
    ])
  })

  test("a whole sign deleted on the phone is one backspace on the Mac", async t => {
    const { stand, page } = await open(t)
    await page.getByRole("button", { name: "Keyboard" }).click()
    const field = page.getByRole("textbox", { name: "Keyboard for the Mac" })
    const signs = ["👨‍👩‍👧", "🇸🇬", "👋🏽", "e\u0301"]
    await page.keyboard.insertText(signs.join(""))
    await fingers(stand, 1)
    for (const sign of [...signs].reverse()) {
      // As the phone's keyboard does it: the whole sign goes at once.
      await field.evaluate((area: HTMLTextAreaElement, sign) => {
        area.value = area.value.slice(0, -sign.length)
        area.dispatchEvent(new Event("input", { bubbles: true }))
      }, sign)
    }
    for (const end = Date.now() + 8000; sent(stand).length < 5; await pause(20)) assert.ok(Date.now() < end, JSON.stringify(sent(stand)))
    assert.deepEqual(sent(stand).slice(1).map((one) => (one.with as { back: number }).back), [1, 1, 1, 1])
  })

  test("what is typed in the private field goes to the Mac and is nowhere on the phone afterwards", async t => {
    const card = "4000 0566 5566 5556"
    const { stand, page } = await open(t)
    await page.getByRole("button", { name: "Private field" }).click()
    const field = page.getByLabel("Private field", { exact: true }).and(page.locator("input"))
    assert.equal(await field.getAttribute("type"), "password")
    assert.equal(await page.locator("form input[type=password]").count(), 0)
    await field.fill(card)
    await page.getByRole("button", { name: "Put it in" }).click()
    await page.getByText("It’s in the field.").waitFor()
    assert.deepEqual(sent(stand).map((one) => [one.do, (one.with as { words: string }).words === card]), [["enter", true]])
    assert.equal(await field.inputValue(), "")
    const kept = await everythingKept(page)
    assert.ok(!kept.includes("5556"), "something kept what was typed")
  })

  test("a line that drops while the private field is on its way keeps nothing and sends nothing again", async t => {
    const card = "4000 0566 5566 5556"
    const { stand, page } = await open(t)
    await page.getByRole("button", { name: "Private field" }).click()
    const field = page.locator(".live-private input")
    stand.hold("enter") // never answered
    await field.fill(card)
    await page.getByRole("button", { name: "Put it in" }).click()
    await fingers(stand, 1)
    stand.drop()
    await page.locator(".live-private .problem, .live-private [role=alert]").first().waitFor()
    assert.equal(await field.inputValue(), "")
    assert.ok(!(await everythingKept(page)).includes("5556"), "something kept what was typed")
    assert.equal(sent(stand).length, 1)
  })
})
