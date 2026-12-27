import { written } from "./money.ts"
import type { Money } from "./types.ts"

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR

/** A rhythm. For a day, a week or a month it follows the calendar: day is 0 (Sunday) to 6 for a week and 1 to 28 for a
 *  month, minute is of the day, 9:00 if left out. For a minute or an hour it is a gap: n of them, 1 if left out. */
export type Every = { each: "minute" | "hour" | "day" | "week" | "month"; n?: number; day?: number; minute?: number }
/** does: it is something to do each time, such as a message, and not a look for something. */
export type Parts = { what: string; by?: number; every?: Every; tell?: string; budget?: Money; first?: number; does?: true }

export type Look = {
  n: number; at: number; due: number; found: string; where?: string; price?: Money; trouble?: string; limit?: true
  told?: true; missed?: number; last?: true; used?: number
}
export type Next = { at: number; why: string }
export type Ending = { outcome: "kept" | "broken" | "released"; why: string; at: number }
export type Held = Parts & {
  made: number; used: number
  looks: Look[]; next?: Next; paused?: true; summed?: number; ended?: Ending
}

export const LATE = 2 * HOUR // a look that starts later than this after it was due was missed, and is caught up
export const GRACE = DAY // after the date, how long the last look may still be caught up
const FLOOR = MINUTE // the least from one look to the next. Not a limit on anyone: it keeps a mistake from spinning

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const whole = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0

export function wrong(parts: Parts, now: number): string | null {
  if (typeof parts.what !== "string" || !parts.what.trim()) return "A promise says what it is about."
  if (parts.by === undefined && parts.every === undefined) return "A promise has a date, or it repeats."
  if (parts.by !== undefined && (!whole(parts.by) || parts.by <= now)) return "The date has to be still to come."
  if (parts.every) {
    const { each, n, day, minute } = parts.every
    if (each === "minute" || each === "hour") {
      if (day !== undefined || minute !== undefined || (n !== undefined && (!whole(n) || n < 1 || !Number.isSafeInteger(now + n * (each === "minute" ? MINUTE : HOUR))))) return "That isn't a rhythm it can keep."
    } else if (n !== undefined) return "That isn't a rhythm it can keep."
    else if (each !== "day" && each !== "week" && each !== "month") return "It can repeat by the minute, hour, day, week or month."
    if (minute !== undefined && (!whole(minute) || minute >= 24 * 60)) return "That isn't a time of day."
    if (day !== undefined && (!whole(day) || (each === "week" ? day > 6 : each === "month" ? day < 1 || day > 28 : true))) return "That isn't a day it can repeat on."
  }
  if (parts.budget !== undefined && (!whole(parts.budget.cents) || typeof parts.budget.currency !== "string")) return "That isn't an amount."
  if (parts.first !== undefined && (!whole(parts.first) || (parts.by !== undefined && parts.first > parts.by))) return "The first look has to be before the date."
  return null
}

const NINE = 9 * 60
const gap = (every: Every): number | undefined => every.each === "minute" ? (every.n ?? 1) * MINUTE : every.each === "hour" ? (every.n ?? 1) * HOUR : undefined

export function slot(every: Every, after: number): number {
  const apart = gap(every)
  if (apart !== undefined) return after + apart
  const minute = every.minute ?? NINE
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

export function rhythm(every: Every): string {
  if (every.each === "minute" || every.each === "hour") return (every.n ?? 1) === 1 ? `every ${every.each}` : `every ${every.n} ${every.each}s`
  if (every.each === "day") return "every day"
  if (every.each === "week") return `every ${DAYS[every.day ?? 1]}`
  const day = every.day ?? 1, ending = day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th"
  return `on the ${day}${ending} of every month`
}

export function dated(at: number, now: number): string {
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear()
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", ...(!sameYear && { year: "numeric" }) }).format(at)
}

export function clock(at: number): string {
  const d = new Date(at), hour = d.getHours(), minute = d.getMinutes()
  return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, "0")}` : ""}${hour < 12 ? "am" : "pm"}`
}

export function when(at: number, now: number): string {
  const day = (time: number) => { const d = new Date(time); d.setHours(0, 0, 0, 0); return d.getTime() }
  const days = Math.round((day(at) - day(now)) / DAY)
  const time = clock(at)
  const on = days === 0 ? "today" : days === 1 ? "tomorrow" : days > 1 && days < 7 ? new Intl.DateTimeFormat("en-GB", { weekday: "long" }).format(at) : dated(at, now)
  return `${on} ${time}`
}

const lead = (what: string) => what.trim().replace(/[.!?\s]+$/, "")

