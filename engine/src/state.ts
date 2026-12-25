// What a log amounts to, and what may be written into it next. Pure: the caller brings the time.
import { canon } from "./canon.ts"
import { partLine } from "./gate.ts"
import { pressFree } from "./spoken.ts"
import { acceptsList, applyList, listShapes, type ListState } from "./list.ts"
import { authentic, learn, openingKeys, signers, type Keys } from "./record.ts"
import { bool, each, fields, id, maybe, one, signer, str, upTo, whole, type Check } from "./shapes.ts"
import type { Action, Body, Device, Entry, Event, Grant, Guest, Hex, Id, Outcome, Passport, Reason, Result, Signer, Terms } from "./types.ts"

export type Deed = {
  action: Action
  n: number
  answer?: "yes" | "over" | "no"
  spoken?: true // the yes there is was heard on a call, not pressed
  outcome?: Outcome
  reason?: Reason
  result?: Result
  heard?: boolean // what the room said to its step
  also?: "month_unknown" // what else the newest question says
  knewUnknown?: true // their answer was to a question that said the month's total isn't known
  hash: Hex // of the whole entry that asked for it, which a second yes names
  second?: true // the gate has asked for a second yes, and from then on it needs one
  seconds?: Record<Id, boolean> // what each guest said who was asked to say yes as well
  /** Control changed or a pause came after it was asked. It never goes ahead now, even once they hand back. */
  stopped?: "person_in_control" | "paused"
}

export type State = {
  status: "new" | "open" | "closed"
  terms?: Terms
  gate?: Hex
  devices: Device[]
  passports: Record<Id, Passport & { paused: boolean }>
  grants: Record<Id, Grant & { ended: boolean }>
  deeds: Record<Id, Deed>
  questions: Record<Id, { answered: boolean }>
  lists: Record<Id, ListState> // a job's parts over one's own Macs
  /** The promise this job is, if it is one. looks: how many are written. ended: how, once it has. */
  promise?: { by?: number; looks: number; paused: boolean; ended?: "kept" | "broken" | "released" }
  control: "pact" | "person" | Id // an id: the guest who has it
  guests: Record<Id, Guest & { ended: boolean; wait?: true }> // wait: the person took control from them, and has to give it back
  touches: Record<Id, { by: Id; used: boolean; old?: true }> // old: control changed since the finger, so it asks for nothing now
  sealed: boolean // the newest entry is a checkpoint over all the others
  n: number
  head: Hex
  log?: Id
  person?: Id // only in a person's own log
  nonces: Record<Id, true>
}

const empty = (): State => ({
  status: "new", devices: [], passports: {}, grants: {}, deeds: {}, questions: {}, lists: {}, guests: {}, touches: {}, control: "pact", sealed: false, n: 0, head: "0".repeat(64), nonces: {},
})

/** A record's own entry, never something every object has, such as "constructor". */
export function own<T>(record: Record<Id, T>, id: Id): T | undefined {
  return Object.hasOwn(record, id) ? record[id] : undefined
}

// ---------- Shapes ----------

const money = fields({ cents: whole, currency: str })
const device = fields({ id, name: str, key: str })
const guest = fields({ id, key: str, may: one("watch", "control"), until: whole, pact: maybe(str) })
const passport = fields({ pact: id, person: id, key: str, avatar: str, ai: str })
const weighty = one("book", "send", "delete", "share", "sign_in")
const limits = fields({
  currency: str, freeCents: whole, oneCents: whole, monthCents: whole, messages: one("draft", "ask", "people", "never"),
  people: each(str), off: each(str), free: each(fields({ what: weighty, where: maybe(str), until: whole })),
  second: maybe(fields({ cents: whole, from: id, key: str })),
  spoken: maybe(fields({ cents: whole, also: each(weighty) })),
})

