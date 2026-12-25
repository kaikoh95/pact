import type { Meaning, Rule } from "../../engine/src/types.ts"

type Kept = { room?: string; circle?: string; promise?: object }
const WEIGHTY = new Set<Meaning>(["pay", "book", "send", "delete", "share", "sign_in"])
const pays = (meaning: Meaning) => meaning === "pay" || meaning === "book"

export const roomPromisePays = (kept: Kept, meaning: Meaning): boolean => kept.promise !== undefined && kept.circle !== undefined && pays(meaning)

export const waitsForRoom = (kept: Kept, meaning: Meaning): boolean =>
  kept.promise !== undefined ? roomPromisePays(kept, meaning) : kept.room !== undefined && meaning !== "sign_in" && (WEIGHTY.has(meaning) || meaning === "unsure")

export function ruleFor(room: Exclude<Rule, { by: "own" }> | undefined, latest: Rule[], members: string[]): Rule {
  for (const rule of room ? [room] : latest) {
    if (rule.by === "own") continue
    if (rule.by === "leader" && !members.includes(rule.leader)) continue
    return rule
  }
  return { by: "all" }
}

export const PURCHASE_MINUTES = 120
