import { test } from "node:test"
import assert from "node:assert/strict"
import { append, check, write } from "../src/record.ts"
import { print } from "../src/crypto.ts"
import { accepts, read } from "../src/state.ts"
import { acceptsRoom, applyRoom, forked, readRoom, take, tally, type RoomState } from "../src/room.ts"
import { verdict } from "../src/verify.ts"
import type { Entry, Event, RoomBody, RoomTerms, Rule, Seen, Signer, Step } from "../src/types.ts"
import { gate, job, keys, other, person } from "./fixtures.test.ts"

const salt = "s"
const fingerprint = print("x", salt)
const HOUR = 3_600_000, START = 1_000_000, JOIN = START + 600_000, UNTIL = START + 9_000_000
const NAMES = ["ana", "ben", "chi", "dee", "eli", "fay", "gus", "hal", "ivy", "jo", "kim", "lee"]

function who(name: string) {
  const i = NAMES.indexOf(name)
  assert.ok(i >= 0, name)
  return { id: name, device: `${name}-mac`, pact: `${name}-pact`, d: keys(20 + i), p: keys(60 + i) }
}
const deviceOf = (name: string) => ({ id: who(name).device, name: "Mac", key: who(name).d.key })
const pactOf = (name: string) => ({ id: who(name).pact, key: who(name).p.key })
const signerOf = (as: "person" | "pact", name: string): Signer =>
  as === "person" ? { as, id: name, device: who(name).device } : { as, id: who(name).pact }
const terms = (names: string[], rule: Rule = { by: "all" }, more: Partial<RoomTerms> = {}): RoomTerms => ({
  goal: fingerprint, members: names.map(n => ({ id: n, devices: [deviceOf(n)] })), rule, opened: START, join: JOIN, until: UNTIL, ...more,
})
const step = (id: string, more: Partial<Step> = {}): Step => ({
  id, meaning: "pay", where: { app: "com.apple.Safari", site: "lamps.example" }, money: { cents: 3100, currency: "USD" }, what: fingerprint,
  own: "b".repeat(64), until: START + HOUR, ...more,
})

type Try = { at?: number; secret?: string; seen?: Seen | null; by?: Signer; log?: string; nonce?: string }

class Room {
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

