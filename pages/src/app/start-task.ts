// Starting what is in the task box: an ordinary job, asked in one sentence, or a promise when its parts make it one.
//
// What the parts mean for the service's `promise` command, and nothing else is ever sent to it:
//   By when (a day)                  by: that day's last minute, as the Mac worked it out
//   When (a later start), no rhythm  by and first, both that time: one look then, which is its last
//   How often, a rhythm              every: from every minute to every month, as the promise engine holds it. With a
//                                    By when it keeps that rhythm until the day. A later When is its first look
//   Budget, a plain amount           budgetCents, and for an ordinary job its own spending limit
//   "… tell me when it's under $150" tell: the words after "when"
// The meanings come checked from the Mac with each option (see suggest.ts): the words on a chip are never read here.
import type { Commands } from "../../../service/src/contract.ts"
import { send } from "../line.ts"
import { sentence, type Tag } from "./task-parts.ts"

/** what: the task as typed. tags: the accepted parts. most, record: the job's own options. */
export type TaskParts = { what: string; tags: Tag[]; mostCents?: number; record?: boolean }
type Give = Omit<Commands["promise"][0], "see">
/** give: what the `promise` command gets. */
export type Promised = { give: Give }

const of = (tags: Tag[], part: Tag["part"]) => tags.find(tag => tag.part === part)

const TELL = /[,;.]?\s*\b(?:and |then |but )?(?:please )?(?:tell|notify|alert|message|ping|text|email|let) me(?: know)?(?: at once| immediately| straight away| right away)? (?:when|if|once|as soon as|the moment) (.+)$/is

/** "watch the price, tell me when it's under $150": the task, and when to say so at once. */
export function told(words: string): { what: string; tell?: string } {
  const flat = words.replace(/\s+/g, " ").trim()
  const found = TELL.exec(flat)
  const tell = found?.[1]!.replace(/[.,;!\s]+$/, ""), what = found ? flat.slice(0, found.index).trim() : flat
  // with nothing before it, the words are the task as well
  return tell ? { what: what || flat, tell } : { what: flat }
}

/** The promise in the parts, or nothing when it is a job for now. */
export function promised({ what, tags, mostCents }: Pick<TaskParts, "what" | "tags" | "mostCents">): Promised | undefined {
  const when = of(tags, "when"), often = of(tags, "often"), cents = mostCents ?? of(tags, "budget")?.cents
  const every = often?.every
  const by = when?.by ?? (every ? undefined : when?.first) // a later start that doesn't repeat: one look, at that time
  if (by === undefined && !every) return
  const said = told(what)
  return {
    give: {
      what: sentence(said.what, tags.filter(tag => tag.part === "how")),
      ...(by !== undefined && { by }), ...(every && { every }),
      ...(when?.first !== undefined && { first: when.first }),
      ...(said.tell && { tell: said.tell }),
      ...(cents !== undefined && { budgetCents: cents }),
    },
  }
}

type Send = (command: string, details: unknown) => Promise<unknown>

/** Starts it, and says which job it became. promise: it is one, and first is when it looks first. */
export async function startTask(parts: TaskParts, ask: Send = send as Send): Promise<{ job?: string; promise?: { first: number } }> {
  const promise = promised(parts)
  if (promise) {
    const got = await ask("promise", promise.give) as Commands["promise"][1]
    if (got.promise === undefined) return {}
    return { job: got.promise, promise: { first: got.first } }
  }
  const most = parts.mostCents ?? of(parts.tags, "budget")?.cents
  const details: Commands["ask"][0] = { words: sentence(parts.what, parts.tags), ...(most !== undefined && { mostCents: most }), ...(parts.record !== undefined && { record: parts.record }) }
  return await ask("ask", details) as Commands["ask"][1]
}
