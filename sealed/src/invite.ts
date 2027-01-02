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
export const MOST = limits.room.mailedAtOnce
const ADDRESS = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/
export const TOKEN = /^[\w-]{86}$/
export const newToken = (): string => b64(crypto.getRandomValues(new Uint8Array(64)))
export const hashOf = (token: string): string => hex(sha256(text.encode(token)))
/** The link of an invitation at a portal. The token comes after "#", which no server is sent. */
export const linkOf = (pages: string, token: string): string => `${pages}#invite=${token}`

export function addresses(typed: string): { to: string[] } | { bad: string[] } | { many: number } | { none: true } {
  const all = [...new Set(typed.split(/[,;\n]/).map(one => one.trim().toLowerCase()).filter(Boolean))]
  if (!all.length) return { none: true }
  const bad = all.filter(one => one.length > 254 || !ADDRESS.test(one))
  if (bad.length) return { bad }
  return all.length > MOST ? { many: all.length } : { to: all }
}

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

export type Card = { name: string; avatar?: "fire" | "water" | "grass"; circle?: string; rooms?: number; second?: { cents: number; currency: string } } // circle: what the rooms are called, together. rooms: how many, when more than one

/** The names of rooms in one line that fits where one name does. */
export function roomsSaid(names: string[], most = 60): string {
  for (let n = names.length; n > 1; n--) {
    const said = n === names.length ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : `${names.slice(0, n).join(", ")} and ${names.length - n} more`
    if ([...said].length <= most) return said
  }
  if (names.length < 2) return names[0] ?? ""
  const rest = ` and ${names.length - 1} more`
  return `${[...names[0]!].slice(0, most - rest.length).join("")}${rest}`
}

const cardKey = (token: string) => hkdf(sha256, text.encode(token), undefined, text.encode("pact/1 card"), 32)
const cut = (value: unknown, most: number) => (typeof value === "string" ? [...value.replace(/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")].slice(0, most).join("").trim() : "")

export const sealCard = (token: string, card: Card): string => b64(chacha20poly1305(cardKey(token), NONCE).encrypt(text.encode(JSON.stringify(card))))

export function openCard(token: string, sealed: string): Card | undefined {
  try {
    const { name, avatar, circle, rooms, second } = Object(JSON.parse(say(chacha20poly1305(cardKey(token), NONCE).decrypt(unb64(sealed))))) as Record<string, unknown>
    const asks = Object(second) as { cents?: unknown; currency?: unknown }
    return {
      name: cut(name, 60) || "Someone",
      ...(avatar === "fire" || avatar === "water" || avatar === "grass") && { avatar },
      ...cut(circle, 60) && { circle: cut(circle, 60), ...Number.isSafeInteger(rooms) && (rooms as number) > 1 && { rooms: rooms as number } },
      ...Number.isSafeInteger(asks.cents) && (asks.cents as number) >= 0 && typeof asks.currency === "string" && /^[A-Z]{3}$/.test(asks.currency) && { second: { cents: asks.cents as number, currency: asks.currency } },
    }
  } catch {
    return undefined
  }
}

const wayKey = (shared: Uint8Array, once: Uint8Array, to: Uint8Array, about: string) =>
  hkdf(sha256, shared, sha256(text.encode(about)), join(text.encode("pact/1 way"), once, to), 32)

export function sealTo(to: string, about: string, what: unknown): string {
  const theirs = unb64(to), secret = x25519.utils.randomSecretKey(), once = x25519.getPublicKey(secret)
  return b64(join(once, chacha20poly1305(wayKey(x25519.getSharedSecret(secret, theirs), once, theirs, about), NONCE).encrypt(text.encode(JSON.stringify(what)))))
}

export function openWith(me: { secret: string; public: string }, about: string, sealed: string): Record<string, unknown> | undefined {
  try {
    const all = unb64(sealed), once = all.slice(0, 32), mine = unb64(me.public)
    const got: unknown = JSON.parse(say(chacha20poly1305(wayKey(x25519.getSharedSecret(unb64(me.secret), once), once, mine, about), NONCE).decrypt(all.slice(32))))
    return got && typeof got === "object" && !Array.isArray(got) ? got as Record<string, unknown> : undefined
  } catch {
    return undefined
  }
}

export type Way = { meet: string; mac: string; name: string; use: "friend" | "second" }
export const wayAbout = (tie: string, use: string): string => `${use} ${tie}`
export function readWay(me: { secret: string; public: string }, tie: string, use: "friend" | "second", sealed: string): Way | undefined {
  const got = openWith(me, wayAbout(tie, use), sealed)
  if (!got || typeof got.meet !== "string" || !/^[\w-]{22}$/.test(got.meet) || typeof got.mac !== "string" || !/^[\w-]{43}$/.test(got.mac)) return undefined
  return { meet: got.meet, mac: got.mac, name: cut(got.name, 60), use }
}
export function readCircleWay(me: { secret: string; public: string }, tie: string, sealed: string): { codes: string[]; circle: string } | undefined {
  const got = openWith(me, wayAbout(tie, "circle"), sealed)
  const more = Array.isArray(got?.more) ? got.more : []
  const codes = [got?.code, ...more].filter((code): code is string => typeof code === "string" && !!readCode(code))
  return got && codes.length && typeof got.circle === "string" ? { codes, circle: cut(got.circle, 200) } : undefined
}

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

export type Seen = { state: "open" | "confirmed" | "declined"; card?: Card; circle: boolean; second: boolean; link: boolean; fits: boolean; self: boolean; tie?: string }

export type Step = "loading" | "unavailable" | "sign in" | "over" | "other" | "self" | "card" | "declined" | "done"
export function stepOf(known: {
  can?: boolean // whether there are invitations at this portal. undefined: not known yet
  account?: object | null // null: signed out
  seen?: Seen | "over" // what the place in between said of it. undefined: not asked yet
  declined?: boolean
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

export function circleStep(known: { macs?: number; offer?: boolean }): "loading" | "get pact" | "waiting" | "ready" {
  if (known.macs === undefined) return "loading"
  if (known.macs === 0) return "get pact"
  return known.offer ? "ready" : "waiting"
}
