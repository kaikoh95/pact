// The rules of a promise: who may give, change and release one, what kept and broken mean, when it looks, how it
// catches up after sleep, and that it has no caps of its own. Every time is passed in: nothing here reads a clock.
import { test } from "node:test"
import assert from "node:assert/strict"
import { decide } from "../src/gate.ts"
import { due, firstLook, GRACE, LATE, missed, nextLook, sentence, settle, slot, wrong, type Held, type Look } from "../src/promise.ts"
import { check } from "../src/record.ts"
import { accepts, read } from "../src/state.ts"
import type { Body, Signer } from "../src/types.ts"
import { action, fingerprint, gatekeeper as gate, job, limits, type Log, pact, person } from "./fixtures.test.ts"

const HOUR = 3_600_000, DAY = 24 * HOUR
const T = new Date(2026, 11, 1, 9, 0).getTime() // a Tuesday, 9:00, by this Mac's own calendar
const words = fingerprint

const why = (log: Log, by: Signer, body: Body, now = 10) => accepts(read(log.entries), log.event(by, body), now)
const put = (log: Log, by: Signer, body: Body, now = 10) => { assert.equal(why(log, by, body, now), null, body.kind); log.add(by, body) }
const refused = (log: Log, by: Signer, body: Body, pattern: RegExp, now = 10) => assert.match(why(log, by, body, now) ?? "(accepted)", pattern, body.kind)

const made = { kind: "promise.made", terms: words, by: 500 } as const
const looked = (n: number) => ({ kind: "promise.looked", n, due: 20, found: words, next: 40 }) as const
const ended = (outcome: "kept" | "broken" | "released") => ({ kind: "promise.ended", outcome, why: words }) as const

const look = (at: number, more: Partial<Look> = {}): Look => ({ n: 1, at, due: at, found: "$162.00, unchanged", ...more })
const held = (more: Partial<Held> = {}): Held => ({ what: "the lowest price for a Fitbit Air", by: T + 14 * DAY, made: T, used: 0, looks: [], next: { at: T, why: "The first look" }, ...more })

// ---------- Who may make, change and release ----------

test("only the job's own person gives a promise, once", () => {
  const log = job()
  refused(log, pact, made, /signed/)
  refused(log, gate, made, /signed/)
  put(log, person, made)
  refused(log, person, made, /already a promise/)
  assert.deepEqual(read(log.entries).promise, { by: 500, looks: 0, paused: false })
})

test("only the person changes or pauses it, and its Pact signs each look in order", () => {
  const log = job()
  refused(log, pact, looked(1), /no promise/)
  put(log, person, made)
  refused(log, pact, { kind: "promise.changed", terms: words }, /signed/)
  refused(log, person, looked(1), /signed/)
  refused(log, pact, looked(2), /one after the other/)
  put(log, pact, looked(1))
  put(log, person, { kind: "promise.changed", terms: words, by: 900, paused: true })
  refused(log, pact, looked(2), /paused/)
  put(log, person, { kind: "promise.changed", terms: words, by: 900, paused: false })
  put(log, pact, looked(2))
  assert.deepEqual(read(log.entries).promise, { by: 900, looks: 2, paused: false })
})

test("released is the person's alone, and kept or broken only the gate's", () => {
  for (const outcome of ["kept", "broken"] as const) {
    const log = job()
    put(log, person, made)
    refused(log, person, ended(outcome), /Only the person releases/)
    refused(log, pact, ended(outcome), /signed/)
    put(log, gate, ended(outcome))
    assert.equal(read(log.entries).promise?.ended, outcome)
  }
  const log = job()
  put(log, person, made)
  refused(log, gate, ended("released"), /Only the person releases/)
  put(log, person, ended("released"))
  refused(log, person, ended("released"), /already ended/)
  refused(log, pact, looked(1), /has ended/)
  refused(log, person, { kind: "promise.changed", terms: words }, /has ended/)
})

test("how it ended can still be written after the job's time ran out, and the whole record verifies", () => {
  const log = job(100)
  put(log, person, made)
  put(log, pact, looked(1))
  refused(log, pact, looked(2), /ran out/, 200)
  put(log, gate, ended("broken"), 200)
  assert.deepEqual(check(log.entries), { ok: true, upTo: 0 })
})

