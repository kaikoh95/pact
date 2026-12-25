// What a room's record amounts to, what may be written into it, and the group's yes. Pure: the caller brings the time.
// One Mac puts the entries in order. It can't decide anything: nobody writes the group's answer, every Mac counts it.
import { canon } from "./canon.ts"
import { hash, signed } from "./crypto.ts"
import { acceptsList, applyList, leftList, listShapes, takenOut, type ListState } from "./list.ts"
import { authentic, chainOf, openingKeys, stepOf, type Keys, type Problem } from "./record.ts"
import { limits, minutes, shown } from "./limits.ts"
import { bool, each, entryShape, few, fields, hex, id, maybe, one, people, signer, str, upTo, whole, type Check } from "./shapes.ts"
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
/** What is on a card that this Mac has, or nothing if it doesn't have that one. Every card a person signed stays kept. */
export type Cards = (member: Id, card: number) => { devices: Device[]; pact: { id: Id; key: Hex } } | undefined
type Asked = {
  step: Step
  by: Id
  key: Hex // their Pact's, which signed it
  hash: Hex // of the whole entry that asked, which an answer names
  voters: Id[] // who counts, fixed when it was asked
  answers: Record<Id, boolean>
  from: Record<Id, Id> // the device that each answer came from
  ended?: "changed" | "withdrawn" | "left"
  begun: boolean
  done?: { result: Result; hash: Hex }
  checks: Record<Id, "right" | "wrong">
  paid?: Record<Id, true> // whose share has come back to who paid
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
  lists: Record<Id, ListState>
  nonces: Record<Id, true>
  news: number // the number of the newest entry that isn't a checkpoint
}

const empty = (): RoomState => ({ status: "new", n: 0, news: 0, heads: ["0".repeat(64)], at: 0, members: {}, steps: {}, lists: {}, nonces: {} })

// ---------- Shapes ----------

// ids and nonces, in base64url as they are made, so that none of them can be a sentence
const short: Check = v => id(v) && /^[\w-]{1,64}$/.test(v)
const print = hex(64) // keys, fingerprints and the hashes of entries

const device = fields({ id: short, name: one("Mac", "Phone"), key: print })
const pact = fields({ id: short, key: print })
const rule: Check = v =>
  // nothing but these, so that two leaders can't be written
  v?.by === "leader" ? fields({ by: str, leader: short })(v) : fields({ by: one("all", "most", "own") })(v)
const money = fields({ cents: whole, currency: v => typeof v === "string" && /^[A-Z]{3}$/.test(v) })
const terms = fields({
  goal: print, members: few(people, fields({ id: short, card: whole, devices: each(device), pact })), rule, opened: whole, join: whole, until: whole,
  after: maybe(fields({ log: short, n: whole, head: print, still: few(people, short) })),
  most: maybe(money),
})
// a place is a bundle id and a host, so that no address or sentence gets in
const app: Check = v => typeof v === "string" && /^[\w.-]{1,255}$/.test(v)
const site: Check = v => typeof v === "string" && v.length <= 255 && /^([\w.-]+|\[[0-9A-Fa-f:.]+\])(:\d{1,5})?$/.test(v)
/** Each one's part of a price: whole cents over 0. */
const cents: Check = v => typeof v === "object" && v !== null && !Array.isArray(v) && Object.entries(v).every(([who, part]) => short(who) && whole(part) && part !== 0)
const step = fields({
  id: short, meaning: one("pay", "book", "send", "delete", "share", "unsure"), where: fields({ app, site: maybe(site) }),
  money: maybe(money), what: print, own: print, until: whole, shares: maybe(fields({ pays: short, cents })),
})

const shapes: Record<RoomBody["kind"], Record<string, Check>> = {
  "room.opened": { terms, gate: print },
  "member.joined": { terms: print },
  "member.left": { member: short, why: one("left", "removed") },
  "device.added": { device },
  "device.removed": { device: short, pact: maybe(print) },
  "step.asked": { step, without: few(people, short) },
  "step.answered": { step: short, asked: print, yes: bool },
  "step.ended": { step: short, why: one("changed", "withdrawn") },
  "step.begun": { step: short },
  "step.done": { step: short, result: one("done", "failed", "unknown"), evidence: print },
  "step.checked": { step: short, done: print, found: one("right", "wrong") },
  "checkpoint.signed": { n: whole, head: print },
  "room.closed": { outcome: one("done", "stopped", "failed", "expired") },
  ...listShapes,
  "share.paid": { step: short, member: short },
}

