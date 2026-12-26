import { test } from "node:test"
import assert from "node:assert/strict"
import { accepts, add, read, type State } from "../src/state.ts"
import { append } from "../src/record.ts"
import type { Body, Signer } from "../src/types.ts"
import { action, device, fingerprint, gate, gatekeeper, grant, job, limits, Log, opened, other, pact, passport, person } from "./fixtures.test.ts"

const words = fingerprint
const stranger = { as: "person", id: "eve", device: "mac" } as const

const why = (log: Log, by: Signer, body: Body, now = 10, secret?: string) => accepts(read(log.entries), log.event(by, body, secret), now)
function put(log: Log, by: Signer, body: Body, now = 10): State {
  assert.equal(why(log, by, body, now), null, body.kind)
  log.add(by, body)
  return read(log.entries)
}
const refused = (log: Log, by: Signer, body: Body, pattern: RegExp, now = 10) => assert.match(why(log, by, body, now) ?? "(accepted)", pattern, body.kind)

const ask = (id = "a1") => ({ kind: "action.asked", action: action(id, "harmless") }) as const
const decided = (outcome: "allow" | "ask" | "refuse", id = "a1") => ({ kind: "action.decided", action: id, outcome, reason: "ok" }) as const
const answered = (yes: boolean, id = "a1") => ({ kind: "action.answered", action: id, yes }) as const
const done = (id = "a1") => ({ kind: "action.done", action: id, result: "done", evidence: words }) as const
const take = { kind: "control.taken", why: "chose" } as const
const back = { kind: "control.returned" } as const
const close = { kind: "pact.closed", outcome: "done", result: words } as const
const recording = { kind: "recording.kept", print: words, seconds: 3 } as const

function asked(until?: number): Log {
  const log = job(until)
  put(log, pact, ask())
  return log
}

test("an empty log is new, and opens with pact.opened", () => {
  const state = read([])
  assert.equal(state.status, "new")
  assert.equal(state.control, "pact")
  const log = new Log()
  put(log, person, opened())
  assert.equal(read(log.entries).status, "open")
})
test("nothing else can be first", () => refused(new Log(), person, take, /opened/))
test("pact.opened must be signed by a device it lists", () => {
  assert.notEqual(why(new Log(), person, opened(), 10, other.secret), null)
  refused(new Log(), { ...person, device: "phone" }, opened(), /signed/)
})
test("pact.opened must be for a member", () => refused(new Log(), stranger, opened(), /signed/))
test("a job is opened once", () => refused(job(), person, opened(), /already/))

test("a passport comes only from the person it belongs to", () => {
  const log = new Log()
  put(log, person, opened())
  refused(log, person, { kind: "passport.added", passport: { ...passport, person: "eve" } }, /signed/)
  refused(log, pact, { kind: "passport.added", passport }, /signed/)
})
test("a grant comes only from the person it belongs to", () => {
  refused(job(), person, { kind: "grant.given", grant: { ...grant, id: "g2", from: "eve" } }, /own/)
  refused(job(), pact, { kind: "grant.given", grant: { ...grant, id: "g2" } }, /signed/)
  refused(job(), person, { kind: "grant.given", grant: { ...grant, id: "g2", to: "nobody" } }, /passport/)
})
test("a grant can't outlast the job", () => refused(job(), person, { kind: "grant.given", grant: { ...grant, id: "g2", until: 1_000_001 } }, /outlast/))
test("a grant is given once, and ended once, by the person who gave it", () => {
  const log = job()
  refused(log, person, { kind: "grant.given", grant }, /already/)
  refused(log, pact, { kind: "grant.ended", grant: "g1" }, /signed/)
  refused(log, person, { kind: "grant.ended", grant: "g9" }, /no such/i)
  put(log, person, { kind: "grant.ended", grant: "g1" })
  refused(log, person, { kind: "grant.ended", grant: "g1" }, /ended/)
})
test("a passed-on grant can only be equal or narrower", () => {
  const log = new Log()
  put(log, person, opened())
  put(log, person, { kind: "passport.added", passport })
  put(log, person, { kind: "grant.given", grant: { ...grant, until: 500, most: { cents: 1000, currency: "USD" } } })
  const child = (more: object): Body => ({ kind: "grant.given", grant: { ...grant, id: "g2", parent: "g1", until: 500, most: { cents: 1000, currency: "USD" }, ...more } })
  refused(log, person, child({ until: 501 }), /wider/)
  refused(log, person, child({ most: { cents: 1001, currency: "USD" } }), /wider/)
  refused(log, person, child({ most: { cents: 1, currency: "EUR" } }), /wider/)
  refused(log, person, child({ parent: "g9" }), /wider/)
  refused(log, person, { kind: "grant.given", grant: { ...grant, id: "g3", parent: "g1", until: 500 } }, /wider/)
  put(log, person, child({ most: { cents: 500, currency: "USD" } }))
})

