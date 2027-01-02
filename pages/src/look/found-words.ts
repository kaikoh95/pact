import type { Block } from "../../../service/src/contract.ts"

export type Chart = Extract<Block, { is: "chart" }>

/** What a press sends: the button's words and what is shown beside it, and nothing an AI could put out of sight. */
export function pressWords(label: string, thing?: { name: string; about?: string | undefined; price?: string | undefined }): string {
  if (!thing) return label
  return `${label}: ${[thing.name, thing.about, thing.price].filter(Boolean).join(", ")}`
}

export function figure(value: number, { before = "", after = "" }: Pick<Chart, "before" | "after">): string {
  const digits = Math.abs(value).toLocaleString("en-GB", { maximumFractionDigits: 2 })
  // a currency sign goes after the minus, and a word is kept apart from its number
  return `${value < 0 ? "−" : ""}${before}${digits}${/^\p{L}/u.test(after) ? " " : ""}${after}`
}

/** Round numbers that hold every value. Bars start at nought, as their length is the amount. */
export function scale({ as, points }: Chart): { low: number; high: number; ticks: number[] } {
  const values = points.map((point) => point.value)
  let low = Math.min(...values), high = Math.max(...values)
  if (as === "bars") {
    low = Math.min(0, low)
    high = Math.max(0, high)
  }
  if (high === low) {
    low -= Math.abs(low) / 10 || 1
    high += Math.abs(high) / 10 || 1
  }
  const rough = (high - low) / 3, ten = 10 ** Math.floor(Math.log10(rough))
  const step = ten * [1, 2, 2.5, 5, 10].find((one) => one * ten >= rough)!
  const first = Math.floor(low / step), last = Math.ceil(high / step)
  if (!Number.isFinite(step) || !step || !Number.isFinite(last - first)) return { low, high, ticks: [low, high] }
  const ticks = Array.from({ length: Math.min(12, last - first + 1) }, (_, i) => Number(((first + i) * step).toPrecision(12)))
  return { low: ticks[0]!, high: ticks.at(-1)!, ticks }
}

/** Which of the names under a chart are written, so that none runs into the next: every nth, counted from the last. */
export const named = (count: number, room: number, widest: number): ((i: number) => boolean) => {
  const every = Math.max(1, Math.ceil((widest + 10) / (room / count)))
  return (i) => (count - 1 - i) % every === 0
}

export const host = (url: string) => new URL(url).hostname.replace(/^www\./, "")
