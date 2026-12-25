// A later entry doesn't name the gate's key, so the file carries it.
import { forked } from "../../engine/src/room.ts"
import type { Entry, Hex, Id, RoomBody } from "../../engine/src/types.ts"

export type TwoStories = { pact: 1; twoStories: { room: Id; gate: Hex; entries: [Entry<RoomBody>, Entry<RoomBody>] } }

export function storiesProof(two: [Entry<RoomBody>, Entry<RoomBody>] | undefined, gate: Hex | undefined): string | undefined {
  if (!two || gate === undefined || two[0].n === 1 || !forked(two[0], two[1], gate)) return
  return `${JSON.stringify({ pact: 1, twoStories: { room: two[0].event.log, gate, entries: two } } satisfies TwoStories, null, 2)}\n`
}

export function provesTwoStories(text: string): boolean {
  try {
    const { twoStories: { gate, entries: [a, b] } } = JSON.parse(text) as TwoStories
    return a.n !== 1 && forked(a, b, gate)
  } catch {
    return false
  }
}
