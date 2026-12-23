// The gate and the rules of the record have to say the same thing, so thousands of made-up jobs are put to both.
import { test } from "node:test"
import assert from "node:assert/strict"
import { decide } from "../src/gate.ts"
import { accepts, add, read, type State } from "../src/state.ts"
import type { Body, Entry, Limits, Meaning, Reason, Signer } from "../src/types.ts"
import { device, fingerprint, gate, gatekeeper, pact, passport, person } from "./fixtures.test.ts"

let seed = 1
const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
const pick = <T>(list: readonly T[]): T => list[random(list.length)]!
const chance = (of: number) => random(of) === 0

const meanings: Meaning[] = ["look", "harmless", "unsure", "pay", "pay", "pay", "book", "send", "delete"]
const reasons: Reason[] = ["needs_yes", "needs_yes", "over_limit", "over_month", "amount_unclear", "needs_second", "needs_second", "unsure"]
const money = () => pick([undefined, { cents: 0, currency: "USD" }, { cents: 100, currency: "USD" }, { cents: 25_000, currency: "USD" }, { cents: 100, currency: "EUR" }])
const friends = ["ben", "eve"] as const
const key = (id: string) => id.padEnd(64, "0")

/** One made-up job: whatever the rules will take of a long run of tries. Signatures are left out, as they were checked before. */
function job(): State {
  let state = read([])
  let n = 0
  const put = (by: Signer, body: Body) => {
    const event = { log: "j", nonce: `n${n}`, by, body, sig: "" }
    if (accepts(state, event, 10, true) !== null) return
    state = add(state, { n: ++n, prev: state.head, at: 10, event, hash: key(`h${n}`), sig: "" } as Entry)
  }
  const most = pick([undefined, undefined, { cents: 150, currency: "USD" }, { cents: 150, currency: "EUR" }])
  put(person, { kind: "pact.opened", terms: { goal: fingerprint, members: ["ana"], opened: 0, until: 100 }, devices: [device], gate: gate.key })
  put(person, { kind: "passport.added", passport })
  put(person, { kind: "grant.given", grant: { id: "g1", from: "ana", to: "ember", limits: fingerprint, until: 100, ...(most && { most }) } })
  for (const id of [...friends, "mia"]) put(person, { kind: "guest.added", guest: { id, key: key(id), may: id === "mia" ? "watch" : "control", until: 90 } })
  for (const id of friends) put(person, { kind: "grant.given", grant: { id: `g-${id}`, from: "ana", to: id, limits: fingerprint, until: 90 } })

  const steps = 10 + random(30)
  for (let step = 0; step < steps; step++) {
    const deeds = Object.keys(state.deeds)
    const id = deeds.length ? pick(deeds) : "none"
    const friend = pick(friends)
    const guest = { as: "guest", id: pick([friend, "mia"]) } as const
    switch (random(16)) {
      case 0:
      case 1: {
        const cost = money()
        put(pact, { kind: "action.asked", action: { id: `a${step}`, grant: "g1", act: "press", meaning: pick(meanings), where: { app: "x" }, what: fingerprint, ...(cost && { money: cost }) } })
        break
      }
      case 2: {
        const cost = money()
        const holder = typeof state.control === "string" && state.control in state.guests ? state.control : friend
        put({ as: "guest", id: holder }, { kind: "touch.made", touch: `t${step}`, what: fingerprint })
        put(gatekeeper, { kind: "action.asked", action: { id: `a${step}`, grant: `g-${holder}`, act: "press", meaning: pick(meanings), where: { app: "x" }, what: fingerprint, touch: `t${step}`, ...(cost && { money: cost }) } })
        break
      }
      case 3:
      case 4:
        put(gatekeeper, { kind: "action.decided", action: id, outcome: "ask", reason: pick(reasons) })
        break
      case 5:
      case 6:
        put(person, { kind: "action.answered", action: id, yes: !chance(8), ...(chance(3) && { over: true }) })
        break
      case 7:
        put(chance(4) ? guest : { as: "guest", id: "mia" }, { kind: "action.seconded", action: id, asked: state.deeds[id]?.hash ?? "", yes: !chance(8) })
        break
      case 8:
        put(chance(2) ? person : { as: "guest", id: friend }, { kind: "control.taken", why: "chose" })
        break
      case 9:
        put(person, chance(2) ? { kind: "control.returned", to: friend } : { kind: "control.returned" })
        break
      case 10:
        if (chance(3)) put(person, { kind: chance(2) ? "passport.paused" : "passport.resumed" })
        break
      case 11:
        if (chance(6)) put(person, { kind: "guest.ended", guest: guest.id, why: "owner" })
        else if (chance(8)) put(person, { kind: "grant.ended", grant: pick(["g1", "g-ben", "g-eve"]) })
        break
      case 12:
        if (chance(3)) put(gatekeeper, { kind: "action.decided", action: id, outcome: pick(["allow", "refuse"]), reason: "ok" })
        if (chance(3)) put(gatekeeper, { kind: "action.done", action: id, result: pick(["done", "failed"]), evidence: fingerprint })
        break
      default:
        put(person, { kind: "checkpoint.signed", n: state.n, head: state.head })
    }
  }
  // most are looked at with the record sealed, which is when anything weighty can be allowed
  if (!chance(5)) put(person, { kind: "checkpoint.signed", n: state.n, head: state.head })
  return state
}

