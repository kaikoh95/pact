import { sign, signed } from "../../engine/src/crypto.ts"
import type { Hex, Id, Rule } from "../../engine/src/types.ts"
import type { RoomRule, Ruling, Signed } from "./between.ts"

const WORD = "pact/1 rule"

export type Starts = { circle: Id; list: number; card: number; keys: Hex[] }

export const signRuling = (what: Ruling, keys: { key: Hex; secret: Hex }): Signed<Ruling> => ({ what, key: keys.key, sig: sign([WORD, what], keys.secret) })

/** Two with all three the same are told apart by their signatures, so that every Mac keeps the same one. */
const later = (a: Signed<Ruling>, b: Signed<Ruling>): boolean => {
  for (const key of ["list", "card", "v"] as const) if (a.what[key] !== b.what[key]) return a.what[key] > b.what[key]
  return a.sig > b.sig
}

/** Only a Mac on the starter's newest card can write one: whatever anyone else signs is under an older list or card than what the starter signs next. */
export function takesRuling(held: Signed<Ruling> | undefined, next: Signed<Ruling>, at: Starts): boolean {
  const { circle, list, card } = next.what
  if (circle !== at.circle || list > at.list || card > at.card || !at.keys.includes(next.key)) return false
  if (held && !later(next, held)) return false
  return signed([WORD, next.what], next.sig, next.key)
}

export const nextRuling = (held: Signed<Ruling> | undefined, rule: RoomRule, at: Starts): Ruling =>
  ({ circle: at.circle, list: at.list, card: at.card, v: (held?.what.v ?? 0) + 1, rule: rule.by === "leader" ? { by: "leader", leader: rule.leader } : { by: rule.by } })

export const signsAgain = (held: Signed<Ruling> | undefined, at: Starts): held is Signed<Ruling> => held !== undefined && !at.keys.includes(held.key)

export function ruleAmong(rule: RoomRule | undefined, members: Id[]): RoomRule | undefined {
  if (rule?.by === "leader" && !members.includes(rule.leader)) return { by: "all" }
  return rule
}

export const ruleToStart = (chosen: Rule | undefined, rule: RoomRule | undefined, members: Id[]): Rule => chosen ?? ruleAmong(rule, members) ?? { by: "all" }
