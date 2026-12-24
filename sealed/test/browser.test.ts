// A browser's side, against a socket, a page and a clock that the test holds.
import test from "node:test"
import assert from "node:assert/strict"
import { open, pair, type Paired, type Socket } from "../src/browser.ts"
import { b64, newKeys, passOf, printOf, seal, writeCode, type Sealed } from "../src/seal.ts"

class Wire implements Socket {
  url: string
  protocols: string[]
  sent: (string | Uint8Array)[] = []
  readyState = 0
  binaryType: BinaryType = "blob"
  onmessage: Socket["onmessage"] = null
  onclose: Socket["onclose"] = null
  onerror: Socket["onerror"] = null
  closed = 0
  constructor(url: string, protocols: string[]) { this.url = url; this.protocols = protocols }
  send(data: string | Uint8Array) { this.sent.push(data) }
  close() { this.closed++; this.readyState = 2 }
  hear(data: string | Uint8Array) {
    this.readyState = 1
    this.onmessage!({ data: typeof data === "string" ? data : data.slice().buffer } as MessageEvent)
  }
  drop(code = 1006) { this.readyState = 3; this.onclose!({ code } as CloseEvent) }
}

function world() {
  const wires: Wire[] = [], timers: { ms: number; done: () => void; off: boolean }[] = []
  let hidden = false, look = () => {}
  return {
    wires,
    last: () => wires.at(-1)!,
    socket: (url: string, protocols: string[]) => { const w = new Wire(url, protocols); wires.push(w); return w },
    later: (ms: number, done: () => void) => { const t = { ms, done, off: false }; timers.push(t); return () => { t.off = true } },
    waiting: () => timers.filter(t => !t.off).map(t => t.ms),
    fire: () => { const t = timers.find(t => !t.off)!; t.off = true; t.done() },
    page: { hidden: () => hidden, watch: (f: () => void) => { look = f; return () => { look = () => {} } } },
    hide: (yes: boolean) => { hidden = yes; look() },
    online: () => look(),
  }
}

const mac = newKeys(), phone = newKeys(), meet = new Uint8Array(16).fill(4), pass = "p".repeat(43)
const paired: Paired = { at: "https://portal.example", meet: b64(meet), mac: b64(mac.public), me: { secret: b64(phone.secret), public: b64(phone.public) }, pass, sign: { key: "0".repeat(64), secret: "1".repeat(64) } }

/** The Mac's end of the handshake that the browser has just begun on this wire. */
function answer(wire: Wire) {
  const heard: string[] = []
  let line: Sealed | undefined
  const feed = seal({ pattern: "KK", role: "responder", me: mac, them: phone.public, meet, who: printOf(pass), put: p => wire.hear(p), broken() {}, ready: l => { line = l; l.onmessage = (_, d) => heard.push(new TextDecoder().decode(d)) } })
  let at = 0
  const take = () => { for (const sent of wire.sent.slice(at)) if (typeof sent !== "string") feed(sent); at = wire.sent.length }
  take()
  return { line: line!, heard, take }
}

function opened(w = world()) {
  const states: string[] = [], lines: Sealed[] = [], ended: number[] = [], got: string[] = []
  const port = open(paired, {
    socket: w.socket, later: w.later, page: w.page, state: s => states.push(s),
    ready: line => { const n = lines.push(line) - 1; line.onclose = () => ended.push(n); line.onmessage = (_, d) => got.push(new TextDecoder().decode(d)) },
  })
  return { w, port, states, lines, ended, got }
}
function connected() {
  const o = opened()
  o.w.last().hear("here")
  return { ...o, mac: answer(o.w.last()) }
}

test("it dials its Mac's meeting point with the pass as a protocol, and the line is sealed with both keys", () => {
  const o = connected()
  assert.equal(o.w.last().url, `wss://portal.example/line/${b64(meet)}`)
  assert.ok(o.w.last().protocols.join() === `pact.1,${pass}`)
  assert.deepEqual(o.states, ["here"])
  assert.equal(o.lines.length, 1)
  o.lines[0]!.send(0, "a lamp")
  o.mac.take()
  o.mac.line.send(0, "which one?")
  assert.deepEqual([o.mac.heard, o.got], [["a lamp"], ["which one?"]])
})

