import { test } from "node:test"
import assert from "node:assert/strict"
import { decide } from "../src/gate.ts"
import { accepts, read, type State } from "../src/state.ts"
import { meaningOf } from "../src/meaning.ts"
import type { Action, Body, Limits, Meaning, Signer } from "../src/types.ts"
import { action, fingerprint, gatekeeper, grant, job, limits, Log, opened, pact, passport, person } from "./fixtures.test.ts"

type Opts = { limits?: Partial<Limits>; spent?: number; now?: number }
const usd = (cents: number) => ({ cents, currency: "USD" })
const mine = (o: Opts = {}) => ({ limits: { ...limits, ...o.limits }, spentCents: o.spent ?? 0 })

function put(log: Log, by: Signer, body: Body): void {
  assert.equal(accepts(read(log.entries), log.event(by, body), 10), null, body.kind)
  log.add(by, body)
}
function asked(meaning: Meaning, more: Partial<Action> = {}, sealed = true): Log {
  const log = job()
  put(log, pact, { kind: "action.asked", action: action("a1", meaning, more) })
  if (sealed) log.checkpoint()
  return log
}
function answer(log: Log, yes: boolean, over?: boolean): Log {
  put(log, gatekeeper, { kind: "action.decided", action: "a1", outcome: "ask", reason: "needs_yes" })
  put(log, person, over === undefined ? { kind: "action.answered", action: "a1", yes } : { kind: "action.answered", action: "a1", yes, over })
  return log
}
const judge = (log: Log, o: Opts = {}) => decide(read(log.entries), "a1", mine(o), o.now ?? 10)
const is = (log: Log, outcome: string, reason: string, o: Opts = {}) => assert.deepEqual(judge(log, o), { outcome, reason })
const pay = (cents?: number, more: Partial<Action> = {}) => asked("pay", cents === undefined ? more : { money: usd(cents), ...more })

