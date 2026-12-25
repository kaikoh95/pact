// The invitations this Mac's person made, and what the place that keeps them says became of each. That place is
// asked as this Mac's account and answers with hashes, public keys and sealed words. What it says about who confirmed
// is opened here with this Mac's own key, and, where the portal names that place's public key, taken only if signed.
//
// The rules, which the rest follows: nothing is granted before the invited person confirmed. An invitation that was
// mailed is theirs only if the address that confirmed is the one it was mailed to. One that was a link is anybody's
// who holds it, so its person is asked first: "let them in?". A browser's keys count only if they were left under the
// account that confirmed.
import { openWho, vouched, type Who } from "../../sealed/src/invite.ts"
import type { Id } from "../../engine/src/types.ts"

/** An invitation made here. id: its token's hash, by which the place that keeps it names it. to: the address it was
 *  mailed to. Without one it is a link. circle, second: what it asks besides being a friend. sent: nobody answered
 *  yet. asks: someone confirmed a link, and this Mac's person is asked. accepted, declined: for the list to say so. */
export type InviteKept = { id: string; token: string; at: number; until: number; to?: string; circle?: Id; second?: number; state: "sent" | "asks" | "accepted" | "declined"; them?: string; tie?: string; name?: string; address?: string }
export type Row = { code: string; state: "open" | "confirmed" | "declined"; them?: string }
export type Left = { use: "friend" | "second" | "circle"; key: string; print?: string; sign?: string; way: boolean; seen: number }
export type Tie = { id: string; them: string; who?: Who; devices: Left[] }
export type Look = { invitations: Row[]; ties: Tie[] }

const KEY = /^[\w-]{43}$/, HEX = /^[a-f0-9]{64}$/, UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

/** What that place answered, with everything left out that isn't well formed, can't be opened with this Mac's key, or
 *  isn't signed where a signature is asked for. owner: this Mac's own account. by: that place's public key, if the portal names one. */
export function readLook(said: unknown, o: { me: { secret: string; public: string }; owner: string; by?: string | undefined }): Look {
  const { invitations, ties } = Object(said) as { invitations?: unknown; ties?: unknown }
  const good: Tie[] = []
  for (const one of Array.isArray(ties) ? ties : []) {
    const { id, them, who, devices } = Object(one) as Record<string, unknown>
    if (typeof id !== "string" || !UUID.test(id) || typeof them !== "string" || !HEX.test(them)) continue
    const opened = typeof who === "string" ? openWho(o.me, who) : undefined
    const left: Left[] = []
    for (const device of Array.isArray(devices) ? devices : []) {
      const { use, key, print, sign, way, sig, seen } = Object(device) as Record<string, unknown>
      if ((use !== "friend" && use !== "second" && use !== "circle") || typeof key !== "string" || !KEY.test(key)) continue
      const keys = use !== "circle"
      if (keys && (typeof print !== "string" || !KEY.test(print) || typeof sign !== "string" || !HEX.test(sign))) continue
      if (!vouched(o.by, sig, "pact/1 device", o.owner, them, use, key, keys ? print as string : "", keys ? sign as string : "")) continue
      left.push({ use, key, ...keys && { print: print as string, sign: sign as string }, way: way === true, seen: typeof seen === "number" ? seen : 0 })
    }
    good.push({ id, them, ...opened && vouched(o.by, opened.sig, "pact/1 tie", o.owner, them, opened.address, opened.name) && { who: opened }, devices: left })
  }
  const rows: Row[] = []
  for (const one of Array.isArray(invitations) ? invitations : []) {
    const { code, state, them, sig } = Object(one) as Record<string, unknown>
    if (typeof code !== "string" || !HEX.test(code)) continue
    if (state === "open" || state === "declined") rows.push({ code, state })
    else if (state === "confirmed" && typeof them === "string" && HEX.test(them) && vouched(o.by, sig, "pact/1 confirm", o.owner, code, them)) rows.push({ code, state, them })
  }
  return { invitations: rows, ties: good }
}

/** What became of one invitation that nobody had answered. sent: still nothing, or nothing that counts. gone: its
 *  time is over. asks: a link was confirmed, and the owner is asked before anything is granted. accepted: a mailed
 *  one was confirmed by the address it went to. */
export type Became = { state: "sent" | "gone" | "declined" } | { state: "asks" | "accepted"; them: string; tie: string; address: string; name: string }
export function became(kept: Pick<InviteKept, "id" | "to" | "until">, look: Look, now: number): Became {
  const row = look.invitations.find(one => one.code === kept.id)
  if (!row) return { state: now >= kept.until ? "gone" : "sent" }
  if (row.state === "declined") return { state: "declined" }
  if (row.state !== "confirmed") return { state: "sent" }
  const tie = look.ties.find(one => one.them === row.them)
  // Without that place's word for who it is, nobody confirmed as far as this Mac is concerned.
  if (!tie?.who) return { state: "sent" }
  // Mailed to one address and confirmed by another: nothing of it is theirs.
  if (kept.to !== undefined && tie.who.address !== kept.to) return { state: "sent" }
  return { state: kept.to === undefined ? "asks" : "accepted", them: tie.them, tie: tie.id, address: tie.who.address, name: tie.who.name }
}

/** The keys an account's browsers left for one use, the one seen last first. */
export const leftFor = (tie: Tie | undefined, use: "friend" | "second"): { print: string; key: string; sign: string; seen: number; way: boolean }[] =>
  (tie?.devices ?? []).filter(one => one.use === use && one.print !== undefined && one.sign !== undefined).sort((a, b) => b.seen - a.seen)
    .map(one => ({ print: one.print!, key: one.key, sign: one.sign!, seen: one.seen, way: one.way }))

/** How long until the place that keeps invitations is asked again: often in the hour after something was sent or
 *  confirmed, seldom while only the browsers of friends may change, and not at all with nothing to wait for. */
export function lookIn(now: number, o: { open?: number | undefined; asked?: boolean; ties?: boolean }): number | undefined {
  if (o.asked) return 20_000 // someone is waited for to say a second yes: a new browser of theirs is let in soon
  if (o.open !== undefined) return now - o.open < 3_600_000 ? 30_000 : 120_000
  return o.ties ? 300_000 : undefined
}

/** Why an invitation wasn't made or didn't go, in words for whoever asked. why: which limit stood in the way. */
export function notSent(status: number, why: unknown, several = false): string {
  if (status === 401) return "This Mac’s sign-in has ended. Sign in again in Settings, then invite them."
  const known: Record<string, string> = {
    soon: "An invitation just went out. You can invite again in 30 seconds.",
    day: "That is as many invitations as go out in a day. Try again tomorrow.",
    busy: "Too many invitations are going out right now. Try again in an hour.",
    self: several ? "Your own address is among them. Invite someone else." : "That is your own address. Invite someone else.",
  }
  return known[String(why)] ?? (status === 400 ? `Pact couldn’t send to ${several ? "those addresses" : "that address"}. Check ${several ? "them" : "it"} and try again.` : "Pact couldn’t make the invitation. Check that this Mac is online, then try again.")
}
