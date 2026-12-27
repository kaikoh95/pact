import { written } from "../../../engine/src/money.ts"
import type { PromiseLook } from "../../../service/src/contract.ts"

export const NEWEST = 3

export type Said = { words: string; tone?: "good" | "warm" }
export type LookRow = { id: string; look: PromiseLook; said?: Said }
export type DayRow = { id: string; at: number; looks: LookRow[]; range?: string; missed: number }

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0)
/** $185, and $185.50 where there are cents. */
export const short = (price: NonNullable<PromiseLook["price"]>, currency: string) => written(price, currency).replace(/[.,]00(?!\d)/, "")

function against(look: PromiseLook, before: PromiseLook | undefined, currency: string, does: boolean): Said | undefined {
  if (look.trouble !== undefined) return { words: does ? "Not done" : look.limit ? "Couldn’t look" : "Couldn’t read", tone: "warm" }
  if (does) return { words: "Done", tone: "good" }
  if (!look.price || before?.price?.currency !== look.price.currency) return
  const by = look.price.cents - before.price.cents
  if (by === 0) return { words: "No change" }
  return { words: `${short({ ...look.price, cents: Math.abs(by) }, currency)} ${by < 0 ? "less" : "more"}`, ...(by < 0 && { tone: "good" as const }) }
}

function rangeOf(looks: LookRow[], currency: string): string | undefined {
  const prices = looks.flatMap(({ look }) => (look.price && look.trouble === undefined ? [look.price] : []))
  if (!prices.length || prices.some((price) => price.currency !== prices[0]!.currency)) return
  const low = prices.reduce((a, b) => (b.cents < a.cents ? b : a)), high = prices.reduce((a, b) => (b.cents > a.cents ? b : a))
  if (low.cents !== high.cents) return `${short(low, currency)} to ${short(high, currency)}`
  return prices.length > 1 ? `${short(low, currency)}, no change` : short(low, currency)
}

/** The newest looks one by one, and those before them by the day, all by the clock of whoever reads them. */
export function byDay(trail: PromiseLook[], currency: string, does = false): { newest: LookRow[]; days: DayRow[] } {
  const rows: LookRow[] = []
  let before: PromiseLook | undefined
  for (const look of [...trail].sort((a, b) => a.at - b.at)) {
    const said = against(look, before, currency, does)
    rows.push({ id: String(look.n), look, ...(said && { said }) })
    if (look.price && look.trouble === undefined) before = look
  }
  rows.reverse()
  const days = new Map<number, LookRow[]>()
  for (const row of rows.slice(NEWEST)) {
    const at = midnight(row.look.at)
    days.set(at, [...(days.get(at) ?? []), row])
  }
  return {
    newest: rows.slice(0, NEWEST),
    days: [...days].map(([at, looks]) => {
      const range = rangeOf(looks, currency)
      return { id: String(at), at, looks, missed: looks.reduce((sum, { look }) => sum + (look.missed ?? 0), 0), ...(range !== undefined && { range }) }
    }),
  }
}
