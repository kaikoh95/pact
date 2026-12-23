// Ed25519 and SHA-256, from noble, so the same code runs in Node and in a browser.
import { ed25519 } from "@noble/curves/ed25519.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { canon } from "./canon.ts"
import type { Hex, Print } from "./types.ts"

const utf8 = new TextEncoder()

export function toHex(bytes: Uint8Array): Hex {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")
}

function fromHex(hex: Hex, bytes: number): Uint8Array {
  if (typeof hex !== "string" || hex.length !== bytes * 2 || !/^[0-9a-f]*$/.test(hex)) throw new Error("not hex of the right length")
  return Uint8Array.from({ length: bytes }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16))
}

export function hash(what: unknown): Hex {
  return toHex(sha256(utf8.encode(canon(what))))
}

export function newKeys(seed: Uint8Array): { key: Hex; secret: Hex } {
  if (seed.length !== 32) throw new Error("a key needs 32 random bytes")
  return { key: toHex(ed25519.getPublicKey(seed)), secret: toHex(seed) }
}

/** The salt's length goes first, so no contents can pose as part of a salt. */
export function print(contents: string | Uint8Array, salt: string): Print {
  const head = utf8.encode(salt)
  const body = typeof contents === "string" ? utf8.encode(contents) : contents
  const length = utf8.encode(`${head.length}:`)
  const all = new Uint8Array(length.length + head.length + body.length)
  all.set(length)
  all.set(head, length.length)
  all.set(body, length.length + head.length)
  return toHex(sha256(all))
}

export function sign(what: unknown, secret: Hex): Hex {
  return toHex(ed25519.sign(utf8.encode(canon(what)), fromHex(secret, 32)))
}

export function signed(what: unknown, sig: Hex, key: Hex): boolean {
  try {
    // zip215 off: strict RFC 8032, so a small-order key can't vouch for anything
    return ed25519.verify(fromHex(sig, 64), utf8.encode(canon(what)), fromHex(key, 32), { zip215: false })
  } catch {
    return false
  }
}
