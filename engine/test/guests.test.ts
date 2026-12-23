import { test } from "node:test"
import assert from "node:assert/strict"
import { accepts, read, type State } from "../src/state.ts"
import { decide } from "../src/gate.ts"
import { append, check } from "../src/record.ts"
import { why } from "../src/why.ts"
import { verdict } from "../src/verify.ts"
import type { Body, Entry, Guest, Limits, Meaning, Signer, Action } from "../src/types.ts"
import { action, device, fingerprint, gate, gatekeeper, grant, job, keys, limits, Log, pact, passport, person, secretOf } from "./fixtures.test.ts"

const words = fingerprint
const benKeys = keys(11), miaKeys = keys(12), eveKeys = keys(13), phoneKeys = keys(14)
const ben = { as: "guest", id: "ben" } as const
const mia = { as: "guest", id: "mia" } as const
const eve = { as: "guest", id: "eve" } as const
const phone = { as: "person", id: "ana", device: "phone" } as const
const phoneDevice = { id: "phone", name: "A phone", key: phoneKeys.key }
const secrets = new Map<Signer, string>([[ben, benKeys.secret], [mia, miaKeys.secret], [eve, eveKeys.secret], [phone, phoneKeys.secret]])
const secretFor = (by: Signer) => secrets.get(by) ?? secretOf(by)

const guest = (id: string, key: string, may: Guest["may"] = "control", until = 900_000): Guest => ({ id, key, may, until })
const added = (g: Guest): Body => ({ kind: "guest.added", guest: g })
const grantTo = (id: string, until = 900_000): Body => ({ kind: "grant.given", grant: { ...grant, id: `g-${id}`, to: id, until } })
const take = { kind: "control.taken", why: "chose" } as const
const back = { kind: "control.returned" } as const
const give = (to: string): Body => ({ kind: "control.returned", to })
const touched = (touch: string): Body => ({ kind: "touch.made", touch, what: words })
const askedFor = (touch: string, meaning: Meaning = "harmless", more: Partial<Action> = {}): Body =>
  ({ kind: "action.asked", action: action(`a-${touch}`, meaning, { grant: "g-ben", touch, ...more }) })
const decided = (id: string, outcome: "allow" | "ask" | "refuse", reason: "ok" | "needs_yes" | "needs_second" | "allowed_ahead" | "declined" = "ok"): Body =>
  ({ kind: "action.decided", action: id, outcome, reason })

const why_ = (log: Log, by: Signer, body: Body, now = 10, secret = secretFor(by)) => accepts(read(log.entries), log.event(by, body, secret), now)
function put(log: Log, by: Signer, body: Body, now = 10): State {
  assert.equal(why_(log, by, body, now), null, `${by.as} ${JSON.stringify(body)}`)
  log.add(by, body, secretFor(by))
  return read(log.entries)
}
const refused = (log: Log, by: Signer, body: Body, pattern: RegExp = /./, now = 10) => assert.match(why_(log, by, body, now) ?? "(accepted)", pattern, `${by.as} ${JSON.stringify(body)}`)
const seal = (log: Log) => void log.checkpoint()

/** A job with Ben in it, who may control, and has it. */
function visited(inControl = true): Log {
  const log = job()
  put(log, person, added(guest("ben", benKeys.key)))
  put(log, person, grantTo("ben"))
  if (inControl) put(log, ben, take)
  return log
}
const mine = (more: Partial<Limits> = {}) => ({ limits: { ...limits, ...more }, spentCents: 0 })
const judged = (log: Log, id: string, more: Partial<Limits> = {}, now = 10) => decide(read(log.entries), id, mine(more), now)
const is = (log: Log, id: string, outcome: string, reason: string, more: Partial<Limits> = {}, now = 10) =>
  assert.deepEqual(judged(log, id, more, now), { outcome, reason })
/** Ben's finger, asked by the gate. */
function pressed(log: Log, touch: string, meaning: Meaning = "harmless", more: Partial<Action> = {}): string {
  put(log, ben, touched(touch))
  put(log, gatekeeper, askedFor(touch, meaning, more))
  return `a-${touch}`
}

