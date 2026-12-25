export const LINES = ["Reading", "Comparing", "Filling something in", "Choosing", "Opening something", "Asking the group", "Waiting for a yes", "Waiting", "Yours now", "Resting"] as const
export type Line = typeof LINES[number]

export type Doing = { act: string; place: string }[]

/** Never a name or a price: only the kind of its newest action counts, and whether its last few were in more than one place. */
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

export const goesOut = (o: { holds: boolean; keeps: boolean; typing: boolean }): boolean => !o.holds || (o.keeps && !o.typing)
