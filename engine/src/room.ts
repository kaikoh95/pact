// What a room's record amounts to, what may be written into it, and the group's yes. Pure: the caller brings the time.
// One Mac puts the entries in order. It can't decide anything: nobody writes the group's answer, every Mac counts it.
import { hash, signed } from "./crypto.ts"
import { authentic, openingKeys, type Keys, type Problem } from "./record.ts"
import { bool, each, entryShape, fields, hex, id, maybe, one, signer, str, upTo, whole, type Check } from "./shapes.ts"
import { own } from "./state.ts"
import type { Device, Entry, Event, Hex, Id, Result, RoomBody, RoomTerms, Step } from "./types.ts"

type Member = {
  devices: Device[]
  pact: { id: Id; key: Hex }
  joined: boolean
  left: boolean
  added: number // devices added since it opened, gone ones too
  signed?: number // the number of their newest checkpoint
}
/** What this Mac's own cards say about people: a first entry may not name anything else of them. */
export type Cards = Record<Id, { devices: { id: Id; key: Hex }[]; pact: { id: Id; key: Hex } }>
type Asked = {
  step: Step
  by: Id
  hash: Hex // of the whole entry that asked, which an answer names
  voters: Id[] // who counts, fixed when it was asked
  answers: Record<Id, boolean>
  ended?: "changed" | "withdrawn" | "left"
  begun: boolean
  done?: { result: Result; hash: Hex }
  checks: Record<Id, "right" | "wrong">
}

export type RoomState = {
  status: "new" | "open" | "closed"
  terms?: RoomTerms
  gate?: Hex
  opener?: Id
  log?: Id
  n: number
  heads: Hex[] // the hash of each entry by its number. There is no entry 0, so 64 zeros
  at: number
  members: Record<Id, Member>
  steps: Record<Id, Asked>
  nonces: Record<Id, true>
  news: number // the number of the newest entry that isn't a checkpoint
}

const empty = (): RoomState => ({ status: "new", n: 0, news: 0, heads: ["0".repeat(64)], at: 0, members: {}, steps: {}, nonces: {} })

// ---------- Shapes ----------

// ids and nonces, in base64url as they are made, so that none of them can be a sentence
const short: Check = v => id(v) && /^[\w-]{1,64}$/.test(v)
const print = hex(64) // keys, fingerprints and the hashes of entries
const people = 12 // what a room was tried with, and so what is offered
const few = (max: number, item: Check): Check => v => each(item)(v) && v.length <= max

const device = fields({ id: short, name: one("Mac", "Phone"), key: print })
const pact = fields({ id: short, key: print })
const rule: Check = v =>
  // nothing but these, so that two leaders can't be written
  v?.by === "leader" ? fields({ by: str, leader: short })(v) : fields({ by: one("all", "most") })(v)
const terms = fields({
  goal: print, members: few(people, fields({ id: short, devices: each(device), pact })), rule, opened: whole, join: whole, until: whole,
  after: maybe(fields({ log: short, n: whole, head: print, still: few(people, short) })),
})
const step = fields({
  id: short, meaning: one("pay", "book", "send", "delete", "share", "unsure"), where: fields({ app: upTo(255), site: maybe(upTo(255)) }),
  money: maybe(fields({ cents: whole, currency: v => typeof v === "string" && /^[A-Z]{3}$/.test(v) })), what: print, own: print, until: whole,
})

const shapes: Record<RoomBody["kind"], Record<string, Check>> = {
  "room.opened": { terms, gate: print },
  "member.joined": { terms: print },
  "member.left": { member: short, why: one("left", "removed") },
  "device.added": { device },
  "device.removed": { device: short },
  "step.asked": { step },
  "step.answered": { step: short, asked: print, yes: bool },
  "step.ended": { step: short, why: one("changed", "withdrawn") },
  "step.begun": { step: short },
  "step.done": { step: short, result: one("done", "failed", "unknown"), evidence: print },
  "step.checked": { step: short, done: print, found: one("right", "wrong") },
  "checkpoint.signed": { n: whole, head: print },
  "room.closed": { outcome: one("done", "stopped", "failed", "expired") },
}