// ---------- Guests ----------

test("a guest is added by the owner, with a key and a grant of their own", () => {
  const state = read(visited().entries)
  assert.equal(state.guests.ben!.ended, false)
  assert.equal(state.control, "ben")
})
test("guest.added by anyone but the owner is refused", () => {
  const log = visited()
  for (const by of [pact, gatekeeper, ben, eve]) refused(log, by, added(guest("eve", eveKeys.key)), /signed/)
  refused(log, { ...person, id: "eve", device: "mac" }, added(guest("eve", eveKeys.key)), /signed/)
})
test("a guest is added once, with a key and a name nobody else has, and never outlasts the job", () => {
  const log = visited()
  refused(log, person, added(guest("ben", eveKeys.key)), /already/)
  for (const id of ["ana", "ember", "pact", "person"]) refused(log, person, added(guest(id, eveKeys.key)), /already|name/)
  for (const key of [benKeys.key, gate.key, device.key, passport.key]) refused(log, person, added(guest("eve", key)), /key/)
  refused(log, person, added(guest("eve", eveKeys.key, "watch", 1_000_001)), /outlast/)
  refused(log, person, added(guest("eve", eveKeys.key, "watch", 10)), /run out/)
})
test("a grant to a guest doesn't outlast the guest, and a passport can't take their name", () => {
  const log = job()
  put(log, person, added(guest("ben", benKeys.key, "control", 500)))
  refused(log, person, grantTo("ben", 501), /outlast/)
  refused(log, person, { kind: "passport.added", passport: { ...passport, pact: "ben", key: eveKeys.key } }, /already/)
})
for (const [what, body] of [
  ["adds a guest", added(guest("eve", eveKeys.key))],
  ["gives a grant", grantTo("ben")],
  ["ends a grant", { kind: "grant.ended", grant: "g1" }],
  ["answers", { kind: "action.answered", action: "a1", yes: true }],
  ["answers a question", { kind: "question.answered", question: "q1", words }],
  ["steers", { kind: "steer.given", words }],
  ["ends the job", { kind: "pact.closed", outcome: "stopped", result: words }],
  ["says a private step was theirs", { kind: "private.done", what: "password" }],
  ["decides", decided("a1", "allow")],
  ["says it was done", { kind: "action.done", action: "a1", result: "done", evidence: words }],
  ["seals the record", { kind: "checkpoint.signed", n: 6, head: words }],
  ["adds a device", { kind: "device.added", device: { id: "eves", name: "x", key: eveKeys.key } }],
  ["pauses", { kind: "passport.paused" }],
  ["asks as the gate would", askedFor("t9")],
] as [string, Body][]) {
  test(`a guest who ${what} is refused`, () => {
    const log = job()
    put(log, person, added(guest("ben", benKeys.key)))
    put(log, pact, { kind: "action.asked", action: action("a1", "send") })
    put(log, pact, { kind: "question.asked", question: "q1", words })
    put(log, gatekeeper, decided("a1", "ask", "needs_yes"))
    refused(log, ben, body, /signed/)
  })
}
test("a guest can't sign as somebody else with their own key", () => {
  const log = visited()
  for (const by of [person, pact, gatekeeper, mia]) assert.match(why_(log, by, take, 10, benKeys.secret)!, /signed/, by.as)
  refused(log, mia, take, /signed/) // never added
})
test("a watch guest can't take control or touch, nor be given control", () => {
  const log = job()
  put(log, person, added(guest("ben", benKeys.key, "watch")))
  put(log, person, grantTo("ben"))
  refused(log, ben, take, /watch/)
  refused(log, person, give("ben"), /watch/)
  refused(log, ben, touched("t1"), /control/)
})
test("a guest takes control only from the Pact, and hands back only their own", () => {
  const log = visited(false)
  refused(log, ben, back, /control/)
  refused(log, ben, { kind: "control.taken", why: "touched" }, /./)
  put(log, person, take)
  refused(log, ben, take, /control/)
  refused(log, ben, back, /control/)
  put(log, person, back)
  assert.equal(put(log, ben, take).control, "ben")
  refused(log, ben, give("ben"), /owner/)
  assert.equal(put(log, ben, back).control, "pact")
})
test("the Pact asks for nothing while a guest is in control, and what it had asked stops", () => {
  const log = job()
  put(log, person, added(guest("ben", benKeys.key)))
  put(log, pact, { kind: "action.asked", action: action("a1", "harmless") })
  put(log, ben, take)
  refused(log, pact, { kind: "action.asked", action: action("a2", "harmless") }, /control/)
  refused(log, gatekeeper, decided("a1", "allow"), /control|took/)
  is(log, "a1", "refuse", "person_in_control")
  put(log, ben, back)
  is(log, "a1", "refuse", "person_in_control")
})

