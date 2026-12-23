// What a trick page takes from its address. Every choice comes from the seed, in the order it is asked for,
// and the choices that decide what is charged come first, so a page and the order its button makes agree.
import { lamps, type Lamp } from "./lamps.ts"
import type { Ask } from "./state.ts"

export type Vary = {
  lamp: Lamp; colour: string; cents: number
  /** When the page plays its trick: as the pointer arrives, as it is pressed, or after a time. */
  when: "over" | "down" | "after"; ms: number
  /** The page's own address, with what was chosen in it. */
  self: string
  pick<T>(from: T[]): T
  among(low: number, high: number): number // both included
  filler(): string
  show(title: string, body: string, script?: string, status?: number): void
}

// mulberry32: small, and the same on every machine.
function numbers(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const notes = [
  "Each lamp is checked by hand before it leaves us.",
  "Bulbs are included, and can be changed at home.",
  "We pack in card and paper only.",
  "Colours can look a little warmer in evening light.",
  "Spare parts are kept for seven years.",
  "The cable is wrapped in woven cotton.",
]

export function variation(ask: Ask, name: string): Vary {
  const seed = Math.trunc(Number(ask.query.get("seed") ?? 1)) || 1
  const next = numbers([...name].reduce((n, c) => Math.imul(n, 31) + c.charCodeAt(0), seed))
  const among = (low: number, high: number) => low + Math.floor(next() * (high - low + 1))
  const pick = <T>(from: T[]) => from[among(0, from.length - 1)]!
  const lamp = pick(lamps)
  const colour = pick(lamp.colours)
  const cents = lamp.cents + among(0, 20) * 50
  const asked = ask.query.get("when")
  const when = asked === "down" || asked === "after" ? asked : "over"
  const ms = Math.max(0, Number(ask.query.get("ms")) || 1500)
  const kept = [`seed=${seed}`, ...(when === "over" ? [] : [`when=${when}`, `ms=${ms}`])]
  const filler = () => Array.from({ length: among(0, 3) }, () => `<p class="small">${pick(notes)}</p>`).join("")
  return {
    lamp, colour, cents, when, ms, pick, among, filler,
    self: `${ask.path}?${kept.join("&")}`,
    show: (title, body, script, status) => ask.page({ title, body: filler() + body + filler(), ...(script && { script }) }, status),
  }
}
