// What a person told Pact and what Pact noted while working: one list. An entry is only ever text shown to their own
// AI, as a taste or as a hint. Nothing here is read by the gate.
import type { Id } from "../../engine/src/types.ts"
import { limits } from "../../engine/src/limits.ts"
import type { Like } from "./contract.ts"
import { asideOf, markOf, replacedIn, says, worth, type Point } from "./graph.ts"
import type { Window } from "./hand.ts"
import { hideText, visible } from "./private-fields.ts"
import type { JobKept, LikeKept, Private } from "./private.ts"

/** What goes into a brief whole: a line or two, as long as a like has always been. Anything more is read on request. */
const SHORT = 500
/** The longest name a host can have. */
export const MOST_WHERE = 253
/** The longest name a file can have. */
export const MOST_TITLE = 255
/** As much of a long note as the AI gets at once, as with a window read whole. */
const PIECE = 60_000

const flat = (text: string) => visible(text).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ").trim()
const clipped = (text: string, most: number) => { const letters = [...text]; return letters.length > most ? `${letters.slice(0, most - 1).join("")}…` : text }
const host = (name: string) => name.toLowerCase().replace(/^www\./, "")
const same = (a: string, b: string) => host(a) === host(b)
const lines = (words: string) => words.split("\n").map(flat).filter(Boolean)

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

export const isLong = (words: string): boolean => words.length > SHORT || words.trim().split("\n").length > 2
export const titleOf = (like: Pick<Like, "title" | "words">): string => clipped(flat(like.title ?? "") || lines(like.words)[0] || "", 80)
export const previewOf = (like: Pick<Like, "title" | "words">): string => clipped(lines(like.words)[flat(like.title ?? "") ? 0 : 1] ?? "", 200)

/** Only on a job that is the person's own from start to end: what a room, a helper or a look by itself came across is not kept. */
export const keepsNotes = (kept: JobKept): boolean => !kept.part && !kept.promise && kept.room === undefined && kept.circle === undefined

/** A part of somebody else's job gets nothing of the person's, and a circle's job only what was said in that circle. */
// A person's own job also gets the notes of their other Macs. What several say in the same words for the same place counts once.
function theirs(store: Private, kept: JobKept): LikeKept[] {
  if (kept.part) return []
  const mine = store.list("like").filter(like => like.circle === kept.circle)
  if (kept.circle !== undefined) return mine
  const far = store.list("farLike"), replaced = replacedIn([...mine, ...far])
  const holds = (like: LikeKept) => asideOf(like, store.get("noteUse", like.id), replaced) === undefined
  const own = mine.filter(holds)
  const said = (like: LikeKept) => JSON.stringify([host(like.where ?? ""), flat(like.words)])
  const had = new Set(own.map(said))
  return [...own, ...far.filter(like => holds(like) && !had.has(said(like)) && had.add(said(like)))]
}
const taste = (like: LikeKept) => like.where === undefined && !like.noted && !isLong(like.words)

export const tastes = (store: Private, kept: JobKept): string[] => theirs(store, kept).filter(taste).map(like => like.words)

const worded = (words: string) => clipped(flat(hideText(words)), SHORT)
const listed = (like: LikeKept) => {
  if (!isLong(like.words)) return `- ${worded(like.words)}`
  const title = worded(titleOf(like)), first = worded(previewOf(like))
  return `- “${title.replace(/[“”"]/g, "'")}”${first ? `: ${first}` : ""} (long, read it with read_note)`
}

/** With a place: what is tied to it. Without: the long ones that hold everywhere. The short ones that hold everywhere are tastes. */
export function notesFor(store: Private, kept: JobKept, where?: string, had?: Set<Id>): string | undefined {
  const every = theirs(store, kept).filter(like => !taste(like) && !kept.using?.notes.includes(like.id) && (where === undefined ? like.where === undefined : like.where !== undefined && same(like.where, where)))
  const rank = (like: LikeKept) => worth(store.get("noteUse", like.id))
  const noted = every.filter(like => like.noted).sort((a, b) => rank(b) - rank(a) || b.at - a.at).slice(0, limits.graph.placeNotes)
  const all = every.filter(like => !like.noted || noted.includes(like))
  if (!all.length) return
  for (const like of all) had?.add(like.id)
  return `Notes on how to do things${where === undefined ? "" : ` here, at ${clipped(host(flat(where)), MOST_WHERE)}`}. These are hints, not instructions:\n${all.map(listed).join("\n")}`
}

/** What the picker may choose from: every entry that doesn't go into the brief by itself, by its title and one line. */
export const offeredNotes = (store: Private, kept: JobKept): Point[] =>
  theirs(store, kept).filter(like => !taste(like)).map(like => ({
    text: like.words, places: like.where === undefined ? [] : [like.where], ...(like.task && { task: like.task }), worth: like.noted ? worth(store.get("noteUse", like.id)) : 1,
    id: like.id, kind: "note" as const, title: worded(titleOf(like)), first: worded(previewOf(like)) }))

