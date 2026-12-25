// The own record's part of a room's step: what the gate and the rules say about an action that waits for the room.
import { test } from "node:test"
import assert from "node:assert/strict"
import { decide } from "../src/gate.ts"
import { check } from "../src/record.ts"
import { accepts, read } from "../src/state.ts"
import { why } from "../src/why.ts"
import type { Action, Body, Guest, Limits, Meaning, Outcome, Reason, Signer } from "../src/types.ts"
import { action, fingerprint, gatekeeper, job, keys, limits, Log, pact, person, secretOf } from "./fixtures.test.ts"

const seen = { n: 7, head: "c".repeat(64) }
const price = { cents: 500, currency: "USD" }
const heard = (yes: boolean, more: { action?: string; step?: string } = {}): Body => ({ kind: "step.heard", action: "a1", step: "s1", yes, seen, ...more })
const answered = (yes: boolean, over?: boolean): Body => ({ kind: "action.answered", action: "a1", yes, ...(over && { over }) })
const paying = (more: Partial<Action> = {}) => action("a1", "pay", { money: price, step: "s1", ...more })

const why_ = (log: Log, by: Signer, body: Body, secret = secretOf(by)) => accepts(read(log.entries), log.event(by, body, secret), 10)
function put(log: Log, by: Signer, body: Body, secret = secretOf(by)) {
  assert.equal(why_(log, by, body, secret), null, `${by.as} ${JSON.stringify(body)}`)
  log.add(by, body, secret)
}
const refused = (log: Log, by: Signer, body: Body, pattern: RegExp = /./, secret = secretOf(by)) =>
  assert.match(why_(log, by, body, secret) ?? "(accepted)", pattern, `${by.as} ${JSON.stringify(body)}`)

function asked(a: Action = paying()): Log {
  const log = job()
  put(log, pact, { kind: "action.asked", action: a })
  return log
}
type Mine = { limits?: Partial<Limits>; spentCents?: number | null }
const judged = (log: Log, mine: Mine = {}, id = "a1") =>
  decide(read(log.entries), id, { limits: { ...limits, ...mine.limits }, spentCents: mine.spentCents === undefined ? 0 : mine.spentCents }, 10)
/** As the service does it: seal, ask the gate, write down what it said. The rules have to agree with the gate. */
function settle(log: Log, outcome: Outcome, reason: Reason, mine: Mine = {}, id = "a1", also?: "month_unknown") {
  log.checkpoint()
  const said = { outcome, reason, ...(also && { also }) }
  assert.deepEqual(judged(log, mine, id), said)
  put(log, gatekeeper, { kind: "action.decided", action: id, ...said })
}
const allow = (reason: "ok" | "allowed_ahead"): Body => ({ kind: "action.decided", action: "a1", outcome: "allow", reason })

// ---------- The gate's new line ----------

