// The proof that the Mac which keeps a room's order told two stories: two entries with one number, both signed by it.
// Anyone can check the file by itself. A later entry doesn't name the gate's key, so the file carries it.
import { forked } from "../../engine/src/room.ts"
import type { Entry, Hex, Id, RoomBody } from "../../engine/src/types.ts"

export type TwoStories = { pact: 1; twoStories: { room: Id; gate: Hex; entries: [Entry<RoomBody>, Entry<RoomBody>] } }

/** The file's text, or nothing where the two entries prove nothing. */
export function storiesProof(two: [Entry<RoomBody>, Entry<RoomBody>] | undefined, gate: Hex | undefined): string | undefined {
  if (!two || gate === undefined || two[0].n === 1 || !forked(two[0], two[1], gate)) return
  return `${JSON.stringify({ pact: 1, twoStories: { room: two[0].event.log, gate, entries: two } } satisfies TwoStories, null, 2)}\n`
}

/** Whether a saved file proves it: both entries have one number in one room, differ, and carry the same key's signature. */
export function provesTwoStories(text: string): boolean {
  try {
    const { twoStories: { gate, entries: [a, b] } } = JSON.parse(text) as TwoStories
    return a.n !== 1 && forked(a, b, gate)
  } catch {
    return false
  }
}