// ---------- Kept, broken ----------

test("looking the whole time while the price never fell is kept: the promise is about what Pact does", () => {
  const p = held({ tell: "under $150", looks: [look(T), look(T + 7 * DAY), look(T + 14 * DAY, { last: true })] })
  assert.equal(settle(p, T + 14 * DAY)?.outcome, "kept")
  assert.match(sentence(p, T), /^I’ll keep looking into this until 15 December, and then tell you what I found: the lowest price for a Fitbit Air\. I’ll tell you at once when I see this: under \$150\./)
})

test("broken when the date passed without its last look, but not before a day of grace is over", () => {
  const p = held({ looks: [look(T)] })
  assert.equal(settle(p, T + 14 * DAY + GRACE), undefined)
  const late = settle(p, T + 14 * DAY + GRACE + 1)
  assert.equal(late?.outcome, "broken")
  assert.match(late!.why, /The date passed without my last look/)
  assert.equal(settle(held(), T + 20 * DAY)?.why, "The date passed and I had not looked once.")
})

test("broken when it could never read anything, or missed more looks than it did", () => {
  const blind = held({ looks: [look(T, { trouble: "The page asked for a sign-in" }), look(T + 14 * DAY, { trouble: "The page didn't load", last: true })] })
  assert.deepEqual(settle(blind, T + 14 * DAY), { outcome: "broken", why: "I looked, and could not read what I needed even once." })
  const quiet = held({ looks: [look(T), look(T + 14 * DAY, { missed: 5, last: true })] })
  assert.equal(settle(quiet, T + 14 * DAY)?.outcome, "broken")
  const some = held({ looks: [look(T), look(T + DAY), look(T + 14 * DAY, { missed: 2, last: true })] })
  assert.equal(settle(some, T + 14 * DAY)?.outcome, "kept")
})

test("a routine has no end of its own, and one that is paused isn't broken by waiting", () => {
  assert.equal(settle(held({ by: undefined, every: { each: "week" } }), T + 400 * DAY), undefined)
  assert.equal(settle(held({ paused: true }), T + 30 * DAY), undefined)
})

// ---------- Due, and catching up ----------

test("a sleeping promise is due at its time, and never while paused or ended", () => {
  assert.equal(due(held(), T - 1), false)
  assert.equal(due(held(), T), true)
  assert.equal(due(held({ paused: true }), T), false)
  assert.equal(due(held({ ended: { outcome: "released", why: "", at: T } }), T), false)
})

test("after sleep it counts the looks that fell away, by the gap it had chosen", () => {
  const p = held({ looks: [look(T)], next: { at: T + DAY, why: "A look a day" } })
  assert.equal(missed(p, T + DAY + LATE), 0)
  assert.equal(missed(p, T + DAY + LATE + 1), 1)
  assert.equal(missed(p, T + 4 * DAY + LATE + 1), 4)
})

test("a routine counts the Mondays that passed, and its next look is the next Monday", () => {
  const every = { each: "week", day: 1 } as const
  const monday = slot(every, T)
  assert.equal(new Date(monday).getDay(), 1)
  assert.equal(new Date(monday).getHours(), 9)
  const p = held({ by: undefined, every, next: { at: monday, why: "It is due every Monday" } })
  assert.equal(missed(p, monday + HOUR), 0)
  assert.equal(missed(p, monday + DAY), 1)
  assert.equal(missed(p, slot(every, slot(every, monday)) + DAY), 3)
  assert.equal(nextLook({ ...p, looks: [look(monday)] }, monday)?.at, slot(every, monday))
})

// ---------- No caps of its own ----------

const bare = held

test("Pact has no cap on how often a promise looks, nor on what its AI uses", () => {
  const many = Array.from({ length: 40 }, (_, i) => look(T + i * 10 * 60_000))
  const soon = { at: many.at(-1)!.at + 5 * 60_000, why: "Sale starts soon" }
  // forty looks today, the next in five minutes, and a look a month away: all as chosen
  assert.deepEqual(nextLook(bare({ looks: many }), many.at(-1)!.at, soon), soon)
  assert.deepEqual(nextLook(bare({ by: T + 90 * DAY }), T, { at: T + 30 * DAY, why: "Nothing moves before the sale" }), { at: T + 30 * DAY, why: "Nothing moves before the sale" })
  // what its AI has used is counted and shown, and stops nothing
  assert.equal(due(bare({ used: 500_000_000 }), T), true)
  assert.equal(settle(bare({ used: 500_000_000, looks: [look(T + 14 * DAY, { last: true })] }), T + 14 * DAY)?.outcome, "kept")
})

