// The meanings come checked from the Mac with each option (see suggest.ts): the words on a chip are never read here.
import type { Commands } from "../../../service/src/contract.ts"
import { send } from "../line.ts"
import { sentence, type Tag } from "./task-parts.ts"

type TaskParts = { what: string; tags: Tag[]; mostCents?: number; record?: boolean; mac?: string }
type Give = Omit<Commands["promise"][0], "see">
export type Promised = { give: Give }

const of = (tags: Tag[], part: Tag["part"]) => tags.find(tag => tag.part === part)

const TELL = /[,;.]?\s*\b(?:and |then |but )?(?:please )?(?:tell|notify|alert|message|ping|text|email|let) me(?: know)?(?: at once| immediately| straight away| right away)? (?:when|if|once|as soon as|the moment) (.+)$/is

export function told(words: string): { what: string; tell?: string } {
  const flat = words.replace(/\s+/g, " ").trim()
  const found = TELL.exec(flat)
  const tell = found?.[1]!.replace(/[.,;!\s]+$/, ""), what = found ? flat.slice(0, found.index).trim() : flat
  return tell ? { what: what || flat, tell } : { what: flat }
}

export function promised({ what, tags, mostCents }: Pick<TaskParts, "what" | "tags" | "mostCents">): Promised | undefined {
  const when = of(tags, "when"), often = of(tags, "often"), cents = mostCents ?? of(tags, "budget")?.cents
  const every = often?.every
  const by = when?.by ?? (every ? undefined : when?.first)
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

export async function startTask(parts: TaskParts, ask: Send = send as Send): Promise<{ job?: string; promise?: { first: number } }> {
  const promise = promised(parts)
  if (promise) {
    const got = await ask("promise", { ...promise.give, ...(parts.mac !== undefined && { mac: parts.mac }) }) as Commands["promise"][1]
    if (got.promise === undefined) return {}
    return { job: got.promise, promise: { first: got.first } }
  }
  const most = parts.mostCents ?? of(parts.tags, "budget")?.cents
  const details: Commands["ask"][0] = { words: sentence(parts.what, parts.tags), ...(most !== undefined && { mostCents: most }), ...(parts.record !== undefined && { record: parts.record }), ...(parts.mac !== undefined && { mac: parts.mac }) }
  return await ask("ask", details) as Commands["ask"][1]
}