const envelope = fields({ log: short, nonce: short, by: signer(short), seen: maybe(fields({ n: whole, head: print })), body: () => true, sig: hex(128) })
const shaped = (event: Event<RoomBody>): boolean =>
  envelope(event) && str(event.body?.kind) && Object.hasOwn(shapes, event.body.kind) && fields({ kind: str, ...shapes[event.body.kind] })(event.body)

// ---------- What may be written ----------

/** What can still be written once a room is closed or past its time, so that what happened is all told. */
const afterwards = new Set<RoomBody["kind"]>(["step.done", "step.checked", "checkpoint.signed"])

const ahead = 120_000 // how far another Mac's clock may run before this one
const joining = 600_000 // how long the first step waits, at least, for those who haven't said

// no record grows without end, whatever one member's Mac sends
const atOnce = 10 // devices of one person
const inAll = 20 // devices one person adds
const full = 5000 // entries, after which only leaving, closing and how things ended

// take() tells these two apart from the other rules
const unseen = "What they had seen isn't in this record."
const earlier = "It is earlier than the entry before it."

const keysOf = (state: RoomState): Keys => {
  const members = Object.entries(state.members)
  return {
    members: members.map(([member]) => member),
    devices: [],
    of: Object.fromEntries(members.map(([member, m]) => [member, m.devices])),
    passports: Object.fromEntries(members.map(([, m]) => [m.pact.id, m.pact])),
    gate: state.gate,
  }
}

const inIt = (state: RoomState, member: Id): boolean => {
  const found = own(state.members, member)
  return found !== undefined && found.joined && !found.left
}

/** Why the terms can't open a room, or null. */
function unfit(body: Extract<RoomBody, { kind: "room.opened" }>, opener: Id, at: number): string | null {
  const { members, rule, opened, join, until, after } = body.terms
  const ids = members.map(m => m.id)
  if (members.length < 2) return "A room takes at least two people."
  if (new Set(ids).size !== ids.length) return "Someone is named twice."
  if (new Set(members.map(m => m.pact.id)).size !== members.length) return "Two have the same Pact."
  if (members.some(m => m.devices.length > atOnce)) return "A person has at most ten devices."
  if (members.some(m => new Set(m.devices.map(d => d.id)).size !== m.devices.length)) return "A device is named twice."
  const keys = [body.gate, ...members.flatMap(m => [m.pact.key, ...m.devices.map(d => d.key)])]
  if (new Set(keys).size !== keys.length) return "Two here have the same key."
  if (rule.by === "leader" && !ids.includes(rule.leader)) return "The leader isn't in it."
  if (after) {
    if (after.still.length < 2 || new Set(after.still).size !== after.still.length || after.still.some(m => !ids.includes(m))) {
      return "Who counts has to be at least two people in it, each once."
    }
    if (!after.still.includes(opener)) return "The opener has to be one who counts."
    if (rule.by === "leader" && !after.still.includes(rule.leader)) return "The leader has to be one who counts."
  }
  if (Math.abs(opened - at) > ahead) return "It wasn't opened when it says."
  // or the one who opens it is the whole group before anyone else could come
  if (join < opened + joining) return "It has to wait ten minutes for the others."
  return join < until ? null : "It has to end after that."
}

