// The live picture on a job's page: on the Mac over the page's own line, and from a paired browser over the sealed line
// and then the direct one. The pictures are real H.264 from this Mac's encoder, of a page that nothing is on but words.
// Build the pages first. Nothing here reads the screen.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { after, before, describe, type TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { chromium, type Browser, type Page } from "playwright"
import { build } from "vite"
import { buildCamera, camera } from "../../relay/test/camera.ts"
import { startLocal, type Local } from "../../relay/test/local.ts"
import { changed, codeFor, macAt } from "../../relay/test/visit.ts"
import { cleanup } from "../../service/src/direct.ts"
import { standIn } from "./stand-in.ts"

const folder = mkdtempSync(join(tmpdir(), "pact-live-"))
let program: string, browser: Browser, local: Local
before(async () => {
  program = buildCamera(folder)
  await build({ configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)), mode: "portal", logLevel: "silent", build: { outDir: join(folder, "portal") } })
  local = await startLocal({ assets: join(folder, "portal") })
  browser = await chromium.launch()
})
after(async () => {
  await browser.close()
  await local.stop()
  local.remove()
  rmSync(folder, { recursive: true, force: true })
  cleanup() // a direct line that closed before it opened still holds the library's threads
})

/** The age of what the canvas shows: the picture carries the time it was drawn, in squares along its top. */
const age = (page: Page) => page.evaluate(() => {
  const canvas = document.querySelector<HTMLCanvasElement>(".live-screen canvas")
  if (!canvas || canvas.hidden || canvas.width !== 1280) return null
  const strip = new OffscreenCanvas(960, 1).getContext("2d", { willReadFrequently: true })!
  strip.drawImage(canvas, 0, 12, 960, 1, 0, 0, 960, 1) // squares of 24 along the top
  const pixels = strip.getImageData(0, 0, 960, 1).data
  let low = 0
  for (let i = 0; i < 32; i++) low = low * 2 + (pixels[(i * 24 + 12) * 4 + 1]! > 128 ? 1 : 0)
  return (Math.round(performance.timeOrigin + performance.now()) % 4294967296 - low + 4294967296) % 4294967296
})
async function fresh(page: Page, under = 1000) {
  await page.waitForFunction(() => !document.querySelector<HTMLCanvasElement>(".live-screen canvas")?.hidden)
  for (const end = Date.now() + 8000; ; await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)))) {
    const now = await age(page)
    if (now !== null && now < under) return now
    assert.ok(Date.now() < end, `the picture is ${now} ms old`)
  }
}
async function open(t: TestContext, options: Parameters<typeof standIn>[0], shape?: Parameters<typeof camera>[1]) {
  const source = camera(program, shape)
  const stand = await standIn({ ...options, camera: source.hands })
  const context = await browser.newContext({ viewport: { width: 440, height: 956 } })
  t.after(async () => { await context.close(); source.stop(); await stand.close() })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const troubles: string[] = []
  page.on("pageerror", (error) => troubles.push(String(error)))
  t.after(() => assert.deepEqual(troubles, []))
  return { stand, source, page, context }
}
const windows = (source: ReturnType<typeof camera>) => source.told.filter((one) => one.do === "live").map((one) => one.with.window)

describe("the live picture", () => {
  test("is there on the Mac's own job page, stops when paused or hidden, and says when it is old", async t => {
    const { stand, source, page } = await open(t, {})
    await page.goto(stand.url("/job/flights"))
    await fresh(page)
    await page.locator(".live-bar").waitFor()
    await page.getByRole("button", { name: "Pause picture" }).click()
    while (windows(source).at(-1) !== null) await new Promise((done) => setImmediate(done))
    await page.getByRole("button", { name: "Go on with the picture" }).click()
    await fresh(page)
    const see = (state: string) => page.evaluate((state) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })
      document.dispatchEvent(new Event("visibilitychange"))
    }, state)
    await see("hidden")
    while (windows(source).at(-1) !== null) await new Promise((done) => setImmediate(done))
    await see("visible")
    await fresh(page)
    await stand.down()
    await page.getByText("Seeing what was there a moment ago").waitFor()
    await stand.up()
    await fresh(page)
    await page.getByText("Seeing what was there a moment ago").waitFor({ state: "hidden" })
    await page.goto(stand.url("/history"))
    while (windows(source).at(-1) !== null) await new Promise((done) => setImmediate(done))
  })

  test("shows the whole of a wide and of a tall window in its own shape", async t => {
    for (const [width, height] of [[1280, 400], [600, 1200]] as const) {
      const { stand, page } = await open(t, {}, { width, height })
      await page.goto(stand.url("/job/flights"))
      // The box is the picture: nothing cut off and no bars beside it, so a press lands where it points.
      const whole = async (what: string, natural: number) => {
        const box = (await page.locator(`.live-screen ${what}`).boundingBox())!
        assert.ok(Math.abs(box.width / box.height - natural) < 0.02, `${what}: ${box.width} × ${box.height}`)
        assert.ok(box.height <= 956 * 0.7 + 1 && box.width <= 440, `${what}: ${box.width} × ${box.height}`)
      }
      await page.locator(".live-screen canvas").waitFor()
      await whole("canvas", width / height)
    }
  })

  test("shows the whole of the still picture too", async t => {
    const stand = await standIn({})
    const context = await browser.newContext({ viewport: { width: 440, height: 956 } })
    t.after(async () => { await context.close(); await stand.close() })
    const page = await context.newPage()
    await page.goto(stand.url("/job/flights"))
    const still = page.locator(".live-screen img")
    await still.waitFor()
    await page.waitForFunction(() => document.querySelector<HTMLImageElement>(".live-screen img")!.complete)
    const natural = await still.evaluate((img: HTMLImageElement) => img.naturalWidth / img.naturalHeight)
    const box = (await still.boundingBox())!
    assert.ok(Math.abs(box.width / box.height - natural) < 0.02, `${box.width} × ${box.height}, picture ${natural}`)
  })

  test("reaches a paired browser over the sealed line and then the direct one", async t => {
    const home = mkdtempSync(join(tmpdir(), "pact-live-home-"))
    const mac = macAt(local.at, { home })
    t.after(() => rmSync(home, { recursive: true, force: true }))
    const { code } = await codeFor(mac.portal)
    const context = await browser.newContext({ viewport: { width: 440, height: 956 } })
    const pairing = await context.newPage()
    await pairing.goto(`${local.at}/#pair=${code}`)
    await changed(mac.portal, () => mac.portal.asks().length)
    mac.portal.answer(mac.portal.asks()[0]!.id, true)
    await changed(mac.portal, () => mac.portal.list().length)
    await pairing.locator(".rail").waitFor()
    const storageState = await context.storageState({ indexedDB: true })
    await context.close()
    mac.close()

    const source = camera(program)
    const stand = await standIn({ portal: { at: local.at, home }, camera: source.hands })
    const paired = await browser.newContext({ viewport: { width: 440, height: 956 }, storageState })
    t.after(async () => { await paired.close(); source.stop(); await stand.close() })
    const page = await paired.newPage()
    page.setDefaultTimeout(8000)
    // Which line each picture's number is answered on says which line it came by.
    await page.addInitScript(() => {
      const w = window as any
      w.direct = 0
      const send = RTCDataChannel.prototype.send
      RTCDataChannel.prototype.send = function (this: RTCDataChannel, data: any) { w.direct++; return send.call(this, data) }
    })
    await page.goto(`${local.at}/job/flights`)
    await fresh(page)
    await page.waitForFunction(() => (window as any).direct > 10)
    await fresh(page, 500)
  })
})
