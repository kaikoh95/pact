// Sound is kind 4. A short piece of it may come in the middle of a long message, so that a picture doesn't hold it up.
import assert from "node:assert/strict"
import test from "node:test"
import { Handshake, noble } from "../src/noise.ts"
import { PIECE, SMALLEST, WINDOW, newKeys, say, seal, type Kind, type Sealed } from "../src/seal.ts"
import { meet, two } from "./two.ts"

const MORE = 128

/** The other end written by hand, so that any packet at all can be sent, in any order. */
function byHand() {
  const mac = newKeys(), browser = newKeys()
  const theirs = new Handshake(noble, "KK", "initiator", { prologue: new TextEncoder().encode(`pact/1 KK  ${say(meet)}`), staticKeypair: browser, remoteStaticPublicKey: mac.public })
  const out: Uint8Array[] = [], got: [Kind, Uint8Array][] = []
  let ended = false
  const feed = seal({
    pattern: "KK", role: "responder", me: mac, them: browser.public, meet, put: packet => { out.push(packet) }, broken: () => { ended = true },
    ready: (line: Sealed) => { line.onmessage = (kind, data) => { got.push([kind, data]) } },
  })
  feed(theirs.writeMessage(new Uint8Array(0)).packet)
  const { send } = theirs.readMessage(out.shift()!).finished!
  return {
    got,
    ended: () => ended,
    packet(flags: number, piece: Uint8Array | number) {
      const body = typeof piece === "number" ? new Uint8Array(piece) : piece
      feed(send.encrypt(Uint8Array.of(flags, ...body)))
    },
  }
}

test("there is a fifth kind, for sound, and nothing beyond it", () => {
  const t = two()
  t.carry()
  t.A.line!.send(4, new Uint8Array([1, 2, 3]))
  t.carry()
  assert.deepEqual(t.B.got.map(([kind, data]) => [kind, [...data]]), [[4, [1, 2, 3]]])
  for (const flags of [5, 6, 7, 8, 16, 32, MORE | 5]) {
    const other = byHand()
    other.packet(flags, flags & MORE ? PIECE : 3)
    assert.deepEqual([other.ended(), other.got], [true, []], `${flags}`)
  }
})

test("sound between the pieces of a 90 KB picture arrives before the picture is whole, and the picture is right to the last byte", () => {
  const picture = Uint8Array.from({ length: 90_000 }, (_, i) => i * 7 % 251)
  const t = byHand()
  t.packet(MORE | 2, picture.subarray(0, PIECE))
  t.packet(4, new Uint8Array([9, 9]))
  assert.deepEqual(t.got.map(([kind]) => kind), [4])
  t.packet(MORE | 2, picture.subarray(PIECE, 2 * PIECE))
  t.packet(4, 0)
  t.packet(2, picture.subarray(2 * PIECE))
  assert.deepEqual(t.got.map(([kind, data]) => [kind, data.length]), [[4, 2], [4, 0], [2, 90_000]])
  assert.deepEqual(t.got[2]![1], picture)
  assert.ok(!t.ended())
})

test("two longer messages mixed up end the line, and so does anything else in the middle of another", () => {
  for (const [what, second, length] of [["two long ones", MORE | 1, PIECE], ["a short one of another kind", 0, 3], ["sound in several pieces", MORE | 4, PIECE], ["a short piece of sound with more to come", MORE | 4, 3]] as const) {
    const t = byHand()
    t.packet(MORE | 2, PIECE)
    t.packet(second, length)
    assert.deepEqual([t.ended(), t.got], [true, []], what)
  }
})

test("short sound goes ahead of what still waits to be sent, in the order it was said", () => {
  const t = two()
  t.carry()
  const got: [number, number][] = []
  t.B.line!.onmessage = (kind, data) => got.push([kind, data.length])
  t.A.line!.send(2, new Uint8Array(WINDOW + 200_000))
  t.A.line!.send(1, new Uint8Array(10))
  t.A.line!.send(4, new Uint8Array(1))
  t.A.line!.send(4, new Uint8Array(2))
  t.carry()
  assert.deepEqual(got, [[4, 1], [4, 2], [2, WINDOW + 200_000], [1, 10]])
})

test("the sender chooses how big its pieces are, at any time, and the other end needs to be told nothing", () => {
  const t = two()
  t.carry()
  const line = t.A.line!
  assert.equal(line.piece, PIECE)
  const picture = Uint8Array.from({ length: 90_000 }, (_, i) => i * 7 % 251)
  line.piece = 4096
  const before = t.A.out.length
  line.send(2, picture)
  line.send(4, new Uint8Array(100))
  t.carry()
  const sizes = t.A.out.slice(before).map(packet => packet.length)
  assert.ok(sizes.length >= 23 && Math.max(...sizes) <= 4096 + 17, `${sizes.length} packets of up to ${Math.max(...sizes)}`)
  const arrived = t.B.got.find(([kind]) => kind === 2)![1]
  assert.ok(Buffer.from(arrived).equals(picture), `${arrived.length} bytes arrived, not all of them right`)
  line.piece = 1
  assert.equal(line.piece, 4096, "never so small that the other end would take it for an attack")
  line.piece = 1_000_000
  assert.equal(line.piece, PIECE)
  assert.equal(t.B.broken, 0)
})

test("a sound that was waiting when the pieces got smaller doesn't end the line", () => {
  const t = two()
  t.carry()
  const line = t.A.line!, got: [number, number][] = []
  t.B.line!.onmessage = (kind, data) => got.push([kind, data.length])
  line.send(2, new Uint8Array(WINDOW + 200_000)) // the window is full, and half a picture waits
  line.send(4, new Uint8Array(20_000))
  line.piece = SMALLEST
  t.carry()
  assert.deepEqual([got, t.B.broken], [[[2, WINDOW + 200_000], [4, 20_000]], 0])
})

test("sound no bigger than the smallest piece goes ahead, whatever the pieces are", () => {
  const t = two()
  t.carry()
  const line = t.A.line!, got: number[] = []
  t.B.line!.onmessage = (kind) => got.push(kind)
  line.send(2, new Uint8Array(WINDOW + 200_000))
  line.send(4, new Uint8Array(SMALLEST))
  line.piece = SMALLEST
  t.carry()
  assert.deepEqual(got, [4, 2])
})
