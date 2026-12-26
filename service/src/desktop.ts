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

/** Whose the screen is after one piece of news: something the person did, or only the time. The same value comes back where nothing changed.
 *  secure: the Mac says keys may go where no tap hears them, so quiet proves nothing and the screen is not handed back. */
export function yielding(was: Screen, news: { at: number; input?: "move" | "use"; secure?: boolean }): Screen {
  if (news.input) return { is: "theirs", used: (was.is !== "pact" && was.used) || news.input === "use", last: news.at }
  if (news.secure) return was.is === "returning" ? { is: "theirs", used: was.used, last: news.at } : was
  if (was.is === "theirs") return news.at - was.last >= QUIET ? { is: "returning", used: was.used, from: news.at } : was
  if (was.is === "returning") return news.at - was.from >= NOTICE ? { is: "pact" } : was
  return was
}

/** How long until the time alone could change whose the screen is. */
export function due(screen: Screen, at: number): number | undefined {
  if (screen.is === "theirs") return Math.max(0, screen.last + QUIET - at)
  if (screen.is === "returning") return Math.max(0, screen.from + NOTICE - at)
}

/** What a job that could go, and doesn't, shows for it. resumes: when Pact carries on by itself, for the countdown.
 *  after: the title of the job that has the desktop. begun: it has done something already. */
export function standing(o: { holds: boolean; after?: string; screen: Screen; begun: boolean }): { line: string; resumes?: number } | undefined {
  if (!o.holds) return { line: o.after === undefined ? "Waiting its turn" : `Waiting its turn, after “${o.after}”` }
  if (o.screen.is === "theirs") return { line: "Paused while you use your Mac" }
  if (o.screen.is === "returning") return { line: o.begun ? "Carrying on in a moment" : "Starting in a moment", resumes: o.screen.from + NOTICE }
}