// ---------- Fingers ----------

test("a friend's harmless press goes through the gate and is done", () => {
  const log = visited()
  const id = pressed(log, "t1")
  is(log, id, "allow", "ok")
  put(log, gatekeeper, decided(id, "allow"))
  put(log, gatekeeper, { kind: "action.done", action: id, result: "done", evidence: words })
  assert.equal(check(log.entries).ok, true)
})
test("only the gate writes a touch down as an action, and only with a touch", () => {
  const log = visited()
  put(log, ben, touched("t1"))
  for (const by of [pact, person, ben]) refused(log, by, askedFor("t1"), /signed|gate|grant/)
  refused(log, gatekeeper, { kind: "action.asked", action: action("a1", "harmless", { grant: "g-ben" }) }, /touch/)
  refused(log, gatekeeper, { kind: "action.asked", action: action("a1", "harmless", { touch: "t1" }) }, /grant/) // the Pact's own grant
  refused(log, gatekeeper, askedFor("t2"), /touch/) // nobody made it
})
test("a touch is used once, and made once", () => {
  const log = visited()
  pressed(log, "t1")
  refused(log, ben, touched("t1"), /already/)
  refused(log, gatekeeper, { kind: "action.asked", action: action("again", "harmless", { grant: "g-ben", touch: "t1" }) }, /used/)
})
test("a touch signed by another guest is refused", () => {
  const log = visited()
  put(log, person, added(guest("eve", eveKeys.key)))
  put(log, person, grantTo("eve"))
  refused(log, eve, touched("t1"), /control/)
  assert.match(why_(log, ben, touched("t1"), 10, eveKeys.secret)!, /signed/)
  // nor can it be asked under another guest's grant
  put(log, ben, touched("t2"))
  refused(log, gatekeeper, { kind: "action.asked", action: action("a1", "harmless", { grant: "g-eve", touch: "t2" }) }, /grant/)
})
test("no touch after the guest ended, whoever says it ended", () => {
  for (const [by, why] of [[person, "owner"], [gatekeeper, "time"], [ben, "left"]] as const) {
    const log = visited()
    put(log, ben, touched("t1"))
    const state = put(log, by, { kind: "guest.ended", guest: "ben", why })
    assert.equal(state.control, "person") // the Pact waits for its owner
    refused(log, ben, touched("t2"), /ended/)
    refused(log, ben, take, /ended/)
    refused(log, person, give("ben"), /ended/)
    refused(log, gatekeeper, askedFor("t1"), /ended|control/)
  }
})
test("a guest is ended once, and only by the owner, the gate or themselves", () => {
  const log = visited()
  put(log, person, added(guest("eve", eveKeys.key)))
  refused(log, eve, { kind: "guest.ended", guest: "ben", why: "left" }, /./)
  refused(log, ben, { kind: "guest.ended", guest: "ben", why: "owner" }, /./)
  refused(log, gatekeeper, { kind: "guest.ended", guest: "ben", why: "owner" }, /./)
  refused(log, pact, { kind: "guest.ended", guest: "ben", why: "time" }, /signed/)
  refused(log, person, { kind: "guest.ended", guest: "nobody", why: "owner" }, /no such/i)
  put(log, person, { kind: "guest.ended", guest: "ben", why: "owner" })
  refused(log, person, { kind: "guest.ended", guest: "ben", why: "owner" }, /ended/)
})
test("a guest can still be written as ended after the job closed", () => {
  const log = visited()
  put(log, gatekeeper, { kind: "pact.closed", outcome: "done", result: words })
  refused(log, ben, touched("t1"), /closed/)
  put(log, gatekeeper, { kind: "guest.ended", guest: "ben", why: "time" })
})
test("no touch after their time", () => {
  const log = visited()
  const id = pressed(log, "t1")
  put(log, ben, touched("t2"))
  refused(log, ben, touched("t3"), /run out|ran out/, 900_000)
  refused(log, gatekeeper, askedFor("t2"), /run out/, 900_000)
  refused(log, gatekeeper, decided(id, "allow"), /grant|ran out/, 900_000)
  is(log, id, "refuse", "no_grant", {}, 900_000)
})
test("the person comes first: taking over ends the guest's control in the same entry", () => {
  const log = visited()
  const asked = pressed(log, "t1")
  put(log, ben, touched("t2"))
  assert.equal(put(log, person, { kind: "control.taken", why: "touched" }).control, "person")
  refused(log, ben, touched("t3"), /control/)
  refused(log, ben, take, /control/)
  refused(log, gatekeeper, askedFor("t2"), /control|touch/)
  refused(log, gatekeeper, decided(asked, "allow"), /took over/)
  is(log, asked, "refuse", "person_in_control")
  put(log, person, back)
  is(log, asked, "refuse", "person_in_control")
  refused(log, ben, take, /given/) // Ben gets it back only if the owner gives it
  put(log, person, give("ben"))
  refused(log, gatekeeper, askedFor("t2"), /touch/) // the old finger stays old
  is(log, asked, "refuse", "person_in_control")
  pressed(log, "t4")
})
test("a pause stops a friend as well", () => {
  const log = visited()
  const id = pressed(log, "t1")
  put(log, person, { kind: "passport.paused" })
  is(log, id, "refuse", "paused")
  refused(log, ben, touched("t2"), /paused/)
  put(log, person, { kind: "passport.resumed" })
  is(log, id, "refuse", "paused")
})

