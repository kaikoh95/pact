// The three words both screens show.
import test from "node:test"
import assert from "node:assert/strict"
import { Worker } from "node:worker_threads"
import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { Handshake, noble } from "../src/noise.ts"
import { newKeys, seal, threeOf, type Keys } from "../src/seal.ts"
import { words } from "../src/words.ts"
import { two } from "./two.ts"

const PAIRINGS = 10_000, AT_ONCE = 6 // split, or it takes a minute on one core

test("ten thousand pairings: both sides get the same three words, and every one of the list comes up", async () => {
  const parts = await Promise.all(Array.from({ length: AT_ONCE }, (_, part) => new Promise<{ same: number; seen: number[] }>((done, fail) => {
    const worker = new Worker(new URL("pairings.ts", import.meta.url), { workerData: { seed: 0x2545f491 + part, count: Math.floor(PAIRINGS / AT_ONCE) + (part < PAIRINGS % AT_ONCE ? 1 : 0) } })
    worker.once("message", done)
    worker.once("error", fail)
  })))
  const seen = new Set(parts.flatMap(p => p.seen))
  assert.equal(parts.reduce((n, p) => n + p.same, 0), PAIRINGS)
  assert.equal(seen.size, words.length)
  assert.ok([...seen].every(n => Number.isInteger(n) && n >= 0 && n < words.length))
})

test("changing any of the hash's first 96 bits changes a word, and no other bit does", () => {
  const hash = Uint8Array.from({ length: 32 }, (_, i) => 37 * i + 11)
  const three = threeOf(hash).join()
  for (let bit = 0; bit < 256; bit++) {
    const changed = hash.slice()
    changed[bit >> 3]! ^= 128 >> (bit & 7)
    assert.equal(threeOf(changed).join() !== three, bit < 96, `bit ${bit}`)
  }
})

const text = new TextEncoder(), meet = new Uint8Array(16), secret = new Uint8Array(16).fill(9)
const psk = hkdf(sha256, secret, undefined, text.encode("pact/1 pair"), 32)
const wordsOf = (hash: Uint8Array, r: Uint8Array) => threeOf(sha256(Uint8Array.from([...text.encode("pact/1 words"), ...hash, ...r])))
/** A handshake built by hand, as someone with their own client would build it. */
const byHand = (role: "initiator" | "responder", me: Keys, them?: Uint8Array, e?: Keys) => new Handshake(noble, "XKpsk3", role, {
  prologue: Uint8Array.from([...text.encode("pact/1 XKpsk3  "), ...meet]), staticKeypair: me, remoteStaticPublicKey: them, preSharedKeys: [psk], pregeneratedEphemeralKeypair: e,
} as never)

/** One try of the one in the middle against a real Mac: says whether the word they were after came out. */
function attempt() {
  const mac = newKeys(), eve = newKeys(), e = noble.dh.generateKeypair(), out: Uint8Array[] = []
  let shown: number[] | undefined
  const feed = seal({ pattern: "XKpsk3", role: "responder", me: mac, secret, meet, put: p => out.push(p), broken() {}, ready: (_, about) => { shown = about.words } })
  const first = () => { const h = byHand("initiator", eve, mac.public, e); return { h, packet: h.writeMessage(new Uint8Array(0)).packet } }
  feed(first().packet)
  const second = out[0]!
  // The words that Eve wants: those of her other line. She looks for a last message that gives the first of them here.
  const wanted = 1234
  let h = first().h, packet: Uint8Array = new Uint8Array(0), commit: Uint8Array = new Uint8Array(0)
  for (let n = 0; n < 2000 || threeOf(h.handshakeHash)[0] !== wanted; n++) {
    h = first().h
    commit = h.readMessage(second).message.slice()
    packet = h.writeMessage(text.encode(`${"n".repeat(32)}try ${n}`)).packet
  }
  assert.equal(commit.length, 32, "the Mac has only said what its bytes hash to")
  assert.equal(out.length, 1)
  feed(packet)
  assert.equal(out.length, 2, "they come once the last message is fixed")
  return shown![0] === wanted
}

test("one in the middle who tries 2,000 last messages learns nothing: the words also come from what isn't sent yet", () => {
  // One try in about 1,850 hits by chance, so it takes two hits to say that Eve chose the word.
  assert.ok(!(attempt() && attempt()))
})