const shapes: Record<Body["kind"], Record<string, Check>> = {
  "pact.opened": { terms: fields({ goal: str, members: each(id), opened: whole, until: whole }), devices: each(device), gate: str },
  "passport.added": { passport },
  "grant.given": { grant: fields({ id, from: id, to: id, parent: maybe(id), most: maybe(money), limits: str, until: whole, part: maybe(fields({ room: maybe(id), list: id, part: id, only: maybe(each(str)) })), after: maybe(id) }) },
  "grant.ended": { grant: id },
  "action.asked": { action: fields({ id, grant: id, act: str, meaning: str, where: fields({ app: str, site: maybe(str) }), money: maybe(money), to: maybe(str), what: str, touch: maybe(id), step: maybe(id), owes: maybe(id) }) },
  "action.answered": { action: id, yes: bool, over: maybe(bool), spoken: maybe(v => v === true) },
  "action.decided": { action: id, outcome: one("allow", "ask", "refuse"), reason: str, also: maybe(one("month_unknown")) },
  "action.done": { action: id, result: one("done", "failed", "unknown"), evidence: str },
  "question.asked": { question: id, words: str },
  "question.answered": { question: id, words: str },
  "steer.given": { words: str },
  "control.taken": { why: one("chose", "touched", "private") },
  "control.returned": { to: maybe(id) },
  "guest.added": { guest },
  "guest.ended": { guest: id, why: one("time", "owner", "left") },
  "touch.made": { touch: id, what: str },
  "action.seconded": { action: id, asked: str, yes: bool },
  "step.heard": { action: id, step: id, yes: bool, seen: fields({ n: whole, head: str }) },
  "private.done": { what: one("password", "card", "code", "check") },
  "passport.paused": {},
  "passport.resumed": {},
  "recording.kept": { print: str, seconds: whole },
  "checkpoint.signed": { n: whole, head: str },
  "pact.closed": { outcome: one("done", "stopped", "failed", "expired"), result: str },
  "person.made": { person: id, device, gate: str },
  "device.added": { device },
  "device.removed": { device: id },
  "limits.set": { limits },
  "recipe.signed": { recipe: id, version: whole, print: str },
  "recipe.ended": { recipe: id },
  "promise.made": { terms: str, by: maybe(whole) },
  "promise.changed": { terms: str, by: maybe(whole), paused: maybe(bool), grant: maybe(id), budget: maybe(money), until: maybe(whole) },
  "promise.looked": { n: whole, due: whole, found: str, next: maybe(whole), missed: maybe(whole) },
  "promise.seen": { found: str, job: id },
  "promise.ended": { outcome: one("kept", "broken", "released"), why: str },
  "update.approved": { version: upTo(40), had: upTo(40), from: maybe(id) },
  "update.ended": { version: upTo(40), had: upTo(40), outcome: one("done", "back", "failed", "refused", "later") },
  "wider.asked": { what: one("device", "mac", "limits", "second", "spoken", "signIn"), from: id },
  ...listShapes,
}

// seen belongs to a room's record, and is refused by name below
const envelope = fields({ log: str, nonce: id, by: signer(str), seen: () => true, body: () => true, sig: str })
const shaped = (event: Event): boolean =>
  envelope(event) && str(event.body?.kind) && Object.hasOwn(signers, event.body.kind) && fields({ kind: str, ...shapes[event.body.kind] })(event.body)

// ---------- What the gate and the rules both ask ----------

/** Whose turn an action under this grant needs: a friend's own, or the Pact's. */
/** No end. A record's terms and every grant name when they run out, and every Mac that reads them wants a time there.
 *  A person's own job has none of ours: it carries the last moment a date can name, which never comes. */
export const NO_END = 8_640_000_000_000_000

export const controller = (state: State, grant: Grant): Id => (own(state.guests, grant.to) ? grant.to : "pact")

function hereStill(state: State, guest: Id, now: number): boolean {
  const found = own(state.guests, guest)
  return found !== undefined && !found.ended && now < found.until
}

/** A grant that still stands, and, where it is a friend's, a friend who is still here. */
export function standing(state: State, grant: (Grant & { ended: boolean }) | undefined, now: number): grant is Grant & { ended: boolean } {
  return grant !== undefined && !grant.ended && now < grant.until && (!own(state.guests, grant.to) || hereStill(state, grant.to, now))
}

/** A pause of the person's Pact stops their friends' fingers too. */
export function paused(state: State, grant: Grant): boolean {
  if (!own(state.guests, grant.to)) return own(state.passports, grant.to)?.paused === true
  return Object.values(state.passports).some(p => p.person === grant.from && p.paused)
}

