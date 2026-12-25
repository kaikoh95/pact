// The record: who signed each thing, and the gate's chain over all of it.
import { hash, sign, signed } from "./crypto.ts"
// state.ts and room.ts take who may sign from here, and the checker takes the rules from there. None uses another while loading.
import { acceptsRoom, applyRoom, readRoom } from "./room.ts"
import { entryShape } from "./shapes.ts"
import { accepts, apply, read } from "./state.ts"
import type { Body, Device, Entry, Event, Hex, Id, Kept, ListBody, RoomBody, Seen, Signer } from "./types.ts"

export function write<B extends Body | RoomBody>(log: Id, nonce: Id, by: Signer, body: B, secret: Hex, seen?: Seen): Event<B> {
  const unsigned = { log, nonce, by, ...(seen !== undefined && { seen }), body }
  return { ...unsigned, sig: sign(unsigned, secret) }
}

const start = "0".repeat(64)

/** The step or list of a room's record that an event belongs to, or null. */
export function stepOf(event: Event<Body | RoomBody>): Id | null {
  const body = event?.body as { kind?: unknown; step?: unknown } | undefined
  if (typeof body?.kind !== "string") return null
  const of = /^(list|help|part)\./.test(body.kind) ? (body as { list?: unknown }).list
    : body.kind === "step.asked" ? (body.step as { id?: unknown } | undefined)?.id
    : body.kind.startsWith("step.") || body.kind === "share.paid" ? body.step
    : null
  return typeof of === "string" ? of : null
}

type Place = { n: number; prev: Hex; at: number; event: Event<Body | RoomBody> }
/** What an entry's hash and the gate's signature are over. In a room's record the step it belongs to stands beside a
 *  hash of the rest, so that a part of the record can leave the rest out and still have every place in the chain.
 *  The step is always worked out from the event, never taken from whoever sends it. */
export const chainOf = ({ n, prev, at, event }: Place, room: boolean) =>
  room ? { n, prev, step: stepOf(event), rest: hash({ at, event }) } : { n, prev, at, event }

export function append<B extends Body | RoomBody = Body>(last: Entry<B> | undefined, event: Event<B>, at: number, gateSecret: Hex): Entry<B> {
  const next = { n: last ? last.n + 1 : 1, prev: last ? last.hash : start, at, event }
  // a room's chain is known by how its last entry was hashed
  const room = last ? last.hash === hash(chainOf(last, true)) : event.body?.kind === "room.opened"
  const chained = chainOf(next, room)
  return { ...next, hash: hash(chained), sig: sign(chained, gateSecret) }
}

// ---------- Who may write what, and with which key ----------

type As = Signer["as"]
const ofLists: Record<Exclude<ListBody["kind"], "help.offered" | "help.ended">, readonly As[]> = {
  "list.made": ["person"], "part.taken": ["pact"], "part.back": ["pact"], "part.done": ["pact"],
  "part.checked": ["person", "pact"], "part.used": ["person", "pact"], "list.ended": ["person", "pact"],
}
/** Each kind of thing, and who may sign it. A kind that isn't here can't be written. */
export const signers: Record<Body["kind"], readonly As[]> = {
  "pact.opened": ["person"], "passport.added": ["person"], "grant.given": ["person"], "grant.ended": ["person"],
  "action.asked": ["pact", "gate"], "action.answered": ["person"], "action.decided": ["gate"], "action.done": ["gate"],
  "question.asked": ["pact"], "question.answered": ["person"], "steer.given": ["person"],
  "control.taken": ["person", "guest"], "control.returned": ["person", "guest"], "private.done": ["person"],
  "passport.paused": ["person"], "passport.resumed": ["person"], "recording.kept": ["gate"],
  "checkpoint.signed": ["person", "gate"], "pact.closed": ["person", "gate"],
  "person.made": ["person"], "device.added": ["person"], "device.removed": ["person"],
  "limits.set": ["person"], "recipe.signed": ["person"], "recipe.ended": ["person"], "wider.asked": ["person"],
  "update.approved": ["person"], "update.ended": ["gate"],
  "guest.added": ["person"], "guest.ended": ["person", "gate", "guest"], "touch.made": ["guest"], "action.seconded": ["guest"],
  "step.heard": ["gate"],
  "promise.made": ["person"], "promise.changed": ["person"], "promise.looked": ["pact"], "promise.seen": ["pact"], "promise.ended": ["person", "gate"],
  ...ofLists,
}
/** The same for a room's record. */
export const roomSigners: Record<RoomBody["kind"], readonly As[]> = {
  "room.opened": ["person"], "member.joined": ["person"], "member.left": ["person"], "device.added": ["person"], "device.removed": ["person"],
  "step.asked": ["pact"], "step.answered": ["person"], "step.ended": ["pact"], "step.begun": ["pact"], "step.done": ["pact"],
  "step.checked": ["person"], "checkpoint.signed": ["person"], "room.closed": ["person", "gate"],
  ...ofLists, "help.offered": ["person"], "help.ended": ["person"], "share.paid": ["person"],
}