test("the Mac says its bytes first, and they are the ones it promised", () => {
  const mac = newKeys(), guest = newKeys(), out: Uint8Array[] = []
  let shown: number[] | undefined, hello = ""
  const feed = seal({ pattern: "XKpsk3", role: "responder", me: mac, secret, meet, put: p => out.push(p), broken() {}, ready: (_, about) => { shown = about.words; hello = new TextDecoder().decode(about.hello) } })
  const h = byHand("initiator", guest, mac.public)
  feed(h.writeMessage(new Uint8Array(0)).packet)
  const commit = h.readMessage(out[0]!).message.slice()
  const last = h.writeMessage(text.encode(`${"n".repeat(32)}Ana`))
  feed(last.packet)
  const r = last.finished!.recv.decrypt(out[1]!)
  assert.deepEqual(sha256(r), commit)
  assert.equal(hello, "Ana")
  assert.deepEqual(shown, wordsOf(h.handshakeHash, r))
  assert.notDeepEqual(shown, threeOf(h.handshakeHash))
})

for (const [what, sends] of [["changes its mind about them", new Uint8Array(32).fill(2)], ["says too few of them", new Uint8Array(31).fill(1)]] as const) {
  test(`a Mac that ${what} breaks the line, and no words are shown`, () => {
    const mac = newKeys(), guest = newKeys(), out: Uint8Array[] = []
    let broken = 0, ready = 0
    const feed = seal({ pattern: "XKpsk3", role: "initiator", me: guest, them: mac.public, secret, meet, put: p => out.push(p), broken: () => { broken++ }, ready: () => { ready++ } })
    const h = byHand("responder", mac)
    h.readMessage(out[0]!)
    feed(h.writeMessage(sha256(new Uint8Array(32).fill(1))).packet)
    const { finished } = h.readMessage(out[1]!)
    assert.equal(ready, 0, "not before the bytes are here")
    feed(finished!.send.encrypt(sends))
    assert.deepEqual([ready, broken], [0, 1])
  })
}

test("two hundred pairings: both screens show the same three words", () => {
  for (let n = 0; n < 200; n++) {
    const line = two({ pattern: "XKpsk3" })
    line.carry()
    assert.equal(line.A.about?.words?.length, 3)
    assert.deepEqual(line.A.about.words, line.B.about!.words)
  }
})

for (const pattern of ["XKpsk3", "KK"] as const) test(`${pattern}: a handshake that isn't through 20 seconds after its first packet is over`, () => {
  const timers: { ms: number; done(): void; off: boolean }[] = []
  const later = (ms: number, done: () => void) => { const t = { ms, done, off: false }; timers.push(t); return () => { t.off = true } }
  const waiting = () => timers.filter(t => !t.off)
  const through = two({ pattern, later })
  through.carry()
  assert.equal(waiting().length, 0, "nothing waits once it is through")
  timers.length = 0
  const stuck = two({ pattern, later })
  stuck.B.feed(stuck.queue.shift()![1]) // the first packet is here, and the rest never comes
  // A browser's own line is through for the Mac with its first packet, so there only the browser still waits.
  const shaking = pattern === "KK" ? [stuck.A] : [stuck.A, stuck.B]
  assert.deepEqual(waiting().map(t => t.ms), shaking.map(() => 20_000))
  for (const t of waiting()) t.done()
  assert.deepEqual(shaking.map(side => side.broken), shaking.map(() => 1))
  stuck.carry()
  assert.equal(stuck.A.about, undefined)
})

test("whoever the Mac won't have gets no bytes to make words from", () => {
  const mac = newKeys(), guest = newKeys(), out: Uint8Array[] = []
  let ready = 0, broken = 0, shown: Uint8Array | undefined
  const feed = seal({ pattern: "XKpsk3", role: "responder", me: mac, secret, meet, admit: them => { shown = them; return false }, put: p => out.push(p), broken: () => { broken++ }, ready: () => { ready++ } })
  const h = byHand("initiator", guest, mac.public)
  feed(h.writeMessage(new Uint8Array(0)).packet)
  h.readMessage(out[0]!)
  feed(h.writeMessage(text.encode("n".repeat(32))).packet)
  assert.deepEqual([out.length, ready, broken], [1, 0, 1])
  assert.deepEqual(shown, guest.public)
})
