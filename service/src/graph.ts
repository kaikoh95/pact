// What Pact knows, as one graph: notes, recipes and promises are its points. Two labels tie them together. A place is
// where something holds, which Pact saw for itself. A task is the kind of work, which the quick model names once for a
// job. Nothing here is read by the gate, except that what a press did before can take an easing away or give one back.
import { limits } from "../../engine/src/limits.ts"
import type { Id, Recipe } from "../../engine/src/types.ts"
import type { Met, Walk } from "./contract.ts"
import { titleOf } from "./likes.ts"
import type { JobKept, LikeKept, Private } from "./private.ts"
import { hideText, visible } from "./private-fields.ts"
import type { Offered } from "./picking.ts"

/** How a note did in this Mac's own jobs: how many had it, and in how many it was named as a help. */
export type NoteUse = { id: Id; seen: number; helped: number; last: number }
declare module "./private.ts" {
  interface Kinds { noteUse: NoteUse }
}

const TASK = 40
const flat = (text: string) => text.replace(/\s+/g, " ").trim()
const host = (name: string) => name.toLowerCase().replace(/^www\./, "")
const siteOf = (url: string | undefined) => { const name = url === undefined ? undefined : URL.parse(url)?.hostname; return name ? host(name) : undefined }

const appName = (bundle: string) => { const name = bundle.split(".").at(-1) ?? bundle; return name.slice(0, 1).toUpperCase() + name.slice(1) }

/** The sites a recipe works at, or its apps when it has none. */
export const placesOf = (recipe: Pick<Recipe, "needs" | "steps">): string[] => {
  const sites = [...recipe.needs.signedIn.map(host), ...recipe.steps.flatMap(step => [step.where?.site && host(step.where.site), siteOf(step.url)])].filter((site): site is string => !!site)
  return [...new Set(sites.length ? sites : recipe.needs.apps.map(appName))]
}

/** Where a promise has found what it looks for. */
export const promisePlaces = (promise: { looks: { where?: string }[]; seen?: { where?: string }[] }): string[] =>
  [...new Set([...promise.looks, ...promise.seen ?? []].flatMap(one => one.where ? [siteOf(one.where) ?? host(one.where)] : []))]

/** A task's name as the quick model gave it, or the one already in use that says the same. */
export function taskNamed(said: unknown, known: string[]): string | undefined {
  if (typeof said !== "string") return
  const name = flat(visible(hideText(said))).replace(/[.!"“”]+$/g, "")
  if (!name || name.length > TASK || name.includes("••")) return
  return known.find(one => one.toLowerCase() === name.toLowerCase()) ?? name
}

/** The tasks in use, the commonest first. */
export function tasksOf(store: Private): string[] {
  const many = new Map<string, number>()
  for (const { task } of [...store.list("job"), ...store.list("like"), ...store.list("farLike"), ...store.list("recipe")]) if (task) many.set(task, (many.get(task) ?? 0) + 1)
  return [...many].sort((a, b) => b[1] - a[1]).map(([task]) => task)
}

// ---- finding ----

const segments = new Intl.Segmenter(undefined, { granularity: "word" })
const spelled = (text: string): string[] =>
  [...segments.segment(text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase())].filter(one => one.isWordLike).flatMap(one => one.segment.split(/[._]/))
const wordsOf = (text: string): string[] => spelled(text).filter(word => word.length > 1 || /[^\p{Script=Latin}\d]/u.test(word))

const alike = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)))

export type Point = Offered & { text: string; places: string[]; task?: string; worth: number }

const LINK = 0.5, SHARE = 8
/** How much a word tells when this many of all have it. One that half of them have tells nothing. */
const rare = (all: number, many: number) => many && many * 2 <= Math.max(all, 2) ? Math.log(1 + all / many) : 0
const TEXT = 2000

/** The points most likely to fit, when there are more than a quick model should read: by the words they share with the
 *  task, the rare ones counting most, then along the links of those to what is at the same place or for the same task.
 *  said: what earlier jobs of each task were asked as, so that other words for the same thing still lead there. */
export function shortlist<T extends Point>(wish: string, points: T[], said: Map<string, string>, most: number): T[] {
  if (points.length <= most) return points
  const asked = [...new Set(wordsOf(wish))]
  const read = points.map(one => ({ name: new Set(wordsOf(`${one.title} ${one.places.join(" ")} ${one.task ?? ""}`)), text: new Set(wordsOf(one.text.slice(0, TEXT))) }))
  const holds = (words: Set<string>, word: string) => { if (words.has(word)) return true; for (const other of words) if (alike(other, word)) return true; return false }
  const score = points.map(() => 0)
  for (const word of asked) {
    const how = read.map(one => holds(one.name, word) ? 2 : holds(one.text, word) ? 1 : 0)
    const many = how.filter(Boolean).length
    how.forEach((n, i) => { score[i]! += n * rare(points.length, many) })
  }
  const tie = new Map<string, number>()
  const raise = (key: string, by: number) => { if (by > (tie.get(key) ?? 0)) tie.set(key, by) }
  const ties = (one: T) => [...one.places.map(place => `at ${host(place)}`), ...(one.task ? [`for ${one.task}`] : [])]
  points.forEach((one, i) => { for (const key of ties(one)) raise(key, score[i]!) })
  const earlier = [...said].map(([task, words]) => ({ task, words: new Set(wordsOf(words.slice(0, TEXT))) }))
  const near = new Map<string, number>()
  for (const word of asked) {
    const same = earlier.filter(one => holds(one.words, word)), by = rare(earlier.length, same.length)
    for (const one of same) near.set(one.task, (near.get(one.task) ?? 0) + 2 * by)
  }
  const led = points.map(one => LINK * Math.max(0, ...ties(one).map(key => tie.get(key) ?? 0)) + (near.get(one.task ?? "") ?? 0))
  const whole = points.map((one, i) => ({ i, by: score[i]! + led[i]! + one.worth / 10 }))
  // those that a link brought more than their own words can't fill the room with one kind of task
  const many = new Map<string, number>(), rest: number[] = [], kept = new Set<number>()
  for (const { i } of whole.sort((a, b) => b.by - a.by || b.i - a.i)) {
    if (kept.size === most) break
    const task = points[i]!.task ?? "", had = many.get(task) ?? 0
    const byLink = led[i]! >= score[i]!
    if (byLink && had >= most / SHARE) { rest.push(i); continue }
    if (byLink) many.set(task, had + 1)
    kept.add(i)
  }
  for (const i of rest) if (kept.size < most) kept.add(i)
  return points.filter((_, i) => kept.has(i))
}

