// A promise: Pact's word on something that can't be finished now. Everything that decides when it looks, how often,
// and whether the word was kept is here. Pure: the caller brings the time, and nothing reads a clock.
//
// A promise is always about what Pact will do, never about what the world will do. "I'll look until the 15th and tell
// you at once if it is under $150" is kept by looking and telling, whether or not the price ever fell.
import { limits } from "./limits.ts"
import { written } from "./money.ts"
import type { Money } from "./types.ts"

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR

/** A rhythm. For a day, a week or a month it follows the calendar: day is 0 (Sunday) to 6 for a week and 1 to 28 for a
 *  month, minute is of the day, 9:00 if left out. For a minute or an hour it is a gap: n of them, 1 if left out. */
export type Every = { each: "minute" | "hour" | "day" | "week" | "month"; n?: number; day?: number; minute?: number }
/** What a promise is made from. by: the date it is for. every: its rhythm. With both, it keeps the rhythm until the date;
 *  with only a rhythm it is a routine, which has no end. tell: when to say so at once, in the person's words. budget: the
 *  task's own money. first: when to look first, if not at once. */
export type Parts = { what: string; by?: number; every?: Every; tell?: string; budget?: Money; first?: number }

/** One look. due: when it was to be. trouble: why nothing could be read, and then there is no price. limit: the trouble
 *  was that its AI's own provider was at its limit, so nothing was tried. told: the person was told at once. missed: the looks that fell away before it. last: the one at the date. */
export type Look = {
  n: number; at: number; due: number; found: string; where?: string; price?: Money; trouble?: string; limit?: true
  told?: true; missed?: number; last?: true; used?: number
}
export type Next = { at: number; why: string }
export type Ending = { outcome: "kept" | "broken" | "released"; why: string; at: number }
/** used: what its AI has counted so far, which is always shown. Pact keeps no cap on it and none on how often it
 *  looks: how much AI a promise may use is between the person, their machine and whoever provides their AI. summed: when
 *  the weekly line was last given. */
export type Held = Parts & {
  made: number; used: number
  looks: Look[]; next?: Next; paused?: true; summed?: number; ended?: Ending
}

export const LATE = 2 * HOUR // a look that starts later than this after it was due was missed, and is caught up
export const GRACE = DAY // after the date, how long the last look may still be caught up
export const FLOOR = MINUTE // the least from one look to the next. Not a limit on anyone: it keeps a mistake from spinning
const MOST_N = limits.promise.every // minutes or hours from one look to the next, from limits.json

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const whole = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0

/** Why these parts can't be a promise, or null. */
export function wrong(parts: Parts, now: number): string | null {
  if (typeof parts.what !== "string" || !parts.what.trim()) return "A promise says what it is about."
  if (parts.what.length > limits.promise.whatLetters || (parts.tell ?? "").length > limits.promise.tellLetters) return "That is too long for a promise."
  if (parts.by === undefined && parts.every === undefined) return "A promise has a date, or it repeats."
  if (parts.by !== undefined && (!whole(parts.by) || parts.by <= now)) return "The date has to be still to come."
  if (parts.every) {
    const { each, n, day, minute } = parts.every
    if (each === "minute" || each === "hour") {
      if (day !== undefined || minute !== undefined || (n !== undefined && (!whole(n) || n < 1 || n > MOST_N))) return "That isn't a rhythm it can keep."
    } else if (n !== undefined) return "That isn't a rhythm it can keep."
    else if (each !== "day" && each !== "week" && each !== "month") return "It can repeat by the minute, hour, day, week or month."
    if (minute !== undefined && (!whole(minute) || minute >= 24 * 60)) return "That isn't a time of day."
    if (day !== undefined && (!whole(day) || (each === "week" ? day > 6 : each === "month" ? day < 1 || day > 28 : true))) return "That isn't a day it can repeat on."
  }
  if (parts.budget !== undefined && (!whole(parts.budget.cents) || typeof parts.budget.currency !== "string")) return "That isn't an amount."
  if (parts.first !== undefined && (!whole(parts.first) || (parts.by !== undefined && parts.first > parts.by))) return "The first look has to be before the date."
  return null
}

/** Whether it is a gap of minutes or hours, and not a time on the calendar. */
const gap = (every: Every): number | undefined => every.each === "minute" ? (every.n ?? 1) * MINUTE : every.each === "hour" ? (every.n ?? 1) * HOUR : undefined

