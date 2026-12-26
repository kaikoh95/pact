import type { Patch } from "./contract.ts"

export function patch(data: any, entry: Patch[number]): unknown {
  const [[head, ...rest]] = entry as [(string | number)[]]
  if (head === undefined) return entry.length === 1 ? null : entry[1]
  const copy = Array.isArray(data) ? data.slice() : { ...data }
  if (rest.length) copy[head] = patch(copy[head], (entry.length === 1 ? [rest] : [rest, entry[1]]) as Patch[number])
  else if (entry.length === 2) copy[head] = entry[1]
  else if (Array.isArray(copy)) copy.splice(head as number, 1)
  else delete copy[head]
  return copy
}
