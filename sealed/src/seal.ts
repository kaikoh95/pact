// What a Mac and one paired browser say to each other, sealed so that whoever passes it on can only pass it on.
// Pairing is Noise XKpsk3: the browser already has the Mac's key and a secret, both from the code on the Mac's screen.
// Every line after that is Noise KK: both already have each other's key. A new line has new keys, so nothing from an old one works.
import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { Handshake, noble, type Keys } from "./noise.ts"
export { newKeys, type Keys } from "./noise.ts"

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

/** Three numbers from 0 to 2047, from the first 33 bits. Whoever sits in between can't make both screens show the same ones. */
export function threeOf(hash: Uint8Array): [number, number, number] {
  const n = hash[0]! * 2 ** 25 + hash[1]! * 2 ** 17 + hash[2]! * 2 ** 9 + hash[3]! * 2 + (hash[4]! >> 7)
  return [Math.floor(n / 2 ** 22), Math.floor(n / 2 ** 11) % 2048, n % 2048]
}

// Every sealed message starts with one byte: which kind it is, and whether more of the same is to come.
export type Kind = 0 | 1 | 2 | 3 // 0 the line's words, 1 pieces of files, 2 live pictures, 3 how to connect directly
const PIECE = 32_768, MORE = 128

export type Sealed = {
  send(kind: Kind, data: Uint8Array | string): void
  onmessage: (kind: Kind, data: Uint8Array) => void
  onclose: () => void // once, however the line ends
  close(): void
}

/** Runs one side of a handshake over a line that carries packets, and then seals everything. Returns where packets go in. */
export function seal(o: {
  pattern: "XKpsk3" | "KK"; role: "initiator" | "responder"; me: Keys; them?: Uint8Array; secret?: Uint8Array
  meet: Uint8Array; who?: string; hello?: Uint8Array
  most?: number // the longest message taken from the other side, in bytes
  put(packet: Uint8Array): void
  broken(): void // the line is over: whatever carried it can be closed
  ready(line: Sealed, about: { them: Uint8Array; hello: Uint8Array; hash: Uint8Array }): void
}): (packet: Uint8Array) => void {
  const h = new Handshake(noble, o.pattern, o.role, {
    prologue: join(text.encode(`pact/1 ${o.pattern} ${o.who ?? ""} `), o.meet),
    staticKeypair: o.me,
    remoteStaticPublicKey: o.them,
    preSharedKeys: o.secret && [pskOf(o.secret)],
  })
  const most = o.most ?? 16 * 1024 * 1024
  let state: ReturnType<typeof h._split> = null, dead = false
  // The pieces of the one message that is on its way. The other end sends a message whole before the next.
  let held: { kind: Kind; pieces: Uint8Array[] } | undefined

  function end() {
    if (dead) return
    dead = true
    held = undefined
    o.broken()
    line.onclose()
  }

  const line: Sealed = {
    onmessage: () => {},
    onclose: () => {},
    send(kind, data) {
      if (dead || !state) return
      const all = typeof data === "string" ? text.encode(data) : data
      for (let at = 0; at === 0 || at < all.length; at += PIECE) {
        o.put(state.send.encrypt(join(Uint8Array.of(kind | (at + PIECE < all.length ? MORE : 0)), all.subarray(at, at + PIECE))))
      }
    },
    close: end,
  }

  function finish(split: typeof state, hello: Uint8Array) {
    if (!split) return
    state = split
    o.ready(line, { them: h.remoteStaticPublicKey!, hello, hash: h.handshakeHash })
  }
  function step() {
    const last = h.stepIndex === h.pattern.messages.length - 1
    const wrote = h.writeMessage(last && o.hello ? o.hello : new Uint8Array(0))
    o.put(wrote.packet)
    finish(wrote.finished, new Uint8Array(0))
  }

  /** A transport packet, opened. A whole message once its last piece is in. */
  function open(packet: Uint8Array): [Kind, Uint8Array] | undefined {
    const plain = state!.recv.decrypt(packet)
    if (!plain.length || plain[0]! & ~(MORE | 3)) throw new Error("not ours")
    const kind = (plain[0]! & 3) as Kind, more = !!(plain[0]! & MORE), piece = plain.subarray(1)
    if (held && held.kind !== kind) throw new Error("in the middle of another")
    // Only a full piece may say that more is to come, or a message could be endless pieces of nothing.
    if (more && piece.length !== PIECE) throw new Error("not a full piece")
    if ((held?.pieces.length ?? 0) * PIECE + piece.length > most) throw new Error("too long")
    if (more) {
      if (held) held.pieces.push(piece)
      else held = { kind, pieces: [piece] }
      return
    }
    const before = held
    held = undefined
    return [kind, before ? join(...before.pieces, piece) : piece]
  }

  if (o.role === "initiator") step()

  return packet => {
    if (dead) return
    let got: [Kind, Uint8Array] | undefined
    try {
      if (state) got = open(packet)
      else {
        const read = h.readMessage(packet)
        if (read.finished) finish(read.finished, read.message.slice())
        else step()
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
  }
}