const envelope = fields({ log: short, nonce: short, by: signer(short), seen: maybe(fields({ n: whole, head: print })), body: () => true, sig: hex(128) })
const shaped = (event: Event<RoomBody>): boolean =>
  envelope(event) && str(event.body?.kind) && Object.hasOwn(shapes, event.body.kind) && fields({ kind: str, ...shapes[event.body.kind] })(event.body)

// ---------- What may be written ----------

/** What can still be written once a room is closed or past its time, so that what happened is all told. */
const afterwards = new Set<RoomBody["kind"]>([
  "step.done", "step.checked", "checkpoint.signed", "share.paid",
  // a lost Mac has their Pact's key, which can still check parts and hand them in
  "device.removed",
  // whoever has a part finishes it, however late: nobody takes another
  "part.back", "part.done", "part.checked", "part.used", "list.ended",
])

const ahead = 120_000 // how far another Mac's clock may run before this one
const joining = minutes(limits.sharedJob.joinMinutes) // how long the first step waits, at least, for those who haven't said

// no record grows without end, whatever one member's Mac sends
const atOnce = limits.devices // devices of one person, from limits.json
const inAll = limits.sharedJob.devicesAdded // devices one person adds
const open = limits.sharedJob.questionsOpen // questions of one person at once
const asks = limits.sharedJob.questionsPerKey // questions of one person with one Pact key
const ever = limits.sharedJob.questionsEver // questions of one person in all, whatever keys they bring
export const full = limits.entries // entries, after which nothing new is asked or added, from limits.json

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
    pacts: Object.fromEntries(members.map(([member, m]) => [member, m.pact.id])),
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
  if (members.length < 2) return "A shared job takes at least two people."
  if (new Set(ids).size !== ids.length) return "Someone is named twice."
  if (new Set(members.map(m => m.pact.id)).size !== members.length) return "Two have the same Pact."
  if (members.some(m => m.devices.length > atOnce)) return `A person has at most ${atOnce} devices.`
  if (members.some(m => !m.devices.some(d => d.name === "Mac"))) return "Everyone needs a Mac."
  // each person names their own: somebody who took another's new name first could else keep that device out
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
  if (join < opened + joining) return `It has to wait ${shown(limits.sharedJob.joinMinutes)} minutes for the others.`
  return join < until ? null : "It has to end after that."
}

/** Who has a share of this step, and so says yes to it themselves, whatever the room's rule is. */
const sharers = (step: Step): Id[] => Object.keys(step.shares?.cents ?? {})

/** Why these shares can't be asked, or null. */
function unshared(state: RoomState, { money, shares }: Step, asker: Id): string | null {
  const parts = Object.values(shares!.cents)
  if (!money) return "Shares are shares of a price."
  if (parts.length < 2) return "It takes two to share."
  // the card that pays is the asker's, so nobody can be written down as owed for another's
  if (shares!.pays !== asker) return "Whoever pays is who asks."
  if (parts.reduce((sum, part) => sum + part, 0) !== money.cents) return "The shares don't add up to the price."
  return Object.keys(shares!.cents).every(member => inIt(state, member)) ? null : "Somebody with a share isn't in it."
}

/** Why the room's most is in the way of beginning this, or null. What is begun counts, unless it failed for certain. */
function overMost(state: RoomState, { meaning, money }: Step): string | null {
  const { most } = state.terms!
  if (!most) return null
  // or leaving the price out would pass the most
  if (!money) return meaning === "pay" ? "It names no price, so it can't be counted against the shared job's most." : null
  if (money.currency !== most.currency) return "It is in other money than the shared job's most."
  const spent = Object.values(state.steps).reduce((sum, one) => sum + (one.begun && one.done?.result !== "failed" ? one.step.money?.cents ?? 0 : 0), 0)
  return spent + money.cents <= most.cents ? null : "That is more than the shared job may spend together."
}

