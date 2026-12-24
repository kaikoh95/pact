// "Pact needs you", from a paired browser's press to the push service, through the real meeting point and seal.
// The push service is a pretend one on this Mac.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { createServer, type IncomingHttpHeaders } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { after, before, type TestContext } from "node:test"
import { WebSocket } from "ws"
import { pair } from "../../sealed/src/browser.ts"
import { openBrowsers } from "../../service/src/browsers.ts"
import type { Told } from "../../service/src/hand.ts"
import type { Hands } from "../../service/src/hands.ts"
import { openDoor } from "../../service/src/keys.ts"
import { openLine } from "../../service/src/line.ts"
import { openViews } from "../../service/src/views.ts"
import { startLocal, type Local } from "./local.ts"
import { nobody } from "./nobody.ts"
import { clock, socketFor, talk } from "./visit.ts"

let local: Local
before(async () => { local = await startLocal() })
after(async () => { await local.stop(); local.remove() })

const until = async (what: () => unknown, why: string) => {
  for (const end = Date.now() + 8000; !what(); await new Promise(done => setTimeout(done, 10))) assert.ok(Date.now() < end, `never: ${why}`)
}
const pause = () => new Promise(done => setTimeout(done, 200))

async function world(t: TestContext) {
  const got: { path: string; headers: IncomingHttpHeaders; body: string }[] = []
  const service = createServer((request, response) => {
    let body = ""
    request.on("data", part => (body += part)).on("end", () => { got.push({ path: request.url!, headers: request.headers, body }); response.writeHead(201).end() })
  })
  await new Promise<void>(done => service.listen(0, "127.0.0.1", done))
  const home = mkdtempSync(join(tmpdir(), "pact-notices-"))
  const views = openViews()
  let asks: { id: string }[] = [], tellHands: (told: Told) => void = () => {}
  views.provide("now", () => ({ jobs: [], asks }))
  views.provide("stage", () => null)
  const hands = { onTold: (listen: (told: Told) => void) => { tellHands = listen; return () => {} } } as unknown as Hands
  const time = clock()
  const browsers = openBrowsers({ ...nobody, home, at: local.at, now: Date.now, later: time.later, views, hands, pretendPush: `http://127.0.0.1:${(service.address() as AddressInfo).port}` })
  const server = createServer(), door = openDoor(home, { now: Date.now })
  const line = openLine({ server, door, views, commands: browsers.handlers, seen: browsers.seen, came: browsers.came })
  browsers.join(line)
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  const at = (server.address() as AddressInfo).port
  t.after(() => {
    line.close(); browsers.close(); views.close(); server.closeAllConnections(); server.close(); service.close()
    rmSync(home, { recursive: true, force: true })
  })
  const list = () => views.value("browsers") as { list: { id: string }[]; asks: { id: string }[]; push?: string }

  /** A phone, paired the way a person does it, with its page on the line. */
  async function phone() {
    const { code } = await browsers.handlers.code!({ what: "mine" })
    const paired = pair(local.at, code.split("#pair=")[1]!, { name: "Phone" }, { socket: socketFor(local.at), words: () => {} })
    paired.catch(() => {})
    views.watch("browsers", 0, () => {})()
    const off = views.watch("browsers", 0, () => {})
    await until(() => list()?.asks.length, "the phone asks")
    await browsers.handlers.pair!({ id: list().asks[0]!.id, yes: true })
    off()
    const port = talk({ ...(await paired), at: local.at }, local.at)
    t.after(() => port.close())
    await port.until(() => port.lines.length)
    const heard = () => port.got.map(one => JSON.parse(one))
    let id = 0
    const say = (message: unknown) => port.say(JSON.stringify(message))
    say({ hello: { paired: true } })
    await until(() => heard().some(one => one.welcome), "welcomed")
    return {
      heard, port,
      watch: async (...names: string[]) => { say({ watch: Object.fromEntries(names.map(name => [name, 0])) }); await pause() },
      async ask(command: string, details: unknown) {
        const n = ++id
        say({ id: n, do: command, with: details })
        await until(() => heard().some(one => one.id === n), command)
        return heard().find(one => one.id === n)
      },
      key: () => heard().filter(one => one.view === "browsers" && one.all).at(-1)?.all.push as string,
    }
  }
  /** The Mac's own window, which also says whether it is hidden. */
  async function mac() {
    const ws = new WebSocket(`ws://127.0.0.1:${at}/line`, { headers: { origin: `http://127.0.0.1:${at}` } })
    t.after(() => ws.terminate())
    await new Promise(done => ws.once("open", done))
    ws.send(JSON.stringify({ hello: { code: door.code() } }))
    await new Promise(done => ws.once("message", done))
    let id = 0
    const watch = async (names: string[], hidden?: true) => { ws.send(JSON.stringify({ watch: Object.fromEntries(names.map(name => [name, 0])), hidden })); await pause() }
    /** Something asked for in the window. */
    const ask = async (command: string, details: unknown) => { ws.send(JSON.stringify({ id: ++id, do: command, with: details })); await pause() }
    return Object.assign(watch, { ask })
  }
  const asked = async (...ids: string[]) => { asks = ids.map(id => ({ id })); views.changed("now"); await pause() }
  return { got, time, phone, mac, asked, views, browsers, port: (service.address() as AddressInfo).port, tell: (told: Told) => tellHands(told) }
}

