// Which Pact is theirs, and what the first screen does with it. The page asks here; nothing in this file touches the page.
import type { Avatar } from "./journey/light.ts"

// chosen: the first screen at rest, with the headline, the line under it and their one Pact.
export type State = "intro" | "chosen" | "telling" | "asking" | "done" | "plain"
export const KINDS: readonly Avatar[] = ["water", "fire", "grass"]
/** The Pact they have, and the one they had when they asked for another. */
export type Mine = { kind: Avatar | null; had: Avatar | null }

/** roll is 0 up to 1. */
export const byChance = (roll: number): Avatar => KINDS[Math.floor(roll * KINDS.length)]!

/** "Pick another Pact". */
export const another = (mine: Mine): Mine => ({ kind: null, had: mine.kind })

/** Whose story starts now, or null when none does. Whoever scrolls without a pick gets one by chance. */
export function starts(
  why: "scroll" | "play",
  state: State,
  mine: Mine,
  chance: () => number,
): Avatar | null {
  if (why === "scroll" && state === "intro") return mine.kind ?? byChance(chance())
  return state === "chosen" ? mine.kind : null
}

/** Whose first screen goes to rest now, showing that one Pact, or null when nothing changes. */
export function rests(
  why: "home" | "key" | "past" | "top",
  state: State,
  mine: Mine,
  chance: () => number,
): Avatar | null {
  if (state === "plain" || state === "chosen") return null
  if (why === "home") return mine.kind ?? mine.had
  // The Home key is the page’s only during a story. Elsewhere the browser’s own goes to the top.
  if (why === "key") return state === "intro" ? null : (mine.kind ?? mine.had)
  // The three are still showing when the first screen has gone past only if it was leapt over, and no story started.
  if (why === "past")
    return state === "intro" ? (mine.had ?? mine.kind ?? byChance(chance())) : null
  return state === "intro" ? null : mine.kind
}

/** Whether the page has come up to its very top. up: its last movement was upward. */
export const atTop = (at: number, up: boolean, tall: boolean, slip: number) =>
  !tall && up && at <= slip

/** Whether the circle arrives now. */
export function arrives(now: {
  drawing: boolean
  shown: boolean
  state: State
  barBottom: number
}) {
  return now.drawing && !now.shown && (now.state === "done" || now.barBottom <= 0)
}