/** The keys a log has vouched for so far. of: in a room each member has devices of their own, and `devices` is empty. */
export type Keys = { members: Id[]; devices: Device[]; of?: Record<Id, Device[]>; pacts?: Record<Id, Id>; passports: Record<Id, { key: Hex }>; guests?: Record<Id, { key: Hex; pact?: Hex }>; gate?: Hex }

/** The keys the first thing in a log brings with it, or nothing if it can't start one. */
export function openingKeys(body: Body | RoomBody): Keys | undefined {
  if (body?.kind === "room.opened" && Array.isArray(body.terms?.members) && typeof body.gate === "string") {
    const of = Object.fromEntries(body.terms.members.map(m => [m.id, m.devices]))
    const passports = Object.fromEntries(body.terms.members.map(m => [m.pact.id, { key: m.pact.key }]))
    const pacts = Object.fromEntries(body.terms.members.map(m => [m.id, m.pact.id]))
    return { members: Object.keys(of), devices: [], of, pacts, passports, gate: body.gate }
  }
  if (body?.kind === "pact.opened" && Array.isArray(body.devices) && Array.isArray(body.terms?.members) && typeof body.gate === "string") {
    return { members: body.terms.members, devices: body.devices, passports: {}, gate: body.gate }
  }
  if (body?.kind === "person.made" && typeof body.device === "object" && body.device && typeof body.gate === "string") {
    return { members: [body.person], devices: [body.device], passports: {}, gate: body.gate }
  }
}

function keyOf(keys: Keys, by: Signer): Hex | undefined {
  if (by.as === "gate") return keys.gate
  if (by.as === "pact") return Object.hasOwn(keys.passports, by.id) ? keys.passports[by.id]?.key : undefined
  // ended or not: whether they may still do anything is the rules' question, not the signature's
  if (by.as === "guest") {
    const guest = keys.guests && Object.hasOwn(keys.guests, by.id) ? keys.guests[by.id] : undefined
    return by.pact ? guest?.pact : guest?.key
  }
  if (by.as !== "person" || !keys.members.includes(by.id)) return
  const theirs = keys.of === undefined ? keys.devices : Object.hasOwn(keys.of, by.id) ? keys.of[by.id] : undefined
  return theirs?.find(d => d?.id === by.device)?.key
}

/** Signed by the one it names, who is someone that may write this kind of thing. Never throws. */
export function authentic(keys: Keys, event: Event<Body | RoomBody>): boolean {
  try {
    const { sig, ...unsigned } = event
    const { by, body } = event
    const table: Record<string, readonly As[]> = keys.of === undefined ? signers : roomSigners
    const allowed = Object.hasOwn(table, body.kind) ? table[body.kind]! : []
    // a friend's Pact only has hands: it can't take control, leave, or say a yes
    if (by.as === "guest" && by.pact !== undefined && (by.pact !== true || body.kind !== "touch.made")) return false
    const key = allowed.includes(by.as) ? keyOf(keys, by) : undefined
    if (key === undefined || !signed(unsigned, sig, key)) return false
    // a passport brings a new key, so only its own person may bring it
    return body.kind !== "passport.added" || (body.passport.person === by.id && typeof body.passport.key === "string")
  } catch {
    return false
  }
}

/** Takes up whatever keys an authentic body adds or removes. */
export function learn(keys: Keys, body: Body | RoomBody, by?: Signer): void {
  if (body.kind === "passport.added") keys.passports = { ...keys.passports, [body.passport.pact]: body.passport }
  if (body.kind === "guest.added") keys.guests = { ...keys.guests, [body.guest.id]: body.guest }
  if (body.kind === "device.added") {
    if (keys.of === undefined) keys.devices = [...keys.devices, body.device]
    else if (by) keys.of = { ...keys.of, [by.id]: [...(keys.of[by.id] ?? []), body.device] }
  }
  if (body.kind === "device.removed") {
    if (keys.of === undefined) keys.devices = keys.devices.filter(d => d?.id !== body.device)
    else if (by) {
      keys.of = { ...keys.of, [by.id]: (keys.of[by.id] ?? []).filter(d => d?.id !== body.device) }
      // a lost Mac had their Pact's key too
      const pact = keys.pacts?.[by.id], key = "pact" in body ? body.pact : undefined
      if (pact !== undefined && key !== undefined) keys.passports = { ...keys.passports, [pact]: { key } }
    }
  }
}