test("a phone that turned notices on is told of a question when nothing of theirs is showing", async t => {
  const w = await world(t), phone = await w.phone()
  await phone.watch("browsers", "now")
  await until(() => phone.key(), "the key for this browser")
  assert.equal(Buffer.from(phone.key(), "base64url").length, 65)
  const refused = await phone.ask("notices", { endpoint: "https://example.com/mine" })
  assert.equal(refused.ok, false)
  assert.equal((await phone.ask("notices", { endpoint: 7 })).ok, false)
  assert.equal((await phone.ask("notices", { endpoint: `http://127.0.0.1:${w.port}/one` })).ok, true)

  await w.asked("a") // the phone shows Pact
  assert.equal(w.got.length, 0)
  await phone.watch() // hidden
  await w.asked("a", "b")
  await until(() => w.got.length, "a notice")
  await w.asked("a", "b", "c")
  assert.deepEqual(w.got.map(one => [one.path, one.body]), [["/one", ""]])
  assert.ok(w.got[0]!.headers.authorization!.endsWith(`, k=${phone.key()}`))

  await phone.watch("now") // they came
  await phone.watch()
  await w.asked("a", "b", "c", "d")
  await until(() => w.got.length === 2, "another")

  assert.equal((await phone.ask("notices", { endpoint: null })).ok, true)
  await w.asked()
  await w.asked("e")
  assert.equal(w.got.length, 2)
})

test("the Mac's own window counts only while it can be seen", async t => {
  const w = await world(t), phone = await w.phone()
  await phone.watch("browsers")
  await phone.ask("notices", { endpoint: `http://127.0.0.1:${w.port}/one` })
  await phone.watch()
  const window = await w.mac()
  let n = 0
  const sent = async () => { const had = w.got.length; await w.asked(`q${++n}`); await pause(); const is = w.got.length > had; await w.asked(); return is }
  await window(["now"])
  assert.equal(await sent(), false, "a window that shows")
  await window(["now"], true)
  assert.equal(await sent(), true, "a hidden one")
  await window(["stage"])
  assert.equal(await sent(), true, "the layer over other apps")
  await window(["now"])
  w.tell({ told: "awake", awake: true, locked: true })
  assert.equal(await sent(), true, "a locked Mac")
  w.tell({ told: "awake", awake: false, locked: false })
  assert.equal(await sent(), true, "a sleeping one")
  w.tell({ told: "awake", awake: true, locked: false })
  assert.equal(await sent(), false, "back at it")
})

test("a Mac's window that is left open sends after a while, and what is done in it is coming", async t => {
  const w = await world(t), phone = await w.phone()
  await phone.watch("browsers")
  await phone.ask("notices", { endpoint: `http://127.0.0.1:${w.port}/one` })
  await phone.watch()
  const window = await w.mac()
  await window(["now"])
  await w.asked("a")
  assert.equal(w.got.length, 0)
  w.time.fire(120_000)
  await until(() => w.got.length === 1, "a notice")

  /** Whether a new question sends, with the window gone for it. */
  const another = async (id: string) => {
    const had = w.got.length
    await window(["now"], true)
    await w.asked("a", id)
    await pause()
    return w.got.length > had
  }
  await window(["now"])
  await window.ask("look", {}) // the page asks this by itself
  assert.equal(await another("b"), false, "it only stayed open")
  await window(["now"])
  await window.ask("browser", { id: "none", end: true })
  assert.equal(await another("c"), true, "something was done in it")
  await window(["now"])
  await window(["now", "history"])
  assert.equal(await another("d"), true, "another page was gone to")
})