  join(name: string) {
    return this.put("person", name, { kind: "member.joined", terms: this.state.heads[1]!, pact: pactOf(name) })
  }
  leave(by: string, member = by) {
    return this.put("person", by, { kind: "member.left", member, why: by === member ? "left" : "removed" })
  }
  ask(name: string, more: Partial<Step> = {}): string {
    const id = `s${++this.steps}`
    this.put("pact", name, { kind: "step.asked", step: step(id, { until: this.now + HOUR, ...more }) })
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

const opening = (names: string[], rule?: Rule, more?: Partial<RoomTerms>): RoomBody =>
  ({ kind: "room.opened", terms: terms(names, rule, more), gate: gate.key, pact: pactOf(names[0]!) })

/** A room that the first of them opened, and that all of them have joined unless told otherwise. */
function room(names = ["ana", "ben", "chi"], rule?: Rule, o: { wait?: boolean; after?: RoomTerms["after"] } = {}): Room {
  const r = new Room()
  r.put("person", names[0]!, opening(names, rule, o.after && { after: o.after }))
  if (!o.wait) names.slice(1).forEach(n => r.join(n))
  return r
}

// ---------- Counting ----------

test("counting: 1 to 9 people, every mix of yes, no and silence", () => {
  let cases = 0
  for (const by of ["all", "most"] as const) for (let n = 1; n <= 9; n++) for (let yes = 0; yes <= n; yes++) for (let no = 0; yes + no <= n; no++) {
    const voters = Array.from({ length: n }, (_, i) => String(i))
    const answers = Object.fromEntries(voters.slice(0, yes + no).map((v, i) => [v, i < yes]))
    const state = { status: "open", terms: { rule: { by }, until: 9 }, steps: { a: { step: { until: 9 }, voters, answers, begun: false } } }
    const need = by === "all" ? n : Math.floor(n / 2) + 1
    assert.deepEqual(tally(state as unknown as RoomState, "a", 0), { is: yes >= need ? "yes" : n - no < need ? "no" : "waiting", yes, need, of: n }, `${by} ${n} ${yes} ${no}`)
    cases++
  }
  assert.equal(cases, 438)
})
test("counting: under most, 2 yes and 2 no of 4 is no", () => {
  const r = room(["ana", "ben", "chi", "dee"], { by: "most" })
  const id = r.ask("ana")
  r.answer("ana", id, true)
  r.answer("ben", id, true)
  r.answer("chi", id, false)
  assert.equal(r.is(id), "waiting")
  r.answer("dee", id, false)
  assert.deepEqual(tally(r.state, id, r.now), { is: "no", yes: 2, need: 3, of: 4 })
})
test("counting: under a leader only the leader's answer counts, and the others can still say", () => {
  const r = room(["ana", "ben", "chi"], { by: "leader", leader: "ben" })
  const id = r.ask("ana")
  r.answer("ana", id, true)
  r.answer("chi", id, false)
  assert.deepEqual(tally(r.state, id, r.now), { is: "waiting", yes: 0, need: 1, of: 1 })
  r.answer("ben", id, true)
  assert.equal(r.is(id), "yes")
})
test("counting: a question runs out, and no answer is never a yes", () => {
  const r = room()
  const id = r.ask("ana", { until: START + 100 })
  assert.equal(r.is(id, START + 99), "waiting")
  assert.equal(r.is(id, START + 100), "late")
  r.refused("person", "ben", { kind: "step.answered", step: id, asked: r.state.steps[id]!.hash, yes: true }, /run out/, { at: START + 100 })
})
test("counting: a yes does not last past the room", () => {
  const r = room()
  const id = r.ask("ana", { until: UNTIL + HOUR })
  for (const n of ["ana", "ben", "chi"]) r.answer(n, id, true)
  assert.equal(r.is(id, UNTIL - 1), "yes")
  assert.equal(r.is(id, UNTIL), "late")
  r.put("person", "ana", { kind: "room.closed", outcome: "done" })
  assert.equal(r.is(id), "ended")
})

// ---------- Who may write what ----------

/** Each row of the table: a room in which one signer may write it, and that signer. */
const rows: Record<RoomBody["kind"], () => { r: Room; as: "person" | "pact" | "gate"; name: string; body: RoomBody; at?: number }> = {
  "room.opened": () => ({ r: new Room(), as: "person", name: "ana", body: opening(["ana", "ben"]) }),
  "member.joined": () => {
    const r = room(["ana", "ben"], undefined, { wait: true })
    return { r, as: "person", name: "ben", body: { kind: "member.joined", terms: r.state.heads[1]!, pact: pactOf("ben") } }
  },
  "member.left": () => ({ r: room(), as: "person", name: "ben", body: { kind: "member.left", member: "ben", why: "left" } }),
  "device.added": () => ({ r: room(), as: "person", name: "ben", body: { kind: "device.added", device: { id: "ben-phone", name: "Phone", key: keys(100).key } } }),
  "step.asked": () => ({ r: room(), as: "pact", name: "ana", body: { kind: "step.asked", step: step("s9") } }),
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
}
const may: Record<RoomBody["kind"], string[]> = {
  "room.opened": ["person"], "member.joined": ["person"], "member.left": ["person"], "device.added": ["person"],
  "step.asked": ["pact"], "step.answered": ["person"], "step.ended": ["pact"], "step.begun": ["pact"], "step.done": ["pact"],
  "step.checked": ["person"], "checkpoint.signed": ["person"], "room.closed": ["person", "gate"],
}
for (const [kind, row] of Object.entries(rows) as [RoomBody["kind"], () => ReturnType<(typeof rows)["room.opened"]>][]) {
  test(`who may write ${kind}: the right one, and nobody else`, () => {
    const { r, as, name, body } = row()
    assert.equal(r.why(as, name, body), null)
    for (const wrong of ["person", "pact", "gate"] as const) {
      // with the key that signer really holds, so it is the kind of signer that is refused
      if (!may[kind].includes(wrong)) r.refused(wrong, name, body, /signed|opened/)
    }
    r.refused(as, name, body, /signed|opened/, { by: { as: "guest", id: name }, secret: who(name).d.secret })
    // with somebody else's key
    r.refused(as, name, body, /signed|opened/, { secret: other.secret })
    // and the right one gets it in
    r.put(as, name, body)
  })
}
test("who may write: a member can't sign for another one with their own device", () => {
  const r = room()
  r.refused("person", "ana", { kind: "member.left", member: "ana", why: "left" }, /signed/, { secret: who("ben").d.secret })
  r.refused("person", "ana", { kind: "member.left", member: "ana", why: "left" }, /signed/, { by: { as: "person", id: "ana", device: who("ben").device }, secret: who("ben").d.secret })
  r.refused("person", "eli", { kind: "member.left", member: "eli", why: "left" }, /signed/)
})
test("who may write: two leaders, or one who isn't in it, can't open a room", () => {
  const open = (rule: unknown) => new Room().why("person", "ana", opening(["ana", "ben"], rule as Rule))
  assert.equal(open({ by: "leader", leader: "ben" }), null)
  assert.equal(open({ by: "all" }), null)
  assert.match(open({ by: "leader", leader: "eli" }) ?? "", /leader/)
  for (const rule of [{ by: "leader", leader: ["ana", "ben"] }, { by: "leader", leader: "ana", second: "ben" }, { by: "leader" }, { by: "all", leader: "ana" }, { by: "some" }]) {
    assert.match(open(rule) ?? "(accepted)", /sense/, JSON.stringify(rule))
  }
})
test("who may write: a room has to start with room.opened, once, by a person in it", () => {
  const r = new Room()
  r.refused("person", "ana", { kind: "member.left", member: "ana", why: "left" }, /opened first/)
  r.refused("person", "ben", opening(["ana"]), /signed/)
  r.put("person", "ana", opening(["ana", "ben"]))
  r.refused("person", "ana", opening(["ana", "ben"]), /already opened/)
})
test("who may write: a room's terms name each person, device and key once, and leave time to open", () => {
  const bad = (body: RoomBody, pattern: RegExp, o: Try = {}) => new Room().refused("person", "ana", body, pattern, o)
  const base = terms(["ana", "ben"])
  const open = (more: Partial<RoomTerms>, pact = pactOf("ana"), key = gate.key): RoomBody => ({ kind: "room.opened", terms: { ...base, ...more }, gate: key, pact })
  bad(open({ members: [base.members[0]!, base.members[0]!] }), /twice/)
  bad(open({ members: [base.members[0]!, { id: "ben", devices: [{ ...deviceOf("ben"), key: who("ana").d.key }] }] }), /key/)
  bad(open({ members: [base.members[0]!, { id: "ben", devices: [deviceOf("ben"), deviceOf("ben")] }] }), /key|twice/)
  bad(open({}, { id: "ana-pact", key: who("ben").d.key }), /key/)
  bad(open({}, pactOf("ana"), who("ben").d.key), /key/)
  bad(open({ until: START }), /over/)
})
test("who may write: joining names these terms, happens once, also late, and never after leaving", () => {
  const r = room(["ana", "ben", "chi"], undefined, { wait: true })
  const joining = (name: string, more: Partial<Extract<RoomBody, { kind: "member.joined" }>> = {}): RoomBody =>
    ({ kind: "member.joined", terms: r.state.heads[1]!, pact: pactOf(name), ...more })
  r.refused("person", "ben", joining("ben", { terms: "0".repeat(64) }), /other terms/)
  r.refused("person", "ben", joining("ben", { pact: { id: "ana-pact", key: who("ben").p.key } }), /already here/)
  r.refused("person", "ben", joining("ben", { pact: { id: "ben-pact", key: who("ana").p.key } }), /key/)
  r.refused("person", "ben", joining("ben", { pact: { id: "ben-pact", key: who("ben").d.key } }), /key/)
  r.refused("person", "ben", joining("ben", { pact: { id: "ben-pact", key: gate.key } }), /key/)
  r.put("person", "ben", joining("ben"), { at: JOIN + HOUR })
  r.refused("person", "ben", joining("ben"), /already in/, { at: JOIN + HOUR })
  r.put("person", "chi", { kind: "member.left", member: "chi", why: "left" }, { at: JOIN + HOUR })
  r.refused("person", "chi", joining("chi"), /left/, { at: JOIN + HOUR })
})
test("who may write: leaving is one's own, removing is the opener's, each once", () => {
  const r = room(["ana", "ben", "chi", "dee"])
  const left = (member: string, why: "left" | "removed"): RoomBody => ({ kind: "member.left", member, why })
  r.refused("person", "ben", left("chi", "removed"), /opener/)
  r.refused("person", "ben", left("chi", "left"), /themselves/)
  r.refused("person", "ana", left("chi", "left"), /themselves/)
  r.refused("person", "ana", left("ana", "removed"), /opener/)
  r.refused("person", "ben", left("ben", "removed"), /opener/)
  r.refused("person", "ana", left("eli", "removed"), /isn't in it/)
  r.leave("ana", "chi")
  r.refused("person", "ana", left("chi", "removed"), /isn't in it/)
  r.refused("person", "chi", left("chi", "left"), /isn't in it/)
  r.leave("ana")
  r.refused("person", "ana", left("ben", "removed"), /opener/)
})
test("who may write: a device is the signer's own, with a key nobody has", () => {
  const r = room()
  const added = (key: string, id = "ben-phone"): RoomBody => ({ kind: "device.added", device: { id, name: "Phone", key } })
  for (const key of [who("ana").d.key, who("ben").d.key, who("ana").p.key, gate.key]) r.refused("person", "ben", added(key), /key/)
  r.refused("person", "ben", added(keys(100).key, "ben-mac"), /already here/)
  r.put("person", "ben", added(keys(100).key))
  assert.deepEqual(r.state.members.ben!.devices.map(d => d.id), ["ben-mac", "ben-phone"])
  assert.equal(r.state.members.ana!.devices.length, 1)
  r.put("person", "ben", { kind: "member.left", member: "ben", why: "left" }, { by: { as: "person", id: "ben", device: "ben-phone" }, secret: keys(100).secret })
  r.refused("person", "ben", added(keys(101).key, "ben-watch"), /isn't in it/)
})
test("who may write: a step is asked by a joined member, once, with time left", () => {
  const r = room(["ana", "ben", "chi"], undefined, { wait: true })
  r.join("ben")
  const asked = (id: string, until = START + HOUR): RoomBody => ({ kind: "step.asked", step: step(id, { until }) })
  r.refused("pact", "chi", asked("s1"), /signed/)
  r.put("person", "chi", { kind: "member.left", member: "chi", why: "left" })
  r.refused("pact", "ana", asked("s1", START), /run out/)
  r.put("pact", "ana", asked("s1"))
  r.refused("pact", "ben", asked("s1"), /asked before/)
  r.leave("ben")
  r.refused("pact", "ben", asked("s2"), /isn't in it/)
})
test("who may write: an answer is from someone who counts, for that step, before it is over", () => {
  const r = room(["ana", "ben", "chi"], undefined, { wait: true })
  r.join("ben")
  r.now = JOIN
  const id = r.ask("ana", { until: JOIN + 3 * HOUR })
  const answered = (step: string, asked = r.state.steps[step]?.hash ?? "0"): RoomBody => ({ kind: "step.answered", step, asked, yes: true })
  r.refused("person", "ben", answered("nothing", "0".repeat(64)), /no such step/)
  r.refused("person", "chi", answered(id), /isn't in it/)
  r.join("chi")
  r.refused("person", "chi", answered(id), /wasn't asked/)
  r.put("pact", "ana", { kind: "step.ended", step: id, why: "withdrawn" })
  r.refused("person", "ben", answered(id), /over/)
})
test("who may write: once it began, nobody answers any more", () => {
  const r = room(["ana", "ben", "chi"], { by: "most" })
  const id = r.ask("ana")
  r.answer("ana", id, true)
  r.answer("ben", id, true)
  r.begin("ana", id)
  r.refused("person", "chi", { kind: "step.answered", step: id, asked: r.state.steps[id]!.hash, yes: false }, /over/)
})
test("who may write: only the asker's Pact ends, begins and finishes its step", () => {
  const r = room()
  const id = r.ask("ana")
  for (const body of [{ kind: "step.ended", step: id, why: "changed" }, { kind: "step.begun", step: id }, { kind: "step.done", step: id, result: "done", evidence: fingerprint }] as RoomBody[]) {
    r.refused("pact", "ben", body, /theirs/)
  }
  r.refused("pact", "ana", { kind: "step.begun", step: id }, /group/)
  r.refused("pact", "ana", { kind: "step.done", step: id, result: "done", evidence: fingerprint }, /begun/)
  for (const n of ["ana", "ben", "chi"]) r.answer(n, id, true)
  r.begin("ana", id)
  r.refused("pact", "ana", { kind: "step.ended", step: id, why: "changed" }, /over/)
  r.refused("pact", "ana", { kind: "step.begun", step: id }, /group/)
  r.done("ana", id, "unknown")
  r.refused("pact", "ana", { kind: "step.done", step: id, result: "done", evidence: fingerprint }, /already/)
  r.refused("pact", "ana", { kind: "step.ended", step: "nothing", why: "changed" }, /no such step/)
  r.refused("pact", "ana", { kind: "step.begun", step: "nothing" }, /no such step/)
  r.refused("pact", "ana", { kind: "step.done", step: "nothing", result: "done", evidence: fingerprint }, /no such step/)
})
test("who may write: an ended step stays ended", () => {
  const r = room()
  const id = r.ask("ana")
  r.put("pact", "ana", { kind: "step.ended", step: id, why: "changed" })
  r.refused("pact", "ana", { kind: "step.ended", step: id, why: "withdrawn" }, /over/)
  r.refused("pact", "ana", { kind: "step.begun", step: id }, /group/)
})
test("who may write: a check is from someone else who joined, about what was done, once", () => {
  const r = room(["ana", "ben", "chi", "dee"], { by: "most" }, { wait: true })
  r.join("ben")
  r.join("chi")
  r.now = JOIN
  const id = r.ask("ana", { until: JOIN + HOUR })
  const checked = (done: string, step = id): RoomBody => ({ kind: "step.checked", step, done, found: "wrong" })
  r.refused("person", "ben", checked("0".repeat(64)), /nothing to check/i)
  r.refused("person", "ben", checked("0".repeat(64), "nothing"), /no such step/)
  for (const n of ["ana", "ben", "chi"]) r.answer(n, id, true)
  r.begin("ana", id)
  const done = r.done("ana", id).hash
  r.refused("person", "ben", checked("0".repeat(64)), /nothing to check/i)
  r.refused("person", "ana", checked(done), /their own/i)
  r.refused("person", "dee", checked(done), /join/)
  r.put("person", "ben", checked(done))
  r.refused("person", "ben", checked(done), /already/)
  assert.deepEqual(r.state.steps[id]!.checks, { ben: "wrong" })
})
test("who may write: a checkpoint names any entry up to the newest", () => {
  const r = room()
  const signed = (n: number, head: string): RoomBody => ({ kind: "checkpoint.signed", n, head })
  r.put("person", "ben", signed(1, r.state.heads[1]!))
  r.put("person", "ben", signed(r.state.n, r.state.heads[r.state.n]!))
  r.refused("person", "ben", signed(r.state.n + 1, r.state.heads[r.state.n]!), /entry that is there/)
  r.refused("person", "ben", signed(2, r.state.heads[1]!), /entry that is there/)
  r.refused("person", "ben", signed(0, "0".repeat(64)), /entry that is there/)
})
test("who may write: the opener closes it, or the gate once its time is over", () => {
  const closed: RoomBody = { kind: "room.closed", outcome: "expired" }
  const r = room()
  r.refused("person", "ben", closed, /opener/)
  r.refused("gate", "ana", closed, /too early/i, { at: UNTIL - 1 })
  r.put("gate", "ana", closed, { at: UNTIL })
  assert.equal(r.state.status, "closed")
})
test("who may write: after the close, only what tells how it ended", () => {
  for (const [how, at] of [["closed", JOIN], ["over", UNTIL]] as const) {
    const r = room(["ana", "ben", "chi", "dee"], { by: "most" }, { wait: true })
    r.join("ben")
    r.join("chi")
    r.now = JOIN
    const id = r.ask("ana", { until: UNTIL + HOUR })
    for (const n of ["ana", "ben", "chi"]) r.answer(n, id, true)
    r.begin("ana", id)
    const waiting = r.ask("ana", { until: UNTIL + HOUR })
    if (how === "closed") r.put("person", "ana", { kind: "room.closed", outcome: "done" })
    const o = { at }
    const pattern = how === "closed" ? /closed/ : /over/
    r.refused("person", "dee", { kind: "member.joined", terms: r.state.heads[1]!, pact: pactOf("dee") }, pattern, o)
    r.refused("person", "ben", { kind: "member.left", member: "ben", why: "left" }, pattern, o)
    r.refused("person", "ben", { kind: "device.added", device: { id: "p", name: "Phone", key: keys(100).key } }, pattern, o)
    r.refused("pact", "ana", { kind: "step.asked", step: step("late", { until: UNTIL + HOUR }) }, pattern, o)
    r.refused("person", "ben", { kind: "step.answered", step: waiting, asked: r.state.steps[waiting]!.hash, yes: true }, pattern, o)
    r.refused("pact", "ana", { kind: "step.ended", step: waiting, why: "changed" }, pattern, o)
    r.refused("pact", "ana", { kind: "step.begun", step: waiting }, pattern, o)
    const done = r.put("pact", "ana", { kind: "step.done", step: id, result: "done", evidence: fingerprint }, o).hash
    r.put("person", "ben", { kind: "step.checked", step: id, done, found: "right" }, o)
    r.put("person", "ben", { kind: "checkpoint.signed", ...r.head() }, o)
    if (how === "closed") r.refused("person", "ana", { kind: "room.closed", outcome: "done" }, /closed/, o)
    else r.put("gate", "ana", { kind: "room.closed", outcome: "expired" }, o)
  }
})
test("who may write: nothing from a job, and nothing that makes no sense", () => {
  const r = room()
  r.refused("person", "ana", { kind: "control.returned" } as never, /sense/)
  r.refused("person", "ana", { kind: "constructor" } as never, /sense/)
  r.refused("person", "ana", { kind: "step.checked", step: "x", done: "y", found: "maybe" } as never, /sense/)
  r.refused("person", "ana", { kind: "room.closed", outcome: "fine" } as never, /sense/)
  r.refused("pact", "ana", { kind: "step.asked", step: step("s9", { meaning: "sign_in" as never }) }, /sense/)
  r.refused("pact", "ana", { kind: "step.asked", step: step("constructor") }, /sense/)
  r.refused("person", "ana", { kind: "member.left", member: "ana", why: "left" }, /another log/, { log: "room2" })
  r.refused("person", "ana", { kind: "member.left", member: "ana", why: "left" }, /before/, { nonce: "n1" })
})
test("who may write: nothing before the last entry's time", () => {
  const r = room()
  r.put("person", "ben", { kind: "checkpoint.signed", ...r.head() }, { at: START + 10 })
  r.refused("person", "ben", { kind: "checkpoint.signed", ...r.head() }, /earlier/, { at: START + 9 })
})

// ---------- seen ----------

test("seen: missing, ahead or with another hash is a fork, and the gate names none", () => {
  const r = room()
  const body: RoomBody = { kind: "member.left", member: "ben", why: "left" }
  const { n, head } = r.head()
  for (const seen of [null, { n: n + 1, head }, { n, head: "0".repeat(64) }, { n: n - 1, head }, { n: 0, head: "0".repeat(64) }]) {
    const event = r.event("person", "ben", body, { seen })
    assert.match(acceptsRoom(r.state, event, r.now) ?? "(accepted)", /isn't in this record/, JSON.stringify(seen))
    assert.equal(take(structuredClone(r.state), append(r.entries.at(-1), event, r.now, gate.secret)), "fork", JSON.stringify(seen))
  }
  r.refused("gate", "ana", { kind: "room.closed", outcome: "expired" }, /gate/, { at: UNTIL, seen: r.head() })
  r.refused("person", "ben", body, /sense/, { seen: { n: "1" as never, head } })
  new Room().refused("person", "ana", opening(["ana"]), /first/, { seen: { n: 1, head } })
  // an older one is fine: it is what they had seen
  r.put("person", "ben", body, { seen: { n: 1, head: r.state.heads[1]! } })
})
test("seen: a job's record refuses it", () => {
  const log = job()
  const event = write("job1", "n9", person, { kind: "control.taken", why: "chose" }, keys(1).secret, { n: 1, head: log.entries[0]!.hash })
  assert.match(accepts(read(log.entries), event, 10) ?? "(accepted)", /room/)
  log.entries.push(append(log.entries.at(-1), event, 10, gate.secret))
  assert.deepEqual(check(log.entries), { ok: false, n: 4, problem: "rule", why: "Only a room's record names what was seen." })
  const opened = write("job2", "n1", person, job().entries[0]!.event.body, keys(1).secret, { n: 1, head: "0".repeat(64) })
  assert.match(accepts(read([]), opened, 10) ?? "(accepted)", /room/)
})

// ---------- When to ask ----------

test("when to ask: not while someone may still come, and late joining changes nobody's count", () => {
  const r = room(["ana", "ben", "chi"], undefined, { wait: true })
  r.join("ben")
  r.refused("pact", "ana", { kind: "step.asked", step: step("s9") }, /still come/, { at: JOIN - 1 })
  r.now = JOIN
  const id = r.ask("ana")
  r.join("chi")
  assert.deepEqual(r.state.steps[id]!.voters, ["ana", "ben"])
  r.answer("ana", id, true)
  r.answer("ben", id, true)
  assert.equal(r.is(id), "yes")
  assert.deepEqual(r.state.steps[r.ask("ana")]!.voters, ["ana", "ben", "chi"])
})
test("when to ask: at once when everyone has joined or said no", () => {
  const r = room(["ana", "ben", "chi"], undefined, { wait: true })
  r.join("ben")
  r.put("person", "chi", { kind: "member.left", member: "chi", why: "left" })
  assert.deepEqual(r.state.steps[r.ask("ana")]!.voters, ["ana", "ben"])
})
test("the leader: nothing is asked while they haven't joined or have left", () => {
  const r = room(["ana", "ben", "chi"], { by: "leader", leader: "chi" }, { wait: true })
  r.join("ben")
  const asked: RoomBody = { kind: "step.asked", step: step("s9", { until: JOIN + 2 * HOUR }) }
  r.refused("pact", "ana", asked, /leader/, { at: JOIN })
  r.join("chi")
  assert.equal(r.why("pact", "ana", asked), null)
  r.leave("chi")
  r.refused("pact", "ana", asked, /leader/)
})

// ---------- After another room ----------

const after = (still: string[]) => ({ log: "room0", n: 9, head: "c".repeat(64), still })

test("after another room a step counts everyone who was in that one, here or not", () => {
  const r = room(["ana", "ben", "chi", "dee"], { by: "most" }, { wait: true, after: after(["ben", "chi", "dee"]) })
  r.now = JOIN
  r.join("ben")
  const id = r.ask("ana", { until: JOIN + HOUR })
  assert.deepEqual(r.state.steps[id]!.voters, ["ben", "chi", "dee"])
  r.refused("person", "ana", { kind: "step.answered", step: id, asked: r.state.steps[id]!.hash, yes: true }, /wasn't asked/)
  r.answer("ben", id, true)
  assert.deepEqual(tally(r.state, id, r.now), { is: "waiting", yes: 1, need: 2, of: 3 })
  r.leave("ana", "dee")
  assert.equal(r.is(id), "ended")
  assert.deepEqual(r.state.steps[r.ask("ana")]!.voters, ["ben", "chi"])
})
test("after another room: who counts is in it, once, with the leader among them", () => {
  const open = (still: string[], rule?: Rule) => new Room().why("person", "ana", opening(["ana", "ben"], rule, { after: after(still) }))
  assert.equal(open(["ben"]), null)
  assert.match(open([]) ?? "", /counts/)
  assert.match(open(["eli"]) ?? "", /counts/)
  assert.match(open(["ben", "ben"]) ?? "", /counts/)
  assert.match(open(["ben"], { by: "leader", leader: "ana" }) ?? "", /leader/)
})
test("after another room: with none of them left, nothing is asked", () => {
  const r = room(["ana", "ben"], undefined, { after: after(["ben"]) })
  r.leave("ben")
  r.refused("pact", "ana", { kind: "step.asked", step: step("s9") }, /[Nn]obody/)
})

// ---------- Leaving ----------

test("leaving: before a step begins it ends, and its answers don't count for the next one", () => {
  const r = room(["ana", "ben", "chi"])
  const id = r.ask("ana")
  r.answer("ana", id, true)
  r.answer("ben", id, true)
  r.leave("chi")
  assert.equal(r.state.steps[id]!.ended, "left")
  assert.equal(r.is(id), "ended")
  r.refused("pact", "ana", { kind: "step.begun", step: id }, /group/)
  const next = r.ask("ana")
  assert.deepEqual(r.state.steps[next]!.answers, {})
  assert.equal(r.is(next), "waiting")
  r.refused("person", "ben", { kind: "step.answered", step: next, asked: r.state.steps[id]!.hash, yes: true }, /not what was asked/)
})
test("leaving: also ends a step that had a yes, and one of the leaver's own", () => {
  const r = room(["ana", "ben", "chi"])
  const yes = r.ask("ana")
  for (const n of ["ana", "ben", "chi"]) r.answer(n, yes, true)
  r.leave("ana", "chi")
  assert.equal(r.is(yes), "ended")
  const own = r.ask("ben")
  r.leave("ben")
  assert.equal(r.is(own), "ended")
})
test("leaving: a no stays a no, and a question that ran out stays late", () => {
  const r = room(["ana", "ben", "chi"])
  const no = r.ask("ana")
  r.answer("ben", no, false)
  const late = r.ask("ana", { until: START + 100 })
  r.put("person", "chi", { kind: "member.left", member: "chi", why: "left" }, { at: START + 100 })
  assert.equal(r.is(no), "no")
  assert.equal(r.is(late, START + 100), "late")
})
test("leaving: someone who doesn't count for a step doesn't end it", () => {
  const r = room(["ana", "ben", "chi"], undefined, { wait: true })
  r.join("ben")
  r.now = JOIN
  const id = r.ask("ana")
  r.join("chi")
  r.leave("chi")
  assert.equal(r.is(id), "waiting")
})
test("leaving: once it began, it changes nothing", () => {
  const r = room()
  const id = r.ask("ana")
  for (const n of ["ana", "ben", "chi"]) r.answer(n, id, true)
  r.begin("ana", id)
  r.leave("chi")
  r.leave("ana")
  assert.equal(r.is(id), "begun")
  r.done("ana", id, "failed")
  assert.equal(r.is(id), "failed")
})
test("leaving: who has left can't begin, even a step that was never theirs to count", () => {
  const r = room(["ana", "ben"], undefined, { after: after(["ben"]) })
  const id = r.ask("ana")
  r.answer("ben", id, true)
  r.leave("ana")
  r.refused("pact", "ana", { kind: "step.begun", step: id }, /group|isn't in it/)
})

// ---------- Twice ----------

test("twice: one answer for each person, whichever device it comes from", () => {
  const r = room()
  r.put("person", "ben", { kind: "device.added", device: { id: "ben-phone", name: "Phone", key: keys(100).key } })
  const phone = { by: { as: "person", id: "ben", device: "ben-phone" } as const, secret: keys(100).secret }
  const id = r.ask("ana")
  r.answer("ben", id, false)
  const again: RoomBody = { kind: "step.answered", step: id, asked: r.state.steps[id]!.hash, yes: true }
  r.refused("person", "ben", again, /already answered/)
  r.refused("person", "ben", again, /already answered/, phone)
  assert.deepEqual(r.state.steps[id]!.answers, { ben: false })
  r.refused("person", "chi", { kind: "step.answered", step: id, asked: r.state.steps[r.ask("ana")]!.hash, yes: true }, /not what was asked/)
})

// ---------- The whole record ----------

/** A room in which everything happens once. */
function story(): Room {
  const r = room()
  r.put("person", "ben", { kind: "device.added", device: { id: "ben-phone", name: "Phone", key: keys(100).key } })
  const id = r.ask("ana")
  for (const n of ["ana", "ben", "chi"]) r.answer(n, id, true)
  r.begin("ana", id)
  const done = r.done("ana", id).hash
  r.put("person", "ben", { kind: "step.checked", step: id, done, found: "right" }, { by: { as: "person", id: "ben", device: "ben-phone" }, secret: keys(100).secret })
  r.put("pact", "ana", { kind: "step.ended", step: r.ask("ana"), why: "withdrawn" })
  r.leave("chi")
  r.put("person", "ben", { kind: "checkpoint.signed", ...r.head() })
  r.put("person", "ana", { kind: "room.closed", outcome: "done" })
  return r
}
const kept = (r: Room) => ({
  gate: gate.key, devices: [...Object.values(r.state.members).flatMap(m => m.devices)],
  checkpoints: [{ log: "room1", n: r.entries.length - 1, head: r.entries.at(-2)!.hash }],
})

test("every letter: check takes a room's record, and so does a Mac taking one entry at a time", () => {
  const r = story()
  assert.deepEqual(check(r.entries), { ok: true, upTo: 0 })
  assert.deepEqual(check(r.entries, kept(r)), { ok: true, upTo: r.entries.length - 1 })
  assert.equal(verdict({ pact: 1, entries: r.entries }).lines[0], `${r.entries.length} entries. Nothing was changed.`)
  const state = readRoom([])
  for (const entry of r.entries) assert.equal(take(state, entry), null, `entry ${entry.n}`)
  assert.deepEqual(state, r.state)
  assert.deepEqual(readRoom(r.entries), r.state)
})
test("every letter: any one changed letter is found", () => {
  const r = story()
  const before = readRoom([])
  let tries = 0, missed = 0
  for (const entry of r.entries) {
    const text = JSON.stringify(entry)
    for (let i = 0; i < text.length; i++) {
      if (!/[a-z0-9]/i.test(text[i]!)) continue
      let changed: Entry<RoomBody>
      try {
        changed = JSON.parse(text.slice(0, i) + (text[i] === "1" ? "2" : "1") + text.slice(i + 1))
      } catch {
        continue // no longer JSON, such as true written as 1rue
      }
      tries++
      // take only writes to the state when it returns null, which is a miss
      let problem: string | null
      try {
        problem = take(before, changed)
      } catch {
        problem = "threw"
      }
      assert.notEqual(problem, "threw", text.slice(i - 20, i + 20))
      if (problem === null) missed++
    }
    assert.equal(take(before, entry), null)
  }
  assert.ok(tries > 3000, `${tries} tries`)
  assert.equal(missed, 0, `${missed} of ${tries}`)
  // the same through check, for a sample of places
  const all = JSON.stringify(r.entries)
  for (let i = 0; i < all.length; i += 97) {
    if (!/[a-z0-9]/i.test(all[i]!)) continue
    let changed: Entry<RoomBody>[]
    try {
      changed = JSON.parse(all.slice(0, i) + (all[i] === "1" ? "2" : "1") + all.slice(i + 1))
    } catch {
      continue
    }
    assert.equal(check(changed).ok, false, all.slice(i - 20, i + 20))
  }
})

/** Signed properly by the gate, whatever the event holds. */
const forged = (r: Room, event: Event<RoomBody>, at = r.now) => append(r.entries.at(-1), event, at, gate.secret)

test("take names what is wrong, and writes nothing then", () => {
  const r = room()
  const fine = r.event("person", "ben", { kind: "member.left", member: "ben", why: "left" })
  const good = forged(r, fine)
  const state = structuredClone(r.state)
  const is = (entry: Entry<RoomBody>, problem: string, now?: number) => {
    assert.equal(take(state, entry, now), problem)
    assert.deepEqual(state, r.state)
  }
  is({ ...good, n: good.n + 1 }, "link")
  is({ ...good, prev: "0".repeat(64) }, "link")
  is(append(r.entries.at(-1), { ...fine, log: "room2" }, r.now, gate.secret), "link")
  is({ ...good, at: good.at + 1 }, "hash")
  is(append(r.entries.at(-1), fine, r.now, other.secret), "gate")
  is(forged(r, r.event("person", "ben", { kind: "member.left", member: "ben", why: "left" }, { secret: other.secret })), "author")
  is(forged(r, r.event("person", "ben", { kind: "member.left", member: "ben", why: "left" }, { nonce: "n1" })), "repeated")
  is(forged(r, r.event("person", "ben", { kind: "member.left", member: "chi", why: "removed" })), "rule")
  is(forged(r, fine, START - 1), "time")
  is(forged(r, fine, START + 121_000), "time", START)
  is(null as never, "hash")
  assert.equal(take(state, forged(r, fine, START + 120_000), START), null)
})
test("take: the first entry is room.opened, signed by the gate it names", () => {
  const r = room(["ana"])
  assert.equal(take(readRoom([]), r.entries[0]!), null)
  const jobs = job().entries[0]!
  assert.notEqual(take(readRoom([]), jobs as never), null)
  const elsewhere = append(undefined, r.entries[0]!.event, START, other.secret)
  assert.equal(take(readRoom([]), elsewhere), "gate")
})
test("check: a room's record is held to the room's rules, and to a kept copy", () => {
  const r = room()
  const cheat = forged(r, r.event("pact", "ana", { kind: "step.begun", step: "x" }))
  assert.deepEqual(check([...r.entries, cheat]), { ok: false, n: 4, problem: "rule", why: "There is no such step." })
  const stolen = forged(r, r.event("person", "ana", { kind: "member.left", member: "ana", why: "left" }, { secret: who("ben").d.secret }))
  assert.deepEqual(check([...r.entries, stolen]), { ok: false, n: 4, problem: "author" })
  const s = story()
  assert.deepEqual(check(s.entries, { ...kept(s), devices: [deviceOf("ana")] }), { ok: false, n: 2, problem: "author" })
  assert.deepEqual(check(s.entries.slice(0, 4), kept(s)), { ok: false, n: 5, problem: "missing" })
})

// ---------- Two stories ----------

test("two stories: two signed entries with one number, from one gate, in one log", () => {
  const r = room()
  const one = forged(r, r.event("person", "ben", { kind: "member.left", member: "ben", why: "left" }))
  const two = forged(r, r.event("person", "chi", { kind: "member.left", member: "chi", why: "left" }))
  assert.equal(forked(one, two, gate.key), true)
  assert.equal(forked(two, one, gate.key), true)
  assert.equal(forked(one, one, gate.key), false)
  assert.equal(forked(one, structuredClone(one), gate.key), false)
  assert.equal(forked(r.entries[1]!, r.entries[2]!, gate.key), false)
  const elsewhere = append(r.entries.at(-1), { ...two.event, log: "room2" }, r.now, gate.secret)
  assert.equal(forked(one, elsewhere, gate.key), false)
  assert.equal(forked(one, append(r.entries.at(-1), two.event, r.now, other.secret), gate.key), false)
  assert.equal(forked(one, two, other.key), false)
  assert.equal(forked(one, { ...two, at: two.at + 1 }, gate.key), false)
  assert.equal(forked(one, { ...two, hash: "0".repeat(64) }, gate.key), false)
  assert.equal(forked(one, null as never, gate.key), false)
})

// ---------- Speed ----------

test("1,000 entries are checked in under 4 s, and the next one is taken in under 10 ms", () => {
  const names = NAMES.slice(0, 8)
  const r = room(names, { by: "most" })
  while (r.entries.length < 1000) {
    const id = r.ask("ana")
    for (const n of names) r.answer(n, id, true)
  }
  const last = r.entries.pop()!
  let from = performance.now()
  assert.equal(check(r.entries).ok, true)
  const checked = performance.now() - from
  const state = readRoom(r.entries)
  from = performance.now()
  assert.equal(take(state, last), null)
  const taken = performance.now() - from
  console.log(`${r.entries.length + 1} entries: checked in ${Math.round(checked)} ms, the next taken in ${taken.toFixed(2)} ms`)
  assert.ok(checked < 4000, `checked in ${checked} ms`)
  assert.ok(taken < 10, `taken in ${taken} ms`)
})
