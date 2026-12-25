import type { Mood } from "../look/face.tsx"

/** What a mood looks like. "feeling" is a moment in the landing page's own round window (scene.js), which works, rests and dozes by turns. */
export type Pose = { as: "feeling"; s: number } | { as: "hiding" } | { as: "pleased" } | { as: "gone" }

export function pose(mood: Mood, now: number): Pose {
  if (mood === "eyes shut") return { as: "hiding" }
  if (mood === "pleased") return { as: "pleased" }
  if (mood === "away") return { as: "gone" }
  // Stretches of scene.js's turns: it works up to 7.3, is awake and idle from 8 to 12, and sleeps from 12.9 to 17.4.
  const [from, long] = mood === "working" ? [0.5, 6.5] : mood === "asking" ? [8, 3.8] : [13, 4]
  return { as: "feeling", s: from + (now % long) }
}

// How long each mood goes on moving, in seconds. A question can wait all afternoon, so waiting settles too. Resting
// it breathes in its sleep for as long as it is seen, drawn calmly as work is.
const LIVELY: Record<Mood, number> = { working: Infinity, asking: 6, "eyes shut": 2, pleased: 2, resting: Infinity, away: 0 }

/** Whether an avatar that has felt this way for so long is still moving. */
export const lively = (mood: Mood, felt: number) => felt < LIVELY[mood]

/**
 * Whether an avatar is drawn again and again: while it is seen, nobody asked for stillness and its mood still moves.
 * Where the pointer or the keyboard is has no say in it: the circle that waits behind the page went still after a
 * click anywhere else, and read as stuck.
 */
export const moves = (mood: Mood, felt: number, seen: boolean, still: boolean) => seen && !still && lively(mood, felt)