export function sentence(parts: Parts, now: number): string {
  const what = lead(parts.what)
  const most = parts.budget ? ` I won’t spend more than ${written(parts.budget, parts.budget.currency).replace(/[.,]00$/, "")} on it.` : ""
  const tell = `${parts.tell?.trim() ? ` I’ll tell you at once when I see this: ${lead(parts.tell)}.` : ""}${most}`
  if (parts.by !== undefined && parts.first === parts.by) return `On ${dated(parts.by, now)} at ${clock(parts.by)} I’ll do this and tell you how it went: ${what}.${tell} If I can’t, I’ll say so.`
  if (parts.does && parts.every) {
    const minute = parts.every.minute ?? NINE
    const at = gap(parts.every) === undefined ? ` at ${clock(new Date(2027, 0, 1, Math.floor(minute / 60), minute % 60).getTime())}` : ""
    const when = `${rhythm(parts.every)}${at}${parts.by !== undefined ? ` until ${dated(parts.by, now)}` : ""}`
    return `${when.charAt(0).toUpperCase()}${when.slice(1)} I’ll do this and tell you how it went: ${what}.${tell} If I miss one, I’ll say so.`
  }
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

export const firstLook = (parts: Parts, now: number): number => parts.first ?? (parts.every && gap(parts.every) === undefined ? slot(parts.every, now) : now)

const open = (p: Held) => !p.ended && !p.paused

export const due = (p: Held, now: number): boolean => open(p) && p.next !== undefined && p.next.at <= now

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

export function nextLook(p: Held, now: number, wanted?: Next): Next | undefined {
  if (p.by !== undefined && now >= p.by) return
  const usual: Next = p.every ? { at: slot(p.every, now), why: `It is due ${rhythm(p.every)}` } : { at: now + DAY, why: "A look a day until the date" }
  let { at, why } = wanted && whole(wanted.at) && wanted.why.trim() ? wanted : usual
  if (p.every && at > usual.at) ({ at, why } = usual)
  if (at < now + FLOOR) at = now + FLOOR
  // a message a day isn't sent once more because the date is there
  if (p.does && p.by !== undefined && at > p.by) return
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
  const last = p.looks.some(look => look.last) || (p.does && !p.next && p.looks.length > 0)
  if (!last) {
    if (now <= p.by + GRACE || p.paused) return
    const looked = p.looks.at(-1)
    return { outcome: "broken", why: looked ? `The date passed without my last look. I last looked on ${dated(looked.at, now)}.` : "The date passed and I had not looked once." }
  }
  const read = p.looks.filter(look => look.trouble === undefined).length
  if (!read) return { outcome: "broken", why: p.does ? "I tried, and it didn’t work even once." : "I looked, and could not read what I needed even once." }
  const fellAway = p.looks.reduce((sum, look) => sum + (look.missed ?? 0), 0)
  if (fellAway > p.looks.length) return { outcome: "broken", why: `I missed ${fellAway} ${fellAway === 1 ? "look" : "looks"} and did ${p.looks.length}, so I went quiet for too long.` }
  if (p.does) return { outcome: "kept", why: `I did this ${read} ${read === 1 ? "time" : "times"} until the date.` }
  return { outcome: "kept", why: `I looked ${p.looks.length} ${p.looks.length === 1 ? "time" : "times"} until the date and told you what I found.` }
}

export function lowest(looks: Look[]): Look | undefined {
  let best: Look | undefined
  for (const look of looks) {
    if (!look.price || look.trouble !== undefined) continue
    if (!best || (look.price.currency === best.price!.currency && look.price.cents < best.price!.cents)) best = look
  }
  return best
}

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

export const summaryDue = (p: Held, now: number): boolean => {
  const since = p.summed ?? p.made - 1 // the first week has the first look in it
  return !p.ended && now - since >= 7 * DAY && p.looks.some(look => look.at > since)
}

export function summary(p: Held, now: number, money: (amount: Money) => string): string {
  const since = p.summed ?? p.made - 1 // the first week has the first look in it
  const looks = p.looks.filter(look => look.at > since && look.at <= now)
  const fellAway = looks.reduce((sum, look) => sum + (look.missed ?? 0), 0), unread = looks.filter(look => look.trouble !== undefined).length
  const best = lowest(looks)
  return [
    `This week: ${looks.length} ${p.does ? looks.length === 1 ? "time" : "times" : looks.length === 1 ? "look" : "looks"}`,
    best && `lowest ${money(best.price!)}${best.where ? ` at ${best.where}` : ""}`,
    !best && looks.at(-1) && unread < looks.length && looks.filter(look => look.trouble === undefined).at(-1)!.found,
    unread > 0 && `${unread} couldn’t be read`,
    fellAway > 0 && `missed ${fellAway}`,
  ].filter(Boolean).join(", ")
}