/** Why it can't be written, or null. vouched: the caller has just checked who signed it. */
export function acceptsRoom(state: RoomState, event: Event<RoomBody>, at: number, vouched = false): string | null {
  if (!shaped(event) || !whole(at)) return "This doesn't make sense."
  const { by, body, seen } = event
  if (state.status === "new") {
    if (body.kind !== "room.opened") return "A room has to be opened first."
    if (!vouched && !authentic(openingKeys(body)!, event)) return "It is not signed by someone who may write it."
    return seen === undefined ? unfit(body, by.id, at) : "The first entry has seen nothing before it."
  }
  if (event.log !== state.log) return "It belongs to another log."
  if (!vouched && !authentic(keysOf(state), event)) return "It is not signed by someone who may write it."
  if (Object.hasOwn(state.nonces, event.nonce)) return "This has been written before."
  if (by.as === "gate") {
    if (seen !== undefined) return "The gate names nothing it has seen."
  } else if (seen === undefined || seen.n < 1 || state.heads[seen.n] !== seen.head) return unseen
  if (at < state.at) return earlier
  const { until, join, rule, after } = state.terms!
  if (state.status === "closed" && !afterwards.has(body.kind)) return "The room is closed."
  if (at >= until && !afterwards.has(body.kind) && body.kind !== "room.closed") return "The room's time is over."
  if (state.n >= full && !afterwards.has(body.kind) && body.kind !== "room.closed" && body.kind !== "member.left") return "The record is full."

  /** The member who signed: themselves, or whose Pact it was. */
  const signer = by.as === "pact" ? Object.keys(state.members).find(m => state.members[m]!.pact.id === by.id)! : by.id

  const fromMac = () => by.as === "person" && state.members[signer]!.devices.some(d => d.id === by.device && d.name === "Mac")

  switch (body.kind) {
    case "room.opened":
      return "It is already opened."
    case "member.joined": {
      const member = state.members[signer]!
      if (member.left) return "They have left it."
      if (member.joined) return "They are already in."
      return body.terms === state.heads[1] ? null : "They agreed to other terms."
    }
    case "member.left": {
      const member = own(state.members, body.member)
      if (!member || member.left) return "That person isn't in it."
      if (body.why === "left") return body.member === signer ? null : "People only leave for themselves."
      const opener = signer === state.opener && !state.members[signer]!.left && body.member !== signer
      return opener ? null : "Only the opener takes someone out."
    }
    case "device.added": {
      const member = state.members[signer]!
      if (member.left) return "That person isn't in it."
      if (member.devices.length >= atOnce) return "A person has at most ten devices."
      if (member.added >= inAll) return "No more devices can be added here."
      // or a lost phone would call a key of its own a Mac, and take the real one out with it
      if (body.device.name === "Mac" && !fromMac()) return "Only a Mac adds a Mac."
      if (member.devices.some(d => d.id === body.device.id)) return "That device is already here."
      return member.devices.some(d => d.key === body.device.key) ? "That device is already here." : null
    }
    case "device.removed": {
      const member = state.members[signer]!
      if (member.left) return "That person isn't in it."
      if (!fromMac()) return "Only a Mac takes a device out."
      if (!member.devices.some(d => d.id === body.device)) return "There is no such device."
      return by.as === "person" && by.device !== body.device ? null : "A device doesn't take itself out."
    }
    case "step.asked": {
      if (!inIt(state, signer)) return "That person isn't in it."
      if (own(state.steps, body.step.id)) return "That step was asked before."
      if (at >= body.step.until) return "Its time has already run out."
      if (rule.by === "leader" && !inIt(state, rule.leader)) return "The leader isn't here."
      if (at < join && Object.values(state.members).some(m => !m.joined && !m.left)) return "Someone may still come."
      // nobody is the whole group
      const here = Object.keys(state.members).filter(m => inIt(state, m))
      return here.length > 1 && voters(state).length > 1 ? null : "It takes two."
    }
    case "step.answered": {
      const asked = own(state.steps, body.step)
      if (!asked) return "There is no such step."
      if (!inIt(state, signer)) return "That person isn't in it."
      if (body.asked !== asked.hash) return "That answer is not what was asked."
      if (asked.ended || asked.begun) return "That question is over."
      if (at >= asked.step.until) return "It has run out."
      if (!asked.voters.includes(signer)) return "That person wasn't asked."
      return own(asked.answers, signer) === undefined ? null : "They have already answered."
    }
    case "step.ended":
    case "step.begun":
    case "step.done": {
      const asked = own(state.steps, body.step)
      if (!asked) return "There is no such step."
      if (asked.by !== signer) return "That step isn't theirs."
      if (body.kind === "step.ended") {
        // so that a no, or running out, can't be turned into "changed"
        const { is } = tally(state, body.step, at)
        return is === "waiting" || is === "yes" ? null : "That question is over."
      }
      if (body.kind === "step.begun") return tally(state, body.step, at).is === "yes" ? null : "The group hasn't said yes."
      if (!asked.begun) return "It hasn't begun."
      return asked.done ? "It was already written as done." : null
    }
    case "step.checked": {
      const asked = own(state.steps, body.step)
      if (!asked) return "There is no such step."
      if (!asked.done || body.done !== asked.done.hash) return "There is nothing to check."
      if (asked.by === signer) return "Nobody checks their own."
      if (!state.members[signer]!.joined) return "They haven't joined."
      return own(asked.checks, signer) === undefined ? null : "They have already checked it."
    }
    case "checkpoint.signed": {
      if (!inIt(state, signer)) return "That person isn't in it."
      const { signed: last } = state.members[signer]!
      if (last !== undefined && last > state.news) return "There is nothing new to sign."
      return body.n >= 1 && state.heads[body.n] === body.head ? null : "A checkpoint has to name an entry that is there."
    }
    case "room.closed":
      if (by.as === "gate") return at >= until ? null : "It is too early to close it."
      return signer === state.opener && inIt(state, signer) ? null : "Only the opener closes it, while they are in it."
  }
}