test("a closed job refuses", () => {
  const log = asked("harmless")
  put(log, gatekeeper, { kind: "pact.closed", outcome: "stopped", result: fingerprint })
  is(log, "refuse", "closed")
})
test("a job past its time refuses", () => is(asked("harmless"), "refuse", "expired", { now: 1_000_000 }))
for (const outcome of ["allow", "refuse"] as const) {
  test(`a deed already ${outcome}ed or decided is not decided again`, () => {
    const log = asked("harmless")
    put(log, gatekeeper, { kind: "action.decided", action: "a1", outcome, reason: "ok" })
    is(log, "refuse", "already_decided")
  })
}
test("an ended grant refuses", () => {
  const log = asked("harmless")
  put(log, person, { kind: "grant.ended", grant: "g1" })
  is(log, "refuse", "no_grant")
})
test("a grant that ran out refuses", () => {
  const log = new Log()
  log.add(person, opened())
  log.add(person, { kind: "passport.added", passport })
  log.add(person, { kind: "grant.given", grant: { ...grant, until: 50 } })
  log.add(pact, { kind: "action.asked", action: action("a1", "harmless") })
  is(log, "refuse", "no_grant", { now: 50 })
})
test("a grant or a deed that isn't there refuses", () => {
  is(job(), "refuse", "no_grant")
  const log = job()
  log.add(pact, { kind: "action.asked", action: action("a1", "harmless", { grant: "g9" }) })
  is(log, "refuse", "no_grant")
})
test("a paused passport refuses", () => {
  const log = asked("harmless")
  put(log, person, { kind: "passport.paused" })
  is(log, "refuse", "paused")
})
test("a person in control refuses", () => {
  const log = asked("harmless")
  put(log, person, { kind: "control.taken", why: "touched" })
  is(log, "refuse", "person_in_control")
})
test("a yes given before the person took over doesn't count after they hand back", () => {
  const log = answer(asked("send"), true)
  put(log, person, { kind: "control.taken", why: "chose" })
  is(log, "refuse", "person_in_control")
  put(log, gatekeeper, { kind: "action.decided", action: "a1", outcome: "refuse", reason: "person_in_control" })
  put(log, person, { kind: "control.returned" })
  log.checkpoint()
  is(log, "refuse", "already_decided")
})
test("nor if the gate never wrote its refusal before they handed back", () => {
  const log = answer(asked("send"), true)
  put(log, person, { kind: "control.taken", why: "chose" })
  put(log, person, { kind: "control.returned" })
  log.checkpoint()
  is(log, "refuse", "person_in_control")
})
for (const [name, off, where] of [
  ["a site", "facebook.com", { app: "com.apple.Safari", site: "facebook.com" }],
  ["a longer host name", "facebook.com", { app: "com.apple.Safari", site: "m.Facebook.com." }],
  ["an off entry with www", "www.facebook.com", { app: "com.apple.Safari", site: "facebook.com" }],
  ["an off entry typed as an address", "https://facebook.com/", { app: "com.apple.Safari", site: "www.facebook.com" }],
  ["an app", "com.apple.Mail", { app: "com.apple.mail" }],
] as const) {
  test(`switched off: ${name}`, () => is(asked("look", { where }), "refuse", "switched_off", { limits: { off: [off] } }))
}
test("a host that only ends in the same letters is not switched off", () => {
  const log = asked("look", { where: { app: "a", site: "notfacebook.com" } })
  is(log, "allow", "ok", { limits: { off: ["facebook.com", ""] } })
})
test("a no refuses", () => is(answer(asked("send"), false), "refuse", "declined"))
for (const meaning of ["look", "harmless"] as const) {
  test(`${meaning} is allowed without asking or a checkpoint`, () => is(asked(meaning, {}, false), "allow", "ok"))
}
for (const [messages, reason] of [["never", "messages_off"], ["draft", "drafts_only"]] as const) {
  test(`sending with messages ${messages} is refused, even after a yes or allowed ahead`, () => {
    const o = { limits: { messages, people: ["Ben"], free: [{ what: "send" as const, until: 999 }] } }
    is(asked("send", { to: "Ben" }), "refuse", reason, o)
    is(answer(asked("send"), true), "refuse", reason, o)
  })
}
test("paying with no amount asks, and a plain yes is enough", () => {
  is(pay(), "ask", "amount_unclear", { limits: { freeCents: 500 } })
  const log = answer(pay(), true)
  log.checkpoint()
  is(log, "allow", "ok")
})
test("paying in another currency than the limits' asks", () => {
  is(asked("pay", { money: { cents: 100, currency: "EUR" } }), "ask", "amount_unclear", { limits: { freeCents: 500 } })
})
test("an amount that is no amount asks", () => {
  const state = read(pay(100).entries)
  state.deeds.a1!.action.money = { cents: -5, currency: "USD" }
  assert.deepEqual(decide(state, "a1", mine({ limits: { freeCents: 500 } }), 10), { outcome: "ask", reason: "amount_unclear" })
})
test("over the limit for one thing asks", () => {
  is(pay(10_000), "ask", "needs_yes")
  is(pay(10_001), "ask", "over_limit")
})
function withMost(cents: number[], most = usd(1000)): State {
  const log = new Log()
  log.add(person, opened())
  log.add(person, { kind: "passport.added", passport })
  log.add(person, { kind: "grant.given", grant: { ...grant, most } })
  cents.forEach((c, i) => {
    log.add(pact, { kind: "action.asked", action: action(`a${i + 1}`, "pay", { money: usd(c) }) })
    if (i + 1 < cents.length) log.add(gatekeeper, { kind: "action.decided", action: `a${i + 1}`, outcome: "allow", reason: "ok" })
  })
  return read(log.entries)
}
test("over this job's limit asks", () => {
  assert.equal(decide(withMost([1001]), "a1", mine(), 10).reason, "over_limit")
  assert.equal(decide(withMost([1000]), "a1", mine(), 10).reason, "needs_yes")
})
test("this job's limit is for all of the job's payments together", () => {
  assert.equal(decide(withMost([600, 600]), "a2", mine(), 10).reason, "over_limit")
  const state = withMost([600, 600])
  state.deeds.a1!.result = "failed"
  assert.equal(decide(state, "a2", mine(), 10).reason, "needs_yes")
})
test("a job limit in another currency can't be compared, so it asks", () => {
  assert.equal(decide(withMost([1], { cents: 99_999, currency: "EUR" }), "a1", mine({ limits: { freeCents: 500 } }), 10).reason, "over_limit")
})
test("two payments of 6,000 with a month of 10,000 ask at the second", () => {
  const o = { limits: { monthCents: 10_000, freeCents: 6000 } }
  is(pay(6000), "allow", "allowed_ahead", { ...o, spent: 0 })
  is(pay(6000), "ask", "over_month", { ...o, spent: 6000 })
})
test("over one and over the month says over one", () => is(pay(20_000), "ask", "over_limit", { spent: 50_000 }))
test("a yes allows, once a checkpoint covers it", () => {
  const log = answer(asked("delete", {}, false), true)
  is(log, "refuse", "unproven")
  log.checkpoint()
  is(log, "allow", "ok")
})
for (const [reason, cents, o] of [["over_limit", 10_001, {}], ["over_month", 100, { spent: 50_000 }]] as const) {
  test(`${reason} needs an over, and a plain yes is not one`, () => {
    const plain = answer(pay(cents), true)
    plain.checkpoint()
    is(plain, "ask", reason, o)
    const over = answer(pay(cents), true, true)
    is(over, "refuse", "unproven", o)
    over.checkpoint()
    is(over, "allow", "ok", o)
  })
}
test("an over is a yes to anything else too", () => {
  const log = answer(asked("unsure"), true, true)
  log.checkpoint()
  is(log, "allow", "ok")
})
test("a price of 500 with 500 free is allowed, and 501 asks", () => {
  const o = { limits: { freeCents: 500 } }
  is(pay(500), "allow", "allowed_ahead", o)
  is(pay(501), "ask", "needs_yes", o)
})
test("nothing is free to begin with, not even a price of nothing", () => is(pay(0), "ask", "needs_yes"))
test("allowed ahead needs its checkpoint too", () => {
  is(asked("pay", { money: usd(100) }, false), "refuse", "unproven", { limits: { freeCents: 500 } })
})
test("an answer to a prompt of the Mac is asked about each time, whatever else would allow it", () => {
  const always = (log: Log, more: object) => decide(read(log.entries), "a1", { ...mine({ limits: { free: [{ what: "book", until: 999 }] } }), ...more, always: true }, 10)
  assert.deepEqual(always(asked("unsure"), { plain: true }), { outcome: "ask", reason: "needs_yes" })
  assert.deepEqual(always(asked("book"), {}), { outcome: "ask", reason: "needs_yes" })
})
const free = (more: Partial<Limits["free"][number]> = {}) => ({ limits: { free: [{ what: "book" as const, until: 100, ...more }] } })
test("limits.free covers its kind of thing until it ends", () => {
  is(asked("book"), "allow", "allowed_ahead", free())
  is(asked("book"), "ask", "needs_yes", { ...free(), now: 100 })
  is(asked("send"), "ask", "needs_yes", free())
  is(asked("book", {}, false), "refuse", "unproven", free())
})
test("limits.free matches where as switched-off sites do", () => {
  is(asked("book"), "allow", "allowed_ahead", free({ where: "example" }))
  is(asked("book"), "allow", "allowed_ahead", free({ where: "com.apple.safari" }))
  is(asked("book", { where: { app: "a", site: "www.shop.example" } }), "allow", "allowed_ahead", free({ where: "shop.example" }))
  is(asked("book"), "ask", "needs_yes", free({ where: "other.example" }))
  is(asked("book"), "ask", "needs_yes", free({ where: "" }))
})
test("limits.free never covers paying, nor anything that comes with a price", () => {
  const o = { limits: { free: [{ what: "pay" as never, until: 100 }, { what: "book" as const, until: 100 }] } }
  is(pay(100), "ask", "needs_yes", o)
  is(asked("book", { money: usd(100) }), "ask", "needs_yes", o)
  is(asked("book", { money: usd(20_000) }), "ask", "over_limit", o)
})
test("sending to someone in people is allowed only when messages go to people", () => {
  const people = ["Ben Ode"]
  is(asked("send", { to: " ben ode " }), "allow", "allowed_ahead", { limits: { messages: "people", people } })
  is(asked("send", { to: "Ben Ode" }), "ask", "needs_yes", { limits: { messages: "ask", people } })
  is(asked("send", { to: "Ben Ode, Eve" }), "ask", "needs_yes", { limits: { messages: "people", people } })
  is(asked("send"), "ask", "needs_yes", { limits: { messages: "people", people: [""] } })
  is(asked("share", { to: "Ben Ode" }), "ask", "needs_yes", { limits: { messages: "people", people } })
})
test("unsure asks as unsure, and limits.free does not cover it", () => {
  is(asked("unsure"), "ask", "unsure", { limits: { free: [{ what: "unsure" as never, until: 100 }] } })
})
test("on a person's own job an ordinary press goes without a yes, and nothing else that is unsure does", () => {
  const plainly = (log: Log, change: (state: State) => void = () => {}, o: Opts = {}) => {
    const state = read(log.entries)
    change(state)
    return decide(state, "a1", { ...mine(o), plain: true }, 10)
  }
  const part = { ...grant, part: { list: "l1", part: "p1", only: ["shop.example"] } }
  const promised = asked("unsure", {}, false)
  put(promised, person, { kind: "promise.made", terms: fingerprint })
  promised.checkpoint()
  const table: [string, ReturnType<typeof decide>, string, string][] = [
    ["an ordinary press", plainly(asked("unsure")), "allow", "allowed_ahead"],
    ["one its Pact doesn't call ordinary", judge(asked("unsure")), "ask", "unsure"],
    ["with an amount", plainly(asked("unsure", { money: usd(100) })), "ask", "unsure"],
    ["with a debt", plainly(asked("unsure", { owes: "ben" })), "ask", "amount_unclear"],
    ["before the record is signed", plainly(asked("unsure", {}, false)), "refuse", "unproven"],
    ["of a friend", plainly(asked("unsure"), state => { state.guests.ember = { id: "ember", key: "", may: "control", until: 900_000, ended: false }; state.control = "ember" }), "ask", "unsure"],
    ["once the room said yes", plainly(asked("unsure", { step: "s1" }), state => { state.deeds.a1!.heard = true }), "ask", "unsure"],
    ["in a promise", plainly(promised), "ask", "unsure"],
    ["in an own part", plainly(asked("unsure", { where: { app: "com.apple.Safari", site: "shop.example" } }), state => { state.grants.g1 = { ...part, ended: false } }), "ask", "unsure"],
    ["where a second yes is needed", plainly(asked("unsure"), state => { state.deeds.a1!.second = true }), "ask", "unsure"],
    ...(["pay", "book", "send", "delete", "share", "sign_in"] as const).map((meaning): [string, ReturnType<typeof decide>, string, string] =>
      [meaning, plainly(asked(meaning, meaning === "pay" ? { money: usd(100) } : {})), "ask", "needs_yes"]),
  ]
  for (const [what, got, outcome, reason] of table) assert.deepEqual(got, { outcome, reason }, what)
})
test("the record takes an ordinary press allowed without a yes on a person's own job only", () => {
  const allowed = (log: Log) => accepts(read(log.entries), log.event(gatekeeper, { kind: "action.decided", action: "a1", outcome: "allow", reason: "allowed_ahead" }), 10)
  assert.equal(allowed(asked("unsure")), null)
  const promised = asked("unsure", {}, false)
  put(promised, person, { kind: "promise.made", terms: fingerprint })
  promised.checkpoint()
  assert.match(allowed(promised) ?? "(accepted)", /without a yes/)
  assert.match(allowed(asked("unsure", { step: "s1" })) ?? "(accepted)", /without/)
})
for (const meaning of ["book", "send", "delete", "share", "sign_in"] as const) {
  test(`${meaning} asks`, () => is(asked(meaning), "ask", "needs_yes"))
}
test("a meaning nobody knows asks", () => is(asked("frobnicate" as never), "ask", "needs_yes"))