test("action.asked comes only from the Pact that holds the grant", () => {
  const log = job()
  refused(log, person, ask(), /signed/)
  refused(log, gatekeeper, ask(), /signed/)
  put(log, person, { kind: "passport.added", passport: { ...passport, pact: "dew", key: other.key } })
  assert.match(accepts(read(log.entries), log.event({ as: "pact", id: "dew" }, ask(), other.secret), 10)!, /grant/)
  refused(log, pact, { kind: "action.asked", action: action("a1", "pay", { grant: "g9" }) }, /grant/)
})
test("an action is asked once for each id", () => refused(asked(), pact, ask(), /already/))
test("nothing is asked while the person is in control", () => {
  const log = job()
  put(log, person, take)
  refused(log, pact, ask(), /control/)
})
test("nothing is asked while its passport is paused", () => {
  const log = job()
  put(log, person, { kind: "passport.paused" })
  refused(log, pact, ask(), /paused/)
  put(log, person, { kind: "passport.resumed" })
  put(log, pact, ask())
})
test("nothing is asked after the grant ended or ran out", () => {
  const log = job()
  put(log, person, { kind: "grant.ended", grant: "g1" })
  refused(log, pact, ask(), /ended/)
  const short = new Log()
  put(short, person, opened())
  put(short, person, { kind: "passport.added", passport })
  put(short, person, { kind: "grant.given", grant: { ...grant, until: 50 } })
  refused(short, pact, ask(), /ended|ran out/, 50)
})
test("action.answered comes only from the person who gave the grant", () => {
  const log = asked()
  put(log, gatekeeper, decided("ask"))
  refused(log, pact, answered(true), /signed/)
  refused(log, gatekeeper, answered(true), /signed/)
  refused(log, stranger, answered(true), /signed/)
})
test("only a deed that is waiting on a question can be answered", () => {
  const log = asked()
  refused(log, person, answered(true), /asking/)
  refused(log, person, answered(true, "a9"), /asking/)
  put(log, gatekeeper, decided("allow"))
  refused(log, person, answered(true), /asking/)
})
test("a deed is answered once, and a no is final", () => {
  const log = asked()
  put(log, gatekeeper, decided("ask"))
  put(log, person, answered(false))
  refused(log, person, answered(true), /already/)
  refused(log, gatekeeper, decided("allow"), /no/i)
  refused(log, gatekeeper, decided("ask"), /no/i)
  assert.equal(put(log, gatekeeper, { ...decided("refuse"), reason: "declined" }).deeds.a1!.outcome, "refuse")
})
test("action.decided and action.done come only from the gate", () => {
  const log = asked()
  for (const by of [person, pact]) refused(log, by, decided("allow"), /signed/)
  put(log, gatekeeper, decided("allow"))
  for (const by of [person, pact]) refused(log, by, done(), /signed/)
})
for (const first of ["allow", "refuse"] as const) {
  test(`after ${first} there is no second decision`, () => {
    const log = asked()
    put(log, gatekeeper, decided(first))
    for (const next of ["allow", "ask", "refuse"] as const) refused(log, gatekeeper, decided(next), /decided/)
  })
}
test("done needs allow", () => {
  const log = asked()
  refused(log, gatekeeper, done(), /allowed/)
  put(log, gatekeeper, decided("ask"))
  refused(log, gatekeeper, done(), /allowed/)
  refused(log, gatekeeper, done("a9"), /allowed/)
})
test("done is written once", () => {
  const log = asked()
  put(log, gatekeeper, decided("allow"))
  assert.equal(put(log, gatekeeper, done()).deeds.a1!.result, "done")
  refused(log, gatekeeper, done(), /already/)
})