/** Why it can't be written, or null. vouched: the caller has just checked who signed it. */
export function acceptsRoom(state: RoomState, event: Event<RoomBody>, at: number, vouched = false): string | null {
  if (!shaped(event) || !whole(at)) return "This doesn't make sense."
  const { by, body, seen } = event
  /** Whether entry n has this hash. */
  const names = (n: number, head: Hex) => state.heads[n] === head
  if (state.status === "new") {
    if (body.kind !== "room.opened") return "A shared job has to be opened first."
    if (!vouched && !authentic(openingKeys(body)!, event)) return "It is not signed by someone who may write it."
    return seen === undefined ? unfit(body, by.id, at) : "The first entry has seen nothing before it."
  }
  if (event.log !== state.log) return "It belongs to another log."
  if (!vouched && !authentic(keysOf(state), event)) return "It is not signed by someone who may write it."
  if (Object.hasOwn(state.nonces, event.nonce)) return "This has been written before."
  if (by.as === "gate") {
    if (seen !== undefined) return "The gate names nothing it has seen."
  } else if (seen === undefined || seen.n < 1 || !names(seen.n, seen.head)) return unseen
  if (at < state.at) return earlier
  const { until, join, rule, after } = state.terms!
  if (state.status === "closed" && !afterwards.has(body.kind)) return "The shared job is closed."
  if (at >= until && !afterwards.has(body.kind) && body.kind !== "room.closed") return "The shared job's time is over."
  // whatever belongs to a question that was asked is still taken, and so is leaving
  const more = body.kind === "step.asked" || body.kind === "list.made" || body.kind === "help.offered" || body.kind === "part.taken" || body.kind === "device.added" || body.kind === "checkpoint.signed" || (body.kind === "member.joined" && at >= join)
  if (state.n >= full && more) return "The record is full."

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
      if (member.devices.length >= atOnce) return `A person has at most ${atOnce} devices.`
      if (member.added >= inAll) return "No more devices can be added here."
      // pairing happens at the Mac. A lost phone can then neither add keys of its own nor use up what may be added
      if (!fromMac()) return "Only a Mac adds a device."
      if (member.devices.some(d => d.id === body.device.id)) return "That device is already here."
      return member.devices.some(d => d.key === body.device.key) ? "That device is already here." : null
    }
    case "device.removed": {
      const member = state.members[signer]!
      if (member.left) return "That person isn't in it."
      if (!fromMac()) return "Only a Mac takes a device out."
      const out = member.devices.find(d => d.id === body.device)
      if (!out) return "There is no such device."
      if (by.as !== "person" || by.device === body.device) return "A device doesn't take itself out."
      if (out.name !== "Mac") return body.pact === undefined ? null : "Their Pact keeps its key."
      // a lost Mac had their Pact's key too
      if (body.pact === undefined) return "A Mac that is taken out needs a new key for their Pact."
      // only their own and the gate's: or anyone could take the key first, and the lost Mac would stay
      const theirs = [state.gate, member.pact.key, ...member.devices.map(d => d.key)]
      return theirs.includes(body.pact) ? "Two here have the same key." : null
    }
    case "step.asked": {
      if (!inIt(state, signer)) return "That person isn't in it."
      if (own(state.steps, body.step.id)) return "That step was asked before."
      // a part of the record shows one thing by its id, so a step and a list never share one
      if (own(state.lists, body.step.id)) return "That id is taken."
      if (at >= body.step.until) return "Its time has already run out."
      if (rule.by === "leader" && !inIt(state, rule.leader)) return "The leader isn't here."
      if (at < join && Object.values(state.members).some(m => !m.joined && !m.left)) return "Someone may still come."
      const mine = Object.entries(state.steps).filter(([, one]) => one.by === signer)
      // a lost Mac can't have used up what their new key may ask
      if (mine.length >= ever || mine.filter(([, one]) => one.key === state.members[signer]!.pact.key).length >= asks) return "They have asked as often as one person can here."
      if (mine.filter(([one]) => ["waiting", "yes"].includes(tally(state, one, at).is)).length >= open) return "They have as many questions open as one person can."
      if (canon(body.without) !== canon(without(state))) return "That doesn't say who isn't asked."
      if (rule.by === "own" && !body.step.shares) return "Here everyone buys for themselves, so only something shared can be asked."
      const wrong = body.step.shares && unshared(state, body.step, signer)
      if (wrong) return wrong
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
      if (!asked.voters.includes(signer) && !sharers(asked.step).includes(signer)) return "That person wasn't asked."
      // one answer each, but for a yes that is taken back before it begins: a no after a yes, never the other way
      const before = own(asked.answers, signer)
      return before === undefined || (before === true && body.yes === false) ? null : "They have already answered."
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
      if (body.kind === "step.begun") return tally(state, body.step, at).is === "yes" ? overMost(state, asked.step) : "The group hasn't said yes."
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
      return body.n >= 1 && names(body.n, body.head) ? null : "A checkpoint has to name an entry that is there."
    }
    case "share.paid": {
      const asked = own(state.steps, body.step)
      if (!asked) return "There is no such step."
      const { shares } = asked.step
      if (!shares) return "There are no shares."
      if (shares.pays !== signer) return "Only who paid says so."
      if (body.member === signer || own(shares.cents, body.member) === undefined) return "They owe nothing for it."
      if (!asked.done || asked.done.result === "failed") return "It hasn't been paid."
      return own(asked.paid ?? {}, body.member) ? "It is already written as paid back." : null
    }
    case "list.made":
    case "help.offered":
    case "help.ended":
    case "part.taken":
    case "part.back":
    case "part.done":
    case "part.checked":
    case "part.used":
    case "list.ended":
      if (!inIt(state, signer)) return "That person isn't in it."
      if (body.kind === "list.made" && own(state.steps, body.list)) return "That id is taken."
      // the receipt says on whose Mac it was done
      if (body.kind === "part.taken" && body.mac !== undefined && !state.members[signer]!.devices.some(d => d.id === body.mac && d.name === "Mac")) return "That isn't a Mac of theirs."
      return acceptsList(state.lists, signer, by.as as "person" | "pact", body, at)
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

