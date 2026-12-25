import type { JobLine, JobState, RecipeLine } from "../../../service/src/contract.ts"

type Runs = RecipeLine["runs"]

export function ranWords(runs: Runs) {
  if (runs.ran === 0) return "Not used yet"
  const parts = [runs.finished && `${runs.finished} finished`, runs.stopped && `${runs.stopped} stopped by you`, runs.failed && `${runs.failed} couldn’t finish`].filter(Boolean)
  return `Ran ${runs.ran} ${runs.ran === 1 ? "time" : "times"}: ${parts.join(", ")}`
}

export const FAILING_FROM = 3
export const failingWords = (runs: Runs) => (runs.failing >= FAILING_FROM ? `This hasn’t finished the last ${runs.failing} times.` : undefined)

export const HOW: Record<NonNullable<JobLine["from"]>["how"], string> = {
  exact: "Replayed exactly",
  helped: "The AI stepped in",
  steps: "The AI followed its steps",
}
export const fromWords = (from: NonNullable<JobLine["from"]>) => `From recipe: ${from.name}`

export const RAN: Partial<Record<JobState, string>> = { done: "Finished", stopped: "Stopped by you", failed: "Couldn’t finish" }

export const UNFINISHED = "This job didn’t finish."
