import type { Circle } from "../../../service/src/contract.ts"
import { cut } from "../look/words.ts"

export type RoomNews = { circle: string; words: string; lines: number }

const names = (by: string[] | undefined) => {
  const all = (by ?? []).map((name) => cut(name))
  if (all.length === 0) return "Someone"
  if (all.length === 1) return all[0]!
  if (all.length === 2) return `${all[0]} and ${all[1]}`
  return `${all[0]} and ${all.length - 1} others`
}

export const newLines = (count: number) => (count === 1 ? "1 new line" : `${count} new lines`)

/** What the avatar circle's list holds of the rooms: one line for each room with something unseen, the newest first. A muted room and the one that is open have none. */
export function roomNews(circles: Circle[] | null | undefined, path: string): RoomNews[] {
  return (circles ?? [])
    .filter((circle) => circle.chat && circle.chat.unseen > 0 && !circle.chat.mute && path !== `/circles/${circle.id}`)
    .sort((a, b) => (b.chat!.at ?? 0) - (a.chat!.at ?? 0))
    .map((circle) => ({ circle: circle.id, words: `${names(circle.chat!.by)} ${circle.chat!.job ? "started a shared job" : "wrote"} in ${cut(circle.name)}`, lines: circle.chat!.unseen }))
}

export const newCount = (fresh: number) => (fresh > 0 ? `${fresh} new` : undefined)

/** The words under the avatar stay what Pact is doing. Something that lasts (a call, someone watching) is said there only when Pact has nothing else to say. */
export function pill(said: { line: string; idle: boolean }, lasting?: string): { line: string; quiet: boolean } {
  if (said.idle && lasting) return { line: lasting, quiet: false }
  return { line: said.line, quiet: said.idle }
}
