// What a log amounts to, and what may be written into it next. Pure: the caller brings the time.
import { authentic, learn, openingKeys, signers, type Keys } from "./record.ts"
import type { Action, Body, Device, Entry, Event, Grant, Hex, Id, Outcome, Passport, Reason, Result, Terms } from "./types.ts"

export type Deed = {
  action: Action
  n: number
  answer?: "yes" | "over" | "no"
  outcome?: Outcome
  reason?: Reason
  result?: Result
  /** The person took over or paused after it was asked. It never goes ahead now, even once they hand back. */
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
  control: "pact" | "person"
  sealed: boolean // the newest entry is a checkpoint over all the others
  n: number
  head: Hex
  log?: Id
  person?: Id // only in a person's own log
  nonces: Record<Id, true>
}

const empty = (): State => ({
  status: "new", devices: [], passports: {}, grants: {}, deeds: {}, questions: {}, control: "pact", sealed: false, n: 0, head: "0".repeat(64), nonces: {},
})

/** A record's own entry, never something every object has, such as "constructor". */
export function own<T>(record: Record<Id, T>, id: Id): T | undefined {
  return Object.hasOwn(record, id) ? record[id] : undefined
}

// ---------- Shapes ----------

type Check = (value: any) => boolean
const str: Check = v => typeof v === "string"
const id: Check = v => typeof v === "string" && v !== "" && !(v in {})
const whole: Check = v => Number.isSafeInteger(v) && v >= 0
const bool: Check = v => typeof v === "boolean"
const one = (...values: string[]): Check => v => values.includes(v)
const maybe = (check: Check): Check => v => v === undefined || check(v)
const each = (check: Check): Check => v => Array.isArray(v) && v.every(check)
const fields = (shape: Record<string, Check>): Check => v =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.entries(shape).every(([key, check]) => check(v[key]))

const money = fields({ cents: whole, currency: str })
const device = fields({ id, name: str, key: str })
const passport = fields({ pact: id, person: id, key: str, avatar: str, ai: str })
const weighty = one("book", "send", "delete", "share", "sign_in")
const limits = fields({
  currency: str, freeCents: whole, oneCents: whole, monthCents: whole, messages: one("draft", "ask", "people", "never"),
  people: each(str), off: each(str), free: each(fields({ what: weighty, where: maybe(str), until: whole })),
})

const shapes: Record<Body["kind"], Record<string, Check>> = {
  "pact.opened": { terms: fields({ goal: str, members: each(id), opened: whole, until: whole }), devices: each(device), gate: str },
  "passport.added": { passport },
  "grant.given": { grant: fields({ id, from: id, to: id, parent: maybe(id), most: maybe(money), limits: str, until: whole }) },
  "grant.ended": { grant: id },
  "action.asked": { action: fields({ id, grant: id, act: str, meaning: str, where: fields({ app: str, site: maybe(str) }), money: maybe(money), to: maybe(str), what: str }) },
  "action.answered": { action: id, yes: bool, over: maybe(bool) },
  "action.decided": { action: id, outcome: one("allow", "ask", "refuse"), reason: str },
  "action.done": { action: id, result: one("done", "failed", "unknown"), evidence: str },
  "question.asked": { question: id, words: str },
  "question.answered": { question: id, words: str },
  "steer.given": { words: str },
  "control.taken": { why: one("chose", "touched", "private") },
  "control.returned": {},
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
}

const shaped = (event: Event): boolean =>
  str(event?.log) && str(event.nonce) && typeof event.by === "object" && event.by !== null &&
  str(event.body?.kind) && Object.hasOwn(signers, event.body.kind) && fields(shapes[event.body.kind])(event.body)

// ---------- What may be written ----------

const ownOnly = new Set<Body["kind"]>(["person.made", "device.added", "device.removed", "limits.set", "recipe.signed", "recipe.ended"])
const shared = new Set<Body["kind"]>(["passport.added", "passport.paused", "passport.resumed"])
/** What can still be written once a job is closed or past its time, so that what happened is all told. */
const afterwards = new Set<Body["kind"]>(["action.done", "recording.kept", "checkpoint.signed"])

const stoppedBy = { person_in_control: "They took over after this was asked.", paused: "Its passport was paused after this was asked." }

