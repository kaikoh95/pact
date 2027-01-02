import type { Met, Walk } from "../../../service/src/contract.ts"

export type Passed = Walk & { title: string }
/** One place on a run's way, with all that it met there. */
export type Stop = { id: string; name: string; kind: "you" | "recipe" | "promise" | "place"; passed: Passed[]; fresh: boolean }

/** A run's path, by where things are, in the order it first got there. */
export function stopsOf(path: Walk[], met: Met[]): Stop[] {
  const known = new Map(met.map((one) => [one.id, one])), stops = new Map<string, Stop>()
  for (const one of path) {
    const what = known.get(one.id)
    if (!what) continue
    const own = one.kind === "recipe" || one.kind === "promise"
    const id = own ? `${one.kind} ${one.id}` : what.where?.toLowerCase() ?? "you"
    let stop = stops.get(id)
    if (!stop) stops.set(id, stop = { id, name: own ? what.title : what.where ?? "You", kind: own ? one.kind as "recipe" | "promise" : what.where === undefined ? "you" : "place", passed: [], fresh: true })
    stop.passed.push({ ...one, title: what.title })
    if (one.how !== "new") stop.fresh = false
  }
  return [...stops.values()]
}

/** What it comes to, in words. */
export function said(stops: Stop[]): string {
  const all = stops.flatMap((stop) => stop.passed.filter((one) => one.kind !== "place"))
  const fresh = stops.flatMap((stop) => stop.passed.filter((one) => one.how === "new")).length, used = all.filter((one) => one.how !== "new").length, helped = all.filter((one) => one.how === "helped").length
  const things = (n: number) => `${n} ${n === 1 ? "thing" : "things"}`
  return [used ? `Used ${things(used)} it knew${helped ? `, ${helped} of which really helped` : ""}` : "Used nothing it knew", fresh ? `learned ${things(fresh)}` : "learned nothing new"].join(" and ")
}

export const STEP = 104, HEAD = 84
/** The middle of each stop, in pixels down and hundredths across. The first is where the run sets off. */
export const spotAt = (i: number) => i === 0 ? { x: 50, y: HEAD - 24 } : { x: i % 2 ? 27 : 73, y: HEAD + STEP * (i - 1) + 72 }
export const highOf = (stops: number) => HEAD + STEP * stops + 24
/** wide: how many pixels the map is across. */
export function wayOf(stops: number, wide: number): string {
  const across = (i: number) => (spotAt(i).x * wide) / 100
  let way = ""
  for (let i = 0; i <= stops; i++) {
    const { y } = spotAt(i), x = across(i)
    if (!i) way = `M${x} ${y}`
    else { const before = spotAt(i - 1), half = (before.y + y) / 2; way += ` C${across(i - 1)} ${half} ${x} ${half} ${x} ${y}` }
  }
  return way
}
