import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { WebSocket } from "ws"
import { openDoor } from "../src/keys.ts"
import { Sorry, openLine, type Handlers, type Wire } from "../src/line.ts"
import type { Viewer } from "../src/viewing.ts"
import { openViews } from "../src/views.ts"

async function serving(t: TestContext, commands: Partial<Handlers> = {}, viewer?: (wire: Wire) => Viewer) {
  const home = mkdtempSync(join(tmpdir(), "pact-line-"))
  const server = createServer()
  const door = openDoor(home, { now: Date.now })
  const views = openViews()
  const line = openLine({ server, door, views, commands, ...(viewer && { viewing: viewer }) })
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  const sockets: WebSocket[] = []
  t.after(() => { line.close(); views.close(); for (const socket of sockets) socket.terminate(); server.closeAllConnections(); server.close(); rmSync(home, { recursive: true, force: true }) })
  const at = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/line`
  async function open(headers?: Record<string, string>) {
    const socket = new WebSocket(at, { headers })
    sockets.push(socket)
    const heard: any[] = []
    let next: (() => void) | undefined
    socket.on("message", (data, binary) => { if (!binary) { heard.push(JSON.parse(String(data))); next?.() } })
    const closed = new Promise<number>(done => { socket.on("close", done); socket.on("error", () => done(0)) })
    await new Promise<void>(done => { socket.on("open", () => done()); socket.on("error", () => done()) })
    return {
      socket, closed, heard,
      async hear() { while (!heard.length) await new Promise<void>(done => { next = done }); return heard.shift() },
      say: (message: unknown) => socket.send(typeof message === "string" ? message : JSON.stringify(message)),
    }
  }
  async function welcomed() {
    const window = await open()
    window.say({ hello: { code: door.code() } })
    const { welcome } = await window.hear()
    return { ...window, key: welcome.key as string }
  }
  return { door, views, open, welcomed, line }
}

test("a window with a code is welcomed with a key, and gets in with it again", async t => {
  const { open, welcomed } = await serving(t)
  const first = await welcomed()
  const again = await open()
  again.say({ hello: { key: first.key } })
  assert.deepEqual(await again.hear(), { welcome: { key: first.key } })
})

test("without a right hello the line is closed with 4401, and nothing is said", async t => {
  const { open } = await serving(t)
  for (const first of [{ hello: { code: "wrong" } }, { hello: null }, { watch: { me: 0 } }, { id: 1, do: "pause", with: { on: true } }, "rubbish", "null"]) {
    const window = await open()
    window.say(first)
    assert.equal(await window.closed, 4401, JSON.stringify(first))
    assert.deepEqual(window.heard, [])
  }
})

test("a foreign site can't open the line at all", async t => {
  const { open } = await serving(t)
  const foreign: Record<string, string>[] = [{ origin: "http://evil.example" }, { host: "evil.example" }]
  for (const headers of foreign) {
    const window = await open(headers)
    assert.notEqual(window.socket.readyState, WebSocket.OPEN)
  }
})

test("a command is answered once: with what it got, with words to show, or not yet", async t => {
  const { welcomed } = await serving(t, {
    async pause({ on }) { if (!on) throw new Sorry("Pact is already going."); },
    async door() { return { address: "there" } },
    async stop() { throw new Error("the card is 4242") },
    async take() { throw Object.assign(new Error("database or disk is full"), { errcode: 13 }) },
    async back() { throw Object.assign(new Error("attempt to write a readonly database"), { errcode: 1544 }) },
  })
  const window = await welcomed()
  const ask = async (id: number, what: string, details: unknown = {}) => { window.say({ id, do: what, with: details }); return window.hear() }
  assert.deepEqual(await ask(1, "door"), { id: 1, ok: true, got: { address: "there" } })
  assert.deepEqual(await ask(2, "pause", { on: true }), { id: 2, ok: true, got: null })
  assert.deepEqual(await ask(3, "pause", { on: false }), { id: 3, ok: false, why: "Pact is already going." })
  for (const [id, what] of [[4, "tidy"], [5, "toString"], [6, "__proto__"]] as const) assert.deepEqual(await ask(id, what), { id, ok: false, why: "Not in this version yet" })
  assert.deepEqual(await ask(7, "stop"), { id: 7, ok: false, why: "Something went wrong in Pact. Try again." })
  assert.match((await ask(8, "take")).why, /out of space/)
  assert.match((await ask(10, "back")).why, /can't write to its folder/)
  for (const details of [null, 5, "on", [1]]) assert.deepEqual(await ask(9, "door", details), { id: 9, ok: false, why: "Pact didn't understand that." })
})

test("rubbish, and far too much, close the line", async t => {
  const { welcomed } = await serving(t)
  for (const rubbish of ["{", "null", "[]", "{}", '{"id":"1","do":"door","with":{}}', '{"watch":[]}', '{"watch":{"me":-1}}',
    JSON.stringify({ watch: Object.fromEntries(Array.from({ length: 101 }, (_, i) => ["job/" + i, 0])) }),
    JSON.stringify({ id: 1, do: "door", with: { words: "x".repeat(2_000_000) } })]) {
    const window = await welcomed()
    window.say(rubbish)
    assert.ok([1008, 1009].includes(await window.closed), rubbish.slice(0, 40))
  }
})

test("a window that asks without waiting for answers is told to wait", async t => {
  let release = () => {}
  const held = new Promise<void>(done => { release = done })
  const { welcomed, line } = await serving(t, { async stop() { await held } })
  const window = await welcomed()
  for (let id = 1; id <= 51; id++) window.say({ id, do: "stop", with: {} })
  assert.match((await window.hear()).why, /still busy/)
  let finished = false
  const idle = line.idle().then(() => { finished = true })
  await new Promise(done => setImmediate(done))
  assert.equal(finished, false, "writes under way are waited for")
  release()
  await idle
})

test("windows are sent the views they watch, then only what changed, and the rest stop", async t => {
  const { welcomed, views } = await serving(t)
  let me = { name: "Ana", paused: false }, others = 0
  views.provide("me", () => me)
  views.provide("likes", () => [++others])
  const a = await welcomed(), b = await welcomed()
  a.say({ watch: { me: 0, likes: 0 } })
  const whole = await a.hear()
  await a.hear()
  b.say({ watch: { me: 0 } })
  const same = await b.hear()
  assert.deepEqual(same, whole)
  me = { name: "Ana", paused: true }
  views.changed("me")
  const patch = await a.hear()
  assert.deepEqual(patch.set, [[["paused"], true]])
  assert.deepEqual(await b.hear(), patch)
  a.say({ watch: { me: patch.v } })
  a.say({ watch: { me: patch.v } })
  a.say({ id: 1, do: "door", with: {} })
  await a.hear() // by now it has stopped watching likes
  me = { name: "Bo", paused: true }
  views.changed()
  assert.deepEqual((await a.hear()).set, [[["name"], "Bo"]])
  assert.deepEqual(a.heard, [])
  a.say({ watch: { me: 0 } })
  assert.deepEqual((await a.hear()).all, me, "asked for afresh")
})

test("a window that never reads what it is sent is let go", async t => {
  const { welcomed, views } = await serving(t)
  let n = 0
  views.provide("me", () => ({ n, words: String(n % 10).repeat(4_000_000) }))
  const window = await welcomed()
  window.say({ watch: { me: 0 } })
  await window.hear()
  window.socket.pause()
  for (n = 1; n <= 40; n++) { views.changed("me"); await new Promise(done => setTimeout(done, 5)) }
  window.socket.resume()
  assert.equal(await window.closed, 1006)
})

test("sound and what is said about pictures share the window's line and are told apart", async t => {
  const heard: [what: string, bytes: number[]][] = []
  let spoke: ((packet: Uint8Array) => void) | undefined
  const { welcomed } = await serving(t, {}, wire => {
    spoke = packet => wire.sound!(packet)
    return { live: async () => {}, signal: () => {}, drained: () => {}, close: () => {}, call: () => {}, speak: () => {}, listen: () => {}, drawn: () => undefined, heard: data => void heard.push(["picture", [...data]]), sounded: data => void heard.push(["sound", [...data]]) }
  })
  const window = await welcomed()
  const got: number[][] = []
  window.socket.on("message", (data, binary) => { if (binary) got.push([...(data as Buffer)]) })
  window.socket.send(Buffer.from([0, 0, 0, 128]))
  window.socket.send(Buffer.from([128, 0, 0, 0, 0, 7, 0, 1, 9]))
  window.socket.send(Buffer.from([1]))
  while (heard.length < 3) await new Promise(done => setImmediate(done))
  assert.deepEqual(heard, [["picture", [0, 0, 0, 128]], ["sound", [0, 0, 0, 0, 7, 0, 1, 9]], ["picture", [1]]])
  spoke!(new Uint8Array([0, 0, 0, 0, 1, 0, 0]))
  while (!got.length) await new Promise(done => setImmediate(done))
  assert.deepEqual(got, [[128, 0, 0, 0, 0, 1, 0, 0]])
})
