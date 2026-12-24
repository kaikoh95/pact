// Replay in a paired browser: the recording comes down the sealed line by its pieces. That every Replay test of
// app.test.ts also holds there is checked by portal.test.ts. Build the pages first.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test, type TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { chromium, type Browser, type Page } from "playwright"
import { build } from "vite"
import { startLocal } from "../../relay/test/local.ts"
import { changed, codeFor, macAt } from "../../relay/test/visit.ts"
import { cutOff, remake } from "../../service/test/films.ts"
import { standIn, type StandIn } from "./stand-in.ts"

const built = mkdtempSync(join(tmpdir(), "pact-play-pages-"))
const home = mkdtempSync(join(tmpdir(), "pact-play-home-"))
await build({ configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)), mode: "portal", logLevel: "silent", build: { outDir: built } })
const local = await startLocal({ main: fileURLToPath(new URL("../../relay/test/unlimited.ts", import.meta.url)), assets: built })
after(async () => {
  await local.stop()
  local.remove()
  for (const one of [built, home]) rmSync(one, { recursive: true, force: true })
})

let browser: Browser
before(async () => { browser = await chromium.launch() })
after(() => browser.close())

const storageState = await (async () => {
  const mac = macAt(local.at, { home }), first = await chromium.launch()
  try {
    const context = await first.newContext()
    const page = await context.newPage()
    const { code } = await codeFor(mac.portal)
    await page.goto(`${local.at}/#pair=${code}`)
    await changed(mac.portal, () => mac.portal.asks().length)
    mac.portal.answer(mac.portal.asks()[0]!.id, true)
    await page.locator(".rail").first().waitFor()
    return await context.storageState({ indexedDB: true })
  } finally {
    await first.close()
    mac.close()
  }
})()

async function open(t: TestContext, path: string, before?: (stand: StandIn) => unknown) {
  const stand = await standIn({ portal: { at: local.at, home } })
  const context = await browser.newContext({ viewport: { width: 440, height: 956 }, locale: "en-US", storageState })
  t.after(async () => { await context.close(); await stand.close() })
  await before?.(stand)
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const troubles: string[] = []
  page.on("pageerror", (error) => troubles.push(String(error)))
  page.on("console", (message) => { if (message.type() === "error" && !/WebSocket|ERR_CONNECTION/.test(message.text())) troubles.push(message.text()) })
  t.after(() => assert.deepEqual(troubles, [], "the page had script or security errors"))
  await page.goto(`${local.at}${path}`)
  const sees = (words: string | RegExp) => page.getByText(words).first().waitFor()
  return { page, stand, sees }
}

const until = async (is: () => unknown, what: string) => {
  for (let i = 0; i < 300; i++) {
    if (await is()) return
    await new Promise((done) => setTimeout(done, 20))
  }
  assert.fail(`never: ${what}`)
}
const shown = (page: Page) => page.locator(".screen video:visible")
const video = (page: Page) => shown(page).evaluate((v: HTMLVideoElement) => ({
  at: v.currentTime, ready: v.readyState, src: v.src, ended: v.ended,
  buffered: Array.from({ length: v.buffered.length }, (_, i) => [v.buffered.start(i), v.buffered.end(i)] as const),
}))
const covers = async (page: Page, second: number) => (await video(page)).buffered.some(([from, to]) => from <= second && to > second)
const playable = (page: Page) => until(async () => (await video(page)).ready >= 2, "the first picture")
const still = (page: Page) => page.locator(".screen canvas.still:visible")
const asked = (stand: StandIn, what: RegExp) => stand.taken.filter((one) => what.test(one))

