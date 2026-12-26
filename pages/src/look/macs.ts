import type { MacLine, On } from "../../../service/src/contract.ts"

export const onMac = (on: On): string => (on.away ? `Can’t reach ${on.name} right now` : `on ${on.name}`)

export type MacChip = { id: string; name: string; off?: "asleep" | "out of reach" }

/** The Macs to pick from for one ask. None when there is only one Mac: then there is nothing to pick. */
export function macChips(macs: MacLine[] | undefined): MacChip[] {
  if (!macs || macs.length < 2) return []
  return macs.map(({ id, name, reach }) => ({ id, name, ...(reach !== "here" && { off: reach === "asleep" ? ("asleep" as const) : ("out of reach" as const) }) }))
}