const limits = (o: Partial<Limits>): Limits =>
  ({ currency: "USD", freeCents: 0, oneCents: 1e9, monthCents: 1e9, messages: "ask", people: [], off: [], free: [], ...o })
const second = (who: string, cents: number) => ({ second: { cents, from: who, key: key(who) } })
/** Whatever a person might have set. */
const anyLimits = () => limits({
  currency: pick(["USD", "USD", "EUR"]), freeCents: pick([0, 500, 1e9]), oneCents: pick([50, 10_000, 1e9]), monthCents: pick([50, 1e9]),
  messages: pick(["ask", "never", "draft"]), off: chance(8) ? ["x"] : [], free: chance(2) ? [] : [{ what: "book", until: 99 }, { what: "send", until: 99 }, { what: "delete", until: 99 }],
  ...(chance(2) ? {} : second(pick(["mia", "mia", "ben", "nobody"]), pick([0, 1_000, 1e9]))),
})
/** The kindest limits there are: if the gate would allow it under none of these, the record must not either. */
const kindest: Limits[] = ["USD", "EUR", "XXX"].flatMap(currency =>
  ["mia", "ben", "eve"].flatMap(who => [second(who, 1e9), second(who, 0), {}].flatMap(more => [
    limits({ currency, ...more }),
    limits({ currency, ...more, freeCents: 1e9, free: (["book", "send", "delete", "share", "sign_in"] as const).map(what => ({ what, until: 99 })) }),
  ])))

const taken = (state: State, deed: string, reason: Reason) =>
  accepts(state, { log: "j", nonce: "last", by: gatekeeper, body: { kind: "action.decided", action: deed, outcome: "allow", reason }, sig: "" }, 10, true)

test("whatever the gate allows the record takes, and whatever the record takes the gate allows", () => {
  seed = 20261224
  const seen = { allowed: 0, refused: 0, ahead: 0, weighty: 0, second: 0, friend: 0 }
  for (let i = 0; i < 4000; i++) {
    const state = job()
    for (const [id, deed] of Object.entries(state.deeds)) {
      const said = decide(state, id, { limits: anyLimits(), spentCents: pick([0, 40]) }, 10)
      if (said.outcome === "allow") assert.equal(taken(state, id, said.reason), null, `job ${i}: the gate allows ${JSON.stringify([deed, said])}`)
      for (const reason of ["ok", "allowed_ahead"] as const) {
        // left out: a payment with no amount, "allowed ahead". The gate never writes it, but the record of 0.1 takes it, and its tests say so
        if (reason === "allowed_ahead" && deed.action.meaning === "pay" && !deed.action.money) continue
        if (taken(state, id, reason) !== null) {
          seen.refused++
          continue
        }
        seen.allowed++
        if (reason === "allowed_ahead") seen.ahead++
        else if (deed.answer) seen.weighty++
        if (deed.second) seen.second++
        if (deed.action.touch) seen.friend++
        const agrees = kindest.some(mine => {
          const found = decide(state, id, { limits: mine, spentCents: 0 }, 10)
          return found.outcome === "allow" && found.reason === reason
        })
        assert.ok(agrees, `job ${i}: the record takes ${reason}, which no gate would say, for ${JSON.stringify([deed, state.control, state.grants[deed.action.grant]])}`)
      }
    }
  }
  // the made-up jobs have to reach the corners, or this proves nothing
  for (const [corner, times] of Object.entries(seen)) assert.ok(times > 30, `${corner}: ${times} of ${JSON.stringify(seen)}`)
})