test("a good line costs one question mark, however many reasons there were to look", () => {
  const o = connected(), wire = o.w.last(), before = wire.sent.length
  o.port.check()
  o.w.online()
  o.port.check()
  assert.deepEqual(wire.sent.slice(before), ["?"])
  assert.deepEqual(o.w.waiting(), [1500])
  wire.hear("!")
  assert.deepEqual(o.w.waiting(), [])
  assert.deepEqual([o.w.wires.length, o.lines.length, o.ended.length], [1, 1, 0])
})

test("on a slow line the answer can stand behind a lot of others: each gives it another 1.5 s", () => {
  const o = connected()
  o.port.check()
  for (let i = 0; i < 3; i++) o.mac.line.send(1, new Uint8Array(5))
  assert.deepEqual(o.w.waiting(), [1500])
  o.w.last().hear("!")
  assert.deepEqual([o.w.waiting(), o.w.wires.length], [[], 1])
})

test("what was on its way before the question doesn't show that the line lives", () => {
  const o = connected()
  o.port.check()
  o.mac.line.send(1, new Uint8Array(5)) // it lay in the phone since before it slept
  o.w.fire()
  assert.equal(o.w.wires.length, 2)
  assert.deepEqual(o.states, ["here", "gone"])
})

test("nor does the answer to an earlier question", () => {
  const o = connected(), wire = o.w.last(), before = wire.sent.length
  o.port.check()
  o.w.hide(true) // the answer comes while it sleeps
  o.w.hide(false)
  assert.deepEqual(wire.sent.slice(before), ["?", "?"])
  wire.hear("!")
  assert.deepEqual(o.w.waiting(), [1500])
  o.w.fire()
  assert.equal(o.w.wires.length, 2)

  const good = connected()
  good.port.check()
  good.w.hide(true)
  good.w.hide(false)
  good.w.last().hear("!")
  good.w.last().hear("!")
  assert.deepEqual([good.w.waiting(), good.w.wires.length], [[], 1])
})

test("a socket that was still connecting when it was looked at lives once it says anything", () => {
  const o = opened()
  o.port.check()
  o.w.last().hear("here")
  answer(o.w.last())
  assert.deepEqual([o.w.waiting(), o.w.wires.length], [[], 1])
})

test("an unanswered question mark replaces the line after 1.5 s", () => {
  const o = connected(), dead = o.w.last()
  o.port.check()
  o.w.fire()
  assert.equal(o.w.wires.length, 2)
  assert.equal(dead.closed, 1)
  assert.deepEqual(o.states, ["here", "gone"])
  assert.deepEqual(o.ended, [0])
  const n = dead.sent.length
  o.lines[0]!.send(0, "on a dead line")
  assert.equal(dead.sent.length, n)
  dead.drop() // heard much later
  assert.equal(o.w.wires.length, 2)
})

test("a socket that is still connecting after 1.5 s is replaced too", () => {
  const o = opened()
  o.port.check()
  o.w.fire()
  assert.equal(o.w.wires.length, 2)
})

test("while the page is hidden nothing is sent and nothing is dialled", () => {
  const o = connected(), wire = o.w.last(), before = wire.sent.length
  o.port.check() // a question is out
  o.w.hide(true)
  assert.deepEqual(o.w.waiting(), [], "no patience runs while hidden")
  o.port.check()
  o.w.online()
  assert.equal(wire.sent.length, before + 1)
  wire.drop()
  o.w.fire() // the time to try again comes
  assert.equal(o.w.wires.length, 1)
  o.port.check()
  assert.equal(o.w.wires.length, 1)
  o.w.hide(false)
  assert.equal(o.w.wires.length, 2)
})

test("it comes back by itself, waiting longer each time until a line is ready again", () => {
  const o = connected(), waits: number[] = []
  for (let i = 0; i < 6; i++) {
    o.w.last().drop()
    waits.push(...o.w.waiting())
    o.w.fire()
  }
  assert.deepEqual(waits, [0, 1000, 2000, 5000, 15_000, 15_000])
  o.w.last().hear("here")
  answer(o.w.last())
  o.w.last().drop()
  assert.deepEqual(o.w.waiting(), [0])
})