for (const [name, where] of [
  ["the Mail app", { app: "com.apple.mail" }],
  ["WhatsApp in a browser", { app: "com.apple.Safari", site: "web.whatsapp.com" }],
] as const) {
  test(`with messages never, nothing is done in ${name}, looking included`, () => is(asked("look", { where }), "refuse", "messages_off", { limits: { messages: "never" } }))
  test(`otherwise ${name} may be looked at`, () => is(asked("look", { where }), "allow", "ok", { limits: { messages: "ask" } }))
}
test("with messages never, any other place may be looked at", () => is(asked("look", { where: { app: "com.apple.Safari", site: "shop.example" } }), "allow", "ok", { limits: { messages: "never" } }))

const clean = { app: "pact.clean", site: "hotels.example" }
const safari = { app: "com.apple.Safari", site: "hotels.example" }
function partJob(meaning: Meaning, more: Partial<Action> = {}, only?: string[]): Log {
  const log = new Log()
  log.add(person, opened())
  log.add(person, { kind: "passport.added", passport })
  put(log, person, { kind: "grant.given", grant: { ...grant, part: { list: "l1", part: "p1", ...(only && { only }) } } })
  put(log, pact, { kind: "action.asked", action: action("a1", meaning, { where: clean, ...more }) })
  log.checkpoint()
  return log
}
const pressed = (name: string) => meaningOf({ act: "press", app: "pact.clean", control: { role: "button", name }, page: [] }).meaning

