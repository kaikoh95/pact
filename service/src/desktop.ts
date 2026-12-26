import { limits, seconds } from "../../engine/src/limits.ts"
import type { Id } from "../../engine/src/types.ts"

export const QUIET = seconds(limits.job.quietSeconds), NOTICE = seconds(limits.job.noticeSeconds)

/** able: it could go now, so not asleep and not held for want of an AI. */
export type Waiting = { id: Id; joined: number; able: boolean }

/** Who has the Mac's desktop. Whoever holds it keeps it for as long as it can go; then the one that joined first. */
export function turn(waiting: Waiting[], holder: Id | undefined): Id | undefined {
  if (waiting.some(one => one.id === holder && one.able)) return holder
  let next: Waiting | undefined
  for (const one of waiting) if (one.able && (!next || one.joined < next.joined)) next = one
  return next?.id
}

/** used: they pressed a button or a key, which the record is told, and not only moved the pointer. */
export type Screen = { is: "pact" } | { is: "theirs"; used: boolean; last: number } | { is: "returning"; used: boolean; from: number }

/** Whose the screen is after one piece of news: something the person did, or only the time. The same value comes back where nothing changed. */
export function yielding(was: Screen, news: { at: number; input?: "move" | "use" }): Screen {
  if (news.input) return { is: "theirs", used: (was.is !== "pact" && was.used) || news.input === "use", last: news.at }
  if (was.is === "theirs") return news.at - was.last >= QUIET ? { is: "returning", used: was.used, from: news.at } : was
  if (was.is === "returning") return news.at - was.from >= NOTICE ? { is: "pact" } : was
  return was
}
