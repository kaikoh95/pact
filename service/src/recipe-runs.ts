// How a recipe's runs went, counted from the jobs that are kept: a job that used a recipe says which one (`follows`).
// Nothing else is stored, so a job that was forgotten is no longer counted, nor is one from before jobs said so.
import type { Id } from "../../engine/src/types.ts"
import type { JobKept } from "./private.ts"

/** stopped: by the person, which is counted apart. failing: how many of the newest runs in a row couldn't finish. */
export type RecipeRuns = { ran: number; finished: number; stopped: number; failed: number; last?: number; failing: number }
/** exact: Pact did the same clicks again by itself. helped: an exact one where an AI stepped in. steps: an AI followed its steps. */
export type RunHow = "exact" | "helped" | "steps"

type Ran = Pick<JobKept, "state" | "started" | "ended" | "follows">
const at = (job: Ran) => job.ended ?? job.started

export const howOf = (follows: NonNullable<JobKept["follows"]>): RunHow => (!follows.exact ? "steps" : follows.alone ? "exact" : "helped")

/** Every recipe that has ended runs among these jobs, with how they went. One still going isn't a run yet. */
export function runsOf(jobs: Ran[]): Map<Id, RecipeRuns> {
  const all = new Map<Id, RecipeRuns>()
  const ended = jobs.filter(job => job.follows && (job.state === "done" || job.state === "stopped" || job.state === "failed"))
  for (const job of ended.sort((a, b) => at(a) - at(b))) {
    const id = job.follows!.recipe
    const runs = all.get(id) ?? { ran: 0, finished: 0, stopped: 0, failed: 0, failing: 0 }
    runs.ran++
    runs[job.state === "done" ? "finished" : job.state === "stopped" ? "stopped" : "failed"]++
    runs.failing = job.state === "failed" ? runs.failing + 1 : 0
    runs.last = at(job)
    all.set(id, runs)
  }
  return all
}

export const NO_RUNS: RecipeRuns = { ran: 0, finished: 0, stopped: 0, failed: 0, failing: 0 }
