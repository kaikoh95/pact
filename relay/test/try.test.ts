// `node service/src/portal.ts --try`, with a headless Chromium as the phone.
import test from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

test("the try prints an address, Chromium pairs with it and shows the Mac's three words, and keeps its keys", async t => {
  const mac = spawn(process.execPath, [fileURLToPath(new URL("../../service/src/portal.ts", import.meta.url)), "--try"], { stdio: ["ignore", "pipe", "inherit"] })
  const gone = new Promise<void>(done => mac.once("exit", () => done()))
  let printed = ""
  const lines = (pattern: RegExp) => new Promise<RegExpExecArray>((done, fail) => {
    const look = () => { const found = pattern.exec(printed); if (found) { mac.stdout.off("data", look); done(found) } }
    mac.stdout.on("data", look)
    void gone.then(() => fail(new Error("the try stopped")))
    look()
  })
  mac.stdout.on("data", data => { printed += data })
  t.after(async () => { mac.kill("SIGTERM"); await gone })
  const address = (await lines(/Open (http:\/\/127\.0\.0\.1:\d+\/#pair=[\w-]{86})/))[1]!

  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  const faults: string[] = []
  page.on("pageerror", error => faults.push(error.name))
  // What the page puts on its sockets, and a visibility the test can change.
  await page.addInitScript(() => {
    const sent: string[] = []
    const send = WebSocket.prototype.send
    WebSocket.prototype.send = function (data) {
      sent.push(typeof data === "string" ? data : "sealed")
      send.call(this, data)
    }
    let state = "visible"
    Object.defineProperty(document, "visibilityState", { get: () => state })
    Object.assign(window, { sent, show: (s: string) => { state = s; document.dispatchEvent(new Event("visibilitychange")) } })
  })
  const shows = async (id: string, what: string) => page.waitForFunction(([id, what]) => document.getElementById(id!)!.textContent === what, [id, what])

  await page.goto(address)
  const words = (await lines(/The Mac shows: (\w+ \w+ \w+)/))[1]!
  await shows("words", words)
  await shows("heard", "The Mac heard: hello")
  assert.equal(new URL(page.url()).hash, "", "the code doesn't stay in the address")

  await page.reload()
  await shows("heard", "The Mac heard: hello") // with the keys it kept
  const kept = await page.evaluate(() => new Promise<number>(done => {
    const opening = indexedDB.open("pact")
    opening.onsuccess = () => { const all = opening.result.transaction("macs").objectStore("macs").getAll(); all.onsuccess = () => done(all.result.length) }
  }))
  assert.equal(kept, 1)

  const sent = () => page.evaluate(() => (window as unknown as { sent: string[] }).sent.slice())
  const before = (await sent()).length
  await page.evaluate(() => {
    const show = (window as unknown as { show(s: string): void }).show
    show("hidden")
    dispatchEvent(new Event("online"))
  })
  assert.equal((await sent()).length, before, "nothing is sent while the page is hidden")
  await page.evaluate(() => {
    (window as unknown as { show(s: string): void }).show("visible")
    dispatchEvent(new Event("online"))
  })
  assert.deepEqual((await sent()).slice(before), ["?"], "shown again, a good line costs one question mark")
  assert.deepEqual(faults, [])

  const from = performance.now()
  mac.kill("SIGUSR2") // the try removes every browser
  await shows("state", "removed")
  t.diagnostic(`Chromium heard that it was removed after ${Math.round(performance.now() - from)} ms`)
})
