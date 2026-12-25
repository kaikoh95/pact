import type { Id } from "../../engine/src/types.ts"
import type { JobKept } from "./private.ts"

export type RecipeRuns = { ran: number; finished: number; stopped: number; failed: number; last?: number; failing: number }
export type RunHow = "exact" | "helped" | "steps"

type Ran = Pick<JobKept, "state" | "started" | "ended" | "follows">
const at = (job: Ran) => job.ended ?? job.started

export const howOf = (follows: NonNullable<JobKept["follows"]>): RunHow => (!follows.exact ? "steps" : follows.alone ? "exact" : "helped")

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