for (const name of ["Pay $24.00", "Send", "Sign in"]) {
  test(`in a part, “${name}” stays with the person who asked`, () => is(partJob(pressed(name)), "refuse", "for_asker"))
}
test("in a part, “Compare” is allowed, though Pact doesn't know what it does", () => {
  assert.equal(pressed("Compare"), "unsure")
  is(partJob(pressed("Compare")), "allow", "ok")
})
test("in a part, looking and what changes nothing are allowed", () => {
  for (const meaning of ["look", "harmless"] as const) is(partJob(meaning), "allow", "ok")
})
test("in a part, anything with a price or a debt is theirs who asked", () => {
  is(partJob("look", { money: usd(100) }), "refuse", "for_asker")
  is(partJob("harmless", { owes: "ben" }), "refuse", "for_asker")
})
test("in a part, any app but the clean window is outside, looking included", () => {
  for (const meaning of ["look", "unsure", "pay"] as const) is(partJob(meaning, { where: safari }), "refuse", "outside")
})
test("an own part: a place that isn't named is outside, and in a named one the usual lines decide", () => {
  const only = ["mail.example", "com.apple.Mail"]
  is(partJob("look", { where: safari }, only), "refuse", "outside")
  is(partJob("look", {}, only), "refuse", "outside")
  is(partJob("look", { where: { app: "com.apple.Safari", site: "www.mail.example" } }, only), "allow", "ok")
  is(partJob("send", { where: { app: "com.apple.mail" } }, only), "ask", "needs_yes")
  is(partJob("unsure", { where: { app: "com.apple.mail" } }, only), "ask", "unsure")
})
test("switched off holds before either", () => {
  is(partJob("look"), "refuse", "switched_off", { limits: { off: ["hotels.example"] } })
  is(partJob("look", { where: safari }, ["hotels.example"]), "refuse", "switched_off", { limits: { off: ["hotels.example"] } })
})
test("a yes, free or people of the helper's limits changes nothing in a part", () => {
  const generous = { freeCents: 1e6, messages: "people" as const, people: ["Ben"], free: (["send", "sign_in", "book"] as const).map(what => ({ what, until: 999 })) }
  for (const [meaning, more, where, reason] of [
    ["send", { to: "Ben" }, clean, "for_asker"], ["sign_in", {}, clean, "for_asker"], ["pay", { money: usd(100) }, clean, "for_asker"], ["book", {}, safari, "outside"],
  ] as const) {
    const log = partJob(meaning, { ...more, where })
    is(log, "refuse", reason, { limits: generous })
    const state = read(log.entries)
    state.deeds.a1!.answer = "over"
    assert.deepEqual(decide(state, "a1", mine({ limits: generous }), 10), { outcome: "refuse", reason })
  }
})
test("the record takes no allow that the part's line refuses", () => {
  const allow = (log: Log, reason: "ok" | "allowed_ahead" = "ok") =>
    accepts(read(log.entries), log.event(gatekeeper, { kind: "action.decided", action: "a1", outcome: "allow", reason }), 10)
  for (const log of [partJob("send"), partJob("look", { where: safari }), partJob("harmless", { money: usd(1) }), partJob("look", { where: safari }, ["mail.example"])]) {
    assert.match(allow(log) ?? "(accepted)", /part/)
    assert.match(allow(log, "allowed_ahead") ?? "(accepted)", /part/)
  }
  assert.equal(allow(partJob("unsure")), null)
  assert.match(allow(partJob("unsure"), "allowed_ahead") ?? "(accepted)", /reason/)
})
test("a passed-on grant keeps the part it came with", () => {
  const log = partJob("look")
  const pass = (part?: { list: string; part: string; only?: string[] }) =>
    accepts(read(log.entries), log.event(person, { kind: "grant.given", grant: { ...grant, id: "g2", parent: "g1", ...(part && { part }) } }), 10)
  assert.match(pass() ?? "(accepted)", /wider/)
  assert.match(pass({ list: "l1", part: "p1", only: ["mail.example"] }) ?? "(accepted)", /wider/)
  assert.equal(pass({ list: "l1", part: "p1" }), null)
})