/** Who is named in the room and wouldn't be asked now. A question names them. */
export function without(state: RoomState): Id[] {
  if (!state.terms) return []
  const counted = voters(state)
  return state.terms.members.map(m => m.id).filter(m => !counted.includes(m))
}

/** Whether these terms go on from this room as they say: from an entry that is there, after which nobody came or left,
 *  counting whoever counted then without the one whose Mac kept the order, and by the same rule and most. Where the leader isn't
 *  among them everyone's yes is needed, or two could each name a leader. old: a record that was checked. */
export function follows(old: Entry<RoomBody>[], terms: RoomTerms): boolean {
  const { after } = terms
  if (!after) return false
  const last = old[after.n - 1]
  if (!last || last.hash !== after.head || last.event.log !== after.log) return false
  if (old.slice(after.n).some(({ event }) => event.body.kind === "member.joined" || event.body.kind === "member.left")) return false
  const then = readRoom(old.slice(0, after.n))
  const counted = voters(then).filter(m => m !== then.opener)
  if (counted.length < 2 || after.still.length !== counted.length || !counted.every(m => after.still.includes(m))) return false
  const { rule: was, most } = then.terms!
  if (canon(terms.most ?? null) !== canon(most ?? null)) return false
  return canon(terms.rule) === canon(was.by === "leader" && !counted.includes(was.leader) ? { by: "all" } : was)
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
        if ((now === "waiting" || now === "yes") && (one.by === body.member || one.voters.includes(body.member) || sharers(one.step).includes(body.member))) one.ended = "left"
      }
      state.members[body.member]!.left = true
      leftList(state.lists, body.member)
      break
    case "device.added":
      state.members[signer]!.devices = [...state.members[signer]!.devices, body.device]
      state.members[signer]!.added++
      break
    case "device.removed": {
      const member = state.members[signer]!
      // its yes to what hasn't begun goes with it, and can be given again. A no stays
      for (const [asked, one] of Object.entries(state.steps)) {
        const now = tally(state, asked, entry.at).is
        if ((now === "waiting" || now === "yes") && own(one.from, signer) === body.device && one.answers[signer]) {
          delete one.answers[signer]
          delete one.from[signer]
        }
      }
      member.devices = member.devices.filter(d => d.id !== body.device)
      if (body.pact !== undefined) {
        member.pact = { ...member.pact, key: body.pact }
        takenOut(state.lists, signer)
      }
      break
    }
    case "step.asked":
      state.steps[body.step.id] = { step: body.step, by: signer, key: state.members[signer]!.pact.key, hash: entry.hash, voters: voters(state), answers: {}, from: {}, begun: false, checks: {} }
      break
    case "step.answered":
      state.steps[body.step]!.answers[signer] = body.yes
      if (by.as === "person") state.steps[body.step]!.from[signer] = by.device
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
    case "share.paid": {
      const asked = state.steps[body.step]!
      asked.paid = { ...asked.paid, [body.member]: true }
      break
    }
    case "list.made":
    case "help.offered":
    case "help.ended":
    case "part.taken":
    case "part.back":
    case "part.done":
    case "part.checked":
    case "part.used":
    case "list.ended":
      applyList(state.lists, signer, entry)
      break
  }
}

