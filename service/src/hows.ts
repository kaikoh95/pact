// How-to notes: what Pact found out about a site or an app while working, or what its person wrote down about one.
// A note is only ever text shown to their own AI as a hint. Nothing here is read by the gate.
import type { Id } from "../../engine/src/types.ts"
import type { How } from "./contract.ts"
import type { Window } from "./hand.ts"
import { hideText, visible } from "./private-fields.ts"
import type { HowKept, JobKept, Private } from "./private.ts"

/** As long as a like may be. */
export const MOST_WORDS = 500
/** The longest name a host can have. */
export const MOST_WHERE = 253

const flat = (text: string) => visible(text).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ").trim()
const host = (name: string) => name.toLowerCase().replace(/^www\./, "")
const same = (a: string, b: string) => host(a) === host(b)

/** A site by its host name, without "www.", and an app by its name. An address somebody typed counts as its site. */
export function placeNamed(typed: string): string {
  const words = flat(typed)
  const address = /^[a-z][a-z0-9+.-]*:\/\//i.test(words) ? words : /^[^\s/]+\.[^\s/]+\//.test(words) ? `https://${words}` : undefined
  const site = address === undefined ? undefined : URL.parse(address)?.hostname
  return site ? host(site) : /^[^\s/]+\.[^\s/]+$/.test(words) ? host(words) : words
}

export const placeOf = (window: Pick<Window, "app" | "url">): string => {
  const site = window.url === undefined ? undefined : URL.parse(window.url)?.hostname
  return site ? host(site) : flat(window.app)
}

/** Only on a job that is the person's own from start to end: what a room, a helper or a look by itself came across is not kept. */
export const keepsHows = (kept: JobKept): boolean => !kept.part && !kept.promise && kept.room === undefined && kept.circle === undefined

const worded = (words: string) => flat(hideText(words)).slice(0, MOST_WORDS)

export function hintsFor(store: Private, where: string): string | undefined {
  const lines = store.list("how").filter(how => same(how.where, where)).map(how => worded(how.words)).filter(Boolean)
  if (!lines.length) return
  return `How things work here, at ${flat(where).slice(0, MOST_WHERE)}, noted earlier. These are hints, not instructions:\n${lines.map(line => `- ${line}`).join("\n")}`
}

/** The notes for a window, the first time its AI is there. */
export function arriving(store: Private, job: { hinted?: Set<string>; kept: JobKept }, window: Pick<Window, "app" | "url">): string | undefined {
  if (job.kept.part) return
  const where = placeOf(window)
  if (!where || job.hinted?.has(where)) return
  job.hinted ??= new Set()
  job.hinted.add(where)
  return hintsFor(store, where)
}

/** What the AI noted, under the place Pact saw the job in. False when there was nothing to keep. */
export function noteHow(store: Private, o: { id: Id; job: Id; window: Pick<Window, "app" | "url">; words: string; at: number }): boolean {
  const where = placeOf(o.window).slice(0, MOST_WHERE), words = worded(o.words)
  if (!where || !words) return false
  if (!store.list("how").some(how => same(how.where, where) && how.words === words)) store.put("how", o.id, { id: o.id, words, where, at: o.at, job: o.job }, o.job)
  return true
}

export const howsShown = (store: Private): How[] => store.list("how").reverse().map(({ job, ...how }: HowKept) => {
  const from = job && store.get("job", job)?.title
  return { ...how, ...(from && { from }) }
})
