// What is said about how a recipe's runs went, from the counts alone. No browser and no clock.
import type { JobLine, JobState, RecipeLine } from "../../../service/src/contract.ts"

type Runs = RecipeLine["runs"]

/** "Ran 12 times: 10 finished, 1 stopped by you, 1 couldn’t finish". Stopped by the person is never a failure. */
export function ranWords(runs: Runs) {
  if (runs.ran === 0) return "Not used yet"
  const parts = [runs.finished && `${runs.finished} finished`, runs.stopped && `${runs.stopped} stopped by you`, runs.failed && `${runs.failed} couldn’t finish`].filter(Boolean)
  return `Ran ${runs.ran} ${runs.ran === 1 ? "time" : "times"}: ${parts.join(", ")}`
}

export const FAILING_FROM = 3
/** Said once the newest runs in a row couldn't finish. */
export const failingWords = (runs: Runs) => (runs.failing >= FAILING_FROM ? `This hasn’t finished the last ${runs.failing} times.` : undefined)

export const HOW: Record<NonNullable<JobLine["from"]>["how"], string> = {
  exact: "Replayed exactly",
  helped: "The AI stepped in",
  steps: "The AI followed its steps",
}
export const fromWords = (from: NonNullable<JobLine["from"]>) => `From recipe: ${from.name}`

/** How one run ended, as a recipe's list of runs says it. */
export const RAN: Partial<Record<JobState, string>> = { done: "Finished", stopped: "Stopped by you", failed: "Couldn’t finish" }

export const UNFINISHED = "This job didn’t finish."