/** Why it can't be written, or null. vouched: the caller has just checked who signed it. */
export function accepts(state: State, event: Event, now: number, vouched = false): string | null {
  if (!shaped(event)) return "This doesn't make sense."
  const { by, body } = event
  if (state.status === "new") {
    const keys = openingKeys(body)
    if (!keys) return "A log has to be opened first."
    return vouched || authentic(keys, event) ? null : "It is not signed by someone who may write it."
  }
  if (event.log !== state.log) return "It belongs to another log."
  const keys: Keys = { members: state.terms?.members ?? [state.person!], devices: state.devices, passports: state.passports, gate: state.gate }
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

  switch (body.kind) {
    case "pact.opened":
    case "person.made":
      return "It is already opened."
    case "passport.added":
      return own(state.passports, body.passport.pact) ? "That passport is already here." : null
    case "grant.given": {
      const { grant } = body
      if (grant.from !== by.id) return "A grant is given by its own person."
      if (own(state.passports, grant.to)?.person !== grant.from) return "That passport isn't theirs."
      if (own(state.grants, grant.id)) return "That grant is already given."
      if (grant.until > state.terms!.until) return "A grant can't outlast the job."
      if (grant.parent !== undefined && !narrower(grant, own(state.grants, grant.parent))) return "A passed-on grant can't be wider."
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
      if (grant?.to !== by.id) return "It doesn't hold that grant."
      if (grant.ended) return "That grant has ended."
      if (now >= grant.until) return "That grant ran out."
      if (state.control === "person") return "They are in control."
      if (own(state.passports, by.id)?.paused) return "Its passport is paused."
      return own(state.deeds, action.id) ? "That action was already asked." : null
    }
    case "action.answered": {
      const deed = own(state.deeds, body.action)
      if (deed?.answer !== undefined) return "It was already answered."
      if (deed?.outcome !== "ask") return "Pact isn't asking about that."
      if (deed.stopped) return stoppedBy[deed.stopped]
      return own(state.grants, deed.action.grant)?.from === by.id ? null : "Only the person who gave the grant can answer."
    }
    case "action.decided": {
      const deed = own(state.deeds, body.action)
      if (!deed) return "There is no such action."
      if (deed.outcome === "allow" || deed.outcome === "refuse") return "It was already decided."
      if (body.outcome === "refuse") return null
      if (deed.answer === "no") return "They said no."
      if (deed.stopped) return stoppedBy[deed.stopped]
      if (body.outcome === "ask") return null
      const why = unjustified(deed, body.reason, state.sealed)
      if (why) return why
      const grant = own(state.grants, deed.action.grant)
      if (!grant || grant.ended || now >= grant.until) return "Its grant is gone."
      if (state.control === "person") return "They are in control."
      return own(state.passports, grant.to)?.paused ? "Its passport is paused." : null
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
    case "control.taken":
      return state.control === "pact" ? null : "They are already in control."
    case "control.returned":
    case "private.done":
      return state.control === "person" ? null : "They are not in control."
    case "passport.paused":
    case "passport.resumed":
      return Object.values(state.passports).some(p => p.person === by.id) ? null : "There is no passport to pause."
    case "checkpoint.signed":
      return body.n === state.n && body.head === state.head ? null : "A checkpoint has to name the newest entry."
    case "device.added":
      return state.devices.some(d => d.id === body.device.id) ? "That device is already here." : null
    case "device.removed":
      if (!state.devices.some(d => d.id === body.device)) return "There is no such device."
      return state.devices.length > 1 ? null : "The last device can't be removed."
    default:
      return null
  }
}

/** What the record itself shows about allowing something that matters. The limits are private, so it takes "allowed ahead" at its word. */
function unjustified(deed: Deed, reason: Reason, sealed: boolean): string | undefined {
  const { meaning } = deed.action
  if (meaning === "look" || meaning === "harmless") return
  if (reason !== "allowed_ahead") {
    if (deed.answer !== "yes" && deed.answer !== "over") return "It was allowed without a yes."
    if ((deed.reason === "over_limit" || deed.reason === "over_month") && deed.answer !== "over") return "It was allowed over a limit without a yes to that."
  }
  if (!sealed) return "It was allowed before the record up to there was signed."
}

function narrower(child: Grant, parent: (Grant & { ended: boolean }) | undefined): boolean {
  if (!parent || parent.ended || child.from !== parent.from || child.until > parent.until) return false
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
      state.passports[body.passport.pact] = { ...body.passport, paused: false }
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
      state.deeds[body.action.id] = { action: body.action, n: entry.n }
      break
    case "action.answered": {
      const deed = own(state.deeds, body.action)
      if (deed) deed.answer = !body.yes ? "no" : body.over ? "over" : "yes"
      break
    }
    case "action.decided": {
      const deed = own(state.deeds, body.action)
      if (deed) Object.assign(deed, { outcome: body.outcome, reason: body.reason })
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
    case "control.taken":
      state.control = "person"
      stop(state, "person_in_control", () => true)
      break
    case "control.returned":
      state.control = "pact"
      break
    case "passport.paused":
    case "passport.resumed": {
      const paused = body.kind === "passport.paused"
      for (const passport of Object.values(state.passports)) if (passport.person === by.id) passport.paused = paused
      if (paused) stop(state, "paused", deed => own(state.passports, own(state.grants, deed.action.grant)?.to ?? "")?.person === by.id)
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
  }
}

/** Everything asked and not yet over is stopped for good. */
function stop(state: State, why: NonNullable<Deed["stopped"]>, which: (deed: Deed) => boolean): void {
  for (const deed of Object.values(state.deeds)) {
    if (deed.outcome !== "refuse" && deed.result === undefined && which(deed)) deed.stopped ??= why
  }
}
