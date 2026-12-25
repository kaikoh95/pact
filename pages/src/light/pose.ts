import type { Mood } from "../look/face.tsx"

export type Pose = { as: "feeling"; s: number } | { as: "hiding" } | { as: "pleased" } | { as: "gone" }

export function pose(mood: Mood, now: number): Pose {
  if (mood === "eyes shut") return { as: "hiding" }
  if (mood === "pleased") return { as: "pleased" }
  if (mood === "away") return { as: "gone" }
  // Stretches of scene.js's turns: it works up to 7.3, is awake and idle from 8 to 12, and sleeps from 12.9 to 17.4.
  const [from, long] = mood === "working" ? [0.5, 6.5] : mood === "asking" ? [8, 3.8] : [13, 4]
  return { as: "feeling", s: from + (now % long) }
}

// In seconds.
const LIVELY: Record<Mood, number> = { working: Infinity, asking: 6, "eyes shut": 2, pleased: 2, resting: Infinity, away: 0 }

export const lively = (mood: Mood, felt: number) => felt < LIVELY[mood]

export const moves = (mood: Mood, felt: number, seen: boolean, still: boolean) => seen && !still && lively(mood, felt)
