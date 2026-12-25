// A promise that was started in a room, at the moment a look of it comes to something that pays. Its looks are the
// starter's own, but nothing is bought outside the room: paying or booking is asked of a shared job in that room, under
// that job's rule and with everyone's share, exactly as in any shared job. What is decided here is only which actions
// wait for a room. Whether the room's yes is there is the gate's to say, from the signed record.
import type { Meaning, Rule } from "../../engine/src/types.ts"

type Kept = { room?: string; circle?: string; promise?: object }
const WEIGHTY = new Set<Meaning>(["pay", "book", "send", "delete", "share", "sign_in"])
/** What takes money. Everything else a promise's look does is its starter's own to say yes to, as before. */
const pays = (meaning: Meaning) => meaning === "pay" || meaning === "book"

/** Whether this job is a promise of a room, and this is something it may only do with the room's yes. */
export const roomPromisePays = (kept: Kept, meaning: Meaning): boolean => kept.promise !== undefined && kept.circle !== undefined && pays(meaning)

/**
 * Whether an action of this job waits for a room. A shared job's own job: whatever is weighty or unsure, except
 * signing in. A promise of a room: whatever pays, always, also before any shared job is open for it. A promise that was
 * started outside a room never does.
 */
export const waitsForRoom = (kept: Kept, meaning: Meaning): boolean =>
  kept.promise !== undefined ? roomPromisePays(kept, meaning) : kept.room !== undefined && meaning !== "sign_in" && (WEIGHTY.has(meaning) || meaning === "unsure")

/**
 * The rule a room's promise asks under: the room's own, as far as it still fits who is in the room. A room from before
 * rooms had a rule has none until one is set, and then it is the one the room last started a shared job with. Otherwise
 * everyone's yes. "Everyone buys for themselves" is no rule for one purchase.
 */
export function ruleFor(room: Exclude<Rule, { by: "own" }> | undefined, latest: Rule[], members: string[]): Rule {
  for (const rule of room ? [room] : latest) {
    if (rule.by === "own") continue
    if (rule.by === "leader" && !members.includes(rule.leader)) continue
    return rule
  }
  return { by: "all" }
}

/** How long the shared job for one purchase is on, in minutes: what "Start a job together" offers first. */
export const PURCHASE_MINUTES = 120
