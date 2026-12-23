import test from "node:test"
import assert from "node:assert/strict"
import { meetOf, newKeys, passOf, printOf, readCode, seal, writeCode } from "../src/seal.ts"
import { Handshake, noble } from "../src/noise.ts"
import { two } from "./two.ts"

const text = new TextEncoder(), word = (b: Uint8Array) => new TextDecoder().decode(b)
const said = (side: { got: [number, Uint8Array][] }) => side.got.map(([kind, data]) => `${kind} ${word(data)}`)

test("a code is 86 signs and reads back", () => {
  const code = { meet: new Uint8Array(16).fill(1), mac: new Uint8Array(32).fill(2), secret: new Uint8Array(16).fill(3) }
  const written = writeCode(code)
  assert.equal(written.length, 86)
  assert.deepEqual(readCode(written), code)
  for (const junk of ["", written.slice(1), written + "A", ` ${written}`, written.slice(0, 40) + " \n" + written.slice(42), written.slice(0, 85) + "=", "%".repeat(86)]) assert.equal(readCode(junk), null)
})

test("the pass, its fingerprint and the meeting point's name say nothing about each other", () => {
  const secret = new Uint8Array(16).fill(7), pass = passOf(secret)
  assert.equal(pass.length, 43)
  assert.ok(pass !== Buffer.from(secret).toString("base64url"))
  assert.equal(printOf(pass).length, 43)
  assert.equal(meetOf(newKeys().public).length, 16)
})

for (const pattern of ["XKpsk3", "KK"] as const) test(`${pattern}: both ends are ready with each other's key and the same words, and talk both ways`, () => {
  const t = two({ pattern, hello: text.encode("hello from one side") })
  t.carry()
  assert.deepEqual(t.B.about!.them, t.keys[0].public)
  assert.deepEqual(t.A.about!.words, t.B.about!.words)
  assert.equal(t.A.about!.words?.length, pattern === "XKpsk3" ? 3 : undefined) // only a pairing is compared by eye
  assert.equal(word(t.B.about!.hello), pattern === "XKpsk3" ? "hello from one side" : "") // only a pairing says who it is
  t.A.line!.send(0, "up")
  t.B.line!.send(3, "down")
  t.carry()
  assert.deepEqual([said(t.B), said(t.A)], [["0 up"], ["3 down"]])
  for (const packet of [...t.A.out, ...t.B.out]) assert.ok(!Buffer.from(packet).includes("hello from") && !Buffer.from(packet).includes("down"))
})

test("a long message travels in pieces of at most 32 KB and arrives whole", () => {
  const t = two()
  t.carry()
  const big = Uint8Array.from({ length: 200_000 }, (_, i) => i % 251)
  const before = t.A.out.length
  t.A.line!.send(1, big)
  t.A.line!.send(1, new Uint8Array(0))
  assert.equal(t.A.out.length - before, 8)
  assert.ok(t.A.out.every(packet => packet.length <= 32_768 + 17))
  t.carry()
  assert.deepEqual(t.B.got.map(([, data]) => data.length), [200_000, 0])
  assert.deepEqual(t.B.got[0]![1], big)
})

test("a piece left out of a long message ends the line, and nothing of it is delivered", () => {
  const t = two()
  t.carry()
  t.A.line!.send(1, new Uint8Array(100_000))
  t.queue.splice(1, 1)
  t.carry()
  assert.deepEqual([t.B.got.length, t.B.broken, t.B.closed], [0, 1, 1])
})

test("a message longer than this end takes ends the line", () => {
  const t = two({ most: 100_000 })
  t.carry()
  t.A.line!.send(1, new Uint8Array(200_000))
  t.carry()
  assert.deepEqual([t.B.got.length, t.B.broken], [0, 1])
})

test("a changed packet ends the line, and what comes after is not opened", () => {
  const t = two()
  t.carry()
  t.A.line!.send(0, "one")
  t.queue[0]![1][3]! ^= 1
  t.A.line!.send(0, "two")
  t.carry()
  assert.deepEqual([t.B.got.length, t.B.broken, t.B.closed], [0, 1, 1])
  t.B.line!.send(0, "nothing leaves a dead line")
  assert.equal(t.queue.length, 0)
})