// ---------- What it amounts to ----------

/** Who a step asked now would count: everyone here, or, after another room, everyone who was in that one. */
function voters(state: RoomState): Id[] {
  const still = state.terms!.after?.still
  return still ? still.filter(m => !state.members[m]!.left) : Object.keys(state.members).filter(m => inIt(state, m))
}

/** Whether these terms go on from this room as they say: from an entry that is there, counting whoever counted then,
 *  without the one whose Mac kept the order. With fewer than two there is no going on. old: a record that was checked. */
export function follows(old: Entry<RoomBody>[], terms: RoomTerms): boolean {
  const { after } = terms
  if (!after) return false
  const last = old[after.n - 1]
  if (!last || last.hash !== after.head || last.event.log !== after.log) return false
  const then = readRoom(old.slice(0, after.n))
  const counted = voters(then).filter(m => m !== then.opener)
  return counted.length > 1 && after.still.length === counted.length && counted.every(m => after.still.includes(m))
}

/** Takes an entry that acceptsRoom() allowed, or that check() vouched for. */
export function applyRoom(state: RoomState, entry: Entry<RoomBody>): void {
  const { by, body, nonce, log } = entry.event
  const signer = by.as === "pact" ? Object.keys(state.members).find(m => state.members[m]!.pact.id === by.id)! : by.id
  state.n = entry.n
  state.heads[entry.n] = entry.hash
  state.at = entry.at
  state.nonces[nonce] = true
  if (body.kind === "checkpoint.signed") state.members[signer]!.signed = entry.n
  else state.news = entry.n
  switch (body.kind) {
    case "room.opened":
      Object.assign(state, { status: "open", log, terms: body.terms, gate: body.gate, opener: by.id })
      for (const m of body.terms.members) state.members[m.id] = { devices: m.devices, pact: m.pact, joined: false, left: false, added: 0 }
      state.members[by.id]!.joined = true
      break
    case "member.joined":
      state.members[signer]!.joined = true
      break
    case "member.left":
      // only what is still being asked ends: a no stays a no, and what has begun goes on
      for (const [asked, one] of Object.entries(state.steps)) {
        const now = tally(state, asked, entry.at).is
        if ((now === "waiting" || now === "yes") && (one.by === body.member || one.voters.includes(body.member))) one.ended = "left"
      }
      state.members[body.member]!.left = true
      break
    case "device.added":
      state.members[signer]!.devices = [...state.members[signer]!.devices, body.device]
      state.members[signer]!.added++
      break
    case "device.removed":
      state.members[signer]!.devices = state.members[signer]!.devices.filter(d => d.id !== body.device)
      break
    case "step.asked":
      state.steps[body.step.id] = { step: body.step, by: signer, hash: entry.hash, voters: voters(state), answers: {}, begun: false, checks: {} }
      break
    case "step.answered":
      state.steps[body.step]!.answers[signer] = body.yes
      break
    case "step.ended":
      state.steps[body.step]!.ended = body.why
      break
    case "step.begun":
      state.steps[body.step]!.begun = true
      break
    case "step.done":
      state.steps[body.step]!.done = { result: body.result, hash: entry.hash }
      break
    case "step.checked":
      state.steps[body.step]!.checks[signer] = body.found
      break
    case "room.closed":
      state.status = "closed"
      break
  }
}

export function readRoom(entries: Entry<RoomBody>[]): RoomState {
  const state = empty()
  for (const entry of structuredClone(entries)) applyRoom(state, entry)
  return state
}

