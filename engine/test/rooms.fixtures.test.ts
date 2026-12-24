// A room with made-up people, shared by the tests about rooms. It has no tests of its own.
import assert from "node:assert/strict"
import { append, write } from "../src/record.ts"
import { print } from "../src/crypto.ts"
import { acceptsRoom, applyRoom, readRoom, tally, without, type Cards, type RoomState } from "../src/room.ts"
import type { Entry, Event, RoomBody, RoomTerms, Rule, Seen, Signer, Step } from "../src/types.ts"
import { gate, keys } from "./fixtures.test.ts"

export const salt = "s"
export const fingerprint = print("x", salt)
export const HOUR = 3_600_000, START = 1_000_000, JOIN = START + 600_000, UNTIL = START + 9_000_000
export const NAMES = ["ana", "ben", "chi", "dee", "eli", "fay", "gus", "hal", "ivy", "jo", "kim", "lee"]

export function who(name: string) {
  const i = NAMES.indexOf(name)
  assert.ok(i >= 0, name)
  return { id: name, device: `${name}-mac`, pact: `${name}-pact`, d: keys(20 + i), p: keys(60 + i) }
}
export const deviceOf = (name: string) => ({ id: who(name).device, name: "Mac", key: who(name).d.key })
export const pactOf = (name: string) => ({ id: who(name).pact, key: who(name).p.key })
/** What is on the first card of each of these people, and what a Mac that has those cards answers. */
export const tableOf = (names: string[]) => Object.fromEntries(names.map(n => [n, { devices: [deviceOf(n)], pact: pactOf(n) }]))
export const cardsFrom = (table: ReturnType<typeof tableOf>): Cards => (member, card) => card === 1 && Object.hasOwn(table, member) ? table[member] : undefined
export const cardsOf = (names: string[]) => cardsFrom(tableOf(names))
/** For a Mac that knows everyone here, catching up long after. */
export const taking = { now: Number.MAX_SAFE_INTEGER, cards: cardsOf(NAMES) }
export const signerOf = (as: "person" | "pact", name: string): Signer =>
  as === "person" ? { as, id: name, device: who(name).device } : { as, id: who(name).pact }
export const terms = (names: string[], rule: Rule = { by: "all" }, more: Partial<RoomTerms> = {}): RoomTerms => ({
  goal: fingerprint, members: names.map(n => ({ id: n, card: 1, devices: [deviceOf(n)], pact: pactOf(n) })), rule, opened: START, join: JOIN, until: UNTIL, ...more,
})
export const step = (id: string, more: Partial<Step> = {}): Step => ({
  id, meaning: "pay", where: { app: "com.apple.Safari", site: "lamps.example" }, money: { cents: 3100, currency: "USD" }, what: fingerprint,
  own: "b".repeat(64), until: START + HOUR, ...more,
})

export type Try = { at?: number; secret?: string; seen?: Seen | null; by?: Signer; log?: string; nonce?: string }

export class Room {
  entries: Entry<RoomBody>[] = []
  state: RoomState = readRoom([])
  now = START
  nonces = 0
  steps = 0

  head(): Seen {
    return { n: this.state.n, head: this.state.heads[this.state.n]! }
  }
  event(as: "person" | "pact" | "gate", name: string, body: RoomBody, o: Try = {}): Event<RoomBody> {
    const by = o.by ?? (as === "gate" ? { as, id: "gate" } : signerOf(as, name))
    const secret = o.secret ?? (as === "gate" ? gate.secret : who(name)[as === "person" ? "d" : "p"].secret)
    const seen = o.seen === null ? undefined : o.seen ?? (as === "gate" || this.state.n === 0 ? undefined : this.head())
    return write(o.log ?? "room1", o.nonce ?? `n${++this.nonces}`, by, body, secret, seen)
  }
  /** Why it can't be written, or null. It writes nothing. */
  why(as: "person" | "pact" | "gate", name: string, body: RoomBody, o: Try = {}): string | null {
    return acceptsRoom(this.state, this.event(as, name, body, o), o.at ?? this.now)
  }
  put(as: "person" | "pact" | "gate", name: string, body: RoomBody, o: Try = {}): Entry<RoomBody> {
    const event = this.event(as, name, body, o)
    const at = o.at ?? this.now
    assert.equal(acceptsRoom(this.state, event, at), null, `${as} ${name} ${body.kind}`)
    const entry = append(this.entries.at(-1), event, at, gate.secret)
    this.entries.push(entry)
    applyRoom(this.state, entry)
    return entry
  }
  refused(as: "person" | "pact" | "gate", name: string, body: RoomBody, pattern: RegExp = /./, o: Try = {}) {
    assert.match(this.why(as, name, body, o) ?? "(accepted)", pattern, `${as} ${name} ${body.kind}`)
  }

