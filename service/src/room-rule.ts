// A circle's own rule: who has to say yes before something weighty. It is kept with the circle on every member's Mac
// until the circle is gone, and only its starter changes it, as only they rename it and add and remove people. Each is
// a function of what is given to it, so that it can be tried without a circle.
import { sign, signed } from "../../engine/src/crypto.ts"
import type { Hex, Id, Rule } from "../../engine/src/types.ts"
import type { RoomRule, Ruling, Signed } from "./between.ts"

const WORD = "pact/1 rule"

/** What a Mac knows of a circle when a rule comes: the numbers of its newest list and of the starter's newest card, and
 *  the keys of the Macs on that card. */
export type Starts = { circle: Id; list: number; card: number; keys: Hex[] }

export const signRuling = (what: Ruling, keys: { key: Hex; secret: Hex }): Signed<Ruling> => ({ what, key: keys.key, sig: sign([WORD, what], keys.secret) })

/** Which of two came later: signed under a later list, then under a later card of the starter, then counted higher.
 *  Two with all three the same are told apart by their signatures, so that every Mac keeps the same one. */
const later = (a: Signed<Ruling>, b: Signed<Ruling>): boolean => {
  for (const key of ["list", "card", "v"] as const) if (a.what[key] !== b.what[key]) return a.what[key] > b.what[key]
  return a.sig > b.sig
}

/**
 * Whether a Mac takes this rule in place of the one it holds: a Mac on the starter's newest card signed it, under a list
 * and a card that this Mac has, and it came later than the one held. So whoever isn't the starter can't write one, one
 * who was the starter can't after handing over, and a Mac that was taken off the starter's card can't either: whatever
 * they sign is under an older list or card than what the starter signs next. One signed under numbers this Mac hasn't
 * got yet is not taken now. It comes again once the list and the cards are here.
 */
export function takesRuling(held: Signed<Ruling> | undefined, next: Signed<Ruling>, at: Starts): boolean {
  const { circle, list, card } = next.what
  if (circle !== at.circle || list > at.list || card > at.card || !at.keys.includes(next.key)) return false
  if (held && !later(next, held)) return false
  return signed([WORD, next.what], next.sig, next.key)
}

/** The starter's next one: this rule, under what the circle is now. */
export const nextRuling = (held: Signed<Ruling> | undefined, rule: RoomRule, at: Starts): Ruling =>
  ({ circle: at.circle, list: at.list, card: at.card, v: (held?.what.v ?? 0) + 1, rule: rule.by === "leader" ? { by: "leader", leader: rule.leader } : { by: rule.by } })

/** Whether the starter's Mac signs the rule again as it is: no Mac on their card now signed the one held, because the
 *  circle was handed over or the Mac that signed was taken off. Someone who comes in later could not check it. */
export const signsAgain = (held: Signed<Ruling> | undefined, at: Starts): held is Signed<Ruling> => held !== undefined && !at.keys.includes(held.key)

/** The circle's rule as it counts among these people. A leader who is no longer one of them decides nothing, so then
 *  everyone's yes is needed. Nothing: the circle has no rule, as every circle from before there was one. */
export function ruleAmong(rule: RoomRule | undefined, members: Id[]): RoomRule | undefined {
  if (rule?.by === "leader" && !members.includes(rule.leader)) return { by: "all" }
  return rule
}

/** The rule a shared job starts under: the one chosen for it, else the circle's, else everyone's yes. */
export const ruleToStart = (chosen: Rule | undefined, rule: RoomRule | undefined, members: Id[]): Rule => chosen ?? ruleAmong(rule, members) ?? { by: "all" }