// ---------- The owner's limits hold for a friend ----------

const usd = (cents: number) => ({ money: { cents, currency: "USD" } })
test("a friend's Pay now asks the owner, whatever was allowed ahead", () => {
  const log = visited()
  const id = pressed(log, "t1", "pay", usd(100))
  seal(log)
  const lenient = { freeCents: 10_000, free: [{ what: "book" as const, until: 999 }] }
  is(log, id, "ask", "needs_yes", lenient)
  refused(log, gatekeeper, decided(id, "allow", "allowed_ahead"), /friend/)
  const booking = pressed(log, "t2", "book")
  seal(log)
  is(log, booking, "ask", "needs_yes", lenient)
})
test("a friend in an app or site that is off gets switched_off", () => {
  const log = visited()
  is(log, pressed(log, "t1"), "refuse", "switched_off", { off: ["shop.example"] })
})

// ---------- The second yes ----------

const second = { second: { cents: 20_000, from: "mia", key: miaKeys.key } }
const high = { oneCents: 100_000, monthCents: 1_000_000, ...second }
/** Asked to pay, the person has said yes, and everything is sealed. Mia is in the job, to say yes as well. */
function yes(cents?: number, over?: boolean): Log {
  const log = job()
  put(log, person, added(guest("mia", miaKeys.key, "watch")))
  put(log, pact, { kind: "action.asked", action: action("a1", "pay", cents === undefined ? {} : usd(cents)) })
  put(log, gatekeeper, decided("a1", "ask", "needs_yes"))
  put(log, person, { kind: "action.answered", action: "a1", yes: true, ...(over && { over }) })
  seal(log)
  return log
}
const hashOf = (log: Log, id = "a1") => log.entries.find(e => e.event.body.kind === "action.asked" && e.event.body.action.id === id)!.hash
const seconded = (log: Log, answer = true, asked = hashOf(log)): Body => ({ kind: "action.seconded", action: "a1", asked, yes: answer })
/** The gate has asked for the second yes. */
function waiting(cents = 20_001): Log {
  const log = yes(cents)
  put(log, gatekeeper, decided("a1", "ask", "needs_second"))
  return log
}