test("taking control twice and handing back what wasn't taken are refused", () => {
  const log = job()
  refused(log, person, back, /control/)
  assert.equal(put(log, person, take).control, "person")
  refused(log, person, take, /control/)
  assert.equal(put(log, person, back).control, "pact")
})
test("only the person takes control, hands back, steers or does a private step", () => {
  const log = job()
  for (const by of [pact, gatekeeper]) {
    refused(log, by, take, /signed/)
    refused(log, by, { kind: "steer.given", words }, /signed/)
    refused(log, by, { kind: "private.done", what: "card" }, /signed/)
  }
  put(log, person, take)
  for (const by of [pact, gatekeeper]) refused(log, by, back, /signed/)
})
test("a private step is done only while the person is in control", () => {
  const log = job()
  refused(log, person, { kind: "private.done", what: "card" }, /control/)
  put(log, person, take)
  put(log, person, { kind: "private.done", what: "card" })
})
test("a question is asked by the Pact and answered once by the person", () => {
  const log = job()
  refused(log, person, { kind: "question.answered", question: "q1", words }, /no such/i)
  put(log, pact, { kind: "question.asked", question: "q1", words })
  refused(log, pact, { kind: "question.asked", question: "q1", words }, /already/)
  refused(log, pact, { kind: "question.answered", question: "q1", words }, /signed/)
  assert.equal(put(log, person, { kind: "question.answered", question: "q1", words }).questions.q1!.answered, true)
  refused(log, person, { kind: "question.answered", question: "q1", words }, /already/)
})