/** A job's own limit is for everything it pays, this included. A payment that may have happened counts. */
export function overJob(state: State, deed: Deed): boolean {
  const most = own(state.grants, deed.action.grant)?.most
  const price = deed.action.money
  if (!most || !price) return false
  if (most.currency !== price.currency) return true
  // a grant that took another's place counts what was paid under that one as its own
  const line = new Set<Id>()
  for (let id: Id | undefined = deed.action.grant; id !== undefined && !line.has(id); id = own(state.grants, id)?.after) line.add(id)
  const before = Object.values(state.deeds)
    .filter(d => line.has(d.action.grant) && d.action.id !== deed.action.id && d.outcome === "allow" && d.result !== "failed")
    .reduce((sum, d) => sum + (d.action.money?.cents ?? 0), 0)
  return !(before + price.cents <= most.cents)
}

// ---------- What may be written ----------

const ownOnly = new Set<Body["kind"]>(["person.made", "device.removed", "limits.set", "recipe.signed", "recipe.ended", "wider.asked", "update.approved", "update.ended"])
const shared = new Set<Body["kind"]>(["device.added", "passport.added", "passport.paused", "passport.resumed"])
/** What can still be written once a job is closed or past its time, so that what happened is all told. */
const afterwards = new Set<Body["kind"]>([
  "action.done", "recording.kept", "checkpoint.signed", "guest.ended", "part.back", "part.done", "part.checked", "part.used", "list.ended",
  "promise.ended", // how a promise ended is told even when its time ran out with the Mac off
])

const stoppedBy = { person_in_control: "They took over after this was asked.", paused: "Its passport was paused after this was asked." }