test("a share is a payment of its money, and nothing free ever covers it", () => {
  const free = { limits: { freeCents: 5000 } }
  is(asked("pay", { money: usd(1000) }), "allow", "allowed_ahead", free)
  is(asked("pay", { money: usd(1000), owes: "ben" }), "ask", "needs_yes", free)
  is(asked("harmless", { money: usd(1000), owes: "ben" }), "ask", "needs_yes", free)
  is(asked("send", { money: usd(1000), owes: "ben", to: "Ben" }), "ask", "needs_yes", { limits: { ...free.limits, messages: "people", people: ["Ben"] } })
  is(asked("look", { owes: "ben" }), "ask", "amount_unclear", free)
  is(asked("pay", { money: usd(10_001), owes: "ben" }), "ask", "over_limit", free)
})
test("the record takes no share as allowed ahead, nor without a yes", () => {
  for (const meaning of ["pay", "look"] as const) {
    const log = asked(meaning, { money: usd(1000), owes: "ben" })
    for (const reason of ["ok", "allowed_ahead"] as const) {
      assert.notEqual(accepts(read(log.entries), log.event(gatekeeper, { kind: "action.decided", action: "a1", outcome: "allow", reason }), 10), null, `${meaning} ${reason}`)
    }
  }
})
test("after their yes a share is allowed, by the gate and by the record", () => {
  const log = answer(asked("look", { money: usd(1000), owes: "ben" }), true)
  log.checkpoint()
  is(log, "allow", "ok")
  assert.equal(accepts(read(log.entries), log.event(gatekeeper, { kind: "action.decided", action: "a1", outcome: "allow", reason: "ok" }), 10), null)
})
test("an own part: a bare ending is no place, and www.com is that host and not every .com", () => {
  const at = (site: string) => ({ where: { app: "com.apple.Safari", site } })
  for (const only of ["com", "com.", "www.com"]) is(partJob("look", at("bank.com"), [only]), "refuse", "outside")
  is(partJob("look", at("www.com"), ["www.com"]), "allow", "ok")
  is(partJob("look", at("a.mail.example"), ["www.mail.example"]), "allow", "ok")
  is(partJob("look", at("bank.com"), ["bank.com"]), "refuse", "switched_off", { limits: { off: ["com"] } })
})
