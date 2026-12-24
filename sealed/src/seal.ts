// What a Mac and one paired browser say to each other, sealed so that whoever passes it on can only pass it on.
// Pairing is Noise XKpsk3: the browser already has the Mac's key and a secret, both from the code on the Mac's screen.
// Every line after that is Noise KK: both already have each other's key. A new line has new keys, so nothing from an old one works.
import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { Handshake, noble, type Keys } from "./noise.ts"
export { newKeys, type Keys } from "./noise.ts"
import { words } from "./words.ts"

const text = new TextEncoder()
export const b64 = (b: Uint8Array) => btoa(Array.from(b, n => String.fromCharCode(n)).join("")).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
export const unb64 = (s: string) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0))
export const say = (b: Uint8Array) => new TextDecoder().decode(b)

function join(...all: Uint8Array[]) {
  const out = new Uint8Array(all.reduce((n, a) => n + a.length, 0))
  let at = 0
  for (const a of all) { out.set(a, at); at += a.length }
  return out
}

/** The code on the Mac's screen: its meeting point (16 bytes), its key (32) and a secret that works once (16). */
export type Code = { meet: Uint8Array; mac: Uint8Array; secret: Uint8Array }
export const writeCode = (c: Code) => b64(join(c.meet, c.mac, c.secret))
export function readCode(s: string): Code | null {
  if (!/^[\w-]{86}$/.test(s)) return null
  const b = unb64(s)
  return b64(b) === s ? { meet: b.slice(0, 16), mac: b.slice(16, 48), secret: b.slice(48) } : null
}

/** What the meeting point gets to let the browser in. It tells nothing about the secret, or about any key. */
export const passOf = (secret: Uint8Array) => b64(hkdf(sha256, secret, undefined, text.encode("pact/1 pass"), 32))
const pskOf = (secret: Uint8Array) => hkdf(sha256, secret, undefined, text.encode("pact/1 pair"), 32)
export const printOf = (pass: string) => b64(sha256(text.encode(pass)))
/** A Mac's meeting point is named after its meeting key. */
export const meetOf = (key: Uint8Array) => sha256(key).slice(0, 16)

/**
 * Three numbers from 0 to 2047, from the first 33 bits. Whoever sits in between can't make both screens show the same
 * ones: what they come from also holds 32 bytes that nobody knows before the last message of the handshake has gone,
 * so trying one last message after another finds nothing.
 */
export function threeOf(hash: Uint8Array): [number, number, number] {
  // a 32-bit number for each, so no word comes up more often than another by as much as one in a million
  const at = (from: number) => new DataView(hash.buffer, hash.byteOffset).getUint32(from) % words.length
  return [at(0), at(4), at(8)]
}

// Every sealed message starts with one byte: which kind it is, and whether more of the same is to come.
// Or it says how far the other side's packets have been read: then come the bytes read so far and the end of
// the packet that got there, which only whoever has that packet can give back.
//
// So neither side ever has more than WINDOW on its way. Whatever carries the packets can't be filled up.
export type Kind = 0 | 1 | 2 | 3 | 4 // 0 the line's words, 1 pieces of files, 2 live pictures, 3 how to connect directly, 4 sound
// A message goes in pieces of one packet each. How big is the sender's choice, piece by piece: smaller ones let
// sound through sooner on a slow line. Only the last may be smaller than SMALLEST, or a message could be endless
// pieces of nothing.
export const PIECE = 32_768 // the most in one piece, and what is sent unless the sender says less
export const SMALLEST = 4096
const MORE = 128, ACK = 64, SOUND = 4
export const WINDOW = 1024 * 1024 // the most sent on a line and not yet read at the other end
export const STUCK = 30_000 // a line on which nothing is read for this long is over
const SHAKING = 20_000 // and so is one whose handshake takes this long
const TELL = 65_536 // how much is read before it is said, if no message ends first
// While what is sent is paced, less may be on its way, so that a sound never waits behind much. It is more than TELL and
// a piece, or the other end would not yet have said what it read and nothing more could be sent.
const PACED_WINDOW = 96 * 1024
const MOST_WAITING = 8 * WINDOW // beyond this the other end asks and doesn't read, and the line is over
const PROOF = 16

export type Sealed = {
  send(kind: Kind, data: Uint8Array | string): void
  onmessage: (kind: Kind, data: Uint8Array) => void
  onclose: () => void // once, however the line ends
  close(): void
  piece: number // how much of a message goes in one packet from here on, from SMALLEST to PIECE
  pace: number // bits a second to which all but sound is spread out, as during a call. 0: as fast as it can go
  readonly behind: boolean // the other end hasn't read enough to be sent all there is
  ondrain: () => void // everything there was is on its way
}