test("a checkpoint has to name the newest entry and its hash", () => {
  const log = job()
  const [second, last] = log.entries.slice(1) as unknown as [{ n: number; hash: string }, { n: number; hash: string }]
  refused(log, person, { kind: "checkpoint.signed", n: second.n, head: second.hash }, /newest/)
  refused(log, person, { kind: "checkpoint.signed", n: last.n, head: second.hash }, /newest/)
  refused(log, pact, { kind: "checkpoint.signed", n: last.n, head: last.hash }, /signed/)
  assert.equal(put(log, person, { kind: "checkpoint.signed", n: last.n, head: last.hash }).sealed, true)
})
test("sealed means the newest entry is a checkpoint over all the others", () => {
  const log = job()
  assert.equal(read(log.entries).sealed, false)
  log.checkpoint()
  assert.equal(read(log.entries).sealed, true)
  log.add(person, take)
  assert.equal(read(log.entries).sealed, false)
})
function busy(): Log {
  const log = job(100)
  for (const id of ["a1", "a2", "a3"]) put(log, pact, ask(id))
  put(log, gatekeeper, decided("allow", "a1"))
  put(log, gatekeeper, decided("ask", "a2"))
  return log
}
const late: [string, Signer, Body][] = [
  ["pact.opened", person, opened(100)],
  ["passport.added", person, { kind: "passport.added", passport: { ...passport, pact: "dew" } }],
  ["grant.given", person, { kind: "grant.given", grant: { ...grant, id: "g2", until: 100 } }],
  ["grant.ended", person, { kind: "grant.ended", grant: "g1" }],
  ["action.asked", pact, ask("a4")],
  ["action.answered", person, answered(true, "a2")],
  ["a decision to allow", gatekeeper, decided("allow", "a3")],
  ["a decision to ask", gatekeeper, decided("ask", "a3")],
  ["question.asked", pact, { kind: "question.asked", question: "q9", words }],
  ["steer.given", person, { kind: "steer.given", words }],
  ["control.taken", person, take],
  ["passport.paused", person, { kind: "passport.paused" }],
]
for (const [name, by, body] of late) {
  test(`after the job is closed there is no ${name}`, () => {
    const log = busy()
    put(log, gatekeeper, close)
    refused(log, by, body, /closed/)
  })
  test(`after the job ran out there is no ${name}`, () => refused(busy(), by, body, /ran out/, 100))
}
test("after it is closed, only what was allowed gets done, plus the recording and checkpoints", () => {
  const log = busy()
  assert.equal(put(log, gatekeeper, close).status, "closed")
  refused(log, gatekeeper, decided("refuse", "a3"), /closed/)
  refused(log, gatekeeper, close, /closed/)
  refused(log, gatekeeper, done("a2"), /allowed/)
  put(log, gatekeeper, done("a1"))
  put(log, gatekeeper, recording)
  const last = log.entries.at(-1)!
  put(log, person, { kind: "checkpoint.signed", n: last.n, head: last.hash })
})
const reopen = (until = 1_000_000) => ({ kind: "pact.reopened", until }) as const
const noReopen: [string, Signer, Body, RegExp, boolean][] = [
  ["of a job that hasn't ended", person, reopen(), /has ended/, false],
  ["by its Pact", pact, reopen(), /signed/, true],
  ["by the gate", gatekeeper, reopen(), /signed/, true],
  ["by a guest", { as: "guest", id: "ben" }, reopen(), /signed/, true],
  ["by somebody else", stranger, reopen(), /signed/, true],
  ["to an end that has passed", person, reopen(10), /still to come/, true],
]
for (const [name, by, body, pattern, closed] of noReopen) {
  test(`there is no taking up again ${name}`, () => {
    const log = busy()
    if (closed) put(log, gatekeeper, close)
    refused(log, by, body, pattern)
  })
}
test("a closed job is taken up again by its person, acts, and is closed and taken up again", () => {
  const log = busy()
  put(log, gatekeeper, close)
  refused(log, pact, ask("a4"), /closed/)
  assert.equal(put(log, person, reopen(100)).status, "open")
  put(log, pact, ask("a4"))
  put(log, person, { kind: "steer.given", words })
  assert.equal(put(log, person, close).status, "closed")
  refused(log, person, { kind: "steer.given", words }, /closed/)
  assert.equal(put(log, person, reopen(100)).status, "open")
  assert.equal(log.entries[4]!.event.body.kind, "action.asked", "what came before stays")
})
test("a job that ran out gets a fresh span when it is taken up again", () => {
  const log = busy()
  put(log, gatekeeper, { ...close, outcome: "expired" }, 200)
  assert.equal(put(log, person, reopen(1000), 200).terms!.until, 1000)
  refused(log, pact, ask("a4"), /grant ran out/, 200)
  put(log, person, { kind: "grant.ended", grant: "g1" }, 200)
  put(log, person, { kind: "grant.given", grant: { ...grant, id: "g2", until: 1000, after: "g1" } }, 200)
  put(log, pact, { kind: "action.asked", action: action("a4", "harmless", { grant: "g2" }) }, 200)
  refused(log, person, { kind: "steer.given", words }, /ran out/, 1000)
})
test("after it ran out, a refusal and the closing can still be written", () => {
  const log = busy()
  put(log, gatekeeper, done("a1"), 200)
  put(log, gatekeeper, decided("refuse", "a3"), 200)
  put(log, gatekeeper, recording, 200)
  const last = log.entries.at(-1)!
  put(log, gatekeeper, { kind: "checkpoint.signed", n: last.n, head: last.hash }, 200)
  put(log, gatekeeper, { ...close, outcome: "expired" }, 200)
})