describe("Replay in a paired browser", () => {
  test("plays by pieces through the line, and takes only what it needs", async t => {
    const { page, stand } = await open(t, "/job/bought/replay")
    await playable(page)
    assert.match((await video(page)).src, /^blob:/)
    await until(() => asked(stand, /full 2 /).length, "the next two pieces")
    await new Promise((done) => setTimeout(done, 300))
    const pieces = new Set(asked(stand, / full /).map((one) => one.split(" ")[2]))
    assert.ok(pieces.size <= 6, `${[...pieces]}`)
    assert.ok(!stand.fetched.includes("recording"), "never the whole file")
    await page.getByRole("button", { name: "Play", exact: true }).click()
    await until(async () => (await video(page)).at > 1.5, "playing")
  })

  test("has each step's first picture, and shows it until the video is there", async t => {
    const { page, stand } = await open(t, "/job/bought/replay")
    await playable(page)
    await until(() => new Set(asked(stand, / small /).map((one) => one.split(" ")[2])).size === 6, "a picture for each step")
    let release!: () => void
    const held = new Promise<void>((done) => (release = done))
    stand.gate = (size) => (size === "full" ? held : undefined)
    // "Paid by card" is at the 32nd second, far from all that is loaded.
    await page.getByRole("button", { name: /Paid by card/ }).click()
    await still(page).waitFor({ timeout: 1000 })
    const painted = await still(page).evaluate((c: HTMLCanvasElement) => c.width > 0 && c.getContext("2d")!.getImageData(c.width / 2, c.height / 2, 1, 1).data[3])
    assert.equal(painted, 255)
    release()
    await still(page).waitFor({ state: "hidden" })
    assert.ok((await video(page)).ready >= 2)
  })

  test("has the next step's piece loaded before it comes to it", async t => {
    const { page } = await open(t, "/job/bought/replay")
    await playable(page)
    // Each step's piece is further off than the two that come ahead anyway.
    await page.getByRole("button", { name: /Found 12 lamps/ }).click()
    await until(() => covers(page, 9.5), "the second step")
    await page.getByRole("button", { name: /Compared prices/ }).click()
    await until(() => covers(page, 14.5), "the third step")
  })

  test("asks for nothing more once the page is left", async t => {
    const { page, stand } = await open(t, "/job/bought/replay")
    let release!: () => void
    const held = new Promise<void>((done) => (release = done))
    stand.gate = (size) => (size === "small" ? held : undefined) // with all the other steps' pictures still to come
    await until(() => asked(stand, / small /).length, "a picture")
    await page.getByRole("link", { name: "History" }).first().click()
    const had = stand.taken.length
    release()
    await new Promise((done) => setTimeout(done, 500))
    assert.equal(stand.taken.length, had)
  })

  test("has no more than two parts on their way, over all films, so that a tap doesn't wait behind them", async t => {
    const { page, stand } = await open(t, "/job/tokyo/replay", (stand) => (stand.gate = () => new Promise(() => {})))
    await page.locator("video").nth(1).waitFor({ state: "attached" })
    await until(() => stand.taken.length, "a question")
    await new Promise((done) => setTimeout(done, 500)) // silence is what is measured
    assert.equal(stand.taken.length, 2, stand.taken.join())
  })

  test("says so when the film was moved, can't be read, or was replaced", async t => {
    const mine = mkdtempSync(join(tmpdir(), "pact-play-films-"))
    t.after(() => rmSync(mine, { recursive: true, force: true }))
    const moved = await open(t, "/job/bought/replay", (stand) => stand.films.set("recording", join(mine, "gone.mp4")))
    await moved.sees("The recording isn’t on your Mac any more. It may have been moved or deleted.")
    writeFileSync(join(mine, "junk.mp4"), "words")
    const junk = await open(t, "/job/bought/replay", (stand) => stand.films.set("recording", join(mine, "junk.mp4")))
    await junk.sees("The recording can’t be played here.")
    const other = join(mine, "other.mp4")
    await remake(other)
    const replaced = await open(t, "/job/bought/replay", (stand) => stand.films.set("recording", other))
    await playable(replaced.page)
    await remake(other, { seconds: 30 })
    await replaced.page.getByRole("button", { name: /Paid by card/ }).click()
    await replaced.sees("The recording changed on your Mac. Open this page again to play it.")
  })

  test("plays one cut off by a crash, one without sound and one of a second", async t => {
    const mine = mkdtempSync(join(tmpdir(), "pact-play-odd-"))
    t.after(() => rmSync(mine, { recursive: true, force: true }))
    for (const [name, make] of [
      ["cut", () => cutOff(join(mine, "cut.mp4"))],
      ["silent", () => remake(join(mine, "silent.mp4"), { sound: false })],
      ["second", () => remake(join(mine, "second.mp4"), { seconds: 1 })],
      ["sound stops early", () => remake(join(mine, "early.mp4"), { soundUntil: 7 })],
      ["sound starts late", () => remake(join(mine, "late.mp4"), { soundFrom: 5, soundUntil: 35 })],
    ] as const) {
      const file = await make()
      const { page } = await open(t, "/job/bought/replay", (stand) => stand.films.set("recording", file))
      await playable(page)
      await page.getByRole("radio", { name: "Everything" }).check()
      await page.getByRole("button", { name: "Play", exact: true }).click()
      await until(async () => (await video(page)).at > 0.5, `${name}: playing`)
      // One that is shorter than the job says ends, and doesn't wait for more.
      await shown(page).evaluate((v: HTMLVideoElement) => (v.currentTime = v.duration - 0.3))
      await until(async () => (await video(page)).ended, `${name}: the end`)
    }
  })

  // A recording's fresh pictures can come close together, so a piece can be a tenth of a second long.
  test("plays on through pieces that are very short", async t => {
    const close = fileURLToPath(new URL("../../service/test/film-close.mp4", import.meta.url))
    const { page } = await open(t, "/job/bought/replay", (stand) => stand.films.set("recording", close))
    await playable(page)
    await page.getByRole("radio", { name: "Everything" }).check()
    await page.getByRole("button", { name: "Play", exact: true }).click()
    await until(async () => (await video(page)).at > 4, "four seconds on")
  })

  test("takes away what was seen long ago", async t => {
    const mine = mkdtempSync(join(tmpdir(), "pact-play-long-"))
    t.after(() => rmSync(mine, { recursive: true, force: true }))
    const long = await remake(join(mine, "long.mp4"), { times: 8 }) // 320 seconds
    const { page } = await open(t, "/job/bought/replay", (stand) => {
      stand.films.set("recording", long)
      stand.change("job/bought", (job: any) => (job.recordings[0].seconds = 320))
    })
    await playable(page)
    for (const at of [60, 130, 200, 260, 310]) {
      await shown(page).evaluate((v: HTMLVideoElement, at) => (v.currentTime = at), at)
      await until(() => covers(page, at + 1), `second ${at}`)
    }
    const held = (await video(page)).buffered.reduce((sum, [from, to]) => sum + to - from, 0)
    assert.ok(held < 100, `${held} seconds are held`)
    assert.equal(await covers(page, 1), false)
  })
})