/** Why it can't be written, or null. vouched: the caller has just checked who signed it. */
export function accepts(state: State, event: Event, now: number, vouched = false): string | null {
  if (!shaped(event) || !whole(now)) return "This doesn't make sense."
  if (event.seen !== undefined) return "Only a shared job's record names what was seen."
  const { by, body } = event
  if (state.status === "new") {
    const keys = openingKeys(body)
    if (!keys) return "A log has to be opened first."
    return vouched || authentic(keys, event) ? null : "It is not signed by someone who may write it."
  }
  if (event.log !== state.log) return "It belongs to another log."
  const keys: Keys = { members: state.terms?.members ?? [state.person!], devices: state.devices, passports: state.passports, guests: state.guests, gate: state.gate }
  if (!vouched && !authentic(keys, event)) return "It is not signed by someone who may write it."
  if (Object.hasOwn(state.nonces, event.nonce)) return "This has been written before."

  if (state.person !== undefined) {
    if (!ownOnly.has(body.kind) && !shared.has(body.kind)) return "This doesn't belong in a person's own log."
  } else {
    if (ownOnly.has(body.kind) && body.kind !== "person.made") return "This doesn't belong in a job."
    if (state.status === "closed" && !afterwards.has(body.kind)) return "The job is closed."
    const refusal = body.kind === "action.decided" && body.outcome === "refuse"
    if (now >= state.terms!.until && !afterwards.has(body.kind) && !refusal && body.kind !== "pact.closed") return "The job ran out."
  }

  /** A key that somebody in the job already has. */
  const keyTaken = (key: Hex) => key === state.gate || state.devices.some(d => d.key === key) ||
    Object.values(state.passports).some(p => p.key === key) || Object.values(state.guests).some(g => g.key === key || g.pact === key)

  switch (body.kind) {
    case "pact.opened":
    case "person.made":
      return "It is already opened."
    case "passport.added": {
      // in their own log it may be signed again as it changes, such as another avatar. Never as another key or owner
      const { pact, key, person } = body.passport, old = own(state.passports, pact)
      if (old && state.person !== undefined && old.key === key && old.person === person) return null
      return old || own(state.guests, pact) ? "That passport is already here." : null
    }
    case "guest.added": {
      const { guest } = body
      if (guest.id === "pact" || guest.id === "person") return "A guest can't go by that name."
      if (own(state.guests, guest.id) || own(state.passports, guest.id) || state.terms!.members.includes(guest.id)) return "That name is already taken."
      if (guest.pact !== undefined && guest.may !== "control") return "They may only watch, so their Pact has nothing to do."
      if (keyTaken(guest.key) || (guest.pact !== undefined && (guest.pact === guest.key || keyTaken(guest.pact)))) return "Someone here already has that key."
      if (guest.until > state.terms!.until) return "A guest can't outlast the job."
      return now < guest.until ? null : "Their time has already run out."
    }
    case "guest.ended": {
      const guest = own(state.guests, body.guest)
      if (!guest) return "There is no such guest."
      if (guest.ended) return "Their visit has already ended."
      if (by.as === "guest" && !(by.id === body.guest && body.why === "left")) return "A guest can only leave for themselves."
      return by.as === "gate" && body.why === "owner" ? "Only the owner can say that the owner ended it." : null
    }
    case "touch.made": {
      const refusal = absent(state, by.id, now)
      if (refusal) return refusal
      if (state.control !== by.id) return "They are not in control."
      if (Object.values(state.passports).some(p => p.paused)) return "Pact is paused."
      return own(state.touches, body.touch) ? "That touch was already written." : null
    }
    case "action.seconded": {
      const deed = own(state.deeds, body.action)
      const refusal = absent(state, by.id, now, false)
      if (refusal) return refusal
      // a friend holds a grant; the one trusted to say yes as well holds none, so a friend can't stand in their way
      if (Object.values(state.grants).some(g => g.to === by.id)) return "Someone you let into the job can't give the second yes."
      if (!deed) return "There is no such action."
      if (deed.stopped) return stoppedBy[deed.stopped]
      if (deed.outcome !== "ask" || !deed.second) return "Pact isn't waiting for a second yes."
      if (deed.answer !== "yes" && deed.answer !== "over") return "The person has to say yes first."
      if (body.asked !== deed.hash) return "That yes isn't for what was asked."
      return own(deed.seconds ?? {}, by.id) === undefined ? null : "They have already answered."
    }
    case "grant.given": {
      const { grant } = body
      if (grant.from !== by.id) return "A grant is given by its own person."
      const guest = own(state.guests, grant.to)
      if (guest) {
        if (guest.ended) return "Their visit has ended."
        if (grant.until > guest.until) return "A grant can't outlast the guest."
      } else if (own(state.passports, grant.to)?.person !== grant.from) return "That passport isn't theirs."
      if (own(state.grants, grant.id)) return "That grant is already given."
      if (grant.until > state.terms!.until) return "A grant can't outlast the job."
      if (grant.parent !== undefined && !narrower(grant, own(state.grants, grant.parent))) return "A passed-on grant can't be wider."
      if (grant.after !== undefined) {
        // the place of one that its person ended, for the same holder: nothing passed on, no part, and only once
        const before = own(state.grants, grant.after)
        if (!before || before.from !== grant.from || before.to !== grant.to) return "A grant takes the place only of one its person gave to the same holder."
        if (!before.ended) return "The grant before it has to be ended first."
        if (guest || grant.parent !== undefined || grant.part || before.part || before.parent !== undefined) return "Only a job's own grant can be given anew."
        if (Object.values(state.grants).some(g => g.after === grant.after)) return "That grant's place is already taken."
      }
      return null
    }
    case "grant.ended": {
      const grant = own(state.grants, body.grant)
      if (!grant) return "There is no such grant."
      if (grant.ended) return "That grant has ended."
      return grant.from === by.id ? null : "A grant is ended by its own person."
    }
    case "action.asked": {
      const { action } = body
      const grant = own(state.grants, action.grant)
      if (own(state.deeds, action.id)) return "That action was already asked."
      if (action.step !== undefined) {
        if (action.meaning === "look" || action.meaning === "harmless") return "What changes nothing waits for no one."
        // or one yes of the room could be spent twice
        if (Object.values(state.deeds).some(d => d.action.step === action.step)) return "That step belongs to another action."
      }
      if (action.touch === undefined) {
        if (by.as !== "pact") return "It is not signed by someone who may write it: the gate writes an action only for the touch of someone who was let in."
        if (grant?.to !== by.id) return "It doesn't hold that grant."
      } else {
        // the gate writes it, for the friend's own finger
        if (by.as !== "gate") return "Only the gate writes down a touch."
        const touch = own(state.touches, action.touch)
        if (!touch) return "There is no such touch."
        if (grant?.to !== touch.by) return "That grant isn't the one of who touched."
        if (touch.used) return "That touch was already used."
        const refusal = absent(state, touch.by, now)
        if (refusal) return refusal
        if (touch.old || state.control !== touch.by) return "Control has changed since that touch."
      }
      if (grant.ended) return "That grant has ended."
      if (now >= grant.until) return "That grant ran out."
      if (state.control !== controller(state, grant)) return "Someone else is in control."
      return paused(state, grant) ? "Its passport is paused." : null
    }
    case "action.answered": {
      const deed = own(state.deeds, body.action)
      if (deed?.answer !== undefined && !again(deed, body.yes, body.over)) return "It was already answered."
      if (deed?.outcome !== "ask") return "Pact isn't asking about that."
      if (deed.stopped) return stoppedBy[deed.stopped]
      if (body.spoken && (!body.yes || body.over)) return "Only a plain yes is written as spoken."
      return own(state.grants, deed.action.grant)?.from === by.id ? null : "Only the person who gave the grant can answer."
    }
    case "step.heard": {
      const deed = own(state.deeds, body.action)
      if (!deed) return "There is no such action."
      if (deed.action.step !== body.step) return "That isn't this action's step."
      return deed.heard === undefined ? null : "It was already heard."
    }
    case "action.decided": {
      const deed = own(state.deeds, body.action)
      if (!deed) return "There is no such action."
      if (deed.outcome === "allow" || deed.outcome === "refuse") return "It was already decided."
      if (body.outcome === "refuse") return null
      if (deed.answer === "no") return "They said no."
      if (deed.stopped) return stoppedBy[deed.stopped]
      if (body.outcome === "ask") return null
      const why = unjustified(state, deed, body.reason)
      if (why) return why
      const grant = own(state.grants, deed.action.grant)
      if (!standing(state, grant, now)) return "Its grant is gone."
      if (state.control !== controller(state, grant)) return "They are in control."
      return paused(state, grant) ? "Its passport is paused." : null
    }
    case "action.done": {
      const deed = own(state.deeds, body.action)
      if (deed?.outcome !== "allow") return "Only something allowed can be done."
      return deed.result === undefined ? null : "It was already written as done."
    }
    case "question.asked":
      return own(state.questions, body.question) ? "That question was already asked." : null
    case "question.answered": {
      const question = own(state.questions, body.question)
      if (!question) return "There is no such question."
      return question.answered ? "It was already answered." : null
    }
    case "control.taken": {
      if (by.as === "person") return state.control === "person" ? "They are already in control." : null
      const refusal = absent(state, by.id, now)
      if (refusal) return refusal
      if (body.why !== "chose") return "A guest can only choose to take control."
      if (state.control !== "pact") return "Someone else is in control."
      return own(state.guests, by.id)!.wait ? "Control has to be given back to them." : null
    }
    case "control.returned": {
      if (by.as === "guest") {
        if (body.to !== undefined) return "Only the owner gives control."
        return state.control === by.id && hereStill(state, by.id, now) ? null : "They are not in control."
      }
      if (body.to === undefined) return state.control === "person" ? null : "They are not in control."
      return absent(state, body.to, now) ?? (state.control === body.to ? "They already have control." : null)
    }
    case "private.done":
      return state.control === "person" ? null : "They are not in control."
    case "passport.paused":
    case "passport.resumed":
      return Object.values(state.passports).some(p => p.person === by.id) ? null : "There is no passport to pause."
    case "checkpoint.signed":
      return body.n === state.n && body.head === state.head ? null : "A checkpoint has to name the newest entry."
    case "device.added":
      if (state.devices.some(d => d.id === body.device.id)) return "That device is already here."
      return keyTaken(body.device.key) ? "Someone here already has that key." : null
    case "device.removed":
      if (!state.devices.some(d => d.id === body.device)) return "There is no such device."
      return state.devices.length > 1 ? null : "The last device can't be removed."
    case "promise.made":
      if (state.promise) return "This job is already a promise."
      return state.terms!.members.includes(by.id) ? null : "Only its own person gives a promise."
    case "promise.changed": {
      if (!state.promise) return "There is no promise here."
      if (state.promise.ended) return "The promise has ended."
      // how long it lasts is its person's to say, as its date is: a new end is one still to come, and never before the date
      if (body.until !== undefined) {
        if (by.as !== "person" || !state.terms!.members.includes(by.id)) return "Only its own person changes how long a promise lasts."
        if (body.until <= now) return "A promise's new end has to be still to come."
        if (body.by !== undefined && body.until < body.by) return "A promise's record can't end before its date."
      }
      if (body.grant === undefined) return body.budget === undefined ? null : "A new budget comes with the grant that carries it."
      // a budget is the person's alone to change, and the grant they gave for it has to say the same amount
      const grant = own(state.grants, body.grant)
      if (by.as !== "person" || !grant || grant.from !== by.id) return "Only its own person changes a promise's budget, with a grant they gave."
      if (!standing(state, grant, now)) return "That grant is gone."
      return canon(grant.most ?? null) === canon(body.budget ?? null) ? null : "The budget isn't what its grant says."
    }
    case "promise.looked":
      if (!state.promise) return "There is no promise here."
      if (state.promise.ended) return "The promise has ended."
      if (state.promise.paused) return "The promise is paused."
      return body.n === state.promise.looks + 1 ? null : "Its looks are written one after the other."
    case "promise.seen":
      // no look: it counts for none, and is taken while the promise is open, as a look is
      if (!state.promise) return "There is no promise here."
      if (state.promise.ended) return "The promise has ended."
      return state.promise.paused ? "The promise is paused." : null
    case "promise.ended":
      if (!state.promise) return "There is no promise here."
      if (state.promise.ended) return "The promise has already ended."
      // kept and broken are about what the Pact did, so the person can't say them, and the gate can't release
      return (body.outcome === "released") === (by.as === "person") ? null : "Only the person releases a promise, and only the gate says whether it was kept."
    case "list.made":
    case "part.taken":
    case "part.back":
    case "part.done":
    case "part.checked":
    case "part.used":
    case "list.ended":
      return acceptsList(state.lists, ownerOf(state, by), by.as as "person" | "pact", body, now)
    default:
      return null
  }
}

