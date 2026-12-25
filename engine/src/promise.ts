// A promise: Pact's word on something that can't be finished now. Everything that decides when it looks, how often,
// and whether the word was kept is here. Pure: the caller brings the time, and nothing reads a clock.
//
// A promise is always about what Pact will do, never about what the world will do. "I'll look until the 15th and tell
// you at once if it is under $150" is kept by looking and telling, whether or not the price ever fell.
import type { Money } from "./types.ts"

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR

/** A routine's rhythm. day: for a week 0 (Sunday) to 6, for a month 1 to 28. minute: of the day, 9:00 if left out. */
export type Every = { each: "day" | "week" | "month"; day?: number; minute?: number }
/** What a promise is made from. by: the date it is for. every: a routine, which has no end. tell: when to say so at once,
 *  in the person's words. budget: the task's own money. first: when to look first, if not at once. */
export type Parts = { what: string; by?: number; every?: Every; tell?: string; budget?: Money; first?: number }

/** One look. due: when it was to be. trouble: why nothing could be read, and then there is no price. told: the person
 *  was told at once. missed: the looks that fell away before it. last: the one at the date. */
export type Look = {
  n: number; at: number; due: number; found: string; where?: string; price?: Money; trouble?: string
  told?: true; missed?: number; last?: true; used?: number
}
export type Next = { at: number; why: string }
export type Ending = { outcome: "kept" | "broken" | "released"; why: string; at: number }
/** tokens: the most of its AI it may use. perDay: the most looks in any 24 hours. used: what its AI has counted so far.
 *  asking: it stopped at its cap and has asked. summed: when the weekly line was last given. */
export type Held = Parts & {
  made: number; tokens: number; perDay: number; used: number
  looks: Look[]; next?: Next; paused?: true; asking?: true; summed?: number; ended?: Ending
}

export const PER_DAY = 3 // looks in any 24 hours, unless the person raised it
export const TOKENS = 300_000 // of its AI, over the whole promise, unless the person raised it
export const LATE = 2 * HOUR // a look that starts later than this after it was due was missed, and is caught up
export const GRACE = DAY // after the date, how long the last look may still be caught up
export const APART = 15 * MINUTE // the least between two looks
const MOST_AHEAD = 7 * DAY // a look is never further away than this, so that a promise can't go quiet

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const whole = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0

/** Why these parts can't be a promise, or null. */
export function wrong(parts: Parts, now: number): string | null {
  if (typeof parts.what !== "string" || !parts.what.trim()) return "A promise says what it is about."
  if (parts.what.length > 500 || (parts.tell ?? "").length > 300) return "That is too long for a promise."
  if ((parts.by === undefined) === (parts.every === undefined)) return "A promise has a date, or it repeats. Not both."
  if (parts.by !== undefined && (!whole(parts.by) || parts.by <= now)) return "The date has to be still to come."
  if (parts.every) {
    const { each, day, minute } = parts.every
    if (each !== "day" && each !== "week" && each !== "month") return "It can repeat every day, week or month."
    if (minute !== undefined && (!whole(minute) || minute >= 24 * 60)) return "That isn't a time of day."
    if (day !== undefined && (!whole(day) || (each === "week" ? day > 6 : each === "month" ? day < 1 || day > 28 : true))) return "That isn't a day it can repeat on."
  }
  if (parts.budget !== undefined && (!whole(parts.budget.cents) || typeof parts.budget.currency !== "string")) return "That isn't an amount."
  if (parts.first !== undefined && (!whole(parts.first) || (parts.by !== undefined && parts.first > parts.by))) return "The first look has to be before the date."
  return null
}

/** The next time of a rhythm strictly after this one, by the Mac's own clock and calendar. */
export function slot(every: Every, after: number): number {
  const minute = every.minute ?? 9 * 60
  const at = new Date(after)
  at.setHours(Math.floor(minute / 60), minute % 60, 0, 0)
  if (every.each === "month") {
    at.setDate(every.day ?? 1)
    while (at.getTime() <= after) at.setMonth(at.getMonth() + 1)
    return at.getTime()
  }
  const fits = () => every.each === "day" || at.getDay() === (every.day ?? 1)
  while (at.getTime() <= after || !fits()) at.setDate(at.getDate() + 1)
  return at.getTime()
}

