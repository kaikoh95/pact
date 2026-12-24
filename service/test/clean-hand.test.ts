// The clean window as the service asks for it, with the stand-in hands: a context of its own for each part, through the
// doorway. PactClean itself is tried in clean-window.test.ts.
import assert from "node:assert/strict"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, test, type TestContext } from "node:test"
import { chromium, type Browser } from "playwright"
import type { Told } from "../src/hand.ts"
import { openDoorway } from "../src/doorway.ts"
import { openHands as serviceEnd } from "../src/hands.ts"
import { privateNames } from "../src/private-fields.ts"
import { openHands } from "./browser-hand.ts"

const secret = "the-apps-own-secret-32-characters"
let browser: Browser
before(async () => { browser = await chromium.launch({ headless: true }) })
after(async () => { await browser?.close() })

const listen = async (server: ReturnType<typeof createServer>) => {
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  return (server.address() as AddressInfo).port
}

async function bench(t: TestContext) {
  let reached = 0
  const hidden = createServer((_, reply) => reply.end("router"))
  hidden.on("connection", () => reached++)
  const hiddenPort = await listen(hidden)
  const site = createServer((request, reply) => {
    const path = new URL(request.url!, "http://x").pathname
    if (path === "/file") return void reply.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": 'attachment; filename="../list.csv"' }).end("a,b\n")
    reply.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    const body = path === "/account" ? (request.headers.cookie?.includes("who=ana") ? "<p>Signed in as Ana" : "<p>Sign in")
      : path === "/keeps" ? `<p id=a><script>a.textContent = "kept: " + localStorage.getItem("k") + " " + document.cookie; localStorage.setItem("k", "one"); document.cookie = "c=one"</script>`
      : path === "/out" ? `<p id=a>trying<script>Promise.allSettled(["127.0.0.1", "localhost", "[::1]", "[::ffff:127.0.0.1]"].map(h => fetch("http://" + h + ":${hiddenPort}/", { mode: "no-cors" }))).then(() => a.textContent = "tried")</script>`
      : "<p>Shop"
    reply.end(`<!doctype html><title>t</title>${body}`)
  })
  const sitePort = await listen(site)
  const door = await openDoorway({ lookup: async name => name === "shop.example" ? ["93.184.216.34"] : [], dial: () => ({ host: "127.0.0.1", port: sitePort }) })
  const line = createServer()
  const linePort = await listen(line)
  const service = serviceEnd(line, secret)
  const news: Told[] = []
  service.onTold(told => news.push(told))
  const here = new Promise<void>(done => service.onHere(is => { if (is) done() }))
  const hands = await openHands({ line: `http://127.0.0.1:${linePort}`, secret, browser })
  const folder = mkdtempSync(join(tmpdir(), "pact-part-"))
  t.after(async () => {
    await hands.close()
    service.close()
    door.close()
    for (const server of [site, hidden, line]) { server.closeAllConnections(); server.close() }
    rmSync(folder, { recursive: true, force: true })
  })
  await here
  const ask = service.ask
  const open = async (part: string, path: string) => (await ask("open", { url: `http://shop.example${path}`, clean: { part, door: door.port, folder } })).window
  const words = async (window: number) => (await ask("see", { window, blank: privateNames, settle: 0 })).words.join(" ")
  const until = async (is: () => Promise<boolean> | boolean) => {
    for (let i = 0; i < 300 && !await is(); i++) await new Promise(done => setTimeout(done, 20))
    assert.ok(await is())
  }
  return { ask, open, words, until, news, hands, folder, reached: () => reached }
}

test("the clean window is signed in to nothing, also where their own browser is", async t => {
  const { ask, open, words, hands } = await bench(t)
  const theirs = hands.context // their own browser
  await theirs.addCookies([{ name: "who", value: "ana", domain: "shop.example", path: "/" }])
  const window = await open("one", "/account")
  assert.equal(window.bundle, "pact.clean")
  assert.match(await words(window.id), /Sign in/)
  assert.doesNotMatch(await words(window.id), /Signed in/)
  assert.deepEqual((await ask("windows", { bundle: "pact.clean" })).windows.map(one => one.id), [window.id])
  assert.deepEqual((await ask("windows", { bundle: "com.apple.Safari" })).windows, [])
})

test("what one part stored the next doesn't have, and ending a part closes its windows", async t => {
  const { ask, open, words } = await bench(t)
  const first = await open("one", "/keeps")
  assert.match(await words(first.id), /kept: null/)
  assert.match(await words((await open("one", "/keeps")).id), /kept: one c=one/)
  const second = await open("two", "/keeps")
  assert.match(await words(second.id), /kept: null\s*$/)
  await ask("cleanEnd", { part: "one" })
  assert.deepEqual((await ask("windows", {})).windows.map(one => one.id), [second.id])
  await assert.rejects(ask("see", { window: first.id, blank: privateNames, settle: 0 }))
  assert.match(await words((await open("one", "/keeps")).id), /kept: null\s*$/)
})

test("it goes out only through the doorway", async t => {
  const { open, words, until, reached } = await bench(t)
  const window = await open("one", "/out")
  await until(async () => /tried/.test(await words(window.id)))
  assert.equal(reached(), 0)
})

test("a download lands in the part's folder under a plain name, and is told once", async t => {
  const { open, until, news, folder } = await bench(t)
  await open("one", "/file")
  await until(() => news.some(one => one.told === "downloaded"))
  await new Promise(done => setTimeout(done, 300))
  const told = news.filter(one => one.told === "downloaded")
  assert.equal(told.length, 1)
  const [name] = readdirSync(folder)
  assert.ok(name!.endsWith("list.csv") && !name!.startsWith("."), name)
  assert.deepEqual(told[0], { told: "downloaded", part: "one", file: join(folder, name!), from: "http://shop.example/file" })
})
