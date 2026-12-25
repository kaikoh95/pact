import type { Avatar } from "./journey/light.ts"

export type State = "intro" | "chosen" | "telling" | "asking" | "done" | "plain"
export const KINDS: readonly Avatar[] = ["water", "fire", "grass"]
export type Mine = { kind: Avatar | null; had: Avatar | null }

export const byChance = (roll: number): Avatar => KINDS[Math.floor(roll * KINDS.length)]!

export const another = (mine: Mine): Mine => ({ kind: null, had: mine.kind })

export function starts(
  why: "scroll" | "play",
  state: State,
  mine: Mine,
  chance: () => number,
): Avatar | null {
  if (why === "scroll" && state === "intro") return mine.kind ?? byChance(chance())
  return state === "chosen" ? mine.kind : null
}

export function rests(
  why: "home" | "key" | "past" | "top",
  state: State,
  mine: Mine,
  chance: () => number,
): Avatar | null {
  if (state === "plain" || state === "chosen") return null
  if (why === "home") return mine.kind ?? mine.had
  if (why === "key") return state === "intro" ? null : (mine.kind ?? mine.had)
  if (why === "past")
    return state === "intro" ? (mine.had ?? mine.kind ?? byChance(chance())) : null
  return state === "intro" ? null : mine.kind
}

export const atTop = (at: number, up: boolean, tall: boolean, slip: number) =>
  !tall && up && at <= slip

export function arrives(now: {
  drawing: boolean
  shown: boolean
  state: State
  barBottom: number
}) {
  return now.drawing && !now.shown && (now.state === "done" || now.barBottom <= 0)
}