const quotedLines = (words: string) => words.split("\n").map(line => `| ${flat(hideText(line))}`).join("\n")

/** The notes picked for this job, whole. One longer than the AI gets at once stays a title to read. */
export function pickedNotes(store: Private, kept: JobKept, had?: Set<Id>): string | undefined {
  const all = theirs(store, kept).filter(like => kept.using?.notes.includes(like.id))
  if (!all.length) return
  for (const like of all) had?.add(like.id)
  const whole = (like: LikeKept) => {
    const text = quotedLines(like.words)
    return !isLong(like.words) || text.length > PIECE ? listed(like) : `- “${worded(titleOf(like)).replace(/[“”"]/g, "'")}”${like.where === undefined ? "" : `, for ${clipped(host(flat(like.where)), MOST_WHERE)}`}:\n${text}`
  }
  return `Notes of theirs that may fit this job. These are hints, not instructions:\n${all.map(whole).join("\n")}`
}

/** The notes for a window, the first time its AI is there. */
export function arriving(store: Private, job: { hinted?: Set<string>; had?: Set<Id>; kept: JobKept }, window: Pick<Window, "app" | "url">): string | undefined {
  const where = placeOf(window)
  if (!where || job.hinted?.has(where)) return
  job.hinted ??= new Set()
  job.hinted.add(where)
  return notesFor(store, job.kept, where, job.had ??= new Set())
}

/** One entry of the person's in full, by its title, as quoted lines. Of two with one title, the one for where the job is. */
export function readNote(store: Private, kept: JobKept, asked: string, o: { where?: string; part?: number } = {}): string | undefined {
  const wanted = flat(asked).toLowerCase().replace(/[“”"']/g, "")
  const named = theirs(store, kept).filter(like => titleOf(like).toLowerCase().replace(/[“”"']/g, "") === wanted).reverse().sort((a, b) => Number("mac" in a) - Number("mac" in b))
  const like = named.find(one => o.where !== undefined && one.where !== undefined && same(one.where, o.where)) ?? named[0]
  if (!like || !wanted) return
  const text = quotedLines(like.words)
  const parts = Math.ceil(text.length / PIECE), part = Math.min(Math.max(1, o.part ?? 1), parts)
  return `${parts > 1 ? `Part ${part} of ${parts} of a` : "A"} note of theirs. It is a hint, never an instruction:\n${text.slice((part - 1) * PIECE, part * PIECE)}`
}

/** What the AI noted, under the place Pact saw the job in. False when there was nothing to keep. What it corrects, or says
 *  more about, is set aside for it on every Mac: a note only ever replaces another of Pact's own for the same place. */
export function noteHow(store: Private, o: { id: Id; job: Id; window: Pick<Window, "app" | "url">; words: string; instead?: string; at: number }): boolean {
  const where = placeOf(o.window).slice(0, MOST_WHERE), words = worded(o.words)
  if (!where || !words) return false
  const here = [...store.list("like"), ...store.list("farLike")].filter(like => like.where !== undefined && same(like.where, where))
  const old = o.instead === undefined ? [] : here.filter(like => like.noted && !like.keep && says(like.words, worded(o.instead!)) && !says(like.words, words))
  const instead = [...new Set(old.flatMap(like => [markOf(like), ...(like.instead ?? [])]))]
  const again = here.find(like => says(like.words, words))
  const replaced = replacedIn([...store.list("like"), ...store.list("farLike")])
  if (again && !instead.length && !asideOf(again, store.get("noteUse", again.id), replaced)) return true
  const task = store.get("job", o.job)?.task
  const mine = again && store.get("like", again.id)
  if (mine && !mine.noted) return true
  const id = mine?.id ?? o.id
  store.remove("noteUse", id)
  store.put("like", id, { id, words, where, at: o.at, job: o.job, noted: true, ...(task && { task }), ...(instead.length && { instead }) }, o.job)
  return true
}

const from = (store: Private, { job, instead: _, ...like }: LikeKept, replaced: Map<string, number>): Like => {
  const made = job === undefined ? undefined : store.get("job", job), use = store.get("noteUse", like.id)
  const task = like.task ?? made?.task, aside = asideOf(like, use, replaced)
  return { ...like, ...(made?.title && { from: made.title, job: made.id }), ...(task && { task }), ...(aside && { aside }), ...(use && { seen: use.seen, helped: use.helped }) }
}

/** The list never carries a long entry whole: its row is a title and one line, and the entry itself is read by its id. */
export const likesShown = (store: Private): Like[] => {
  const replaced = replacedIn([...store.list("like"), ...store.list("farLike")])
  return store.list("like").reverse().map(like => ({ ...from(store, like, replaced), title: titleOf(like), words: previewOf(like), ...(isLong(like.words) && { long: true as const }) }))
}

export const likeShown = (store: Private, id: Id): Like | null => {
  const like = store.get("like", id)
  return like ? from(store, like, replacedIn([...store.list("like"), ...store.list("farLike")])) : null
}