/** "every Monday", "every day", "on the 1st of every month". */
export function rhythm(every: Every): string {
  if (every.each === "day") return "every day"
  if (every.each === "week") return `every ${DAYS[every.day ?? 1]}`
  const day = every.day ?? 1, ending = day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th"
  return `on the ${day}${ending} of every month`
}

/** A date as a person reads it: "15 January", with the year when it isn't this one's. */
export function dated(at: number, now: number): string {
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear()
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", ...(!sameYear && { year: "numeric" }) }).format(at)
}

/** A time of day as it is said: "9am", "8:30pm". */
export function clock(at: number): string {
  const d = new Date(at), hour = d.getHours(), minute = d.getMinutes()
  return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, "0")}` : ""}${hour < 12 ? "am" : "pm"}`
}

/** When, as a person reads it beside a promise: "today 9am", "tomorrow 9am", "Friday 8am", "15 January 9am". */
export function when(at: number, now: number): string {
  const day = (time: number) => { const d = new Date(time); d.setHours(0, 0, 0, 0); return d.getTime() }
  const days = Math.round((day(at) - day(now)) / DAY)
  const time = clock(at)
  const on = days === 0 ? "today" : days === 1 ? "tomorrow" : days > 1 && days < 7 ? new Intl.DateTimeFormat("en-GB", { weekday: "long" }).format(at) : dated(at, now)
  return `${on} ${time}`
}

const lead = (what: string) => what.trim().replace(/[.!?\s]+$/, "")

/**
 * The promise as Pact gives it: only what Pact itself will do. It looks, it tells, and it says so when it couldn't.
 * Nothing in it says that a price will fall or that something will be found.
 */
export function sentence(parts: Parts, now: number): string {
  const what = lead(parts.what)
  const tell = parts.tell?.trim() ? ` I’ll tell you at once when I see this: ${lead(parts.tell)}.` : ""
  if (parts.every) {
    const when = rhythm(parts.every)
    return `${when.charAt(0).toUpperCase()}${when.slice(1)} I’ll do this and tell you how it went: ${what}.${tell} If I miss one, I’ll say so.`
  }
  return `I’ll keep looking into this until ${dated(parts.by!, now)}, and then tell you what I found: ${what}.${tell} If I can’t look, I’ll say so.`
}

/** When it looks first: when they said, at the rhythm's next time, or now. */
export const firstLook = (parts: Parts, now: number): number => parts.first ?? (parts.every ? slot(parts.every, now) : now)

const open = (p: Held) => !p.ended && !p.paused && !p.asking

/** Whether a sleeping promise is to look now. This is all the heartbeat asks. */
export const due = (p: Held, now: number): boolean => open(p) && p.next !== undefined && p.next.at <= now

/** Whether its AI has used what it may. Then it stops and asks, and never goes on by itself. */
export const capReached = (p: Held): boolean => p.used >= p.tokens

/**
 * The looks that fell away before the one that starts now, while the Mac slept or was off. None, if this one is
 * in time. A routine counts the times of its rhythm that passed. Anything else counts by the gap it had chosen.
 */
export function missed(p: Held, now: number): number {
  if (!p.next || now - p.next.at <= LATE) return 0
  if (p.every) {
    let count = 0
    for (let at = p.next.at; at + LATE < now && count < 1000; at = slot(p.every, at)) count++
    return count
  }
  const before = p.looks.at(-1)?.at ?? p.made
  const gap = Math.max(p.next.at - before, DAY / Math.max(1, p.perDay))
  const until = p.by === undefined ? now : Math.min(now, p.by)
  return 1 + Math.max(0, Math.floor((until - p.next.at - LATE) / gap))
}

/**
 * When it looks next. wanted: what Pact chose at the end of a look, with its reason. It is held to the promise: never
 * sooner than a quarter of an hour, never more looks in any 24 hours than its cap, never further away than a week,
 * never past the date, where the last look is. A routine always looks at its rhythm's next time at the latest.
 * Nothing, once the last look has been done.
 */
