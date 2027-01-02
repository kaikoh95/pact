import type { Like, Learning, Pressed, PromiseLine, RecipeLine } from "../../../service/src/contract.ts"

/** What Pact knows at one place. The one with no name holds what goes for everywhere. */
export type Group = { id: string; name: string; notes: Like[]; recipes: RecipeLine[]; promises: PromiseLine[]; buttons: Pressed[]; noticed: Learning[] }
export type Known = { everywhere: Group; places: Group[]; aside: Like[] }

const key = (place: string) => place.toLowerCase().replace(/^www\./, "")
export const many = (group: Group) => group.notes.length + group.recipes.length + group.promises.length + group.buttons.length + group.noticed.length

/** Everything by the site or app it holds for, the fullest first. A recipe for two sites is in both. */
export function grouped({ likes = [], recipes = [], promises = [], buttons = [], noticed = [] }: { likes?: Like[]; recipes?: RecipeLine[]; promises?: PromiseLine[]; buttons?: Pressed[]; noticed?: Learning[] }): Known {
  const groups = new Map<string, Group>()
  const at = (place = "") => {
    const id = key(place)
    let group = groups.get(id)
    if (!group) groups.set(id, group = { id, name: id.includes(".") ? id : place, notes: [], recipes: [], promises: [], buttons: [], noticed: [] })
    return group
  }
  const everywhere = at()
  const each = (places: string[] | undefined) => new Set((places?.length ? places : [""]).map(at))
  for (const like of likes) if (!like.aside) at(like.where).notes.push(like)
  for (const recipe of recipes) for (const group of each(recipe.places)) group.recipes.push(recipe)
  for (const promise of promises) for (const group of each(promise.places)) group.promises.push(promise)
  for (const button of buttons) at(button.where).buttons.push(button)
  everywhere.noticed = noticed
  groups.delete("")
  return { everywhere, places: [...groups.values()].sort((a, b) => many(b) - many(a) || a.name.localeCompare(b.name)), aside: likes.filter((like) => like.aside) }
}

export const tasksOf = (group: Group): string[] => [...new Set([...group.notes, ...group.recipes, ...group.promises].flatMap((one) => one.task ?? []))]

/** Only what holds the words, in a group whose own name doesn't. */
export function holding(group: Group, search: string): Group | undefined {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const has = (...texts: (string | undefined)[]) => { const all = texts.join(" ").toLowerCase(); return words.every((word) => all.includes(word)) }
  if (has(group.name)) return group
  const some = {
    ...group,
    notes: group.notes.filter((one) => has(one.title, one.words, one.task)), recipes: group.recipes.filter((one) => has(one.name, one.about, one.task)),
    promises: group.promises.filter((one) => has(one.title, one.sentence, one.task)), buttons: group.buttons.filter((one) => has(one.name)), noticed: group.noticed.filter((one) => has(one.words)),
  }
  return many(some) ? some : undefined
}

export type Spot = { id: string; x: number; y: number }
export type Tie = { from: string; to: string; kind: "has" | "task" }
export const HUBS = ["rules", "you", "recipes", "promises"] as const

const AROUND = 14, LINE = 20

/** Where every place stands, in hundredths of what the map shows at once. A few stand around the middle. More of them, or
 *  any on a narrow screen, stand down both sides of it, as far down as they need. */
export function placed(places: Group[], wide: boolean): { spots: Spot[]; high: number; around: boolean } {
  const around = wide && places.length <= AROUND
  if (around) {
    return { around, high: 100, spots: places.map((group, i) => {
      // half a step round, so that no line to the middle runs behind what stands above and below it
      const turn = ((i + 0.5) / places.length) * 2 * Math.PI - Math.PI / 2
      return { id: group.id, x: 50 + 40 * Math.cos(turn), y: 50 + 44 * Math.sin(turn) }
    }) }
  }
  const columns = wide ? [29, 71, 10, 90] : [17, 83], lines = Math.ceil(places.length / columns.length), step = Math.max(LINE, 100 / Math.max(lines, 1))
  return { around, high: Math.max(100, lines * step), spots: places.map((group, i) => {
    const column = i % columns.length
    return { id: group.id, x: columns[column]!, y: step * (Math.floor(i / columns.length) + (column === 0 || column === 3 ? 0.35 : 0.65)) }
  }) }
}

const EDGE = 6
/** What of it shows when the map is scrolled that far. Nothing else is drawn. */
export const inView = (spots: Spot[], top: number): Spot[] => spots.filter(({ y }) => y > top - EDGE && y < top + 100 + EDGE).map((spot) => ({ ...spot, y: spot.y - top }))

/** What ties the places that show to the middle, and to each other. */
export function ties(shown: Group[]): Tie[] {
  const lines: Tie[] = shown.flatMap((group) => [
    ...(group.notes.some((note) => !note.noted) ? [{ from: "hub you", to: group.id, kind: "has" as const }] : []),
    ...(group.notes.some((note) => note.noted) || group.buttons.length ? [{ from: "hub rules", to: group.id, kind: "has" as const }] : []),
    ...(group.recipes.length ? [{ from: "hub recipes", to: group.id, kind: "has" as const }] : []),
    ...(group.promises.length ? [{ from: "hub promises", to: group.id, kind: "has" as const }] : []),
  ])
  const tasks = shown.map((group) => new Set(tasksOf(group)))
  shown.forEach((one, i) => shown.slice(i + 1).forEach((other, j) => {
    if ([...tasks[i]!].some((task) => tasks[i + 1 + j]!.has(task))) lines.push({ from: one.id, to: other.id, kind: "task" })
  }))
  return lines
}