test("20,000 needs one yes, and 20,001 two", () => {
  is(yes(20_000), "a1", "allow", "ok", high)
  is(yes(20_001), "a1", "ask", "needs_second", high)
})
test("an amount that isn't clear needs two", () => {
  is(yes(), "a1", "ask", "needs_second", high)
  is(yes(100), "a1", "ask", "needs_second", { ...high, currency: "EUR" })
})
test("over the person's own limit, their over comes first", () => {
  is(yes(200_000), "a1", "ask", "over_limit", high)
  is(yes(200_000, true), "a1", "ask", "needs_second", high)
})
test("with a second yes it is bought, and it is in the record for anyone to check", () => {
  const log = waiting()
  is(log, "a1", "ask", "needs_second", high)
  put(log, mia, seconded(log))
  is(log, "a1", "refuse", "unproven", high)
  seal(log)
  is(log, "a1", "allow", "ok", high)
  put(log, gatekeeper, decided("a1", "allow"))
  put(log, gatekeeper, { kind: "action.done", action: "a1", result: "done", evidence: words })
  assert.deepEqual(check(log.entries, log.kept()), { ok: true, upTo: log.entries.at(-3)!.n - 1 })
})
test("without it nothing is bought", () => {
  const log = waiting()
  seal(log)
  refused(log, gatekeeper, decided("a1", "allow"), /second/)
  refused(log, gatekeeper, decided("a1", "allow", "allowed_ahead"), /second/)
})
test("their no is declined", () => {
  const log = waiting()
  put(log, mia, seconded(log, false))
  seal(log)
  is(log, "a1", "refuse", "declined", high)
  refused(log, gatekeeper, decided("a1", "allow"), /no/i)
  put(log, gatekeeper, decided("a1", "refuse", "declined"))
})
test("freeCents never covers what needs a second yes", () => {
  const log = job()
  put(log, pact, { kind: "action.asked", action: action("a1", "pay", usd(20_001)) })
  seal(log)
  is(log, "a1", "ask", "needs_yes", { ...high, freeCents: 100_000 })
  is(log, "a1", "allow", "allowed_ahead", { ...high, second: undefined, freeCents: 100_000 })
})
test("once asked for, it is still needed if the limit is loosened meanwhile", () => {
  const log = waiting()
  seal(log)
  is(log, "a1", "ask", "needs_second", { ...high, second: undefined })
  is(log, "a1", "ask", "needs_second", { ...high, second: { ...high.second, cents: 900_000 } })
})
test("a second yes before the first doesn't count", () => {
  const log = job()
  put(log, person, added(guest("mia", miaKeys.key, "watch")))
  put(log, pact, { kind: "action.asked", action: action("a1", "pay", usd(20_001)) })
  refused(log, mia, seconded(log), /./)
  put(log, gatekeeper, decided("a1", "ask", "needs_yes"))
  refused(log, mia, seconded(log), /./)
  // not even if the gate claims to be waiting for it before the person answered
  put(log, gatekeeper, decided("a1", "ask", "needs_second"))
  refused(log, mia, seconded(log), /first/)
})
test("a second yes for another entry's hash doesn't count", () => {
  const log = waiting()
  for (const asked of [log.entries.at(-1)!.hash, "0".repeat(64), ""]) refused(log, mia, seconded(log, true, asked), /what was asked/)
})
test("a second yes is given once", () => {
  const log = waiting()
  put(log, mia, seconded(log))
  refused(log, mia, seconded(log, false), /already/)
})
test("from another key it doesn't count, and a friend's can't stand in its way", () => {
  const log = waiting()
  assert.match(why_(log, mia, seconded(log), 10, eveKeys.secret)!, /signed/)
  put(log, person, added(guest("ben", benKeys.key)))
  put(log, person, grantTo("ben"))
  refused(log, ben, seconded(log), /friend/)
  refused(log, ben, seconded(log, false), /friend/)
  // someone the owner added who isn't the one in the limits
  put(log, person, added(guest("eve", eveKeys.key, "watch")))
  put(log, eve, seconded(log))
  seal(log)
  is(log, "a1", "ask", "needs_second", high)
  put(log, mia, seconded(log))
  seal(log)
  is(log, "a1", "allow", "ok", high)
})
test("from the person's own device it doesn't count", () => {
  const log = waiting()
  for (const by of [person, gatekeeper, pact]) refused(log, by, seconded(log), /signed/)
  assert.match(why_(log, mia, seconded(log), 10, secretOf(person))!, /signed/)
})
test("no second yes once the person took over, or after their time", () => {
  const log = waiting()
  refused(log, mia, seconded(log), /run out/, 900_000)
  put(log, person, take)
  refused(log, mia, seconded(log), /took over/)
})

