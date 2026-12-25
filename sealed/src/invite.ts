// Pact's one invitation, the parts that the Mac and the pages share. Whoever confirms one is a friend of whoever sent
// it, and may besides be asked into a circle or to say a second yes. A link carries a token that opens nothing but
// the invitation's card. What lies in between (the place that mails and keeps invitations) holds the token's hash,
// hashes of accounts, public keys and sealed words, and can open none of it.
//
// Three things are sealed. The card, with the token: who invites, and to what. Who confirmed, by the place in
// between, to a key of the inviting Mac: the address and name of the account, which only that place can vouch for.
// A way, by the inviting Mac, to one key of a browser of that account: where the Mac is and what the key is for,
// or a circle's real invitation.
import { limits, shown } from "../../engine/src/limits.ts"
import { gcm } from "@noble/ciphers/aes.js"
import { chacha20poly1305 } from "@noble/ciphers/chacha.js"
import { ed25519, x25519 } from "@noble/curves/ed25519.js"
import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { b64, readCode, say, unb64 } from "./seal.ts"

const text = new TextEncoder()
const hex = (bytes: Uint8Array) => Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("")
export const MOST = limits.room.mailedAtOnce // addresses in one send, from limits.json
const ADDRESS = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/
/** The token in an invitation's link: 86 signs, and nothing but chance. */
export const TOKEN = /^[\w-]{86}$/
export const newToken = (): string => b64(crypto.getRandomValues(new Uint8Array(64)))
/** What the place in between names an invitation by: it never keeps the token. */
export const hashOf = (token: string): string => hex(sha256(text.encode(token)))
/** The link of an invitation at a portal. The token comes after "#", which no server is sent. */
export const linkOf = (pages: string, token: string): string => `${pages}#invite=${token}`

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
  if ("many" in read) return `That is ${read.many} addresses. Send to ${shown(MOST)} at a time.`
}

const join = (...parts: Uint8Array[]) => {
  const all = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let at = 0
  for (const part of parts) { all.set(part, at); at += part.length }
  return all
}
const NONCE = new Uint8Array(12) // every key here is used once

// ---------- The card ----------

/** What the invited person is shown before they confirm. name: who invites, as their Pact calls them. avatar: their
 *  Pact's. circle: its name, if they are asked into one. second: above what amount their yes is asked. */
export type Card = { name: string; avatar?: "fire" | "water" | "grass"; circle?: string; second?: { cents: number; currency: string } }

