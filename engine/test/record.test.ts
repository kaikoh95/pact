import { test } from "node:test"
import assert from "node:assert/strict"
import { append, check, write } from "../src/record.ts"
import { hash, sign, signed } from "../src/crypto.ts"
import { verdict } from "../src/verify.ts"
import type { Entry, Kept } from "../src/types.ts"
import { action, device, gate, gatekeeper, job, Log, mac, opened, other, pact, passport, person } from "./fixtures.test.ts"

function sample(): Log {
  const log = job()
  log.add(pact, { kind: "action.asked", action: action("a1", "pay") })
  log.checkpoint()
  log.add(gatekeeper, { kind: "action.decided", action: "a1", outcome: "ask", reason: "needs_yes" })
  return log
}
const copy = (entries: Entry[]): Entry[] => structuredClone(entries)
function again(entries: Entry[], gateSecret = gate.secret): Entry[] {
  const out: Entry[] = []
  for (const { event, at } of entries) out.push(append(out.at(-1), event, at, gateSecret))
  return out
}

test("write signs everything but the signature", () => {
  const event = write("job1", "n1", person, { kind: "control.returned" }, mac.secret)
  const { sig, ...rest } = event
  assert.deepEqual(rest, { log: "job1", nonce: "n1", by: person, body: { kind: "control.returned" } })
  assert.equal(signed(rest, sig, mac.key), true)
})
test("append numbers from 1, links to the last and signs with the gate's key", () => {
  const [first, second] = sample().entries as [Entry, Entry]
  assert.equal(first.n, 1)
  assert.equal(first.prev, "0".repeat(64))
  assert.equal(first.hash, hash({ n: 1, prev: first.prev, at: first.at, event: first.event }))
  assert.equal(second.n, 2)
  assert.equal(second.prev, first.hash)
  assert.equal(signed({ n: 2, prev: second.prev, at: second.at, event: second.event }, second.sig, gate.key), true)
})
test("an empty record is ok", () => assert.deepEqual(check([]), { ok: true, upTo: 0 }))
test("a whole record is ok, and a kept copy vouches up to its checkpoint", () => {
  const log = sample()
  assert.deepEqual(check(log.entries), { ok: true, upTo: 0 })
  assert.deepEqual(check(log.entries, log.kept()), { ok: true, upTo: 4 })
})
test("an edited body is hash", () => {
  const entries = copy(sample().entries)
  ;(entries[3]!.event.body as { action: { meaning: string } }).action.meaning = "harmless"
  assert.deepEqual(check(entries), { ok: false, n: 4, problem: "hash" })
})
test("a removed entry is link", () => {
  const entries = sample().entries
  entries.splice(2, 1)
  assert.deepEqual(check(entries), { ok: false, n: 3, problem: "link" })
})
test("an entry signed by another gate is gate", () => {
  const log = sample()
  log.gateSecret = other.secret
  log.add(pact, { kind: "question.asked", question: "q", words: "b".repeat(64) })
  assert.deepEqual(check(log.entries), { ok: false, n: 7, problem: "gate" })
})
test("a body signed by the wrong device is author", () => {
  const log = sample()
  log.add(person, { kind: "control.taken", why: "chose" }, other.secret)
  assert.deepEqual(check(log.entries), { ok: false, n: 7, problem: "author" })
})
test("a body signed by someone who may not write it is author", () => {
  const log = sample()
  log.add(pact, { kind: "action.answered", action: "a1", yes: true })
  assert.deepEqual(check(log.entries), { ok: false, n: 7, problem: "author" })
})
test("a person who is not a member, or a device nobody listed, is author", () => {
  for (const by of [{ ...person, id: "eve" }, { ...person, device: "phone" }]) {
    const log = sample()
    log.add(by, { kind: "steer.given", words: "b".repeat(64) })
    assert.deepEqual(check(log.entries), { ok: false, n: 7, problem: "author" })
  }
})
test("the same nonce twice is repeated", () => {
  const log = sample()
  log.nonces = 0
  log.add(person, { kind: "control.taken", why: "chose" })
  assert.deepEqual(check(log.entries), { ok: false, n: 7, problem: "repeated" })
})
test("an entry from another log is link", () => {
  const log = sample()
  log.id = "job2"
  log.add(person, { kind: "control.taken", why: "chose" })
  assert.deepEqual(check(log.entries), { ok: false, n: 7, problem: "link" })
})
test("a record rewritten and signed again by the gate is kept, against a kept checkpoint", () => {
  const log = sample()
  const entries = copy(log.entries)
  entries[1]!.at = 99
  const rewritten = again(entries)
  assert.deepEqual(check(rewritten), { ok: false, n: 5, problem: "rule", why: "A checkpoint has to name the newest entry." })
  assert.deepEqual(check(rewritten, log.kept()), { ok: false, n: 4, problem: "kept" })
})
test("a record cut short before a kept checkpoint is missing", () => {
  const log = sample()
  assert.deepEqual(check(log.entries.slice(0, 2), log.kept()), { ok: false, n: 3, problem: "missing" })
  assert.deepEqual(check(log.entries.slice(0, 4), log.kept()), { ok: true, upTo: 4 })
})
test("rewritten with other keys it is ok by itself, and gate or author at entry 1 against the kept copy", () => {
  const kept = sample().kept()
  const theirs = new Log("job1", other.secret)
  theirs.add(person, { ...opened(), gate: other.key, devices: [{ ...device, key: other.key }] }, other.secret)
  assert.deepEqual(check(theirs.entries), { ok: true, upTo: 0 })
  assert.deepEqual(check(theirs.entries, kept), { ok: false, n: 1, problem: "gate" })
  const forged = new Log("job1")
  forged.add(person, { ...opened(), devices: [{ ...device, key: other.key }] }, other.secret)
  assert.deepEqual(check(forged.entries), { ok: true, upTo: 0 })
  assert.deepEqual(check(forged.entries, kept), { ok: false, n: 1, problem: "author" })
})
test("a device slipped into the list can't sign anything, against the kept copy", () => {
  const log = new Log()
  log.add(person, { ...opened(), devices: [device, { id: "spare", name: "x", key: other.key }] })
  log.add({ ...person, device: "spare" }, { kind: "control.taken", why: "chose" }, other.secret)
  assert.deepEqual(check(log.entries), { ok: true, upTo: 0 })
  assert.deepEqual(check(log.entries, { ...sample().kept(), checkpoints: [] }), { ok: false, n: 2, problem: "author" })
})
test("a record must start by saying whose gate it is", () => {
  const log = new Log()
  log.add(person, { kind: "control.returned" })
  assert.deepEqual(check(log.entries), { ok: false, n: 1, problem: "gate" })
})
test("it gives the earliest problem", () => {
  const log = sample()
  const kept = log.kept()
  const entries = copy(log.entries)
  entries[1]!.at = 99
  const rewritten = again(entries)
  rewritten[5]!.hash = "0".repeat(64)
  assert.deepEqual(check(rewritten, kept), { ok: false, n: 4, problem: "kept" })
  assert.equal((check(rewritten) as { n: number }).n, 5)
})
test("it never throws, whatever the file holds", () => {
  const good = sample().entries
  const nasty: unknown[] = [null, 5, "x", [], {}, { n: 1 }, { ...good[0], event: null }, { ...good[0], event: { ...good[0]!.event, body: null } },
    { ...good[0], at: 1.5 }, { ...good[0], sig: 7 }]
  for (const entry of nasty) assert.equal(check([entry as Entry]).ok, false, JSON.stringify(entry))
  for (const file of [null, undefined, 5, "entries", {}]) assert.equal(check(file as never).ok, false)
  const garbage = [null, 5, {}, "x", { gate: 1, devices: null, checkpoints: null }, { gate: gate.key, devices: [null], checkpoints: [null] }]
  for (const kept of garbage) assert.equal(typeof check(good, kept as unknown as Kept).ok, "boolean")
  const bodies: unknown[] = [{ kind: "pact.opened" }, { kind: "pact.opened", terms: null, devices: 5, gate: gate.key }, { kind: "passport.added", passport: null }, 7]
  for (const body of bodies) {
    const log = new Log()
    log.add(person, opened())
    log.add(person, body as never)
    assert.equal(typeof check(log.entries).ok, "boolean")
  }
  const unsigned = append(undefined, { log: "j", nonce: "n", by: null as never, body: opened(), sig: sign({}, mac.secret) }, 1, gate.secret)
  assert.deepEqual(check([unsigned]), { ok: false, n: 1, problem: "author" })
})
test("a person's own log is checked the same way, and a removed device can no longer sign", () => {
  const log = new Log("ana")
  log.add(person, { kind: "person.made", person: "ana", device, gate: gate.key })
  const phone = { as: "person", id: "ana", device: "phone" } as const
  log.add(person, { kind: "device.added", device: { id: "phone", name: "A phone", key: other.key } })
  log.add(person, { kind: "passport.added", passport })
  log.add(phone, { kind: "passport.paused" }, other.secret)
  assert.deepEqual(check(log.entries), { ok: true, upTo: 0 })
  log.add(person, { kind: "device.removed", device: "phone" })
  log.add(phone, { kind: "passport.resumed" }, other.secret)
  assert.deepEqual(check(log.entries), { ok: false, n: 6, problem: "author" })
})