test("after the person took over, what was asked before never goes ahead", () => {
  const log = asked()
  put(log, gatekeeper, decided("ask"))
  put(log, person, answered(true))
  put(log, person, take)
  refused(log, gatekeeper, decided("allow"), /took over/)
  put(log, person, back)
  refused(log, gatekeeper, decided("allow"), /took over/)
  assert.equal(read(log.entries).deeds.a1!.stopped, "person_in_control")
  put(log, gatekeeper, { ...decided("refuse"), reason: "person_in_control" })
})
test("a pause stops it in the same way, and a yes after it counts for nothing", () => {
  const log = asked()
  put(log, gatekeeper, decided("ask"))
  put(log, person, { kind: "passport.paused" })
  refused(log, person, answered(true), /paused/)
  put(log, person, { kind: "passport.resumed" })
  refused(log, person, answered(true), /paused/)
  refused(log, gatekeeper, decided("allow"), /paused/)
})
test("the gate can't allow once the grant is gone", () => {
  const log = asked()
  put(log, person, { kind: "grant.ended", grant: "g1" })
  refused(log, gatekeeper, decided("allow"), /grant/)
  put(log, gatekeeper, { ...decided("refuse"), reason: "no_grant" })
})

test("a nonce, a log and a signature are all checked", () => {
  const log = job()
  const event = log.event(person, take)
  assert.match(accepts(read(log.entries), { ...event, nonce: "n1" }, 10)!, /signed/)
  log.nonces = 0
  refused(log, person, take, /before/)
  log.nonces = 50
  log.id = "job2"
  refused(log, person, take, /another/)
})
test("a shape that makes no sense is refused without an exception", () => {
  const log = asked()
  const bodies: unknown[] = [
    { kind: "nonsense" }, { kind: "constructor" }, { kind: "action.decided", action: "a1", outcome: "maybe", reason: "ok" },
    { kind: "action.answered", action: "a1", yes: "true" }, { kind: "control.taken", why: 5 }, { kind: "passport.added", passport: null },
    { kind: "grant.given", grant: { ...grant, id: "g2", until: "later" } }, { kind: "grant.given", grant: { ...grant, id: "__proto__" } },
    { kind: "action.asked", action: action("constructor", "pay", { grant: "toString" }) },
    { kind: "action.asked", action: action("a2", "pay", { money: { cents: -1, currency: "USD" } }) },
    { kind: "action.asked", action: action("a2", "pay", { where: null as never }) },
    { kind: "action.done", action: "toString", result: "done", evidence: words },
    { kind: "limits.set", limits },
  ]
  const state = read(log.entries)
  for (const body of bodies) {
    for (const by of [person, pact, gatekeeper]) assert.equal(typeof accepts(state, log.event(by, body as never), 10), "string", JSON.stringify(body))
  }
  for (const event of [null, undefined, {}, 5, { log: "job1" }]) assert.equal(typeof accepts(state, event as never, 10), "string")
  assert.equal(typeof accepts(state, { ...log.event(person, take), body: { kind: "control.taken", why: 1.5 } } as never, 10), "string")
})
test("add leaves the state it was given as it was", () => {
  const log = asked()
  const before = read(log.entries)
  const copy = structuredClone(before)
  const after = add(before, append(log.entries.at(-1), log.event(person, take), 9, gate.secret))
  assert.deepEqual(before, copy)
  assert.equal(after.control, "person")
  assert.equal(after.n, before.n + 1)
})
test("read gives the terms, devices, passports, grants and head", () => {
  const log = asked()
  const state = read(log.entries)
  assert.equal(state.n, 4)
  assert.equal(state.head, log.entries.at(-1)!.hash)
  assert.equal(state.gate, gate.key)
  assert.deepEqual(state.devices, [device])
  assert.equal(state.passports.ember!.paused, false)
  assert.equal(state.grants.g1!.ended, false)
  assert.equal(state.deeds.a1!.n, 4)
})

