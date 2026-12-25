// Starting what is in the task box. Today that is an ordinary job, asked in one sentence. When the parts make it a
// promise (a later start, a day to keep at it until, or a rhythm), the service's `promise` command takes it, and where
// the service has none yet, the sentence is asked as an ordinary job instead.
import type { Commands } from "../../../service/src/contract.ts"
import { send } from "../line.ts"
import { sentence, type Tag } from "./task-parts.ts"

/** what: the task and the way to do it, without its times. tags: the accepted parts. most, record: the job's own options. */
export type TaskParts = { what: string; tags: Tag[]; mostCents?: number; record?: boolean }
/** by: the day to keep at it until, as 2027-01-15. first: when it starts, as 2027-01-15T09:00 in the Mac's own time.
 *  every: "1 day", "12 hours", "2 weeks". budget: the task's money in the person's words, such as "under $150". */
export type Promised = { what: string; by?: string; every?: string; first?: string; tell?: string; budget?: string }

const NOT_YET = "Not in this version yet" // what the line answers for a command the service doesn't have
const of = (tags: Tag[], part: Tag["part"]) => tags.find(tag => tag.part === part)

/** The promise in the parts, or nothing when it is a job for now. */
export function promised({ what, tags }: Pick<TaskParts, "what" | "tags">): Promised | undefined {
  const when = of(tags, "when"), often = of(tags, "often"), budget = of(tags, "budget")
  if (!when?.by && !when?.first && !often?.every) return
  return {
    what: sentence(what, tags.filter(tag => tag.part === "how")),
    ...(when?.by && { by: when.by }), ...(often?.every && { every: often.every }), ...(when?.first && { first: when.first }), ...(budget && { budget: budget.say }),
  }
}

const day = (date: string) => new Date(`${date.slice(0, 10)}T12:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long" })

/** "That’s a promise: your Pact keeps looking until 15 January." Nothing for a job that only runs now. */
export function promiseLine(tags: Tag[]): string | undefined {
  const when = of(tags, "when"), often = of(tags, "often")
  const does = when?.by ? `keeps looking until ${day(when.by)}` : often?.every ? `comes back to this ${often.say}` : when?.first ? `starts ${when.say}` : undefined
  return does && `That’s a promise: your Pact ${does}.`
}

type Send = (command: string, details: unknown) => Promise<unknown>

/** Starts it, and says which job it became, if it is one. */
export async function startTask(parts: TaskParts, ask: Send = send as Send): Promise<{ job?: string }> {
  const promise = promised(parts)
  if (promise) {
    try {
      const got = await ask("promise", promise) as { job?: string } | null | undefined
      return typeof got?.job === "string" ? { job: got.job } : {}
    } catch (error) {
      if (!(error instanceof Error && error.message === NOT_YET)) throw error
    }
  }
  const details: Commands["ask"][0] = { words: sentence(parts.what, parts.tags), ...(parts.mostCents !== undefined && { mostCents: parts.mostCents }), ...(parts.record !== undefined && { record: parts.record }) }
  return await ask("ask", details) as Commands["ask"][1]
}