export function nextLook(p: Held, now: number, wanted?: Next): Next | undefined {
  if (p.by !== undefined && now >= p.by) return
  const usual: Next = p.every ? { at: slot(p.every, now), why: `It is due ${rhythm(p.every)}` } : { at: now + DAY, why: "A look a day until the date" }
  let { at, why } = wanted && whole(wanted.at) && wanted.why.trim() ? wanted : usual
  if (at < now + APART) at = now + APART
  // the cap: with perDay looks already inside the 24 hours before it, it waits until the oldest of them is a day old
  const times = [...p.looks.map(look => look.at), now].sort((a, b) => a - b)
  for (;;) {
    const within = times.filter(time => time > at - DAY && time <= at)
    if (within.length < p.perDay) break
    at = within[within.length - p.perDay]! + DAY
    why = `At most ${p.perDay} ${p.perDay === 1 ? "look" : "looks"} a day`
  }
  if (at > now + MOST_AHEAD) at = now + MOST_AHEAD
  if (p.every && at > usual.at) ({ at, why } = usual)
  if (p.by !== undefined && at >= p.by) return { at: p.by, why: "The last look, at the date" }
  return { at, why }
}

/**
 * Whether the promise has ended by itself, and how. Broken only where Pact failed to do what it said: the date passed
 * without its last look, it could never read anything, or it missed more looks than it did. What the world did, such
 * as a price that never fell, breaks nothing. A routine has no end of its own.
 */
export function settle(p: Held, now: number): { outcome: "kept" | "broken"; why: string } | undefined {
  if (p.ended || p.by === undefined) return
  const last = p.looks.some(look => look.last)
  if (!last) {
    if (now <= p.by + GRACE || p.paused || p.asking) return
    const looked = p.looks.at(-1)
    return { outcome: "broken", why: looked ? `The date passed without my last look. I last looked on ${dated(looked.at, now)}.` : "The date passed and I had not looked once." }
  }
  const read = p.looks.filter(look => look.trouble === undefined).length
  if (!read) return { outcome: "broken", why: "I looked, and could not read what I needed even once." }
  const fellAway = p.looks.reduce((sum, look) => sum + (look.missed ?? 0), 0)
  if (fellAway > p.looks.length) return { outcome: "broken", why: `I missed ${fellAway} ${fellAway === 1 ? "look" : "looks"} and did ${p.looks.length}, so I went quiet for too long.` }
  return { outcome: "kept", why: `I looked ${p.looks.length} ${p.looks.length === 1 ? "time" : "times"} until the date and told you what I found.` }
}

/** The lowest price it read, with where and when. Never one from a look that couldn't read. */
export function lowest(looks: Look[]): Look | undefined {
  let best: Look | undefined
  for (const look of looks) {
    if (!look.price || look.trouble !== undefined) continue
    if (!best || (look.price.currency === best.price!.currency && look.price.cents < best.price!.cents)) best = look
  }
  return best
}

/** Whether the weekly line is due: a week since the last one, and a look since. */
export const summaryDue = (p: Held, now: number): boolean => {
  const since = p.summed ?? p.made - 1 // the first week has the first look in it
  return !p.ended && now - since >= 7 * DAY && p.looks.some(look => look.at > since)
}

/** One line for a week of looks. money: how an amount is written. */
export function summary(p: Held, now: number, money: (amount: Money) => string): string {
  const since = p.summed ?? p.made - 1 // the first week has the first look in it
  const looks = p.looks.filter(look => look.at > since && look.at <= now)
  const fellAway = looks.reduce((sum, look) => sum + (look.missed ?? 0), 0), unread = looks.filter(look => look.trouble !== undefined).length
  const best = lowest(looks)
  return [
    `This week: ${looks.length} ${looks.length === 1 ? "look" : "looks"}`,
    best && `lowest ${money(best.price!)}${best.where ? ` at ${best.where}` : ""}`,
    !best && looks.at(-1) && unread < looks.length && looks.filter(look => look.trouble === undefined).at(-1)!.found,
    unread > 0 && `${unread} couldn’t be read`,
    fellAway > 0 && `missed ${fellAway}`,
  ].filter(Boolean).join(", ")
}