/** The person who signed, or whose Pact it was. In a list's rules both are the same one. */
const ownerOf = (state: State, by: Signer): Id => (by.as === "pact" ? state.passports[by.id]!.person : by.id)

/** An answer is given once, with these exceptions. Where the gate then asks what their yes didn't cover, that the
 *  month's total isn't known, they answer that. A yes given while the room was asked can also be taken back, and be
 *  made one to going over a limit that is now in the way. */
function again(deed: Deed, yes: boolean, over?: boolean): boolean {
  if (deed.answer === "no") return false
  if (deed.reason === "month_unknown" && !deed.knewUnknown) return !over
  if (deed.action.step === undefined) return false
  return !yes || (over === true && deed.answer === "yes" && (deed.reason === "over_limit" || deed.reason === "over_month"))
}

/** Why this guest can't do something now, if they can't. control: it takes more than watching. */
function absent(state: State, id: Id, now: number, control = true): string | null {
  const guest = own(state.guests, id)
  if (!guest) return "There is no such guest."
  if (guest.ended) return "Their visit has ended."
  if (now >= guest.until) return "Their time has run out."
  return control && guest.may !== "control" ? "They may only watch, so no control." : null
}

/** What the record itself shows about allowing something that matters. The limits are private, so it takes "allowed ahead" at its word
 *  wherever the gate could have said it. */