  /** A question as a Pact would ask it here, naming who isn't asked. */
  asking(asked: Step): RoomBody {
    return { kind: "step.asked", step: asked, without: without(this.state) }
  }
  join(name: string) {
    return this.put("person", name, { kind: "member.joined", terms: this.state.heads[1]! })
  }
  leave(by: string, member = by) {
    return this.put("person", by, { kind: "member.left", member, why: by === member ? "left" : "removed" })
  }
  ask(name: string, more: Partial<Step> = {}): string {
    const id = `s${++this.steps}`
    this.put("pact", name, this.asking(step(id, { until: this.now + HOUR, ...more })))
    return id
  }
  answer(name: string, id: string, yes: boolean) {
    return this.put("person", name, { kind: "step.answered", step: id, asked: this.state.steps[id]!.hash, yes })
  }
  begin(name: string, id: string) {
    return this.put("pact", name, { kind: "step.begun", step: id })
  }
  done(name: string, id: string, result: "done" | "failed" | "unknown" = "done") {
    return this.put("pact", name, { kind: "step.done", step: id, result, evidence: fingerprint })
  }
  is(id: string, now = this.now) {
    return tally(this.state, id, now).is
  }
}

export const opening = (names: string[], rule?: Rule, more?: Partial<RoomTerms>): RoomBody =>
  ({ kind: "room.opened", terms: terms(names, rule, more), gate: gate.key })

/** A room that the first of them opened, and that all of them have joined unless told otherwise. */
export function room(names = ["ana", "ben", "chi"], rule?: Rule, o: { wait?: boolean; after?: RoomTerms["after"] } = {}): Room {
  const r = new Room()
  r.put("person", names[0]!, opening(names, rule, o.after && { after: o.after }))
  if (!o.wait) names.slice(1).forEach(n => r.join(n))
  return r
}

