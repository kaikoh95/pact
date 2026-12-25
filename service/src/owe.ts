// Buying together: who pays, what each one's share is, and who owes whom once it is bought. Pact moves no money between
// friends. It says who owes what, and whoever paid says when it came back.
import type { RoomState } from "../../engine/src/room.ts"
import type { Id, Money } from "../../engine/src/types.ts"
import type { Share } from "./contract.ts"

/** Equal shares in whole cents. What is left over goes to the first ones, a cent each. Nobody owes 0: then it is null. */
export function equal(cents: number, who: Id[]): Record<Id, number> | null {
  if (!Number.isSafeInteger(cents) || cents < who.length || who.length < 2 || new Set(who).size !== who.length) return null
  const each = Math.floor(cents / who.length), over = cents - each * who.length
  return Object.fromEntries(who.map((member, i) => [member, each + (i < over ? 1 : 0)]))
}

/** Why these shares can't be asked for this price, or null. */
export function unfit(shares: { pays: Id; cents: Record<Id, number> }, money: Money | undefined, inIt: (member: Id) => boolean): string | null {
  const parts = Object.entries(shares.cents ?? {})
  if (!money) return "Only something with a price can be shared."
  if (parts.length < 2) return "It takes two to share."
  if (parts.some(([, part]) => !Number.isSafeInteger(part) || part <= 0)) return "Every share is at least a cent."
  if (parts.reduce((sum, [, part]) => sum + part, 0) !== money.cents) return "The shares don't add up to the price."
  if (!Object.hasOwn(shares.cents, shares.pays)) return "Whoever pays has a share too."
  return parts.every(([member]) => inIt(member)) ? null : "Somebody with a share isn't in the shared job."
}

/** Who owes whom, from the room's record alone: a share counts once its step is done, or may be. */
export function sharesOf(state: RoomState): Share[] {
  const out: Share[] = []
  for (const [step, asked] of Object.entries(state.steps)) {
    const { shares, money } = asked.step
    if (!shares || !money || !asked.done || asked.done.result === "failed") continue
    for (const [member, cents] of Object.entries(shares.cents)) {
      if (member !== shares.pays) out.push({ step, from: member, to: shares.pays, cents, currency: money.currency, paid: asked.paid?.[member] === true })
    }
  }
  return out
}

/** What the room has spent together, as its most counts it: everything begun that didn't fail for certain. */
export function usedCents(state: RoomState): number {
  return Object.values(state.steps).reduce((sum, asked) => sum + (asked.begun && asked.done?.result !== "failed" ? asked.step.money?.cents ?? 0 : 0), 0)
}

// ---------- A share, as its own person is asked about it ----------

export type ShareHeld = { id: Id; cents: number; currency: string; at: number }

/** What this Mac holds for shares its person said yes to and that aren't paid or let go yet: it counts in their month. */
export const heldCents = (held: ShareHeld[], currency: string, since: number, but?: Id): number =>
  held.reduce((sum, one) => sum + (one.id !== but && one.currency === currency && one.at >= since ? one.cents : 0), 0)

/** Why a share doesn't fit the limits of the one who owes it, as their question says it, or what it is within. */
export function shareFinding(cents: number, limits: { oneCents: number; monthCents: number }, spentCents: number | null): { over?: "one" | "month" | "unknown"; left: number | null } {
  const left = spentCents === null ? null : limits.monthCents - spentCents
  if (cents > limits.oneCents) return { over: "one", left }
  if (left === null) return { over: "unknown", left }
  return cents > left ? { over: "month", left } : { left }
}