test("a line given up for a full house is like any other that went", () => {
  const o = connected()
  o.w.last().drop(4429)
  assert.deepEqual([o.states, o.w.waiting(), o.ended], [["here", "gone"], [0], [0]])
  o.w.fire()
  assert.equal(o.w.wires.length, 2)
})

test("removed is the end of it", () => {
  const o = connected()
  o.w.last().drop(4403)
  assert.deepEqual(o.states, ["here", "removed"])
  assert.deepEqual([o.w.waiting(), o.ended], [[], [0]])
  o.port.check()
  o.w.hide(false)
  assert.equal(o.w.wires.length, 1)
})

test("away ends the sealed line and keeps the socket, and here begins a new one with new keys", () => {
  const o = connected(), wire = o.w.last()
  const first = wire.sent[0] as Uint8Array
  wire.hear("away")
  assert.deepEqual([o.states, o.ended, wire.closed], [["here", "away"], [0], 0])
  const at = wire.sent.length
  wire.hear("here")
  const second = wire.sent[at] as Uint8Array
  assert.ok(Buffer.compare(first.subarray(0, 32), second.subarray(0, 32)) !== 0, "a new key for the new line")
  assert.deepEqual(o.states, ["here", "away", "here"])
})

test("a wrong packet ends the line, and a new one is dialled without waiting to hear that the old one closed", () => {
  const o = connected(), wire = o.w.last()
  wire.hear(new Uint8Array(40))
  assert.deepEqual([o.states, o.ended, wire.closed], [["here", "gone"], [0], 1])
  o.w.fire()
  assert.equal(o.w.wires.length, 2)
})

test("closing stops everything", () => {
  const o = connected()
  o.port.check()
  o.port.close()
  assert.deepEqual([o.w.waiting(), o.ended, o.w.last().closed], [[], [0], 1])
  o.w.online()
  assert.equal(o.w.wires.length, 1)
})

const code = writeCode({ meet, mac: mac.public, secret: new Uint8Array(16).fill(8) })
function pairing() {
  const w = world()
  let shown: number[] | undefined
  const done = pair("http://127.0.0.1:1", code, { name: "Phone" }, { socket: w.socket, words: three => { shown = three } })
  return { w, done, shown: () => shown }
}

test("something that isn't a code is said so before anything is dialled", async () => {
  const w = world()
  await assert.rejects(pair("http://127.0.0.1:1", "nope", { name: "Phone" }, { socket: w.socket, words() {} }), /isn’t a code/)
  assert.equal(w.wires.length, 0)
})

test("a code that was used or is too old says so", async () => {
  const p = pairing()
  assert.ok(p.w.last().protocols[1] === passOf(new Uint8Array(16).fill(8)))
  p.w.last().drop()
  await assert.rejects(p.done, { message: "That code didn't work. It may be used or too old. Ask your Mac for a new one." })
  assert.equal(p.shown(), undefined)
})

test("a phone that is offline is told that, not that the code is bad", async t => {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false })
  t.after(() => { delete (navigator as { onLine?: boolean }).onLine })
  const p = pairing()
  p.w.last().drop()
  await assert.rejects(p.done, { message: "You're offline. Connect, then ask your Mac for a new code." })
})

for (const then of ["away", "here"]) test(`a line that says ${then} in the middle of pairing doesn't leave the person waiting for ever`, async () => {
  const p = pairing()
  p.w.last().hear("here")
  p.w.last().hear(then)
  await assert.rejects(p.done, /Ask your Mac for a new code/)
  assert.equal(p.w.last().closed, 1)
})

test("pairing shows the words that the Mac shows, once the Mac has said its last bytes, and ends with what is kept", async () => {
  const p = pairing(), wire = (p.w.last().hear("here"), p.w.last())
  let shown: number[] | undefined, line: Sealed | undefined, at = 0
  const feed = seal({ pattern: "XKpsk3", role: "responder", me: mac, secret: new Uint8Array(16).fill(8), meet, put: packet => wire.hear(packet), broken() {}, ready: (l, about) => { line = l; shown = about.words } })
  const take = () => { while (at < wire.sent.length) feed(wire.sent[at++] as Uint8Array) }
  take()
  assert.equal(shown!.length, 3)
  assert.deepEqual(p.shown(), shown)
  line!.send(0, JSON.stringify({ paired: true }))
  assert.equal((await p.done).mac, b64(mac.public))
})
