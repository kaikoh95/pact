// A mark is the kept element and what it was, by the rule of mac/Sources/Hand/Marks.swift.
import type { Item, Named } from "./hand-read.ts"

type Kept = { element: string; was: string; then: number; all: boolean }

const element = (item: Item) => `${item.loader} ${item.backend}`
const counts = (list: string[]) => list.reduce((found, one) => found.set(one, (found.get(one) ?? 0) + 1), new Map<string, number>())

const MOST = 2000 // of one window; the ones seen longest ago are forgotten first

export function openMarks() {
  const known = new Map<number, Map<string, Kept>>() // of each window, as the newest look that had each says
  let last = 0

  /** A mark for each control of a look, in order: the one it had, or one never used before. */
  function keep(window: number, named: Named[], items: Item[], all: boolean): string[] {
    const earlier = known.get(window) ?? new Map<string, Kept>()
    const alive = new Set(items.map(element))
    const like = counts(named.map(one => one.was))
    const taken = new Set<string>()
    const newest = (found: string[]) => found.sort((a, b) => Number(b) - Number(a))[0]
    const take = (mark: string | undefined) => { if (mark) taken.add(mark); return mark }
    const same = named.map(one => take(newest([...earlier].filter(([mark, kept]) => !taken.has(mark) && kept.element === element(items[one.item]!) && kept.was === one.was).map(([mark]) => mark))))
    // Made anew: the one kept is gone from the page, and there is one like it now as there was one then.
    const marks = named.map((one, i) => same[i] ?? (like.get(one.was) === 1
      ? take(newest([...earlier].filter(([mark, kept]) => !taken.has(mark) && kept.then === 1 && kept.was === one.was && !alive.has(kept.element)).map(([mark]) => mark)))
      : undefined) ?? `${++last}`)
    // what was seen now goes to the end, so that the first are the ones seen longest ago
    const next = new Map(earlier)
    named.forEach((one, i) => {
      next.delete(marks[i]!)
      next.set(marks[i]!, { element: element(items[one.item]!), was: one.was, then: like.get(one.was)!, all })
    })
    for (const mark of [...next.keys()].slice(0, Math.max(0, next.size - MOST))) next.delete(mark)
    known.set(window, next)
    return marks
  }

  /** The control that is this mark's now, or nothing. Never a second best. `named` is everything that can be scrolled to. */
  function find(window: number, mark: string, named: Named[], items: Item[]): Named | undefined {
    const kept = known.get(window)?.get(mark)
    if (!kept) return
    const still = named.find(one => element(items[one.item]!) === kept.element)
    if (still?.was === kept.was) return still
    const like = named.filter(one => one.was === kept.was)
    if (like.length !== 1 || kept.then !== 1) return
    // A look at what showed counted only that: one further off may have been there all along.
    const view = items[like[0]!.item]!.view
    if (kept.all || (view && view[2] >= 2 && view[3] >= 2)) return like[0]
  }

  /** Numbers start at 1 again, when no window is watched. */
  const reset = () => { known.clear(); last = 0 }

  return { keep, find, reset, forget: (window: number) => known.delete(window) }
}
export type Marks = ReturnType<typeof openMarks>