test("rhythms finer than a day are held: every hour, every 10 minutes, twice a day, and until a date", () => {
  const ten = { each: "minute", n: 10 } as const, hourly = { each: "hour" } as const, twice = { each: "hour", n: 12 } as const
  for (const every of [ten, hourly, twice, { each: "minute" } as const]) assert.equal(wrong({ what: "watch the queue", every }, T), null)
  assert.equal(slot(ten, T), T + 10 * 60_000)
  assert.equal(slot(twice, T), T + 12 * HOUR)
  // it looks at once, and then at its rhythm, however many that is in a day
  assert.equal(firstLook({ what: "x", every: ten }, T), T)
  const p = bare({ by: undefined, every: ten, looks: Array.from({ length: 30 }, (_, i) => look(T + i * 10 * 60_000)) })
  assert.deepEqual(nextLook(p, T + 5 * HOUR), { at: T + 5 * HOUR + 10 * 60_000, why: "It is due every 10 minutes" })
  // Pact may look sooner than the rhythm, never later
  assert.equal(nextLook(bare({ by: undefined, every: hourly }), T, { at: T + 5 * HOUR, why: "Later" })!.at, T + HOUR)
  assert.equal(nextLook(bare({ by: undefined, every: hourly }), T, { at: T + 20 * 60_000, why: "Sooner" })!.at, T + 20 * 60_000)
  // a rhythm with a date keeps on until the date, where its last look is
  assert.equal(wrong({ what: "x", by: T + 2 * DAY, every: hourly }, T), null)
  assert.deepEqual(nextLook(bare({ by: T + 90 * 60_000, every: hourly }), T + 45 * 60_000), { at: T + 90 * 60_000, why: "The last look, at the date" })
  assert.match(sentence({ what: "the lowest price", by: T + 2 * DAY, every: hourly }, T), /^Every hour until .+ I’ll look into this/)
  assert.match(sentence({ what: "the queue", every: ten }, T), /^Every 10 minutes I’ll do this/)
  // what isn't a rhythm is turned down
  assert.match(wrong({ what: "x", every: { each: "hour", n: 0 } }, T)!, /rhythm/)
  assert.match(wrong({ what: "x", every: { each: "week", n: 2 } }, T)!, /rhythm/)
  assert.match(wrong({ what: "x", every: { each: "second" as "minute" } }, T)!, /rhythm|repeat/)
})

test("the next look is never past the date, where the last one is, and there is none after it", () => {
  const p = held({ looks: [look(T + 13 * DAY)] })
  assert.deepEqual(nextLook(p, T + 13 * DAY + HOUR, { at: T + 20 * DAY, why: "Nothing moves" }), { at: T + 14 * DAY, why: "The last look, at the date" })
  assert.equal(nextLook(p, T + 14 * DAY), undefined)
  assert.equal(nextLook(held(), T, { at: T, why: "Now" })?.at, T + 60_000, "a minute on at the least, so that a mistake can't spin")
})

test("a promise never pays by itself: the gate asks for a yes in its job as in any other", () => {
  const log = job()
  put(log, person, made)
  put(log, pact, looked(1))
  put(log, pact, { kind: "action.asked", action: { ...action("buy", "pay"), money: { cents: 14900, currency: "USD" } } })
  const decided = decide(read(log.entries), "buy", { limits: { ...limits, freeCents: 0 }, spentCents: 0 }, 10)
  assert.equal(decided.outcome, "ask")
  refused(log, gate, { kind: "action.decided", action: "buy", outcome: "allow", reason: "ok" }, /without a yes/)
})

test("parts that can't be a promise are turned down", () => {
  assert.equal(wrong({ what: "groceries", every: { each: "week", day: 1 } }, T), null)
  assert.match(wrong({ what: "x" }, T)!, /a date, or it repeats/)
  assert.match(wrong({ what: "x", by: T }, T)!, /still to come/)
  assert.match(wrong({ what: " ", by: T + 1 }, T)!, /what it is about/)
})