// ---- merging, scoring and setting aside ----

const plain = (words: string) => spelled(words).join(" ")
/** Names a note by what it says and where, which is the same on every Mac. */
export const markOf = (like: Pick<LikeKept, "where" | "words">) => `${host(like.where ?? "")} ${plain(like.words)}`
export const says = (a: string, b: string) => plain(a) === plain(b)

/** From 0 to 1: what share of the jobs that had it, it helped. One never tried is in the middle, so it gets its turn. */
export const worth = (use: NoteUse | undefined): number => ((use?.helped ?? 0) + 1) / ((use?.seen ?? 0) + 2)

/** When each note was last replaced, by its mark. A note written again after that holds again. */
export function replacedIn(likes: LikeKept[]): Map<string, number> {
  const when = new Map<string, number>()
  for (const like of likes) for (const mark of like.instead ?? []) if (mark !== markOf(like)) when.set(mark, Math.max(when.get(mark) ?? 0, like.at))
  return when
}

/** Why a note no longer goes along. Only one Pact wrote itself, and never one the person brought back. */
export function asideOf(like: LikeKept, use: NoteUse | undefined, replaced: Map<string, number>): "replaced" | "unused" | undefined {
  if (!like.noted || like.keep) return
  if ((replaced.get(markOf(like)) ?? -1) >= like.at) return "replaced"
  return use && use.helped === 0 && use.seen >= limits.graph.unhelpful ? "unused" : undefined
}

/** Called once as a job ends: each note it had counts as seen, and those its AI named as a help count as that too. */
export function countUse(store: Private, had: Iterable<Id>, helped: string[], at: number): Id[] {
  const good: Id[] = []
  const named = new Set(helped.map(plain))
  for (const id of new Set(had)) {
    const like = store.get("like", id) ?? store.get("farLike", id)
    if (!like) continue
    const use = store.get("noteUse", id) ?? { id, seen: 0, helped: 0, last: 0 }
    const help = named.has(plain(like.words)) || (like.title !== undefined && named.has(plain(like.title)))
    if (help) good.push(id)
    store.put("noteUse", id, { id, seen: use.seen + 1, helped: use.helped + (help ? 1 : 0), last: at })
  }
  return good
}

// ---- the path of a run ----

/** Each thing once in a run. One that helped was given before, and keeps its place. */
export function walk(kept: Pick<JobKept, "path">, one: Omit<Walk, "at">, at: number): boolean {
  const path = kept.path ??= [], had = path.find(other => other.id === one.id)
  if (!had) return path.push({ at, ...one }) > 0
  if (one.how === "given" || had.how !== "given") return false
  had.how = one.how
  return true
}

/** What those things are called now, each once. Jobs from before paths were kept have only what was picked for them. */
export function metOn(store: Private, path: Walk[]): Met[] {
  const name = ({ id, kind }: Walk): Omit<Met, "id"> | undefined => {
    switch (kind) {
      case "you": return { title: "What you told Pact" }
      case "place": return { title: id, where: id }
      case "recipe": { const recipe = store.get("recipe", id); return recipe && { title: recipe.name } }
      case "promise": { const promise = store.get("promise", id); return promise && { title: promise.title } }
      case "button": { const button = store.get("pressed", id); return button && { title: `“${button.name}” ${button.did === "opens" ? "only opens the next step" : "does it at once"}`, where: button.where } }
      case "note": { const like = store.get("like", id) ?? store.get("farLike", id); return like && { title: titleOf(like), ...(like.where !== undefined && { where: like.where }) } }
    }
  }
  return [...new Map(path.map(one => [one.id, one])).values()].flatMap(one => { const met = name(one); return met ? [{ id: one.id, ...met }] : [] })
}
export function pathShown(store: Private, path: Walk[]): { path: Walk[]; met: Met[] } | undefined {
  const met = metOn(store, path), known = new Set(met.map(one => one.id)), shown = path.filter(one => known.has(one.id))
  return shown.length ? { path: shown, met } : undefined
}
export const pathOf = (job: JobKept): Walk[] => job.path ?? [
  ...(job.using?.notes ?? []).map((id): Walk => ({ at: job.started, id, kind: "note", how: "given" })),
  ...(job.using?.recipes ?? []).map((id): Walk => ({ at: job.started, id, kind: "recipe", how: "given" })),
]