// ---------- A phone ----------

test("a phone paired while the job runs can answer, and an older kept copy still vouches for it", () => {
  const log = yes(100)
  const kept = log.kept()
  put(log, person, { kind: "device.added", device: phoneDevice })
  put(log, pact, { kind: "action.asked", action: action("a2", "send") })
  put(log, gatekeeper, decided("a2", "ask", "needs_yes"))
  put(log, phone, { kind: "action.answered", action: "a2", yes: true })
  assert.equal(check(log.entries, kept).ok, true)
})
test("only a device already in the job adds one, with a key nobody else has", () => {
  const log = visited()
  refused(log, phone, { kind: "device.added", device: phoneDevice }, /signed/)
  for (const by of [gatekeeper, pact, ben]) refused(log, by, { kind: "device.added", device: phoneDevice }, /signed/)
  for (const key of [device.key, gate.key, benKeys.key, passport.key]) refused(log, person, { kind: "device.added", device: { ...phoneDevice, key } }, /key/)
  refused(log, person, { kind: "device.removed", device: "mac" }, /job/)
})

// ---------- The gate's key alone ----------

/** Signs and chains it as whoever holds only the gate's key could, and says what the checker finds. */
function forged(log: Log, by: Signer, body: Body) {
  const entry = append(log.entries.at(-1), log.event(by, body, gate.secret), log.entries.length + 1, gate.secret)
  return check([...log.entries, entry], log.kept())
}
test("the gate's key alone makes no guest, finger, yes or second yes", () => {
  const log = waiting()
  const n = log.entries.length + 1
  for (const [by, body] of [
    [person, added(guest("eve", eveKeys.key))], [ben, touched("t1")], [mia, seconded(log)], [person, give("mia")],
    [person, { kind: "device.added", device: phoneDevice }],
  ] as [Signer, Body][]) {
    assert.deepEqual(forged(log, by, body), { ok: false, n, problem: "author" }, body.kind)
  }
})
test("nor can it write a finger's action without the finger, or allow without the second yes", () => {
  const log = waiting()
  seal(log)
  assert.equal((forged(log, gatekeeper, askedFor("t1")) as { problem: string }).problem, "rule")
  assert.equal((forged(log, gatekeeper, decided("a1", "allow")) as { problem: string }).problem, "rule")
})

// ---------- Checking, and why ----------

