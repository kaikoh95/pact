// The small rules of Watch and Control in a room that take nothing but values: which of the ten lines a Pact shows of
// itself, and whether a window goes out while its owner uses it themselves.

/** The ten lines a Pact shows of itself to a room unless its person lets its own words through. */
export const LINES = ["Reading", "Comparing", "Filling something in", "Choosing", "Opening something", "Asking the group", "Waiting for a yes", "Waiting", "Yours now", "Resting"] as const
export type Line = typeof LINES[number]

/** The last few things a job did, oldest first: what kind, and on which site or in which app. */
export type Doing = { act: string; place: string }[]

/**
 * One of the ten, from what the job is doing. Never a name or a price: only the kind of its newest action counts, and
 * whether its last few were in more than one place.
 */
export function lineFor(job: { state: string; line: string } | undefined, doing: Doing = []): Line {
  if (!job || job.state === "done" || job.state === "stopped" || job.state === "failed") return "Resting"
  if (job.state === "yours") return "Yours now"
  if (job.state === "waiting") return "Waiting"
  if (job.state !== "working") return /^Waiting for \d/.test(job.line) ? "Asking the group" : "Waiting for a yes"
  const last = doing.at(-1)?.act
  if (last === "type") return "Filling something in"
  if (last === "choose") return "Choosing"
  if (last === "open") return "Opening something"
  return new Set(doing.slice(-6).map(one => one.place)).size > 1 ? "Comparing" : "Reading"
}

/**
 * Whether anything of the window goes to those who may see it. While its owner uses it themselves, only if they keep
 * it showing, and never while they type something private.
 */
export const goesOut = (o: { holds: boolean; keeps: boolean; typing: boolean }): boolean => !o.holds || (o.keeps && !o.typing)