function unjustified(state: State, deed: Deed, reason: Reason): string | undefined {
  const { meaning, money } = deed.action
  const grant = own(state.grants, deed.action.grant)
  const seconds = Object.values(deed.seconds ?? {})
  if (seconds.includes(false)) return "It was allowed after a second no."
  const misfit = "It was allowed with a reason that doesn't fit."
  const line = grant?.part && partLine(grant.part, deed.action)
  if (line === "ok") return reason === "ok" ? undefined : misfit
  if (line) return "It was allowed outside what its part may do."
  if (deed.action.step !== undefined && deed.heard !== true) return "It was allowed without the group's yes."
  // the yes there is was to another question
  if (deed.reason === "month_unknown" && !deed.knewUnknown) return "It was allowed without a yes to not knowing the month's total."
  // a share is paying, whatever it looks like
  const owes = deed.action.owes !== undefined
  if ((meaning === "look" || meaning === "harmless") && !owes) return reason === "ok" ? undefined : misfit
  const over = overJob(state, deed)
  if (reason === "allowed_ahead") {
    if (grant && own(state.guests, grant.to)) return "An action of someone who was let in was allowed without a yes."
    // with a price it counts as paying, which can be free; without one, "unsure" is never allowed ahead
    if ((meaning === "unsure" && !money) || over || owes) return "It was allowed without a yes."
  } else if (reason === "ok") {
    if (deed.answer !== "yes" && deed.answer !== "over") return "It was allowed without a yes."
    // what the limits let a spoken yes cover is private. Where only a press can count, the record shows it by itself
    if (deed.spoken && !pressFree(deed, over)) return "It was allowed on a spoken yes where only a press counts."
    const overLimit = deed.reason === "over_limit" || deed.reason === "over_month" ||
      (over && grant?.most?.currency === money?.currency && deed.reason !== "amount_unclear")
    if (overLimit && deed.answer !== "over") return "It was allowed over a limit without a yes to that."
  } else return misfit
  if (deed.second && !seconds.includes(true)) return "It was allowed without the second yes."
  if (!state.sealed) return "It was allowed before the record up to there was signed."
  // once someone has answered, the gate goes by the answer and never calls it allowed ahead
  if (reason === "allowed_ahead" && deed.answer !== undefined) return "It was allowed with a reason that doesn't fit."
}