export function readRoom(entries: Entry<RoomBody>[]): RoomState {
  const state = empty()
  for (const entry of structuredClone(entries)) applyRoom(state, entry)
  return state
}

/** One person's device: each names their own, so two people's can have one name. */
export type Theirs = { member: Id; device: Id }

/** The devices in this room that an older card of their person had and the newest doesn't, such as a lost Mac in a room
 *  that was opened with an older card. One that no card had yet, such as a phone added a moment ago, isn't gone.
 *  cards: what is on each card of theirs that this Mac has, the oldest first. */
export function gone(state: RoomState, cards: (member: Id) => Device[][] | undefined): Theirs[] {
  return Object.entries(state.members).flatMap(([member, m]) => {
    const all = cards(member)
    if (!all?.length) return []
    const newest = all.at(-1)!
    const has = (devices: Device[], d: Device) => devices.some(one => one.id === d.id && one.key === d.key)
    return m.devices.filter(d => !has(newest, d) && all.some(older => has(older, d))).map(d => ({ member, device: d.id }))
  })
}

/** Where a step stands. Only "yes" lets it begin, and no answer is never one. of: how many count.
 *  need - yes: how many more yeses it takes at the least. Everyone with a share has to say yes, on top of the rule.
 *  without: devices whose yes isn't counted, from gone(). A no stays a no, as when a device is taken out. */
export function tally(state: RoomState, step: Id, now: number, without: Theirs[] = []): { is: "waiting" | "yes" | "no" | "late" | "ended" | "begun" | Result; yes: number; need: number; of: number } {
  // the newest entry has happened, so it is at least that late here too
  now = Math.max(now, state.at)
  const asked = own(state.steps, step)
  if (!asked) return { is: "ended", yes: 0, need: 0, of: 0 }
  const { rule, until } = state.terms!
  const counted = rule.by === "leader" ? [rule.leader] : rule.by === "own" ? [] : asked.voters
  const ruled = rule.by === "all" ? counted.length : rule.by === "most" ? Math.floor(counted.length / 2) + 1 : rule.by === "own" ? 0 : 1
  const owing = sharers(asked.step)
  const agreed = (m: Id) => own(asked.answers, m) === true && !without.some(one => one.member === m && one.device === own(asked.from, m))
  const refused = (m: Id) => own(asked.answers, m) === false
  const inFavour = counted.filter(agreed).length
  // a share's yes that is still to come counts for the rule as well, where the rule counts that person
  const toCome = owing.filter(m => !agreed(m))
  const missing = toCome.length + Math.max(0, ruled - inFavour - toCome.filter(m => counted.includes(m)).length)
  const need = owing.length ? owing.length + Math.max(0, ruled - owing.filter(m => counted.includes(m)).length) : ruled
  const yes = owing.length ? need - missing : inFavour
  const of = new Set([...counted, ...owing]).size
  const is =
    asked.done ? asked.done.result
    : asked.begun ? "begun"
    : asked.ended ? "ended"
    : counted.length - counted.filter(refused).length < ruled || owing.some(refused) ? "no"
    : state.status === "closed" ? "ended"
    : now >= Math.min(asked.step.until, until) ? "late"
    : missing === 0 ? "yes" : "waiting"
  return { is, yes, need, of }
}

// ---------- A part, for a proof ----------

/** Another step's entry in a part: what its place in the chain takes, and nothing of what it says. */
export type Hidden = { n: number; step: Id; rest: Hex }
const hiddenShape = fields({ n: whole, step: short, rest: print })

/** The part of a record that tells these steps or lists: every entry that belongs to one of them or to none, and of the others
 *  only their place. It ends with the last whole entry. */
