// A circle's invitation by email, the parts that the Mac and the pages share. The mail carries only a token that opens
// nothing. Whoever is signed in with the invited address gives a key made in their browser, and the inviting Mac
// seals a real invitation to that key. What lies in between holds the token's hash, the key and the sealed words,
// and can open none of it.
import { chacha20poly1305 } from "@noble/ciphers/chacha.js"
import { x25519 } from "@noble/curves/ed25519.js"
import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { b64, readCode, say, unb64 } from "./seal.ts"

const text = new TextEncoder()
export const MOST = 10 // addresses in one send
const ADDRESS = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/
/** The token in a mail's link: 86 signs, as a code has, and nothing but chance. */
export const TOKEN = /^[\w-]{86}$/
export const newToken = (): string => b64(crypto.getRandomValues(new Uint8Array(64)))

/** The addresses someone typed, separated by commas: trimmed, in lower case, each once.
 *  bad: the ones that aren't addresses, as they were typed. many: more than one send takes. */
export function addresses(typed: string): { to: string[] } | { bad: string[] } | { many: number } | { none: true } {
  const all = [...new Set(typed.split(/[,;\n]/).map(one => one.trim().toLowerCase()).filter(Boolean))]
  if (!all.length) return { none: true }
  const bad = all.filter(one => one.length > 254 || !ADDRESS.test(one))
  if (bad.length) return { bad }
  return all.length > MOST ? { many: all.length } : { to: all }
}

/** What to say about addresses that can't be sent to, or nothing. */
export function addressTrouble(read: ReturnType<typeof addresses>): string | undefined {
  if ("none" in read) return "Write their email address, such as sam@example.com."
  if ("bad" in read) return `${read.bad.length === 1 ? "This isn’t an email address" : "These aren’t email addresses"}: ${read.bad.map(one => one.slice(0, 60)).join(", ")}`
  if ("many" in read) return `That is ${read.many} addresses. Send to ${MOST} at a time.`
}

const keyOf = (shared: Uint8Array, once: Uint8Array, to: Uint8Array, token: string) =>
  hkdf(sha256, shared, sha256(text.encode(token)), join(text.encode("pact/1 circle by mail"), once, to), 32)
const join = (...parts: Uint8Array[]) => {
  const all = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let at = 0
  for (const part of parts) { all.set(part, at); at += part.length }
  return all
}
const NONCE = new Uint8Array(12) // each key is used once: it comes from a key pair made for this one sealing

/** A circle's real invitation, sealed so that only the holder of that key opens it, and only for this token.
 *  friend: a code of the inviting Mac's own, beside it, with which that key's browser is remembered as a friend's. */
export function sealInvitation(to: string, token: string, what: { code: string; circle: string; friend?: string }): string {
  const theirs = unb64(to), secret = x25519.utils.randomSecretKey(), once = x25519.getPublicKey(secret)
  const key = keyOf(x25519.getSharedSecret(secret, theirs), once, theirs, token)
  return b64(join(once, chacha20poly1305(key, NONCE).encrypt(text.encode(JSON.stringify(what)))))
}

/** Opened with the key it was sealed to. Nothing: it wasn't for this key and token, or isn't an invitation. */
export function openInvitation(me: { secret: string; public: string }, token: string, sealed: string): { code: string; circle: string; friend?: string } | undefined {
  try {
    const all = unb64(sealed), once = all.slice(0, 32), mine = unb64(me.public)
    const key = keyOf(x25519.getSharedSecret(unb64(me.secret), once), once, mine, token)
    const { code, circle, friend } = Object(JSON.parse(say(chacha20poly1305(key, NONCE).decrypt(all.slice(32))))) as { code?: unknown; circle?: unknown; friend?: unknown }
    return typeof code === "string" && readCode(code) && typeof circle === "string" ? { code, circle: circle.slice(0, 200), ...typeof friend === "string" && readCode(friend) && { friend } } : undefined
  } catch {
    return undefined
  }
}

/** What the page of a mailed invitation to a circle shows, from what is known. */
export type Step = "loading" | "unavailable" | "sign in" | "get pact" | "join" | "other" | "over" | "waiting" | "ready"
export function stepOf(known: {
  can?: boolean // whether invitations are mailed at this portal. undefined: not known yet
  account?: object | null // null: signed out
  macs?: number // how many of the account's Macs this browser reaches or finds. undefined: not looked yet
  end?: "other" | "over" // what accepting came to
  accepted?: boolean
  offer?: boolean // the inviting Mac's sealed invitation is here and opens
}): Step {
  if (known.can === undefined || known.account === undefined) return "loading"
  if (!known.can) return "unavailable"
  if (known.end) return known.end
  if (known.account === null) return "sign in"
  if (known.macs === undefined) return "loading"
  // Without Pact on a Mac nothing is accepted: there is nobody to come into the circle yet.
  if (known.macs === 0) return "get pact"
  if (!known.accepted) return "join"
  return known.offer ? "ready" : "waiting"
}