const cardKey = (token: string) => hkdf(sha256, text.encode(token), undefined, text.encode("pact/1 card"), 32)
const cut = (value: unknown, most: number) => (typeof value === "string" ? [...value.replace(/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")].slice(0, most).join("").trim() : "")

/** Sealed with the token, which only the link holds. */
export const sealCard = (token: string, card: Card): string => b64(chacha20poly1305(cardKey(token), NONCE).encrypt(text.encode(JSON.stringify(card))))

/** The card, as the holder of the link reads it. Nothing: it wasn't sealed with this token, or isn't a card. */
export function openCard(token: string, sealed: string): Card | undefined {
  try {
    const { name, avatar, circle, second } = Object(JSON.parse(say(chacha20poly1305(cardKey(token), NONCE).decrypt(unb64(sealed))))) as Record<string, unknown>
    const asks = Object(second) as { cents?: unknown; currency?: unknown }
    return {
      name: cut(name, 60) || "Someone",
      ...(avatar === "fire" || avatar === "water" || avatar === "grass") && { avatar },
      ...cut(circle, 60) && { circle: cut(circle, 60) },
      ...Number.isSafeInteger(asks.cents) && (asks.cents as number) >= 0 && typeof asks.currency === "string" && /^[A-Z]{3}$/.test(asks.currency) && { second: { cents: asks.cents as number, currency: asks.currency } },
    }
  } catch {
    return undefined
  }
}

// ---------- A way: from the inviting Mac to one key ----------

const wayKey = (shared: Uint8Array, once: Uint8Array, to: Uint8Array, about: string) =>
  hkdf(sha256, shared, sha256(text.encode(about)), join(text.encode("pact/1 way"), once, to), 32)

/** Sealed so that only the holder of that key opens it, and only as what it is about. */
export function sealTo(to: string, about: string, what: unknown): string {
  const theirs = unb64(to), secret = x25519.utils.randomSecretKey(), once = x25519.getPublicKey(secret)
  return b64(join(once, chacha20poly1305(wayKey(x25519.getSharedSecret(secret, theirs), once, theirs, about), NONCE).encrypt(text.encode(JSON.stringify(what)))))
}

/** Opened with the key it was sealed to. Nothing: it wasn't for this key, or was about something else. */
export function openWith(me: { secret: string; public: string }, about: string, sealed: string): Record<string, unknown> | undefined {
  try {
    const all = unb64(sealed), once = all.slice(0, 32), mine = unb64(me.public)
    const got: unknown = JSON.parse(say(chacha20poly1305(wayKey(x25519.getSharedSecret(unb64(me.secret), once), once, mine, about), NONCE).decrypt(all.slice(32))))
    return got && typeof got === "object" && !Array.isArray(got) ? got as Record<string, unknown> : undefined
  } catch {
    return undefined
  }
}

/** What a browser's key is let in for at the inviting Mac: where that Mac is, whose it is, and as what. */
export type Way = { meet: string; mac: string; name: string; use: "friend" | "second" }
export const wayAbout = (tie: string, use: string): string => `${use} ${tie}`
export function readWay(me: { secret: string; public: string }, tie: string, use: "friend" | "second", sealed: string): Way | undefined {
  const got = openWith(me, wayAbout(tie, use), sealed)
  if (!got || typeof got.meet !== "string" || !/^[\w-]{22}$/.test(got.meet) || typeof got.mac !== "string" || !/^[\w-]{43}$/.test(got.mac)) return undefined
  return { meet: got.meet, mac: got.mac, name: cut(got.name, 60), use }
}
/** A circle's real invitation, as it comes to the key that asked for it. */
export function readCircleWay(me: { secret: string; public: string }, tie: string, sealed: string): { code: string; circle: string } | undefined {
  const got = openWith(me, wayAbout(tie, "circle"), sealed)
  return got && typeof got.code === "string" && readCode(got.code) && typeof got.circle === "string" ? { code: got.code, circle: cut(got.circle, 200) } : undefined
}

// ---------- Who confirmed: from the place in between to the inviting Mac ----------

/** The account that confirmed, as the place that checked its sign-in says. sig: that place's signature, if it signs. */
export type Who = { address: string; name: string; sig: string }

export function openWho(me: { secret: string; public: string }, sealed: string): Who | undefined {
  try {
    const all = unb64(sealed), once = all.slice(0, 32), mine = unb64(me.public)
    const key = hkdf(sha256, x25519.getSharedSecret(unb64(me.secret), once), join(once, mine), text.encode("pact/1 who"), 32)
    const { address, name, sig } = Object(JSON.parse(say(gcm(key, NONCE).decrypt(all.slice(32))))) as Record<string, unknown>
    if (typeof address !== "string" || address.length > 254 || !ADDRESS.test(address) || address !== address.toLowerCase()) return undefined
    // The name is checked as it was signed, and cut for showing by whoever shows it.
    return { address, name: typeof name === "string" ? name : "", sig: typeof sig === "string" ? sig : "" }
  } catch {
    return undefined
  }
}

/** Whether the place in between signed these lines. by: its public key, as the portal names it. Without one nothing
 *  is signed there, and its word is taken as it is: whoever can write its rows could then make up who confirmed. */
export function vouched(by: string | undefined, sig: unknown, ...lines: string[]): boolean {
  if (by === undefined) return true
  try {
    return typeof sig === "string" && /^[\w-]{86}$/.test(sig) && ed25519.verify(unb64(sig), text.encode(lines.join("\n")), unb64(by))
  } catch {
    return false
  }
}
// ---------- What the one page of an invitation shows ----------

/** What the place in between says of an invitation to whoever holds its link, signed in. */
export type Seen = { state: "open" | "confirmed" | "declined"; card?: Card; circle: boolean; second: boolean; link: boolean; fits: boolean; self: boolean; tie?: string }

/** card: what they are asked, with Confirm and Decline. done: confirmed. The circle's part of "done" is circleStep. */
export type Step = "loading" | "unavailable" | "sign in" | "over" | "other" | "self" | "card" | "declined" | "done"
export function stepOf(known: {
  can?: boolean // whether there are invitations at this portal. undefined: not known yet
  account?: object | null // null: signed out
  seen?: Seen | "over" // what the place in between said of it. undefined: not asked yet
  declined?: boolean // they pressed Decline here
}): Step {
  if (known.can === undefined || known.account === undefined) return "loading"
  if (!known.can) return "unavailable"
  if (known.account === null) return "sign in"
  if (known.seen === undefined) return "loading"
  if (known.seen === "over" || !known.seen.card) return "over"
  if (known.seen.self) return "self"
  if (known.declined || known.seen.state === "declined") return "declined"
  if (!known.seen.fits) return "other"
  // Nothing is theirs before they confirm, whatever a page before this one did.
  return known.seen.state === "confirmed" && known.seen.tie !== undefined ? "done" : "card"
}

/** Confirmed, and asked into a circle: a circle is Pacts working together, so their own Mac joins. get pact: none of
 *  theirs is found. waiting: the inviting Mac hasn't handed over the circle's invitation yet. ready: it is here. */
export function circleStep(known: { macs?: number; offer?: boolean }): "loading" | "get pact" | "waiting" | "ready" {
  if (known.macs === undefined) return "loading"
  if (known.macs === 0) return "get pact"
  return known.offer ? "ready" : "waiting"
}
