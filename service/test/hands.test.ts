import assert from "node:assert/strict"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { test, type TestContext } from "node:test"
import { WebSocket } from "ws"
import type { Request, Told } from "../src/hand.ts"
import { Away, TooLong, openHands } from "../src/hands.ts"

const secret = "the-apps-own-secret-32-characters"

async function serving(t: TestContext) {
  const server = createServer()
  const hands = openHands(server, secret)
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  const sockets: WebSocket[] = []
  t.after(() => { hands.close(); for (const socket of sockets) socket.terminate(); server.closeAllConnections(); server.close() })
  const at = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/hand`
  async function connect(options: { secret?: string; headers?: Record<string, string> } = {}) {
    const socket = new WebSocket(at, { headers: options.headers })
    sockets.push(socket)
    const asked: Request[] = []
    let next: ((request: Request) => void) | undefined
    socket.on("message", data => { const request = JSON.parse(String(data)) as Request; if (next) { next(request); next = undefined } else asked.push(request) })
    const closed = new Promise<number>(done => { socket.on("close", done); socket.on("error", () => done(0)) })
    await new Promise<void>(done => { socket.on("open", () => done()); socket.on("error", () => done()) })
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ hello: { secret: options.secret ?? secret, mac: "A Mac", system: "26.0" } }))
    return {
      socket, closed,
      request: () => asked.length ? Promise.resolve(asked.shift()!) : new Promise<Request>(done => { next = done }),
      say: (message: unknown) => socket.send(typeof message === "string" ? message : JSON.stringify(message)),
    }
  }
  const here = (want: boolean) => new Promise<void>(done => { if (hands.here === want) return done(); const stop = hands.onHere(is => { if (is === want) { stop(); done() } }) })
  return { hands, connect, here }
}

test("what is asked of the hands is answered once, with what they got or their own words", async t => {
  const { hands, connect, here } = await serving(t)
  await assert.rejects(hands.ask("switches", {}), Away)
  const mac = await connect()
  await here(true)
  assert.deepEqual(hands.mac, { name: "A Mac", system: "26.0" })
  const one = hands.ask("switches", {})
  const two = hands.ask("front", { window: 3 })
  const first = await mac.request(), second = await mac.request()
  assert.deepEqual([first.do, second.do, second.with], ["switches", "front", { window: 3 }])
  mac.say({ id: second.id, ok: false, why: "That window has closed." })
  mac.say({ id: first.id, ok: true, got: { see: true, click: true, mic: false } })
  mac.say({ id: first.id, ok: true, got: "again" })
  assert.deepEqual(await one, { see: true, click: true, mic: false })
  await assert.rejects(two, /That window has closed\./)
})

test("they are shut out without the secret, or from a website, and are told nothing", async t => {
  const { hands, connect } = await serving(t)
  const strangers: Parameters<typeof connect>[0][] = [{ secret: "wrong" }, { secret: "" }, { headers: { origin: "http://evil.example" } }, { headers: { host: "evil.example" } }]
  for (const options of strangers) {
    const stranger = await connect(options)
    await stranger.closed
    assert.equal(hands.here, false)
  }
})

test("a new pair takes the place of the old, and what was asked of the old is away, not asked again", async t => {
  const { hands, connect, here } = await serving(t)
  const old = await connect()
  await here(true)
  const asked = hands.ask("press", { window: 1, mark: "m" })
  const failed = assert.rejects(asked, Away)
  await old.request()
  const fresh = await connect()
  await failed
  await old.closed
  assert.equal(hands.here, true)
  const next = hands.ask("switches", {})
  const request = await fresh.request()
  assert.equal(request.do, "switches", "the press was not sent again")
  fresh.say({ id: request.id, ok: true, got: {} })
  await next
})

test("losing them is noticed, and what was asked is away", async t => {
  const { hands, connect, here } = await serving(t)
  const mac = await connect()
  await here(true)
  const failed = assert.rejects(hands.ask("switches", {}), Away)
  await mac.request()
  mac.socket.terminate()
  await failed
  await here(false)
})

test("an answer that comes after its time is dropped, and stopping ends the wait", async t => {
  const { hands, connect, here } = await serving(t)
  const mac = await connect()
  await here(true)
  await assert.rejects(hands.ask("switches", {}, { ms: 20 }), TooLong)
  const late = await mac.request()
  mac.say({ id: late.id, ok: true, got: "late" })
  const stop = new AbortController()
  const asked = hands.ask("switches", {}, { signal: stop.signal })
  stop.abort()
  await assert.rejects(asked, { name: "AbortError" })
  await assert.rejects(hands.ask("switches", {}, { signal: stop.signal }), { name: "AbortError" })
})

test("what they say without being asked is passed on, and rubbish is not", async t => {
  const { hands, connect, here } = await serving(t)
  const heard: Told[] = []
  const all = new Promise<void>(done => hands.onTold(told => { heard.push(told); if (told.told === "gone") done() }))
  const mac = await connect()
  await here(true)
  for (const rubbish of ["not json", "null", "[]", { told: "made up" }, { id: "x" }]) mac.say(rubbish)
  const everything: Told[] = [
    { told: "awake", awake: false, locked: true }, { told: "touched", window: 1, how: "click" }, { told: "switches", see: true, click: true, mic: false },
    { told: "changed", window: 1 }, { told: "opened", window: { id: 2, app: "Shop", bundle: "a", title: "Sign in", frame: [0, 0, 1, 1], front: true } },
    { told: "front", window: null }, { told: "recordingEnded", file: "a.mp4", why: "disk" }, { told: "gone", window: 2 },
  ]
  for (const one of everything) mac.say(one)
  await all
  assert.deepEqual(heard, everything)
})