/** Where a step stands. Only "yes" lets it begin, and no answer is never one. of: how many count. */
export function tally(state: RoomState, step: Id, now: number): { is: "waiting" | "yes" | "no" | "late" | "ended" | "begun" | Result; yes: number; need: number; of: number } {
  // the newest entry has happened, so it is at least that late here too
  now = Math.max(now, state.at)
  const asked = own(state.steps, step)
  if (!asked) return { is: "ended", yes: 0, need: 0, of: 0 }
  const { rule, until } = state.terms!
  const counted = rule.by === "leader" ? [rule.leader] : asked.voters
  const of = counted.length
  const need = rule.by === "all" ? of : rule.by === "most" ? Math.floor(of / 2) + 1 : 1
  const yes = counted.filter(m => own(asked.answers, m) === true).length
  const no = counted.filter(m => own(asked.answers, m) === false).length
  const is =
    asked.done ? asked.done.result
    : asked.begun ? "begun"
    : asked.ended ? "ended"
    : of - no < need ? "no"
    : state.status === "closed" ? "ended"
    : now >= Math.min(asked.step.until, until) ? "late"
    : yes >= need ? "yes" : "waiting"
  return { is, yes, need, of }
}

// ---------- One entry at a time ----------


/** By how long an entry came after what it says, if that is more than clocks differ by, and else 0.
 *  It is taken all the same, since a Mac may have been away. Whoever keeps it says so. */
export function late(entry: Entry<RoomBody>, now: number): number {
  const after = now - entry.at
  return after > ahead ? after : 0
}

/** A first entry may name only people, devices and Pacts that are on this Mac's cards. A card may have more. */
const known = (terms: RoomTerms, cards: Cards): boolean =>
  terms.members.every(({ id: member, devices, pact }) => {
    const card = own(cards, member)
    return card !== undefined && card.pact.id === pact.id && card.pact.key === pact.key &&
      devices.every(d => card.devices.some(theirs => theirs.id === d.id && theirs.key === d.key))
  })

/** The next entry, checked whole by a Mac that has all before it, and taken if nothing is wrong. */
export function take(state: RoomState, entry: Entry<RoomBody>, { now, cards }: { now: number; cards: Cards }): Problem | "fork" | "time" | "stranger" | null {
  try {
    if (!entryShape(entry)) return "hash"
    const { n, prev, at, event } = entry
    if (n !== state.n + 1 || prev !== state.heads[state.n] || (state.log !== undefined && event.log !== state.log)) return "link"
    const chained = { n, prev, at, event }
    if (hash(chained) !== entry.hash) return "hash"
    const keys = state.status === "new" ? openingKeys(event.body) : keysOf(state)
    if (!keys?.gate || !signed(chained, entry.sig, keys.gate)) return "gate"
    if (!authentic(keys, event)) return "author"
    if (Object.hasOwn(state.nonces, event.nonce)) return "repeated"
    if (at > now + ahead) return "time"
    const broken = acceptsRoom(state, event, at, true)
    if (broken !== null) return broken === unseen ? "fork" : broken === earlier ? "time" : "rule"
    if (event.body.kind === "room.opened" && !known(event.body.terms, cards)) return "stranger"
    applyRoom(state, entry)
    return null
  } catch {
    return "hash"
  }
}

/** Two entries at one place, both signed by the Mac that keeps the order: it told two stories. Anyone can check this.
 *  Two openings of one room need no gate from outside: each is signed by the gate it names, and both by one key of
 *  one person's device. A later entry doesn't carry the gate's key, so it has to be given. */
export function forked(a: Entry<RoomBody>, b: Entry<RoomBody>, gate?: Hex): boolean {
  const real = ({ n, prev, at, event, hash: print, sig }: Entry<RoomBody>, key: Hex) => {
    const chained = { n, prev, at, event }
    return hash(chained) === print && signed(chained, sig, key)
  }
  try {
    if (a.n !== b.n || a.event.log !== b.event.log || a.hash === b.hash) return false
    if (a.n !== 1) return gate !== undefined && real(a, gate) && real(b, gate)
    const { by, body } = a.event
    if (by.as !== "person" || body.kind !== "room.opened") return false
    const key = body.terms.members.find(m => m.id === by.id)!.devices.find(d => d.id === by.device)!.key
    return [a, b].every(entry => {
      const { sig, ...unsigned } = entry.event
      const opened = entry.event.body
      return opened.kind === "room.opened" && signed(unsigned, sig, key) && real(entry, opened.gate)
    })
  } catch {
    return false
  }
}