function narrower(child: Grant, parent: (Grant & { ended: boolean }) | undefined): boolean {
  if (!parent || parent.ended || child.from !== parent.from || child.until > parent.until) return false
  // a part's line is the narrowest there is, so it goes with whatever is passed on
  if (parent.part && (!child.part || canon(child.part) !== canon(parent.part))) return false
  if (!parent.most) return true
  return child.most !== undefined && child.most.currency === parent.most.currency && child.most.cents <= parent.most.cents
}

// ---------- What it amounts to ----------

/** Takes an entry that accepts() allowed, or that check() vouched for. */
export function add(state: State, entry: Entry): State {
  const next = structuredClone(state)
  apply(next, entry)
  return next
}

export function read(entries: Entry[]): State {
  const state = empty()
  for (const entry of structuredClone(entries)) apply(state, entry)
  return state
}

/** add() without the copy, for whoever owns the state, such as the checker going through a long record. */
export function apply(state: State, entry: Entry): void {
  const { by, body, log, nonce } = entry.event
  state.sealed = body.kind === "checkpoint.signed" && body.n === state.n && body.head === state.head
  state.n = entry.n
  state.head = entry.hash
  state.nonces[nonce] = true
  switch (body.kind) {
    case "pact.opened":
      Object.assign(state, { status: "open", log, terms: body.terms, gate: body.gate, devices: body.devices })
      break
    case "person.made":
      Object.assign(state, { status: "open", log, person: body.person, gate: body.gate, devices: [body.device] })
      break
    case "passport.added":
      state.passports[body.passport.pact] = { ...body.passport, paused: own(state.passports, body.passport.pact)?.paused === true }
      break
    case "grant.given":
      state.grants[body.grant.id] = { ...body.grant, ended: false }
      break
    case "grant.ended": {
      const grant = own(state.grants, body.grant)
      if (grant) grant.ended = true
      break
    }
    case "action.asked":
      state.deeds[body.action.id] = { action: body.action, n: entry.n, hash: entry.hash }
      if (body.action.touch !== undefined) {
        const touch = own(state.touches, body.action.touch)
        if (touch) touch.used = true
      }
      break
    case "action.answered": {
      const deed = own(state.deeds, body.action)
      if (deed) {
        deed.answer = !body.yes ? "no" : body.over ? "over" : "yes"
        if (body.spoken) deed.spoken = true
        else delete deed.spoken
        // a yes out loud is never one to not knowing the month's total
        if ((deed.reason === "month_unknown" || deed.also) && !body.spoken) deed.knewUnknown = true
      }
      break
    }
    case "action.decided": {
      const deed = own(state.deeds, body.action)
      // A spoken yes that isn't enough is as if it had not been said: the question stays as it was asked, for a press.
      if (deed && body.outcome === "ask" && body.reason === "needs_press") unsay(deed)
      else if (deed) Object.assign(deed, { outcome: body.outcome, reason: body.reason, also: body.also }, body.reason === "needs_second" && { second: true })
      break
    }
    case "step.heard": {
      const deed = own(state.deeds, body.action)
      if (deed) deed.heard = body.yes
      break
    }
    case "action.done": {
      const deed = own(state.deeds, body.action)
      if (deed) deed.result = body.result
      break
    }
    case "question.asked":
      state.questions[body.question] = { answered: false }
      break
    case "question.answered": {
      const question = own(state.questions, body.question)
      if (question) question.answered = true
      break
    }
    case "control.taken": {
      const holder = own(state.guests, state.control)
      if (by.as === "guest") hand(state, by.id)
      else {
        if (holder) holder.wait = true
        hand(state, "person")
      }
      break
    }
    case "control.returned": {
      const to = body.to === undefined ? undefined : own(state.guests, body.to)
      if (to) delete to.wait
      hand(state, body.to ?? "pact")
      break
    }
    case "guest.added":
      state.guests[body.guest.id] = { ...body.guest, ended: false }
      break
    case "guest.ended": {
      const guest = own(state.guests, body.guest)
      if (guest) guest.ended = true
      // the Pact doesn't start again by itself when a friend goes: it waits for its owner
      if (state.control === body.guest) hand(state, "person")
      break
    }
    case "touch.made":
      state.touches[body.touch] = { by: by.id, used: false }
      break
    case "action.seconded": {
      const deed = own(state.deeds, body.action)
      if (deed) deed.seconds = { ...deed.seconds, [by.id]: body.yes }
      break
    }
    case "passport.paused":
    case "passport.resumed": {
      const paused = body.kind === "passport.paused"
      for (const passport of Object.values(state.passports)) if (passport.person === by.id) passport.paused = paused
      if (paused) stop(state, "paused", deed => own(state.grants, deed.action.grant)?.from === by.id)
      break
    }
    case "device.added":
    case "device.removed": {
      const keys: Keys = { members: [], devices: state.devices, passports: {} }
      learn(keys, body)
      state.devices = keys.devices
      break
    }
    case "pact.closed":
      state.status = "closed"
      break
    case "promise.made":
      state.promise = { ...(body.by !== undefined && { by: body.by }), looks: 0, paused: false }
      break
    case "promise.changed": {
      const { by: _, ...rest } = state.promise!
      state.promise = { ...rest, ...(body.by !== undefined && { by: body.by }), ...(body.paused !== undefined && { paused: body.paused }) }
      // the record takes entries until the end its person named last. A grant still ends by its own
      if (body.until !== undefined) state.terms = { ...state.terms!, until: body.until }
      break
    }
    case "promise.looked":
      state.promise!.looks = body.n
      break
    case "promise.seen":
      break
    case "promise.ended":
      state.promise!.ended = body.outcome
      break
    case "list.made":
    case "part.taken":
    case "part.back":
    case "part.done":
    case "part.checked":
    case "part.used":
    case "list.ended":
      applyList(state.lists, ownerOf(state, by), entry)
      break
  }
}

function unsay(deed: Deed): void {
  if (!deed.spoken) return
  delete deed.answer
  delete deed.spoken
}

/** Control changes hands. What anyone else had asked, or touched, goes no further. */
function hand(state: State, to: State["control"]): void {
  state.control = to
  stop(state, "person_in_control", deed => {
    const grant = own(state.grants, deed.action.grant)
    return !grant || controller(state, grant) !== to
  })
  for (const touch of Object.values(state.touches)) if (touch.by !== to) touch.old = true
}

/** Everything asked and not yet over is stopped for good. */
function stop(state: State, why: NonNullable<Deed["stopped"]>, which: (deed: Deed) => boolean): void {
  for (const deed of Object.values(state.deeds)) {
    if (deed.outcome !== "refuse" && deed.result === undefined && which(deed)) deed.stopped ??= why
  }
}