export function partOf(entries: Entry<RoomBody>[], steps: Id[]): (Entry<RoomBody> | Hidden)[] {
  const part = entries.map(entry => {
    const step = stepOf(entry.event)
    return step === null || steps.includes(step) ? entry : { n: entry.n, step, rest: hash({ at: entry.at, event: entry.event }) }
  })
  return part.slice(0, part.findLastIndex(entry => "event" in entry) + 1)
}

/** A part of a record. The whole chain is rebuilt, so that nothing can be left out of the middle, and what is hidden
 *  belongs to other steps than these. Each whole entry is checked by its signatures and by the rules.
 *  missing: how many entries are hidden. What came after the last one isn't known.
 *  The end can be cut off, and the Mac that keeps the order made the chain. confirmed: who, other than that and whoever
 *  asked, signed a checkpoint that covers the beginning of all these steps. With nobody there, only that Mac and the
 *  asker say that the group agreed. */
export function checkStep(entries: (Entry<RoomBody> | Hidden)[], steps: Id[]): { state: RoomState; missing: number; confirmed: Id[] } | Problem {
  const found = walk(entries, steps)
  if (typeof found === "string") return found
  const { state, missing, begun, signedFor } = found
  if (!steps.every(step => own(state.steps, step))) return "missing"
  const from = Math.max(...steps.map(step => own(begun, step) ?? Infinity))
  // neither the one whose Mac keeps the order nor who asked has anything to add by signing
  const party = new Set([state.opener, ...steps.map(step => state.steps[step]!.by)])
  const confirmed = [...new Set(signedFor.filter(([who, n]) => n >= from && !party.has(who)).map(([who]) => who))]
  return { state, missing, confirmed }
}

/** The same for lists: all but what belongs to other people's steps and lists, and how many entries aren't shown. */
export function checkList(entries: (Entry<RoomBody> | Hidden)[], lists: Id[]): { state: RoomState; missing: number } | Problem {
  const found = walk(entries, lists)
  if (typeof found === "string") return found
  const { state, missing } = found
  return lists.every(list => own(state.lists, list)) ? { state, missing } : "missing"
}

/** Reads a part of a record that shows what belongs to these steps or lists. */
function walk(entries: (Entry<RoomBody> | Hidden)[], shown: Id[]) {
  try {
    const state = empty()
    let keys: Keys | undefined, missing = 0, whole = true
    const begun: Record<Id, number> = {}
    const signedFor: [Id, number][] = []
    for (const entry of structuredClone(entries)) {
      const head = state.heads[state.n]!
      if (!("event" in entry)) {
        if (!hiddenShape(entry)) return "hash"
        if (!keys || entry.n !== state.n + 1) return "link"
        if (shown.includes(entry.step)) return "rule"
        state.heads[entry.n] = hash({ n: entry.n, prev: head, step: entry.step, rest: entry.rest })
        state.n = state.news = entry.n
        missing++
        whole = false
        continue
      }
      if (!entryShape(entry)) return "hash"
      const { n, prev, at, event } = entry
      if (n !== state.n + 1 || prev !== head || (keys && event.log !== state.log)) return "link"
      const chained = chainOf(entry, true)
      if (hash(chained) !== entry.hash) return "hash"
      keys = keys ? keysOf(state) : openingKeys(event.body)
      if (!keys?.gate || !signed(chained, entry.sig, keys.gate)) return "gate"
      if (!authentic(keys, event)) return "author"
      // another step's or list's entry has to be hidden, or it could be half shown
      const of = stepOf(event)
      if (of !== null && !shown.includes(of)) return "rule"
      if (acceptsRoom(state, event, at, true) !== null) return "rule"
      applyRoom(state, entry)
      whole = true
      if (event.body.kind === "step.begun") begun[event.body.step] = n
      if (event.body.kind === "checkpoint.signed") signedFor.push([event.by.id, event.body.n])
    }
    // what comes after the last whole entry hangs on nothing
    if (!whole) return "link"
    if (!keys) return "missing"
    return { state, missing, begun, signedFor }
  } catch {
    return "hash"
  }
}

// ---------- One entry at a time ----------


/** By how long an entry came after what it says, if that is more than clocks differ by, and else 0.
 *  It is taken all the same, since a Mac may have been away. Whoever keeps it says so. */
export function late(entry: Entry<RoomBody>, now: number): number {
  const after = now - entry.at
  return after > ahead ? after : 0
}

