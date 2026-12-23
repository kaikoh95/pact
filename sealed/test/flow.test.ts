// What one side may have on its way to the other: a set amount, however much it has to say.
import assert from "node:assert/strict"
import test from "node:test"
import { Handshake, noble } from "../src/noise.ts"
import { STUCK, WINDOW, newKeys, say, seal, type Sealed } from "../src/seal.ts"
import { meet } from "./two.ts"

/** Two ends whose packets wait until the test carries them. The one who listens can stop. */
function held() {
  const keys = [newKeys(), newKeys()] as const
  const to = { a: [] as Uint8Array[], b: [] as Uint8Array[] }
  const timers = new Map<symbol, { ms: number; done(): void }>()
  const later = (ms: number, done: () => void) => {
    const id = Symbol()
    timers.set(id, { ms, done })
    return () => { timers.delete(id) }
  }
  const lines: Partial<Record<"a" | "b", Sealed>> = {}
  const got = { a: [] as number[], b: [] as number[] }, ended = { a: false, b: false }
  const feed = {} as Record<"a" | "b", (packet: Uint8Array) => void>
  const side = (me: "a" | "b", them: "a" | "b") => seal({
    pattern: "KK", role: me === "a" ? "initiator" : "responder", me: keys[me === "a" ? 0 : 1], them: keys[me === "a" ? 1 : 0].public, meet, later,
    put: packet => { to[them].push(packet) },
    broken: () => { ended[me] = true },
    ready: line => {
      lines[me] = line
      line.onmessage = (_, data) => { got[me].push(data.length) }
    },
  })
  feed.b = side("b", "a")
  feed.a = side("a", "b")
  /** Carries everything, except to whoever has stopped. */
  const carry = (deaf?: "a" | "b") => {
    for (let moved = true; moved;) {
      moved = false
      for (const at of ["a", "b"] as const) if (at !== deaf && to[at].length) { feed[at](to[at].shift()!); moved = true }
    }
  }
  carry()
  const bytes = (at: "a" | "b") => to[at].reduce((sum, packet) => sum + packet.length, 0)
  const fire = () => { for (const [id, timer] of [...timers]) { timers.delete(id); timer.done() } }
  return { a: lines.a!, b: lines.b!, got, ended, to, carry, bytes, timers, fire }
}

const overhead = 1.02 // the seal's few bytes on each piece

for (const [from, at] of [["a", "b"], ["b", "a"]] as const) test(`when ${at} stops reading, ${from} has no more than the set amount on its way, and ends the line after 30 s`, () => {
  const t = held()
  for (let i = 0; i < 40; i++) t[from].send(1, new Uint8Array(200_000))
  t.carry(at)
  assert.ok(t.bytes(at) <= (WINDOW + 40_000) * overhead, `${t.bytes(at)} bytes are waiting`)
  assert.ok(t[from].behind)
  assert.deepEqual([t.ended[from], [...t.timers.values()].map(timer => timer.ms)], [false, [STUCK]])
  t.fire()
  assert.ok(t.ended[from])
})

test("as it is read, the rest follows, in order and whole, and the sender hears that it has caught up", () => {
  const t = held()
  let caughtUp = 0
  t.a.ondrain = () => { caughtUp++ }
  const sizes = Array.from({ length: 30 }, (_, i) => 100_000 + i)
  for (const size of sizes) t.a.send(1, new Uint8Array(size))
  assert.ok(t.a.behind)
  t.carry()
  assert.deepEqual(t.got.b, sizes)
  assert.deepEqual([t.a.behind, caughtUp, t.ended.a, t.ended.b, t.timers.size], [false, 1, false, false, 0])
})

test("a little said is acknowledged too, so nothing waits for it", () => {
  const t = held()
  t.a.send(0, "hello")
  assert.equal(t.timers.size, 1)
  t.carry()
  assert.deepEqual([t.got.b, t.timers.size, t.a.behind], [[5], 0, false])
})

test("a browser that asks and never reads is let go once too much waits for it", () => {
  const t = held()
  for (let i = 0; i < 100 && !t.ended.a; i++) t.a.send(1, new Uint8Array(200_000))
  assert.ok(t.ended.a)
})

test("whoever says they read more than they did is found out: they can't say what was in it", () => {
  // The other end written by hand, as whoever holds a browser's keys could. It answers without reading.
  const mac = newKeys(), browser = newKeys()
  const theirs = new Handshake(noble, "KK", "initiator", { prologue: new TextEncoder().encode(`pact/1 KK  ${say(meet)}`), staticKeypair: browser, remoteStaticPublicKey: mac.public })
  const out: Uint8Array[] = []
  let line: Sealed | undefined, ended = false
  const feed = seal({ pattern: "KK", role: "responder", me: mac, them: browser.public, meet, put: packet => { out.push(packet) }, broken: () => { ended = true }, ready: it => { line = it } })
  feed(theirs.writeMessage(new Uint8Array(0)).packet)
  const { send } = theirs.readMessage(out.shift()!).finished!
  line!.send(1, new Uint8Array(100_000))
  // How far it has got is easy to guess. The end of the packet that got there isn't.
  const claim = new Uint8Array(1 + 8 + 16)
  claim[0] = 64
  new DataView(claim.buffer).setFloat64(1, 32_769)
  assert.ok(!ended)
  feed(send.encrypt(claim))
  assert.ok(ended)
})