function cheat(yes: boolean | undefined): Log {
  const log = job()
  log.add(pact, { kind: "action.asked", action: action("a1", "pay") })
  log.add(gatekeeper, { kind: "action.decided", action: "a1", outcome: "ask", reason: "needs_yes" })
  if (yes !== undefined) log.add(person, { kind: "action.answered", action: "a1", yes })
  log.checkpoint()
  log.add(gatekeeper, { kind: "action.decided", action: "a1", outcome: "allow", reason: "ok" })
  return log
}
test("an allow after a no, or without a yes, breaks the rules", () => {
  assert.deepEqual(check(cheat(true).entries), { ok: true, upTo: 0 })
  assert.deepEqual(check(cheat(false).entries), { ok: false, n: 8, problem: "rule", why: "They said no." })
  assert.deepEqual(check(cheat(undefined).entries), { ok: false, n: 7, problem: "rule", why: "It was allowed without a yes." })
})
test("the rules are read with each entry's own time", () => {
  const log = job(100)
  log.add(pact, { kind: "action.asked", action: action("a1", "harmless") })
  assert.equal(check(log.entries).ok, true)
  const late = append(log.entries.at(-1), log.event(pact, { kind: "action.asked", action: action("a2", "harmless") }), 100, gate.secret)
  assert.deepEqual(check([...log.entries, late]), { ok: false, n: 5, problem: "rule", why: "The job ran out." })
})
test("closed, taken up again and closed again is one whole record, and nothing follows a close but that", () => {
  const closed = { kind: "pact.closed", outcome: "done", result: "a".repeat(64) } as const
  const steer = { kind: "steer.given", words: "a".repeat(64) } as const
  const log = sample()
  log.add(gatekeeper, closed)
  log.checkpoint()
  const first = log.entries.length
  assert.deepEqual(check([...log.entries, append(log.entries.at(-1), log.event(person, steer), 10, gate.secret)]), { ok: false, n: first + 1, problem: "rule", why: "The job is closed." })
  log.add(person, { kind: "pact.reopened", until: 1_000_000 })
  assert.match(verdict({ pact: 1, entries: log.entries }).lines[0]!, /has no end/)
  log.add(person, steer)
  log.add(person, closed)
  log.checkpoint()
  assert.deepEqual(check(log.entries, log.kept()), { ok: true, upTo: log.entries.length - 1 })
  assert.equal(verdict({ pact: 1, entries: log.entries }).lines[0], `${log.entries.length} entries. Nothing was changed.`)
  const edited = copy(log.entries)
  edited[first - 2]!.event.body = { ...closed, outcome: "failed" }
  assert.equal(check(edited, log.kept()).ok, false)
})
test("another problem with the same entry comes before the rule it breaks", () => {
  const log = cheat(false)
  log.entries[7]!.hash = "0".repeat(64)
  assert.deepEqual(check(log.entries), { ok: false, n: 8, problem: "hash" })
})