/** A first entry has to give exactly what is on each person's card of that number. Or the card is asked for, if it
 *  isn't here: whatever differs from one that is says more, and says whose. */
function known(terms: RoomTerms, cards: Cards): { stranger: Id } | { card: Id } | null {
  let missing: Id | undefined
  for (const { id: member, card, devices, pact } of terms.members) {
    const theirs = cards(member, card)
    if (!theirs) { missing ??= member; continue }
    const same = theirs.pact.id === pact.id && theirs.pact.key === pact.key && theirs.devices.length === devices.length &&
      devices.every(d => theirs.devices.some(one => one.id === d.id && one.key === d.key && one.name === d.name))
    if (!same) return { stranger: member }
  }
  return missing === undefined ? null : { card: missing }
}

/** The next entry, checked whole by a Mac that has all before it, and taken if nothing is wrong. */
export function take(state: RoomState, entry: Entry<RoomBody>, { now, cards }: { now: number; cards: Cards }): Problem | "fork" | "time" | { stranger: Id } | { card: Id } | null {
  try {
    if (!entryShape(entry)) return "hash"
    const { n, prev, at, event } = entry
    if (n !== state.n + 1 || prev !== state.heads[state.n] || (state.log !== undefined && event.log !== state.log)) return "link"
    const chained = chainOf(entry, true)
    if (hash(chained) !== entry.hash) return "hash"
    const keys = state.status === "new" ? openingKeys(event.body) : keysOf(state)
    if (!keys?.gate || !signed(chained, entry.sig, keys.gate)) return "gate"
    if (!authentic(keys, event)) return "author"
    if (Object.hasOwn(state.nonces, event.nonce)) return "repeated"
    if (at > now + ahead) return "time"
    const broken = acceptsRoom(state, event, at, true)
    if (broken !== null) return broken === unseen ? "fork" : broken === earlier ? "time" : "rule"
    if (event.body.kind === "room.opened") {
      const unknown = known(event.body.terms, cards)
      if (unknown !== null) return unknown
    }
    applyRoom(state, entry)
    return null
  } catch {
    return "hash"
  }
}

/** Two entries at one place, both signed by the Mac that keeps the order: it told two stories. Anyone can check this.
 *  Two openings of one room need no gate from outside: each is signed by the gate it names, and both by devices of one
 *  person: keys on their newest card that is known, or, with no card to hand, each named in the other opening too.
 *  Else anyone could put somebody's key beside one of their own.
 *  A later entry doesn't carry the gate's key, so it has to be given. */
export function forked(a: Entry<RoomBody>, b: Entry<RoomBody>, gate?: Hex, cards?: Cards): boolean {
  const real = (entry: Entry<RoomBody>, key: Hex) => {
    const chained = chainOf(entry, true)
    return hash(chained) === entry.hash && signed(chained, entry.sig, key)
  }
  /** What the person who signed an opening is named with in it, and the key they signed with. */
  const opener = ({ event }: Entry<RoomBody>) => {
    const { by, body, sig, ...unsigned } = event
    if (by.as !== "person" || body.kind !== "room.opened") return
    const { devices, card } = body.terms.members.find(m => m.id === by.id)!
    const key = devices.find(d => d.id === by.device)!.key
    return signed({ by, body, ...unsigned }, sig, key) ? { id: by.id, key, card, keys: devices.map(d => d.key), gate: body.gate } : undefined
  }
  try {
    if (a.n !== b.n || a.event.log !== b.event.log || a.hash === b.hash) return false
    if (a.n !== 1) return gate !== undefined && real(a, gate) && real(b, gate)
    const one = opener(a), two = opener(b)
    if (!one || !two || one.id !== two.id) return false
    // Their newest card that is known has the last word: a lost Mac, which has an older one and names itself in it,
    // could else tell a second story for its owner. With no card to hand, each opening has to name both keys.
    let newest: ReturnType<Cards>
    for (let n = Math.min(one.card, two.card), next; (next = cards?.(one.id, n)); n++) newest = next
    const theirs = newest?.devices.map(d => d.key)
    const both = theirs ? theirs.includes(one.key) && theirs.includes(two.key) : one.keys.includes(two.key) && two.keys.includes(one.key)
    return both && real(a, one.gate) && real(b, two.gate)
  } catch {
    return false
  }
}
