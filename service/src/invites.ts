import { openWho, vouched, type Who } from "../../sealed/src/invite.ts"
import type { Id } from "../../engine/src/types.ts"

export type InviteKept = { id: string; token: string; at: number; until: number; to?: string; circles?: Id[]; /** before 0.1.44 */ circle?: Id; second?: number; state: "sent" | "asks" | "accepted" | "declined"; them?: string; tie?: string; name?: string; address?: string }
export const roomsOf = (kept: InviteKept): Id[] => kept.circles ?? (kept.circle === undefined ? [] : [kept.circle])
export type Row = { code: string; state: "open" | "confirmed" | "declined"; them?: string }
export type Left = { use: "friend" | "second" | "circle"; key: string; print?: string; sign?: string; way: boolean; seen: number }
export type Tie = { id: string; them: string; who?: Who; devices: Left[] }
export type Look = { invitations: Row[]; ties: Tie[] }

const KEY = /^[\w-]{43}$/, HEX = /^[a-f0-9]{64}$/, UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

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

export const leftFor = (tie: Tie | undefined, use: "friend" | "second"): { print: string; key: string; sign: string; seen: number; way: boolean }[] =>
  (tie?.devices ?? []).filter(one => one.use === use && one.print !== undefined && one.sign !== undefined).sort((a, b) => b.seen - a.seen)
    .map(one => ({ print: one.print!, key: one.key, sign: one.sign!, seen: one.seen, way: one.way }))

export function lookIn(now: number, o: { open?: number | undefined; asked?: boolean; ties?: boolean }): number | undefined {
  if (o.asked) return 20_000
  if (o.open !== undefined) return now - o.open < 3_600_000 ? 30_000 : 120_000
  return o.ties ? 300_000 : undefined
}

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
