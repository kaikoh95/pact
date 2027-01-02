// What each Mac of a person keeps, shown as one on all of them: notes, learnings, recipes and promises. Each thing stays
// on its Mac, is called by that Mac's id and its own, and a change to it is made there.
import type { Learning, Like, MacLine, On, PromiseLine, PromiseWhole, RecipeLine, Views as Seen } from "./contract.ts"
import { farId } from "./mac-id.ts"

type Mac = Pick<MacLine, "id" | "name" | "reach">
type Others<T> = { mac: Mac; got: T }[]
const mark = (mac: Mac): On => ({ mac: mac.id, name: mac.name, ...(mac.reach === "away" && { away: true as const }) })

const like = (one: Like, mac: Mac): Like => ({ ...one, id: farId(mac.id, one.id), ...(one.job && { job: farId(mac.id, one.job) }), on: mark(mac) })
const learning = (one: Learning, mac: Mac): Learning => ({ ...one, id: farId(mac.id, one.id), on: mark(mac) })
const recipe = <R extends RecipeLine>(one: R, mac: Mac): R => ({ ...one, id: farId(mac.id, one.id), on: mark(mac) })
const promise = ({ room: _, ...one }: PromiseLine, mac: Mac): PromiseLine => ({ ...one, id: farId(mac.id, one.id), ...(one.from !== undefined && { from: farId(mac.id, one.from) }), on: mark(mac) })

type Recipe = Seen[`recipe/${string}`]
function wholeRecipe(one: Recipe, mac: Mac): Recipe {
  return { ...recipe(one, mac), ran: one.ran.map(({ picture: _, room: __, app, ...job }) => ({ ...job, id: farId(mac.id, job.id), ...(app && { app: { name: app.name } }), on: mark(mac) })) }
}
function wholePromise({ asking: _, ...one }: PromiseWhole, mac: Mac): PromiseWhole {
  return {
    ...one, ...promise(one, mac), ...(one.linked && { linked: one.linked.map(line => promise(line, mac)) }),
    ...(one.about && { about: { ...one.about, id: farId(mac.id, one.about.id) } }), ...(one.seen && { seen: one.seen.map(seen => ({ ...seen, job: farId(mac.id, seen.job) })) }),
  }
}

/** One thing of another Mac, by the view that shows it. */
export const ONE: Record<string, (value: never, mac: Mac) => unknown> = { "like/": like, "recipe/": wholeRecipe, "promise/": wholePromise, "draft/": (value: unknown) => value }

const soonest = (a: PromiseLine, b: PromiseLine) => (a.next?.at ?? Infinity) - (b.next?.at ?? Infinity)
/** A list of all Macs, by the view that shows it. */
export const LISTS: Record<string, (own: never, others: never, name: string) => unknown> = {
  likes: (own: Like[], others: Others<Like[]>) => [...own, ...others.flatMap(({ mac, got }) => got.map(one => like(one, mac)))].sort((a, b) => b.at - a.at),
  learnings: (own: Seen["learnings"], others: Others<Seen["learnings"]>): Seen["learnings"] => ({
    on: own.on || others.some(({ got }) => got.on), lines: [...own.lines, ...others.flatMap(({ mac, got }) => got.lines.map(one => learning(one, mac)))],
  }),
  recipes: (own: RecipeLine[], others: Others<RecipeLine[]>) => [...own, ...others.flatMap(({ mac, got }) => got.map(one => recipe(one, mac)))],
  promises: (own: Seen["promises"], others: Others<Seen["promises"]>): Seen["promises"] => ({
    open: [...own.open, ...others.flatMap(({ mac, got }) => got.open.map(one => promise(one, mac)))].sort(soonest),
    done: own.done + others.reduce((sum, { got }) => sum + got.done, 0), news: own.news + others.reduce((sum, { got }) => sum + got.news, 0),
  }),
  "promises/": (own: Seen[`promises/${string}`] | null, others: Others<Seen[`promises/${string}`]>, name: string) => own && {
    list: [...own.list, ...others.flatMap(({ mac, got }) => got.list.map(one => promise(one, mac)))].sort((a, b) => b.ended!.at - a.ended!.at).slice(0, Number(name.split("/")[1])),
    total: own.total + others.reduce((sum, { got }) => sum + got.total, 0),
  },
}
export const KEPT = [...Object.keys(LISTS), ...Object.keys(ONE)]