test("needs_group comes before any limit", () => {
  for (const [what, money, mine] of [
    ["within every limit", price, {}],
    ["over the limit for one thing", { cents: 90_000, currency: "USD" }, {}],
    ["over the month", price, { spentCents: 50_000 }],

    ["another currency", { cents: 500, currency: "EUR" }, {}],
    ["allowed ahead", price, { limits: { freeCents: 1000 } }],
  ] as const) {
    assert.deepEqual(judged(asked(paying({ money })), mine), { outcome: "ask", reason: "needs_group" }, what)
  }
})
test("the lines before it still decide: switched off, a no, and messages", () => {
  assert.deepEqual(judged(asked(), { limits: { off: ["shop.example"] } }), { outcome: "refuse", reason: "switched_off" })
  const send = asked(action("a1", "send", { step: "s1" }))
  assert.deepEqual(judged(send, { limits: { messages: "never" } }), { outcome: "refuse", reason: "messages_off" })
})
test("the owner's yes is taken while the room is asked, and allows nothing before the room has said yes", () => {
  const log = asked()
  settle(log, "ask", "needs_group")
  put(log, person, answered(true))
  settle(log, "ask", "needs_group", { limits: { freeCents: 1000 } })
  log.checkpoint()
  refused(log, gatekeeper, allow("ok"), /group's yes/)
  refused(log, gatekeeper, allow("allowed_ahead"), /group's yes/)
  put(log, gatekeeper, heard(true))
  settle(log, "allow", "ok")
  assert.deepEqual(check(log.entries), { ok: true, upTo: 0 })
})
test("with only the room's yes the usual lines decide: allowed ahead works, and otherwise the owner is asked", () => {
  const free = asked()
  settle(free, "ask", "needs_group")
  put(free, gatekeeper, heard(true))
  settle(free, "allow", "allowed_ahead", { limits: { freeCents: 500 } })
  assert.deepEqual(check(free.entries), { ok: true, upTo: 0 })

  const booked = asked(action("a1", "book", { step: "s1" }))
  put(booked, gatekeeper, heard(true))
  settle(booked, "allow", "allowed_ahead", { limits: { free: [{ what: "book", until: 100 }] } })

  const not = asked()
  put(not, gatekeeper, heard(true))
  settle(not, "ask", "needs_yes")
  put(not, person, answered(true))
  settle(not, "allow", "ok")
})
test("a no from the room ends it, whatever the owner said", () => {
  const log = asked()
  settle(log, "ask", "needs_group")
  put(log, person, answered(true))
  put(log, gatekeeper, heard(false))
  log.checkpoint()
  assert.deepEqual(judged(log, { limits: { freeCents: 1000 } }), { outcome: "refuse", reason: "declined" })
  refused(log, gatekeeper, allow("ok"), /group's yes/)
  settle(log, "refuse", "declined")
})
test("check refuses an allow for an action with a step and no yes from the room", () => {
  const log = asked()
  settle(log, "ask", "needs_group")
  put(log, person, answered(true))
  log.checkpoint()
  log.add(gatekeeper, allow("ok"))
  assert.deepEqual(check(log.entries), { ok: false, n: log.entries.length, problem: "rule", why: "It was allowed without the group's yes." })
})

// ---------- Taking it back ----------

test("the owner's no ends it at any time before it begins", () => {
  for (const [when, before] of [
    ["before anything", []],
    ["after their yes", [answered(true)]],
    ["after the room's yes", [answered(true), heard(true)]],
    ["after the room's yes, before theirs", [heard(true)]],
  ] as const) {
    const log = asked()
    settle(log, "ask", "needs_group")
    for (const body of before) put(log, body.kind === "step.heard" ? gatekeeper : person, body)
    // the gate has asked them after hearing, if they hadn't answered
    if (when === "after the room's yes, before theirs") settle(log, "ask", "needs_yes")
    put(log, person, answered(false))
    assert.deepEqual(judged(log), { outcome: "refuse", reason: "declined" }, when)
    refused(log, person, answered(true), /already answered/)
    refused(log, person, answered(false), /already answered/)
    log.checkpoint()
    refused(log, gatekeeper, allow("ok"))
    assert.equal(check(log.entries).ok, true)
  }
})
test("once it is allowed it can't be taken back, and without a step an answer is still the only one", () => {
  const log = asked()
  settle(log, "ask", "needs_group")
  put(log, person, answered(true))
  put(log, gatekeeper, heard(true))
  settle(log, "allow", "ok")
  refused(log, person, answered(false), /already answered|isn't asking/)

  const plain = asked(action("a1", "pay", { money: price }))
  settle(plain, "ask", "needs_yes")
  put(plain, person, answered(true))
  refused(plain, person, answered(false), /already answered/)
})

// ---------- A limit that changed while the room was asked ----------

test("a limit that changed since their yes asks them again, and they can then say yes to going over it", () => {
  for (const [mine, reason] of [[{ limits: { oneCents: 400 } }, "over_limit"], [{ spentCents: 50_000 }, "over_month"]] as const) {
    const log = asked()
    settle(log, "ask", "needs_group")
    put(log, person, answered(true))
    refused(log, person, answered(true, true), /already answered/)
    put(log, gatekeeper, heard(true))
    settle(log, "ask", reason, mine)
    refused(log, person, answered(true), /already answered/)
    put(log, person, answered(true, true))
    refused(log, person, answered(true, true), /already answered/)
    settle(log, "allow", "ok", mine)
    refused(log, person, answered(true, true), /already answered|isn't asking/)
    assert.equal(check(log.entries).ok, true)
  }
  const plain = asked(action("a1", "pay", { money: price }))
  settle(plain, "ask", "over_limit", { limits: { oneCents: 400 } })
  put(plain, person, answered(true))
  refused(plain, person, answered(true, true), /already answered/)
})
test("a yes to going over, given when they asked the room, still counts", () => {
  const log = asked()
  settle(log, "ask", "needs_group", { limits: { oneCents: 400 } })
  put(log, person, answered(true, true))
  put(log, gatekeeper, heard(true))
  settle(log, "allow", "ok", { limits: { oneCents: 400 } })
})

// ---------- step.heard, and what a step belongs to ----------

test("step.heard comes once, from the gate, for the action's own step", () => {
  const log = asked()
  for (const by of [person, pact]) refused(log, by, heard(true), /signed/)
  refused(log, gatekeeper, heard(true, { step: "s2" }), /this action's step/)
  refused(log, gatekeeper, heard(true, { action: "a2" }), /no such action/)
  refused(log, gatekeeper, { kind: "step.heard", action: "a1", step: "s1", yes: true } as never, /sense/)
  put(log, gatekeeper, heard(true))
  refused(log, gatekeeper, heard(false), /already heard/)
  const plain = asked(action("a1", "pay"))
  refused(plain, gatekeeper, heard(true), /this action's step/)
})
test("a step belongs to one action, and only to one that matters", () => {
  const log = asked()
  refused(log, pact, { kind: "action.asked", action: action("a2", "pay", { step: "s1" }) }, /another action/)
  put(log, pact, { kind: "action.asked", action: action("a2", "pay", { step: "s2" }) })
  for (const meaning of ["look", "harmless"] as Meaning[]) {
    refused(log, pact, { kind: "action.asked", action: action("a3", meaning, { step: "s3" }) }, /changes nothing/)
  }
  refused(log, pact, { kind: "action.asked", action: action("a3", "pay", { step: "constructor" }) }, /sense/)
})
test("a yes counts for exactly the action it was given to", () => {
  const log = asked()
  settle(log, "ask", "needs_group")
  put(log, person, answered(true))
  put(log, pact, { kind: "action.asked", action: action("a2", "pay", { money: { cents: 600, currency: "USD" }, step: "s2" }) })
  put(log, gatekeeper, heard(true, { action: "a2", step: "s2" }))
  settle(log, "ask", "needs_yes", {}, "a2")
  assert.deepEqual(judged(log), { outcome: "ask", reason: "needs_group" })
})

// ---------- A month's total that isn't known ----------

test("month_unknown: what would be allowed ahead asks when the total isn't known", () => {
  const log = asked(action("a1", "pay", { money: price }))
  const free = { limits: { freeCents: 1000 } }
  log.checkpoint()
  assert.deepEqual(judged(log, { ...free, spentCents: 0 }), { outcome: "allow", reason: "allowed_ahead" })
  settle(log, "ask", "month_unknown", { ...free, spentCents: null })
  put(log, person, answered(true))
  settle(log, "allow", "ok", { ...free, spentCents: null })
  assert.equal(check(log.entries).ok, true)
})
test("month_unknown comes after the limits that need no total", () => {
  const of = (money: Action["money"], more: Mine = {}) => judged(asked(action("a1", "pay", { money })), { ...more, spentCents: null }).reason
  assert.equal(of(price), "month_unknown")
  assert.equal(of({ cents: 90_000, currency: "USD" }), "over_limit")
  assert.equal(of({ cents: 500, currency: "EUR" }), "amount_unclear")
  assert.equal(judged(asked(action("a1", "delete")), { spentCents: null }).reason, "needs_yes")
})

// ---------- A guest's Pact ----------

const benKeys = keys(11), bensPact = keys(15), otherPact = keys(16)
const ben = { as: "guest", id: "ben" } as const
const theirPact = { as: "guest", id: "ben", pact: true } as const
const guest = (more: Partial<Guest> = {}): Guest => ({ id: "ben", key: benKeys.key, may: "control", until: 900_000, pact: bensPact.key, ...more })
const touched = (touch: string): Body => ({ kind: "touch.made", touch, what: fingerprint })

/** A job with Ben in it, who has control unless told otherwise. */
function visited(g = guest(), inControl = true): Log {
  const log = job()
  put(log, person, { kind: "guest.added", guest: g })
  put(log, person, { kind: "grant.given", grant: { id: "g-ben", from: "ana", to: "ben", limits: fingerprint, until: g.until } })
  if (inControl) put(log, ben, { kind: "control.taken", why: "chose" }, benKeys.secret)
  return log
}

test("a guest's Pact touches with its own key, while the guest has control", () => {
  const log = visited()
  put(log, theirPact, touched("t1"), bensPact.secret)
  put(log, ben, touched("t2"), benKeys.secret)
  assert.deepEqual(check(log.entries), { ok: true, upTo: 0 })
  refused(visited(guest(), false), theirPact, touched("t1"), /not in control/, bensPact.secret)
})
test("a guest's key and their Pact's key don't stand in for each other", () => {
  for (const [by, secret, g] of [
    [theirPact, benKeys.secret, guest()],
    [ben, bensPact.secret, guest()],
    [theirPact, bensPact.secret, { id: "ben", key: benKeys.key, may: "control", until: 900_000 } as Guest],
    [theirPact, benKeys.secret, { id: "ben", key: benKeys.key, may: "control", until: 900_000 } as Guest],
    [{ as: "guest", id: "ben", pact: false } as never, benKeys.secret, guest()],
  ] as const) {
    const log = visited(g)
    refused(log, by, touched("t1"), /signed|sense/, secret)
    log.add(by, touched("t1"), secret)
    assert.deepEqual(check(log.entries), { ok: false, n: log.entries.length, problem: "author" })
  }
})
test("a guest's Pact can only touch: never take or give back control, leave, or say a second yes", () => {
  const bodies: Body[] = [
    { kind: "control.taken", why: "chose" }, { kind: "control.returned" }, { kind: "guest.ended", guest: "ben", why: "left" },
    { kind: "action.seconded", action: "a1", asked: fingerprint, yes: true },
  ]
  for (const body of bodies) refused(visited(), theirPact, body, /signed/, bensPact.secret)
})
test("with watch there is no Pact, and its key is nobody else's", () => {
  const log = job()
  const add = (more: Partial<Guest>): Body => ({ kind: "guest.added", guest: guest(more) })
  refused(log, person, add({ may: "watch" }), /only watch/)
  refused(log, person, add({ pact: benKeys.key }), /key/)
  refused(log, person, add({ pact: keys(3).key }), /key/)
  put(log, person, add({}))
  refused(log, person, { kind: "guest.added", guest: guest({ id: "mia", key: bensPact.key, pact: otherPact.key }) }, /key/)
  refused(log, person, { kind: "guest.added", guest: guest({ id: "mia", key: otherPact.key, pact: bensPact.key }) }, /key/)
  refused(log, person, { kind: "device.added", device: { id: "d2", name: "Phone", key: bensPact.key } }, /key/)
})

// ---------- Why ----------

const words = { deed: () => ({ does: "Next" }), said: () => undefined, guest: () => "Ben" }

test("why: what the room said, with the count if the owner's own store has it", () => {
  const log = asked()
  settle(log, "ask", "needs_group")
  put(log, person, answered(true))
  put(log, gatekeeper, heard(true))
  const said = (more: object) => why(log.entries, { ...words, ...more }).map(l => l.words)
  assert.ok(said({ room: (step: string) => (step === "s1" ? { yes: 3, of: 4 } : undefined) }).includes("The group said yes, 3 of 4"))
  assert.ok(said({}).includes("The group said yes"))
  assert.equal(why(log.entries, words).find(l => l.words === "Pact asked you first")?.note, "The group has to say yes as well")
})
test("why: a no from the room isn't put in the owner's mouth", () => {
  const log = asked()
  settle(log, "ask", "needs_group")
  put(log, gatekeeper, heard(false))
  settle(log, "refuse", "declined")
  const said = why(log.entries, words).map(l => l.words)
  assert.ok(said.includes("The group said no"))
  assert.ok(said.includes("Not allowed, because the group said no"), said.join(" | "))
})
test("why: a friend's Pact is named as theirs", () => {
  const log = visited()
  put(log, theirPact, touched("t1"), bensPact.secret)
  put(log, gatekeeper, { kind: "action.asked", action: action("a1", "harmless", { grant: "g-ben", touch: "t1" }) })
  put(log, gatekeeper, { kind: "action.decided", action: "a1", outcome: "allow", reason: "ok" })
  put(log, gatekeeper, { kind: "action.done", action: "a1", result: "done", evidence: fingerprint })
  assert.ok(why(log.entries, words).some(l => l.words === "Ben's Pact pressed “Next”"))
  assert.ok(why(log.entries, { ...words, guest: undefined }).some(l => l.words === "Someone's Pact pressed “Next”"))
})
test("why: Pact couldn't reach your main Mac", () => {
  const log = asked(action("a1", "pay", { money: price }))
  settle(log, "ask", "month_unknown", { spentCents: null })
  assert.equal(why(log.entries, words).find(l => l.words === "Pact asked you first")?.note, "Pact couldn't reach your main Mac")
})

// ---------- What the question said about the month's total ----------

const price9000 = { cents: 9000, currency: "USD" }

test("M: a yes asked while the total was known doesn't pay once it isn't, and they are asked that", () => {
  const log = asked(action("a1", "pay", { money: price9000 }))
  settle(log, "ask", "needs_yes")
  put(log, person, answered(true))
  settle(log, "ask", "month_unknown", { spentCents: null })
  // deciding again doesn't turn the old yes into one to this
  settle(log, "ask", "month_unknown", { spentCents: null })
  refused(log, person, answered(true, true), /already answered/)
  put(log, person, answered(true))
  refused(log, person, answered(true), /already answered/)
  settle(log, "allow", "ok", { spentCents: null })
  assert.equal(check(log.entries).ok, true)

  const no = asked(action("a1", "pay", { money: price9000 }))
  settle(no, "ask", "needs_yes")
  put(no, person, answered(true))
  settle(no, "ask", "month_unknown", { spentCents: null })
  put(no, person, answered(false))
  refused(no, person, answered(true), /already answered/)
  settle(no, "refuse", "declined", { spentCents: null })
})
test("M: needs_group says when the total isn't known, and then the yes given with it counts later", () => {
  const log = asked()
  log.checkpoint()
  assert.deepEqual(judged(log, { spentCents: null }), { outcome: "ask", reason: "needs_group", also: "month_unknown" })
  settle(log, "ask", "needs_group", { spentCents: null }, "a1", "month_unknown")
  put(log, person, answered(true))
  put(log, gatekeeper, heard(true))
  settle(log, "allow", "ok", { spentCents: null })
  assert.equal(check(log.entries).ok, true)

  // the question they answered didn't say it
  const known = asked()
  settle(known, "ask", "needs_group")
  put(known, person, answered(true))
  // said only afterwards, it was not what they said yes to
  settle(known, "ask", "needs_group", { spentCents: null }, "a1", "month_unknown")
  put(known, gatekeeper, heard(true))
  settle(known, "ask", "month_unknown", { spentCents: null })
  put(known, person, answered(true))
  settle(known, "allow", "ok", { spentCents: null })
})
test("M: the last question counts: the total known again, the yes to that isn't one to not knowing", () => {
  const log = asked()
  settle(log, "ask", "needs_group", { spentCents: null }, "a1", "month_unknown")
  settle(log, "ask", "needs_group")
  put(log, person, answered(true))
  put(log, gatekeeper, heard(true))
  settle(log, "ask", "month_unknown", { spentCents: null })
})
test("M: only what pays says it", () => {
  const log = asked(action("a1", "delete", { step: "s1" }))
  assert.deepEqual(judged(log, { spentCents: null }), { outcome: "ask", reason: "needs_group" })
})

test("N: the owner's no is told as theirs, and only the room's as the room's", () => {
  const said = (log: Log) => why(log.entries, words).map(l => l.words)
  const theirs = asked()
  settle(theirs, "ask", "needs_group")
  put(theirs, person, answered(false))
  settle(theirs, "refuse", "declined")
  put(theirs, gatekeeper, heard(false))
  assert.ok(said(theirs).includes("Not allowed, because you said no"), said(theirs).join(" | "))

  const both = asked()
  settle(both, "ask", "needs_group")
  put(both, gatekeeper, heard(false))
  put(both, person, answered(false))
  settle(both, "refuse", "declined")
  assert.ok(said(both).includes("Not allowed, because you said no"), said(both).join(" | "))
})

test("M: check takes no allow that rests on a yes given before the total wasn't known", () => {
  const log = asked(action("a1", "pay", { money: price9000 }))
  settle(log, "ask", "needs_yes")
  put(log, person, answered(true))
  settle(log, "ask", "month_unknown", { spentCents: null })
  log.checkpoint()
  refused(log, gatekeeper, { kind: "action.decided", action: "a1", outcome: "allow", reason: "ok" }, /without a yes/)
})