/** Each row of the table: a room in which one signer may write it, and that signer. */
export const rows: Record<RoomBody["kind"], () => { r: Room; as: "person" | "pact" | "gate"; name: string; body: RoomBody; at?: number }> = {
  "room.opened": () => ({ r: new Room(), as: "person", name: "ana", body: opening(["ana", "ben"]) }),
  "member.joined": () => {
    const r = room(["ana", "ben"], undefined, { wait: true })
    return { r, as: "person", name: "ben", body: { kind: "member.joined", terms: r.state.heads[1]! } }
  },
  "member.left": () => ({ r: room(), as: "person", name: "ben", body: { kind: "member.left", member: "ben", why: "left" } }),
  "device.added": () => ({ r: room(), as: "person", name: "ben", body: { kind: "device.added", device: { id: "ben-phone", name: "Phone", key: keys(100).key } } }),
  "device.removed": () => {
    const r = room()
    r.put("person", "ben", { kind: "device.added", device: { id: "ben-phone", name: "Phone", key: keys(100).key } })
    return { r, as: "person", name: "ben", body: { kind: "device.removed", device: "ben-phone" } }
  },
  "step.asked": () => {
    const r = room()
    return { r, as: "pact", name: "ana", body: r.asking(step("s9")) }
  },
  "step.answered": () => {
    const r = room()
    const id = r.ask("ana")
    return { r, as: "person", name: "ben", body: { kind: "step.answered", step: id, asked: r.state.steps[id]!.hash, yes: true } }
  },
  "step.ended": () => {
    const r = room()
    return { r, as: "pact", name: "ana", body: { kind: "step.ended", step: r.ask("ana"), why: "changed" } }
  },
  "step.begun": () => {
    const r = room()
    const id = r.ask("ana")
    for (const n of ["ana", "ben", "chi"]) r.answer(n, id, true)
    return { r, as: "pact", name: "ana", body: { kind: "step.begun", step: id } }
  },
  "step.done": () => {
    const r = room()
    const id = r.ask("ana")
    for (const n of ["ana", "ben", "chi"]) r.answer(n, id, true)
    r.begin("ana", id)
    return { r, as: "pact", name: "ana", body: { kind: "step.done", step: id, result: "done", evidence: fingerprint } }
  },
  "step.checked": () => {
    const r = room()
    const id = r.ask("ana")
    for (const n of ["ana", "ben", "chi"]) r.answer(n, id, true)
    r.begin("ana", id)
    const done = r.done("ana", id).hash
    return { r, as: "person", name: "ben", body: { kind: "step.checked", step: id, done, found: "right" } }
  },
  "checkpoint.signed": () => {
    const r = room()
    return { r, as: "person", name: "ben", body: { kind: "checkpoint.signed", ...r.head() } }
  },
  "room.closed": () => ({ r: room(), as: "person", name: "ana", body: { kind: "room.closed", outcome: "done" } }),
  "list.made": () => ({ r: room(), as: "person", name: "ana", body: { kind: "list.made", list: "l1", v: 1, parts: [onePart] } }),
  "help.offered": () => ({ r: listed(), as: "person", name: "ben", body: { kind: "help.offered", list: "l1" } }),
  "help.ended": () => ({ r: listed("ben"), as: "person", name: "ben", body: { kind: "help.ended", list: "l1" } }),
  "part.taken": () => ({ r: listed("ben"), as: "pact", name: "ben", body: { kind: "part.taken", list: "l1", part: "p1" } }),
  "part.back": () => {
    const { r, taken } = takenBy("ben")
    return { r, as: "pact", name: "ben", body: { kind: "part.back", list: "l1", part: "p1", taken, why: "back" } }
  },
  "part.done": () => {
    const { r, taken } = takenBy("ben")
    return { r, as: "pact", name: "ben", body: { kind: "part.done", list: "l1", part: "p1", taken, result: fingerprint, ai: "claude" } }
  },
  "part.checked": () => {
    const { r, done } = doneBy("ben")
    return { r, as: "person", name: "chi", body: { kind: "part.checked", list: "l1", part: "p1", done, how: "person", found: "right", why: fingerprint } }
  },
  "part.used": () => {
    const { r, done } = doneBy("ben")
    return { r, as: "person", name: "ana", body: { kind: "part.used", list: "l1", part: "p1", done } }
  },
  "list.ended": () => ({ r: listed(), as: "person", name: "ana", body: { kind: "list.ended", list: "l1", outcome: "stopped", from: [], result: fingerprint } }),
  "share.paid": () => {
    const r = room()
    const id = r.ask("ana")
    // step.asked takes no shares yet: they are put there by hand
    r.state.steps[id]!.step.shares = { pays: "ana", cents: { ana: 1550, ben: 1550 } }
    for (const n of ["ana", "ben", "chi"]) r.answer(n, id, true)
    r.begin("ana", id)
    r.done("ana", id)
    return { r, as: "person", name: "ana", body: { kind: "share.paid", step: id, member: "ben" } }
  },
}

const onePart = { id: "p1", title: fingerprint, ask: fingerprint, after: [], minutes: 30 }
/** A room with Ana's list of one part in it, and these helping. */
function listed(...helpers: string[]): Room {
  const r = room()
  r.put("person", "ana", { kind: "list.made", list: "l1", v: 1, parts: [onePart] })
  for (const n of helpers) r.put("person", n, { kind: "help.offered", list: "l1" })
  return r
}
function takenBy(name: string) {
  const r = listed(name)
  return { r, taken: r.put("pact", name, { kind: "part.taken", list: "l1", part: "p1" }).hash }
}
function doneBy(name: string) {
  const { r, taken } = takenBy(name)
  return { r, done: r.put("pact", name, { kind: "part.done", list: "l1", part: "p1", taken, result: fingerprint, ai: "claude" }).hash }
}