/** The next time of a rhythm strictly after this one: its gap later, or by the Mac's own clock and calendar. */
export function slot(every: Every, after: number): number {
  const apart = gap(every)
  if (apart !== undefined) return after + apart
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

/** "every Monday", "every day", "on the 1st of every month", "every hour", "every 10 minutes". */
export function rhythm(every: Every): string {
  if (every.each === "minute" || every.each === "hour") return (every.n ?? 1) === 1 ? `every ${every.each}` : `every ${every.n} ${every.each}s`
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
  // its budget is Pact's word too: what it won't do. It changes when the person changes the budget
  const most = parts.budget ? ` I won’t spend more than ${written(parts.budget, parts.budget.currency).replace(/[.,]00$/, "")} on it.` : ""
  const tell = `${parts.tell?.trim() ? ` I’ll tell you at once when I see this: ${lead(parts.tell)}.` : ""}${most}`
  // one look, at the time it was asked for: nothing is looked into until then
  if (parts.by !== undefined && parts.first === parts.by) return `On ${dated(parts.by, now)} at ${clock(parts.by)} I’ll do this and tell you how it went: ${what}.${tell} If I can’t, I’ll say so.`
  if (parts.every && parts.by !== undefined) {
    const when = rhythm(parts.every)
    return `${when.charAt(0).toUpperCase()}${when.slice(1)} until ${dated(parts.by, now)} I’ll look into this, and then tell you what I found: ${what}.${tell} If I miss a look, I’ll say so.`
  }
  if (parts.every) {
    const when = rhythm(parts.every)
    return `${when.charAt(0).toUpperCase()}${when.slice(1)} I’ll do this and tell you how it went: ${what}.${tell} If I miss one, I’ll say so.`
  }
  return `I’ll keep looking into this until ${dated(parts.by!, now)}, and then tell you what I found: ${what}.${tell} If I can’t look, I’ll say so.`
}

/** When it looks first: when they said, at the calendar rhythm's next time, or now. */
export const firstLook = (parts: Parts, now: number): number => parts.first ?? (parts.every && gap(parts.every) === undefined ? slot(parts.every, now) : now)

const open = (p: Held) => !p.ended && !p.paused

/** Whether a sleeping promise is to look now. This is all the heartbeat asks. */
export const due = (p: Held, now: number): boolean => open(p) && p.next !== undefined && p.next.at <= now

/**
 * The looks that fell away before the one that starts now, while the Mac slept or was off. None, if this one is
 * in time. A routine counts the times of its rhythm that passed. Anything else counts by the gap it had chosen.
 */
export function missed(p: Held, now: number): number {
  if (!p.next || now - p.next.at <= LATE) return 0
  const until = p.by === undefined ? now : Math.min(now, p.by)
  if (p.every) {
    let count = 0
    for (let at = p.next.at; at + LATE < until && count < 1000; at = slot(p.every, at)) count++
    return count
  }
  const before = p.looks.at(-1)?.at ?? p.made
  const apart = Math.max(p.next.at - before, DAY)
  return 1 + Math.max(0, Math.floor((until - p.next.at - LATE) / apart))
}

/**
 * When it looks next. wanted: what Pact chose at the end of a look, with its reason. Pact has no limit of its own on how
 * often: only what follows from the promise holds. Never in the past (and a minute on at the least, so that a mistake
 * can't spin), never later than its rhythm's next time, and never past the date, where the last look is. Nothing, once
 * the last look has been done.
 */
export function nextLook(p: Held, now: number, wanted?: Next): Next | undefined {
  if (p.by !== undefined && now >= p.by) return
  const usual: Next = p.every ? { at: slot(p.every, now), why: `It is due ${rhythm(p.every)}` } : { at: now + DAY, why: "A look a day until the date" }
  let { at, why } = wanted && whole(wanted.at) && wanted.why.trim() ? wanted : usual
  if (p.every && at > usual.at) ({ at, why } = usual)
  if (at < now + FLOOR) at = now + FLOOR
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
    if (now <= p.by + GRACE || p.paused) return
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

/**
 * Whether a price that was read meets what they asked to be told about at once, where that names one plain amount to
 * be under or over: "under $150", "below 150", "it is over $200". Nothing: their words name no such amount, and
 * whether it is met is for whoever saw the page to say. An amount is never guessed from other words.
 */
export function meets(tell: string | undefined, price: Money | undefined): boolean | undefined {
  if (!tell || !price) return
  const amounts = [...tell.matchAll(/\b(under|below|less than|cheaper than|lower than|drops? (?:to|below|under)|falls? (?:to|below|under)|at most|no more than|over|above|more than|at least)\s+(?:[A-Z]{2,3}\s?)?[$€£¥]?\s?(\d[\d,]*(?:\.\d\d?)?)(?![\d%])/gi)]
  if (amounts.length !== 1) return
  const [, how, number] = amounts[0]!
  const cents = Math.round(Number(number!.replace(/,/g, "")) * 100)
  if (!Number.isSafeInteger(cents)) return
  const word = how!.toLowerCase()
  if (/^(over|above|more than)$/.test(word)) return price.cents > cents
  if (word === "at least") return price.cents >= cents
  if (/^(at most|no more than)$/.test(word) || / to$/.test(word)) return price.cents <= cents
  return price.cents < cents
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