test("a person's own log takes what is about them, and nothing about a job", () => {
  const log = new Log("ana")
  refused(log, person, take, /opened|first/)
  refused(log, person, { kind: "person.made", person: "eve", device, gate: gate.key }, /signed/)
  put(log, person, { kind: "person.made", person: "ana", device, gate: gate.key })
  put(log, person, { kind: "limits.set", limits })
  put(log, person, { kind: "passport.added", passport })
  put(log, person, { kind: "passport.paused" })
  put(log, person, { kind: "passport.added", passport: { ...passport, avatar: "water" } })
  assert.deepEqual([read(log.entries).passports[passport.pact]!.avatar, read(log.entries).passports[passport.pact]!.paused], ["water", true])
  refused(log, person, { kind: "passport.added", passport: { ...passport, key: other.key } }, /already here/)
  put(log, person, { kind: "passport.resumed" })
  put(log, person, { kind: "recipe.signed", recipe: "r1", version: 1, print: words })
  put(log, person, { kind: "recipe.ended", recipe: "r1" })
  put(log, person, { kind: "device.added", device: { id: "phone", name: "A phone", key: other.key } })
  refused(log, person, { kind: "device.added", device: { id: "phone", name: "Again", key: other.key } }, /already/)
  put(log, person, { kind: "device.removed", device: "phone" })
  refused(log, person, { kind: "device.removed", device: "mac" }, /last/)
  refused(log, person, take, /own log/)
  refused(log, person, { kind: "limits.set", limits: { ...limits, freeCents: -1 } }, /sense/)
  refused(log, pact, { kind: "limits.set", limits }, /signed/)
})
test("a job takes nothing from a person's own log", () => refused(job(), person, { kind: "limits.set", limits }, /job/))

const allow = (reason: "ok" | "allowed_ahead" = "ok"): Body => ({ kind: "action.decided", action: "a1", outcome: "allow", reason })
function weightyDeed(meaning: "pay" | "unsure" | "send" = "pay", askedFor: "needs_yes" | "over_limit" | "over_month" = "needs_yes"): Log {
  const log = job()
  put(log, pact, { kind: "action.asked", action: action("a1", meaning) })
  put(log, gatekeeper, { kind: "action.decided", action: "a1", outcome: "ask", reason: askedFor })
  return log
}
for (const meaning of ["pay", "unsure", "send"] as const) {
  test(`${meaning} is not allowed without a yes`, () => {
    const log = weightyDeed(meaning)
    log.checkpoint()
    refused(log, gatekeeper, allow(), /without a yes/)
  })
}
test("nor allowed at all while the record isn't sealed", () => {
  const log = weightyDeed()
  put(log, person, answered(true))
  refused(log, gatekeeper, allow(), /signed/)
  refused(log, gatekeeper, allow("allowed_ahead"), /signed/)
  log.checkpoint()
  put(log, gatekeeper, allow())
})
for (const limit of ["over_limit", "over_month"] as const) {
  test(`${limit} takes an over, not a plain yes`, () => {
    const plain = weightyDeed("pay", limit)
    put(plain, person, answered(true))
    plain.checkpoint()
    refused(plain, gatekeeper, allow(), /limit/)
    const over = weightyDeed("pay", limit)
    put(over, person, { kind: "action.answered", action: "a1", yes: true, over: true })
    over.checkpoint()
    put(over, gatekeeper, allow())
  })
}
test("allowed ahead needs no yes, and something harmless needs neither that nor a checkpoint", () => {
  const log = job()
  put(log, pact, { kind: "action.asked", action: action("a1", "pay") })
  log.checkpoint()
  put(log, gatekeeper, allow("allowed_ahead"))
  const harmless = asked()
  put(harmless, gatekeeper, allow())
})