// ---------- Checking ----------

export type Problem = "hash" | "link" | "gate" | "author" | "repeated" | "kept" | "missing" | "rule"
type Checked = { ok: true; upTo: number } | { ok: false; n: number; problem: Problem; why?: string } // why: which rule

/** Reads one entry after another by the rules of its kind of record, and says which rule it breaks. */
function follower<S, B extends Body | RoomBody>(state: S, may: (state: S, event: Event<B>, at: number, vouched: boolean) => string | null, take: (state: S, entry: Entry<B>) => void) {
  return (entry: Entry<Body | RoomBody>): string | null => {
    const broken = may(state, entry.event as Event<B>, entry.at, true)
    if (broken === null) take(state, entry as Entry<B>)
    return broken
  }
}

/** What an entry holds, all of it under its hash and signature but those two. Anything more was put there by someone. */
const parts = "at,event,hash,n,prev,sig"
const whole = (entry: Entry<Body | RoomBody>): boolean =>
  Object.keys(entry ?? {}).sort().join() === parts && entryShape(entry) && typeof entry.event.log === "string" && typeof entry.event.nonce === "string" && typeof entry.event.body?.kind === "string"

/** The gate's key is in the first entry, and its kind says which rules hold.
 *  A kept copy of one's own has the last word on the key, on devices and on checkpoints. */
export function check(entries: Entry<Body | RoomBody>[], kept?: Kept): Checked {
  if (!Array.isArray(entries)) return { ok: false, n: 1, problem: "hash" }
  const log = entries[0]?.event?.log
  const checkpoints = kept === undefined ? [] : list(kept?.checkpoints).filter(c => c?.log === log)
  const keptKeys = new Set(list(kept?.devices).map(d => `${d?.id} ${d?.key}`))
  const nonces = new Set<Id>()
  let keys: Keys | undefined
  let prev = start
  let upTo = 0
  const room = entries[0]?.event?.body?.kind === "room.opened"
  const rules = room ? follower(readRoom([]), acceptsRoom, applyRoom) : follower(read([]), accepts, apply)
  for (let i = 0; i < entries.length; i++) {
    const n = i + 1
    const entry = entries[i]!
    const bad = (problem: Problem): Checked => ({ ok: false, n, problem })
    try {
      if (!whole(entry)) return bad("hash")
      if (entry.n !== n || entry.prev !== prev || entry.event.log !== log) return bad("link")
      const chained = chainOf(entry, room)
      if (hash(chained) !== entry.hash) return bad("hash")
      const { by, body, nonce } = entry.event
      if (i === 0) {
        keys = openingKeys(body)
        // a room's gate is another Mac's, so a kept copy names it beside the room
        const gate = room ? list(kept?.rooms).find(r => r?.log === log)?.gate ?? kept?.gate : kept?.gate
        if (keys && kept !== undefined && keys.gate !== gate) return bad("gate")
      }
      if (!keys?.gate || !signed(chained, entry.sig, keys.gate)) return bad("gate")
      if (!authentic(keys, entry.event)) return bad("author")
      if (kept !== undefined && by.as === "person" && !keptKeys.has(`${by.device} ${keyOf(keys, by)}`)) return bad("author")
      if (nonces.has(nonce)) return bad("repeated")
      for (const checkpoint of checkpoints) {
        if (checkpoint.n !== n) continue
        if (checkpoint.head !== entry.hash) return bad("kept")
        upTo = Math.max(upTo, n)
      }
      const broken = rules(entry)
      if (broken !== null) return { ok: false, n, problem: "rule", why: broken }
      nonces.add(nonce)
      learn(keys, body, by)
      // a phone that a trusted device brought in is trusted as well, however old the kept copy is
      if (body.kind === "device.added") keptKeys.add(`${body.device.id} ${body.device.key}`)
      prev = entry.hash
    } catch {
      return bad("hash")
    }
  }
  if (checkpoints.some(c => c.n > entries.length)) return { ok: false, n: entries.length + 1, problem: "missing" }
  return { ok: true, upTo }
}

const list = <T>(value: T[] | undefined): T[] => (Array.isArray(value) ? value : [])