/** Ben visits and presses Next, then Mia says yes as well. */
function all(): Log {
  const log = job()
  put(log, person, { kind: "device.added", device: phoneDevice })
  put(log, person, added(guest("ben", benKeys.key)))
  put(log, person, grantTo("ben"))
  put(log, person, added(guest("mia", miaKeys.key, "watch")))
  put(log, ben, take)
  const id = pressed(log, "t1")
  put(log, gatekeeper, decided(id, "allow"))
  put(log, gatekeeper, { kind: "action.done", action: id, result: "done", evidence: words })
  put(log, ben, back)
  put(log, pact, { kind: "action.asked", action: action("a1", "pay", usd(20_001)) })
  put(log, gatekeeper, decided("a1", "ask", "needs_yes"))
  put(log, phone, { kind: "action.answered", action: "a1", yes: true })
  put(log, gatekeeper, decided("a1", "ask", "needs_second"))
  put(log, mia, seconded(log))
  seal(log)
  put(log, gatekeeper, decided("a1", "allow"))
  put(log, gatekeeper, { kind: "guest.ended", guest: "ben", why: "time" })
  return log
}
test("check accepts a job with all of these, and finds one changed letter in each", () => {
  const log = all()
  assert.equal(check(log.entries, log.kept()).ok, true)
  assert.equal(verdict({ pact: 1, entries: log.entries }, log.kept()).ok, true)
  const kinds = ["device.added", "guest.added", "touch.made", "action.seconded", "guest.ended", "control.taken", "action.asked"]
  for (const kind of kinds) {
    const entries = structuredClone(log.entries)
    const entry = entries.find(e => e.event.body.kind === kind)! as Entry
    entry.event.sig = entry.event.sig.slice(0, -1) + (entry.event.sig.endsWith("0") ? "1" : "0")
    const found = check(entries, log.kept())
    assert.equal(found.ok, false, kind)
    assert.equal((found as { n: number }).n, entry.n, kind)
  }
})
const at = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` }
const store = {
  wish: "Get me a lamp",
  deed: (id: string) => ({ "a-t1": { does: "Next" }, a1: { does: "Buy Lamp C" } })[id],
  said: () => undefined,
  guest: (id: string) => ({ ben: "Ben", mia: "Mia" })[id],
}
test("why says who watched, what they pressed and who said yes as well", () => {
  const log = all()
  const lines = why(log.entries, store).map(l => l.words)
  const visit = log.entries.find(e => e.event.body.kind === "guest.added")!.at
  for (const line of ["Ben took control", "Ben pressed “Next”", "Ben gave control back", "Pact asked someone you trust as well", "Mia said yes as well", `Ben watched from ${at(visit)} to ${at(log.entries.at(-1)!.at)}`]) {
    assert.ok(lines.includes(line), `${line} in ${lines.join(" | ")}`)
  }
  assert.ok(!lines.some(l => l.startsWith("Mia watched")))
})
test("in someone else's proof it says a friend", () => {
  const lines = why(all().entries, { deed: () => undefined, said: () => undefined }).map(l => l.words)
  for (const line of ["A friend took control", "A friend pressed something", "A friend said yes as well"]) assert.ok(lines.includes(line), `${line} in ${lines.join(" | ")}`)
  assert.ok(!lines.some(l => /ben|mia/i.test(l)))
})
test("what a friend or the second person did is theirs, never Pact's", () => {
  for (const words of [store, { deed: () => undefined, said: () => undefined }]) {
    const lines = why(all().entries, words)
    const theirs = lines.filter(l => /^(Ben|Mia|A friend) /.test(l.words))
    assert.equal(theirs.length, 5, theirs.map(l => l.words).join(" | "))
    for (const line of theirs) assert.equal(line.who, "other", line.words)
    assert.equal(lines.filter(l => l.who === "other").length, 5)
    assert.equal(lines.find(l => l.words === "Pact asked someone you trust as well")!.who, "pact")
  }
})
test("someone still there has been watching since they came, and the owner gives control by name", () => {
  const log = visited()
  put(log, person, take)
  put(log, person, back)
  put(log, person, give("ben"))
  const lines = why(log.entries, store).map(l => l.words)
  assert.ok(lines.includes("You gave Ben control"), lines.join(" | "))
  assert.match(lines.at(-1)!, /^Ben has been watching since \d\d:\d\d$/)
})

// ---------- The answer over a limit ----------

test("a plain yes to a question over a limit asks again, even once the limit is raised", () => {
  for (const reason of ["over_limit", "over_month"] as const) {
    const log = job()
    put(log, pact, { kind: "action.asked", action: action("a1", "pay", usd(5_000)) })
    put(log, gatekeeper, { kind: "action.decided", action: "a1", outcome: "ask", reason })
    put(log, person, { kind: "action.answered", action: "a1", yes: true })
    seal(log)
    is(log, "a1", "ask", reason)
    refused(log, gatekeeper, decided("a1", "allow"), /limit/)
  }
})
test("their no reads as a no", () => {
  const log = waiting()
  put(log, mia, seconded(log, false))
  assert.ok(why(log.entries, store).some(l => l.words === "Mia said no" && l.who === "other"))
})