test("a closed line tells its owner once", () => {
  const t = two()
  t.carry()
  t.A.line!.close()
  t.A.line!.close()
  assert.deepEqual([t.A.broken, t.A.closed], [1, 1])
})

test("a fault in whoever listens doesn't end the line, and what was said isn't printed", t => {
  const printed: string[] = []
  t.mock.method(console, "error", (line: string) => printed.push(line))
  let first = true
  const lines = two({ heard: () => { if (first) { first = false; throw new TypeError("Desk lamp") } } })
  lines.carry()
  lines.A.line!.send(0, "Desk lamp")
  lines.A.line!.send(0, "again")
  lines.carry()
  assert.deepEqual([lines.B.got.length, lines.B.broken], [2, 0])
  assert.equal(printed.length, 1)
  assert.ok(!printed[0]!.includes("Desk lamp"))
})

test("another secret, or another name for the line, and the two never get ready", () => {
  const wrong = two({ pattern: "XKpsk3", secrets: [new Uint8Array(16).fill(1), new Uint8Array(16).fill(2)] })
  wrong.carry()
  assert.deepEqual([wrong.B.line, wrong.B.broken], [undefined, 1])
  const other = two({ who: ["one browser", "another"] })
  other.carry()
  assert.deepEqual([other.B.line, other.B.broken], [undefined, 1])
})

/** Someone with a good key who builds the packets by hand, against an end that takes messages of up to 1 MiB. */
function byHand() {
  const mac = newKeys(), guest = newKeys(), meet = new Uint8Array(16)
  const got: [number, number][] = []
  let ended = 0, back: Uint8Array | undefined
  const feed = seal({
    pattern: "KK", role: "responder", me: mac, them: guest.public, meet, who: "w", most: 1024 * 1024,
    put: p => { back = p }, broken: () => { ended++ }, ready: line => { line.onmessage = (kind, data) => got.push([kind, data.length]) },
  })
  const h = new Handshake(noble, "KK", "initiator", { prologue: Uint8Array.from([...text.encode("pact/1 KK w "), ...meet]), staticKeypair: guest, remoteStaticPublicKey: mac.public })
  feed(h.writeMessage(new Uint8Array(0)).packet)
  const { send } = h.readMessage(back!).finished!
  return {
    got, ended: () => ended,
    piece(flags: number, size: number) {
      const plain = new Uint8Array(1 + size)
      plain[0] = flags
      feed(send.encrypt(plain))
    },
  }
}
const MORE = 128

for (const size of [0, 1, 4095, 32_769]) test(`a piece that says more is to come and holds ${size} bytes, too few or too many, ends the line`, () => {
  const end = byHand()
  end.piece(MORE | 1, size)
  assert.equal(end.ended(), 1)
  end.piece(1, 5)
  assert.deepEqual(end.got, [])
})

test("full pieces and a last one of any size make one message", () => {
  const end = byHand()
  end.piece(MORE | 1, 32_768)
  end.piece(MORE | 1, 32_768)
  end.piece(1, 0)
  assert.deepEqual([end.got, end.ended()], [[[1, 65_536]], 0])
})

test("pieces of any size a sender may choose make one message, mixed too", () => {
  const end = byHand()
  for (const size of [4096, 8192, 32_767, 32_768, 4096]) end.piece(MORE | 1, size)
  end.piece(1, 1)
  assert.deepEqual([end.got, end.ended()], [[[1, 4096 + 8192 + 32_767 + 32_768 + 4096 + 1]], 0])
})

test("the longest message is counted in bytes, however small its pieces", () => {
  const end = byHand()
  for (let n = 0; n < 256; n++) end.piece(MORE | 1, 4096) // 1 MiB, the most this end takes
  assert.equal(end.ended(), 0)
  end.piece(1, 1)
  assert.deepEqual([end.got, end.ended()], [[], 1])
})

test("another kind in the middle of a long message ends the line, so only one is ever held", () => {
  const end = byHand()
  end.piece(MORE | 1, 32_768)
  end.piece(MORE | 2, 32_768)
  assert.deepEqual([end.got, end.ended()], [[], 1])
})