/** Runs one side of a handshake over a line that carries packets, and then seals everything. Returns where packets go in. */
export function seal(o: {
  pattern: "XKpsk3" | "KK"; role: "initiator" | "responder"; me: Keys; them?: Uint8Array; secret?: Uint8Array
  meet: Uint8Array; who?: string; hello?: Uint8Array
  most?: number // the longest message taken from the other side, in bytes
  later?(ms: number, done: () => void): () => void
  admit?(them: Uint8Array): boolean // a pairing's answering side: whether this key may go on. Asked before `r` leaves
  now?(): number // ms
  put(packet: Uint8Array): void
  broken(): void // the line is over: whatever carried it can be closed
  // words: only a pairing has them, for both people to compare.
  ready(line: Sealed, about: { them: Uint8Array; hello: Uint8Array; words?: [number, number, number] }): void
}): (packet: Uint8Array) => void {
  const h = new Handshake(noble, o.pattern, o.role, {
    prologue: join(text.encode(`pact/1 ${o.pattern} ${o.who ?? ""} `), o.meet),
    staticKeypair: o.me,
    remoteStaticPublicKey: o.them,
    preSharedKeys: o.secret && [pskOf(o.secret)],
  })
  const most = o.most ?? 16 * 1024 * 1024
  let state: ReturnType<typeof h._split> = null, dead = false
  // In a pairing the side that shows the code holds back `r`: it says what `r` hashes to in its handshake message, and
  // `r` itself as its first sealed packet, once the other side's last message is fixed. `commit` is that hash.
  const pairing = o.pattern === "XKpsk3"
  const r = pairing && o.role === "responder" ? crypto.getRandomValues(new Uint8Array(32)) : undefined
  let commit: Uint8Array | undefined, awaited = false // awaited: the handshake is through, and `r` is still to come
  let shaking: (() => void) | undefined
  // The pieces of the one message that is on its way. The other end sends a message whole before the next,
  // but for sound that fits in one piece, which may come in between so that nothing long holds it up.
  let held: { kind: Kind; pieces: Uint8Array[]; length: number } | undefined
  const later = o.later ?? ((ms: number, done: () => void) => {
    const timer = setTimeout(done, ms) as unknown as { unref?(): void }
    timer.unref?.()
    return () => clearTimeout(timer as unknown as number)
  })
  // Going out: what waits, and what is on its way. Coming in: what has been read, and how much of it has been said.
  const waiting: { kind: Kind; all: Uint8Array; at: number }[] = []
  const flying: { end: number; proof: Uint8Array }[] = []
  let queued = 0, sent = 0, taken = 0, read = 0, said = 0 // taken: read at the other end
  let stuck: (() => void) | undefined
  let size = PIECE
  const now = o.now ?? Date.now
  let rate = 0, due = 0 // the pace, and when the next piece that keeps to it may leave
  let resting: (() => void) | undefined

  function end() {
    if (dead) return
    dead = true
    held = undefined
    shaking?.()
    waiting.length = flying.length = 0
    stuck?.()
    resting?.()
    o.broken()
    line.onclose()
  }

  const line: Sealed = {
    onmessage: () => {},
    onclose: () => {},
    ondrain: () => {},
    get behind() { return waiting.length > 0 },
    get piece() { return size },
    set piece(bytes) { size = Math.min(PIECE, Math.max(SMALLEST, Math.floor(bytes) || PIECE)) },
    get pace() { return rate },
    set pace(bits) {
      rate = bits > 0 ? bits : 0
      due = 0
      resting?.()
      resting = undefined
      resume()
    },
    send(kind, data) {
      if (dead || !state) return
      const all = typeof data === "string" ? text.encode(data) : data.slice()
      if (queued > MOST_WAITING) return end()
      // Short sound goes ahead of all but the sound said before it. Short is what no later size of piece can split,
      // as a sound in two pieces in the middle of another message would end the line.
      const short = kind === SOUND && all.length <= SMALLEST
      waiting.splice(short ? waiting.findLastIndex(one => one.kind === SOUND) + 1 : waiting.length, 0, { kind, all, at: 0 })
      queued += all.length
      pump()
    },
    close: end,
  }

  /** As many pieces as the other end has room for, one after the other. Every piece of every message leaves here. */
  function pump() {
    while (!dead && waiting.length) {
      // Sound that fits in a piece waits for nothing but a window that is full to the brim.
      const one = waiting[0]!, spread = rate && !(one.kind === SOUND && one.all.length <= SMALLEST)
      if (sent - taken >= (spread ? PACED_WINDOW : WINDOW)) break
      if (spread && due > now()) {
        resting ??= later(due - now(), () => { resting = undefined; resume() })
        break
      }
      const more = one.at + size < one.all.length
      const plain = join(Uint8Array.of(one.kind | (more ? MORE : 0)), one.all.subarray(one.at, one.at + size))
      const packet = state!.send.encrypt(plain)
      one.at += size
      queued -= plain.length - 1
      if (!more) waiting.shift()
      sent += plain.length
      if (spread) due = Math.max(due, now()) + plain.length * 8000 / rate
      flying.push({ end: sent, proof: packet.slice(-PROOF) })
      stuck ??= later(STUCK, end)
      o.put(packet)
    }
  }

  /** Sends what there is room for, and says so if that was everything that waited. */
  function resume() {
    if (!waiting.length) return
    pump()
    if (!waiting.length && !dead) line.ondrain()
  }

  /** The other end has read up to here. Only what was really sent can be. */
  function acked(body: Uint8Array) {
    if (body.length !== 8 + PROOF) throw new Error("not ours")
    const upTo = new DataView(body.buffer, body.byteOffset).getFloat64(0)
    const at = flying.findIndex(one => one.end === upTo)
    if (at < 0 || flying[at]!.proof.some((b, i) => b !== body[8 + i])) throw new Error("not read")
    flying.splice(0, at + 1)
    taken = upTo
    stuck?.()
    stuck = flying.length ? later(STUCK, end) : undefined
    resume()
  }

  /** Says how far this end has read: when a message is complete, and on the way through a long one. */
  function ack(packet: Uint8Array, complete: boolean) {
    if (dead || !complete && read - said < TELL) return
    said = read
    const body = new Uint8Array(1 + 8 + PROOF)
    body[0] = ACK
    new DataView(body.buffer).setFloat64(1, read)
    body.set(packet.subarray(packet.length - PROOF), 9)
    o.put(state!.send.encrypt(body))
  }

  function through(hello: Uint8Array, r?: Uint8Array) {
    shaking?.()
    const words = r && threeOf(sha256(join(text.encode("pact/1 words"), h.handshakeHash, r)))
    o.ready(line, { them: h.remoteStaticPublicKey!, hello, words })
  }
  function step() {
    const last = h.stepIndex === h.pattern.messages.length - 1
    // Only a pairing's messages carry anything: the hash of `r`, then bytes of the other side's own and what it says of itself.
    const payload = !pairing ? new Uint8Array(0)
      : r ? sha256(r)
      : last ? join(crypto.getRandomValues(new Uint8Array(32)), o.hello ?? new Uint8Array(0))
      : new Uint8Array(0)
    const wrote = h.writeMessage(payload)
    o.put(wrote.packet)
    if (!wrote.finished) return
    state = wrote.finished
    if (pairing) awaited = true
    else through(new Uint8Array(0))
  }

  /** A packet of the handshake, or the `r` that ends a pairing's. */
  function shake(packet: Uint8Array) {
    if (awaited) {
      const theirs = state!.recv.decrypt(packet)
      if (theirs.length !== 32 || sha256(theirs).some((b, i) => b !== commit![i])) throw new Error("not what was promised")
      awaited = false
      return through(new Uint8Array(0), theirs)
    }
    const got = h.readMessage(packet)
    if (!got.finished) {
      if (pairing && !r) commit = got.message.slice()
      return step()
    }
    state = got.finished
    if (!pairing) return through(new Uint8Array(0))
    if (got.message.length < 32 || o.admit && !o.admit(h.remoteStaticPublicKey!)) throw new Error("not one to go on with")
    o.put(state.send.encrypt(r!))
    through(got.message.slice(32), r)
  }

  /** A transport packet, opened. A whole message once its last piece is in. */
  function open(packet: Uint8Array): [Kind, Uint8Array] | undefined {
    const plain = state!.recv.decrypt(packet)
    if (plain[0] === ACK) return void acked(plain.subarray(1))
    const kind = (plain[0]! & 7) as Kind, more = !!(plain[0]! & MORE), piece = plain.subarray(1)
    if (!plain.length || plain[0]! & ~(MORE | 7) || kind > SOUND) throw new Error("not ours")
    const between = !!held && held.kind !== kind && kind === SOUND && !more
    if (held && held.kind !== kind && !between) throw new Error("in the middle of another")
    if (more && (piece.length < SMALLEST || piece.length > PIECE)) throw new Error("not a piece")
    const length = (between ? 0 : held?.length ?? 0) + piece.length
    if (length > most) throw new Error("too long")
    if (more) {
      if (held) { held.pieces.push(piece); held.length = length }
      else held = { kind, pieces: [piece], length }
      read += plain.length
      ack(packet, false)
      return
    }
    const before = between ? undefined : held
    if (!between) held = undefined
    read += plain.length
    return [kind, before ? join(...before.pieces, piece) : piece]
  }

  const clock = () => { shaking ??= later(SHAKING, end) }
  clock() // for whoever answers too: a line that comes and says nothing is over after as long
  if (o.role === "initiator") step()

  return packet => {
    if (dead) return
    let got: [Kind, Uint8Array] | undefined
    try {
      if (state && !awaited) got = open(packet)
      else {
        clock()
        shake(packet)
      }
    } catch {
      return end() // changed, repeated, left out or in another order: the line is over
    }
    if (!got) return
    try {
      line.onmessage(...got)
    } catch (error) {
      // A fault in whoever listens is not the line's. Its words could hold what was said, so only its kind is printed.
      console.error(`Pact: a sealed message couldn't be used: ${error instanceof Error ? error.name : "unknown"}`)
    }
    ack(packet, true) // once it has been dealt with, so that a slow listener is sent no faster than it can follow
  }
}
