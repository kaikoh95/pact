import { limits, seconds } from "../../engine/src/limits.ts"
import type { Id } from "../../engine/src/types.ts"

export const QUIET = seconds(limits.job.quietSeconds), NOTICE = seconds(limits.job.noticeSeconds)

/** able: it could go now, so not asleep and not held for want of an AI. */
export type Waiting = { id: Id; joined: number; able: boolean; asking?: true }

/** Who has the Mac's desktop. Whoever holds it keeps it for as long as it can go; then the one that joined first.
 *  One that is asking gives way to one that isn't. */
export function turn(waiting: Waiting[], holder: Id | undefined): Id | undefined {
  const able = waiting.filter(one => one.able), busy = able.filter(one => !one.asking), from = busy.length ? busy : able
  if (from.some(one => one.id === holder)) return holder
  let next: Waiting | undefined
  for (const one of from) if (!next || one.joined < next.joined) next = one
  return next?.id
}

/** used: they pressed a button or a key, which the record is told, and not only moved the pointer.
 *  afar: all of it came from Your Mac in a browser of theirs, and nothing from the Mac itself. */
export type Screen = { is: "pact" } | { is: "theirs"; used: boolean; last: number; afar?: true } | { is: "returning"; used: boolean; from: number; afar?: true }

/** Whose the screen is after one piece of news: something the person did, or only the time. The same value comes back where nothing changed.
 *  secure: the Mac says keys may go where no tap hears them, so quiet proves nothing and the screen is not handed back. */
export function yielding(was: Screen, news: { at: number; input?: "move" | "use"; afar?: boolean; secure?: boolean }): Screen {
  const afar = was.is !== "pact" && was.afar && { afar: true as const }
  if (news.input) return { is: "theirs", used: (was.is !== "pact" && was.used) || news.input === "use", last: news.at, ...(news.afar && (was.is === "pact" || was.afar) && { afar: true as const }) }
  if (news.secure) return was.is === "returning" ? { is: "theirs", used: was.used, last: news.at, ...afar } : was
  if (was.is === "theirs") return news.at - was.last >= QUIET ? { is: "returning", used: was.used, from: news.at, ...afar } : was
  if (was.is === "returning") return news.at - was.from >= NOTICE ? { is: "pact" } : was
  return was
}

/** They ended Your Mac: Pact may go on at once, unless somebody is at the Mac itself or keys may go where no tap hears them. */
export const endsAfar = (screen: Screen, secure: boolean): boolean => screen.is !== "pact" && screen.afar === true && !secure

/** How long until the time alone could change whose the screen is. */
export function due(screen: Screen, at: number): number | undefined {
  if (screen.is === "theirs") return Math.max(0, screen.last + QUIET - at)
  if (screen.is === "returning") return Math.max(0, screen.from + NOTICE - at)
}

export const AWAY = seconds(limits.job.awaySeconds), AWAY_NOTICE = seconds(limits.job.awayNoticeSeconds)

/** near: the last sign of the person who took over. going: since when the job says it is handing back. */
export type Away = { near: number; going?: number }

/** What time alone makes of a person who took over. "gone": they are away, and were told. */
export function leaving(was: Away, at: number): Away | "gone" {
  if (was.going !== undefined) return at - was.going >= AWAY_NOTICE ? "gone" : was
  return at - was.near >= AWAY ? { ...was, going: at } : was
}
export const leavesIn = (away: Away, at: number): number => Math.max(0, away.going === undefined ? away.near + AWAY - at : away.going + AWAY_NOTICE - at)

/** What a job that could go, and doesn't, shows for it. resumes: when Pact carries on by itself, for the countdown.
 *  after: the title of the job that has the desktop. begun: it has done something already. */
export function standing(o: { holds: boolean; after?: string; screen: Screen; begun: boolean }): { line: string; resumes?: number } | undefined {
  if (!o.holds) return { line: o.after === undefined ? "Waiting its turn" : `Waiting its turn, after “${o.after}”` }
  if (o.screen.is === "theirs") return { line: "Paused while you use your Mac" }
  if (o.screen.is === "returning") return { line: o.begun ? "Carrying on in a moment" : "Starting in a moment", resumes: o.screen.from + NOTICE }
}
