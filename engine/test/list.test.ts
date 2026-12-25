import { test } from "node:test"
import assert from "node:assert/strict"
import { limits } from "../src/limits.ts"
import { accepts, read } from "../src/state.ts"
import * as rooms from "../src/room.ts"
import { checkStep, partOf } from "../src/room.ts"
import { checkers, mayDo, whereIs } from "../src/list.ts"
import { listSays, verdict } from "../src/verify.ts"
import type { Body, Entry, JobBody, ListBody, Part, RoomBody, Signer } from "../src/types.ts"
import { gatekeeper, job, keys, Log, pact, person, secretOf } from "./fixtures.test.ts"
import { fingerprint, HOUR, NAMES, Room, room, salt, step, who } from "./rooms.fixtures.test.ts"

type As = "person" | "pact" | "gate"
const part = (id: string, more: Partial<Part> = {}): Part => ({ id, title: fingerprint, ask: fingerprint, after: [], minutes: 30, ...more })
const made = (parts: Part[], v = 1, list = "l1"): ListBody => ({ kind: "list.made", list, v, parts })

/** A room of Ana's with a list in it: Ben, Chi and Dee. */
class Listed {
  r: Room
  constructor(parts: Part[] = [part("p1")], helpers: string[] = ["ben", "chi"], names = ["ana", "ben", "chi", "dee"]) {
    this.r = room(names)
    this.r.put("person", "ana", made(parts))
    for (const n of helpers) this.offer(n)
  }
  get list() { return this.r.state.lists.l1! }
  offer(n: string) { return this.r.put("person", n, { kind: "help.offered", list: "l1" }) }
  take(n: string, id = "p1") { return this.r.put("pact", n, { kind: "part.taken", list: "l1", part: id }).hash }
  done(n: string, taken: string, id = "p1") { return this.r.put("pact", n, { kind: "part.done", list: "l1", part: id, taken, result: fingerprint, ai: "claude" }).hash }
  /** Takes it and hands it in. */
  do(n: string, id = "p1") { return this.done(n, this.take(n, id), id) }
  check(n: string, done: string, found: "right" | "wrong", id = "p1") {
    return this.r.put("person", n, { kind: "part.checked", list: "l1", part: id, done, how: "person", found, why: fingerprint })
  }
  checked(done: string, found: "right" | "wrong", how: "form" | "looked" | "read" | "person", id = "p1"): RoomBody {
    return { kind: "part.checked", list: "l1", part: id, done, how, found, why: fingerprint }
  }
}

// ---------- Who may write what ----------

test("who may write what, in a room: each row of the table", () => {
  const l = new Listed([part("p1")], [])
  /** The one signer who may, after every other kind of signer and every other person was refused. */
  const only = (as: As[], names: string[], body: RoomBody) => {
    for (const a of ["person", "pact", "gate"] as const) for (const n of ["ana", "ben", "chi", "dee"]) {
      if (as.includes(a) && names.includes(n)) assert.equal(l.r.why(a, n, body), null, `${a} ${n} ${body.kind}`)
      else l.r.refused(a, n, body, /./)
    }
    return l.r.put(as[0]!, names[0]!, body)
  }
  only(["person"], ["ana"], made([part("p1")], 2))
  only(["person"], ["ben"], { kind: "help.offered", list: "l1" })
  l.offer("chi")
  only(["person"], ["chi"], { kind: "help.ended", list: "l1" })
  l.offer("chi")
  // whoever offered, or the asker, each signing with their Pact
  const taking: RoomBody = { kind: "part.taken", list: "l1", part: "p1" }
  l.r.refused("pact", "dee", taking)
  assert.equal(l.r.why("pact", "ana", taking), null)
  assert.equal(l.r.why("pact", "chi", taking), null)
  l.r.refused("person", "ben", taking)
  l.r.refused("gate", "ben", taking)
  let taken = l.take("ben")
  only(["pact"], ["ben"], { kind: "part.back", list: "l1", part: "p1", taken, why: "back" })
  for (const why of ["quiet", "late"] as const) {
    taken = l.take(why === "quiet" ? "ben" : "chi")
    only(["pact"], ["ana"], { kind: "part.back", list: "l1", part: "p1", taken, why })
  }
  taken = l.take("ben")
  const done = only(["pact"], ["ben"], { kind: "part.done", list: "l1", part: "p1", taken, result: fingerprint, ai: "claude" }).hash
  only(["pact"], ["ana"], l.checked(done, "wrong", "form"))
  const second = l.do("chi")
  // anyone but the doer: a person themselves, their Pact where it looked or read
  l.r.refused("pact", "ana", l.checked(second, "right", "person"))
  l.r.refused("person", "ana", l.checked(second, "right", "looked"))
  l.r.refused("person", "chi", l.checked(second, "right", "person"))
  l.r.refused("pact", "chi", l.checked(second, "right", "read"))
  l.r.refused("pact", "ben", l.checked(second, "wrong", "form"))
  for (const how of ["looked", "read"] as const) assert.equal(l.r.why("pact", "dee", l.checked(second, "right", how)), null)
  only(["person"], ["ana"], { kind: "part.used", list: "l1", part: "p1", done: second })
  l.r.refused("person", "ana", { kind: "list.ended", list: "l1", outcome: "done", from: [second], result: fingerprint })
  l.r.refused("pact", "ben", { kind: "list.ended", list: "l1", outcome: "done", from: [second], result: fingerprint })
  only(["pact"], ["ana"], { kind: "list.ended", list: "l1", outcome: "done", from: [second], result: fingerprint })
})

test("who may write what: stopping is the asker's own press, and the asker's Pact uses only what nobody else can check", () => {
  const l = new Listed([part("p1")], ["ben"])
  const stopped: RoomBody = { kind: "list.ended", list: "l1", outcome: "stopped", from: [], result: fingerprint }
  l.r.refused("pact", "ana", stopped)
  l.r.refused("person", "ben", stopped)
  const theirs = l.do("ana")
  const used = (done: string): RoomBody => ({ kind: "part.used", list: "l1", part: "p1", done })
  l.r.refused("pact", "ana", used(theirs)) // Ben could check it
  l.r.put("person", "ben", { kind: "help.ended", list: "l1" })
  l.r.refused("pact", "ben", used(theirs))
  l.r.put("pact", "ana", used(theirs))
  l.r.put("person", "ana", stopped)
})

test("who may write share.paid: whoever paid, once for each other share, after step.done", () => {
  const r = room(["ana", "ben", "chi", "dee"])
  const plain = r.ask("ana")
  r.refused("person", "ana", { kind: "share.paid", step: plain, member: "ben" }, /no shares/)
  const id = r.ask("ana", { shares: { pays: "ana", cents: { ana: 1034, ben: 1033, chi: 1033 } } })
  const paid = (member: string): RoomBody => ({ kind: "share.paid", step: id, member })
  for (const n of ["ana", "ben", "chi", "dee"]) r.answer(n, id, true)
  r.begin("ana", id)
  r.refused("person", "ana", paid("ben"), /hasn't been paid/)
  r.done("ana", id)
  r.refused("person", "ben", paid("ben"), /who paid/)
  r.refused("pact", "ana", paid("ben"), /signed/)
  r.refused("gate", "ana", paid("ben"), /signed/)
  r.refused("person", "ana", paid("ana"), /owe nothing/)
  r.refused("person", "ana", paid("dee"), /owe nothing/)
  r.put("person", "ana", paid("ben"))
  r.refused("person", "ana", paid("ben"), /already/)
  r.put("person", "ana", paid("chi"), { at: r.now + 100 * HOUR }) // paying back can take long
})

test("who may write what, in a job: the same rows for one's own Macs, and no help", () => {
  const log: Log = job()
  const why = (by: Signer, body: Body, secret = secretOf(by)) => accepts(read(log.entries), log.event(by, body, secret), 10)
  const put = (by: Signer, body: JobBody): Entry => {
    assert.equal(why(by, body), null, `${by.as} ${body.kind}`)
    return log.add(by, body)
  }
  const only = (by: Signer, body: JobBody) => {
    for (const other of [person, pact, gatekeeper]) if (other.as !== by.as) assert.notEqual(why(other, body), null, `${other.as} ${body.kind}`)
    return put(by, body)
  }
  only(person, made([part("p1"), part("p2", { after: ["p1"] })]) as JobBody)
  for (const kind of ["help.offered", "help.ended"] as const) for (const by of [person, pact]) assert.notEqual(why(by, { kind, list: "l1" } as unknown as Body), null)
  const take = (id: string, mac?: string) => only(pact, { kind: "part.taken", list: "l1", part: id, ...(mac && { mac }) }).hash
  let taken = take("p1", "mini")
  only(pact, { kind: "part.back", list: "l1", part: "p1", taken, why: "quiet" })
  taken = take("p1", "mini")
  assert.equal(read(log.entries).lists.l1!.parts.p1!.taken!.mac, "mini")
  const done = only(pact, { kind: "part.done", list: "l1", part: "p1", taken, result: fingerprint, ai: "codex" }).hash
  // nobody else is there, and nobody checks their own
  for (const [by, how] of [[person, "person"], [pact, "looked"], [pact, "form"]] as const) {
    assert.match(why(by, { kind: "part.checked", list: "l1", part: "p1", done, how, found: "wrong", why: fingerprint }) ?? "(accepted)", /own/)
  }
  put(pact, { kind: "part.used", list: "l1", part: "p1", done })
  const next = put(pact, { kind: "part.done", list: "l1", part: "p2", taken: take("p2"), result: fingerprint, ai: "other" }).hash
  put(person, { kind: "part.used", list: "l1", part: "p2", done: next })
  only(pact, { kind: "list.ended", list: "l1", outcome: "done", from: [done, next], result: fingerprint })
})

// ---------- The form ----------

test("the form: what can't be a list is refused, and a changed part needs a new id", () => {
  const r = room()
  const no = (parts: Part[], pattern: RegExp) => r.refused("person", "ana", made(parts), pattern)
  const count = new RegExp(`1 to ${limits.list.parts} parts`) // from limits.json
  no([], count)
  no(Array.from({ length: limits.list.parts + 1 }, (_, i) => part(`p${i}`)), count)
  no([part("p1", { after: ["p1"] })], /earlier/)
  no([part("p1", { after: ["p2"] }), part("p2")], /earlier/)
  no([part("p1", { after: ["p9"] })], /earlier/)
  no([part("p1"), part("p1")], /twice/)
  no([part("p1", { own: ["com.apple.mail"], for: ["ben", "chi"] })], /exactly one/)
  no([part("p1", { own: ["com.apple.mail"] })], /exactly one/)
  no([part("p1", { own: [], for: ["ben"] })], /names what it needs/)
  no([part("p1", { for: [] })], /nobody/)
  no([part("p1", { minutes: 0 })], /minutes/)
  no([part("p1", { minutes: limits.list.partMinutes + 1 })], /minutes/)
  r.refused("person", "ana", { kind: "list.made", list: "l1", v: 1, parts: [{ ...part("p1"), words: "Buy" } as Part] }, /sense/)
  r.refused("person", "ana", made([part("p1")], 2), /no such list/)
  r.put("person", "ana", made(Array.from({ length: 50 }, (_, i) => part(`p${i}`, { after: i ? [`p${i - 1}`] : [] }))))
})

test("the form: a changed part with its old id is refused, with a new one taken; one open list for each asker, and no id of a step", () => {
  const r = room()
  r.put("person", "ana", made([part("p1"), part("p2")]))
  r.refused("person", "ana", made([part("p1", { minutes: 45 }), part("p2")], 2), /new id/)
  r.refused("person", "ana", made([part("p1"), part("p2")], 3), /next version/)
  r.refused("person", "ben", made([part("p1")], 2), /isn't theirs/)
  r.put("person", "ana", made([part("p3", { minutes: 45 }), part("p2")], 2))
  assert.deepEqual(r.state.lists.l1!.order, ["p3", "p2"])
  r.refused("person", "ana", made([part("p1")], 1, "l2"), /one list at a time/i)
  r.put("person", "ben", made([part("p1")], 1, "l2"))
  const asked = r.ask("chi")
  r.refused("person", "chi", made([part("p1")], 1, asked), /id is taken/)
  r.refused("pact", "chi", r.asking(step("l2")), /id is taken/)
})

// ---------- One at a time ----------

test("one at a time: the second to take a part is refused, and an old, a borrowed or a second hand-in", () => {
  const l = new Listed([part("p1")])
  const old = l.take("ben")
  l.r.refused("pact", "chi", { kind: "part.taken", list: "l1", part: "p1" }, /isn't open/)
  l.r.put("pact", "ben", { kind: "part.back", list: "l1", part: "p1", taken: old, why: "back" })
  const taken = l.take("chi")
  const hand = (taken: string): RoomBody => ({ kind: "part.done", list: "l1", part: "p1", taken, result: fingerprint, ai: "claude" })
  l.r.refused("pact", "ben", hand(old), /taking is over/, { at: l.r.now + HOUR })
  l.r.refused("pact", "ben", hand(taken), /Someone else/)
  l.done("chi", taken)
  l.r.refused("pact", "chi", hand(taken), /taking is over/)
})

// ---------- Settled, and gone wrong ----------

test("settled: right by another opens the next part; right and then wrong is disputed until it is used", () => {
  const l = new Listed([part("p1"), part("p2", { after: ["p1"] }), part("p3", { from: 3_000_000 })])
  const is = (id: string, at = l.r.now) => whereIs(l.list, id, at)
  assert.equal(is("p2"), "waiting")
  assert.equal(is("p3", 2_999_999), "waiting")
  assert.equal(is("p3", 3_000_000), "open")
  l.r.refused("pact", "chi", { kind: "part.taken", list: "l1", part: "p2" }, /isn't open/)
  const done = l.do("ben")
  assert.deepEqual([is("p1"), is("p2")], ["done", "waiting"])
  l.check("chi", done, "right")
  assert.deepEqual([is("p1"), is("p2")], ["settled", "open"])
  l.check("ana", done, "wrong")
  assert.deepEqual([is("p1"), is("p2")], ["disputed", "waiting"])
  l.r.now = 3_000_000
  const rest = [l.do("ben", "p3")]
  l.check("chi", rest[0]!, "right", "p3")
  // p2 can't be done while what it waits for is disputed, so a new list leaves it out
  l.r.put("person", "ana", made([part("p1"), part("p3", { from: 3_000_000 })], 2), { at: 3_000_000 })
  const end: RoomBody = { kind: "list.ended", list: "l1", outcome: "done", from: [done, rest[0]!], result: fingerprint }
  l.r.refused("pact", "ana", end, /Not all/, { at: 3_000_000 })
  l.r.put("person", "ana", { kind: "part.used", list: "l1", part: "p1", done }, { at: 3_000_000 })
  assert.equal(is("p1"), "settled")
  l.r.put("pact", "ana", end, { at: 3_000_000 })
})

test("settled: anyone can still say after the list has ended, and nothing opens again", () => {
  const l = new Listed([part("p1")])
  const done = l.do("ben")
  l.check("chi", done, "right")
  l.r.put("pact", "ana", { kind: "list.ended", list: "l1", outcome: "done", from: [done], result: fingerprint })
  l.r.refused("pact", "chi", { kind: "part.taken", list: "l1", part: "p1" }, /ended/)
  l.check("ana", done, "wrong")
  assert.equal(whereIs(l.list, "p1", l.r.now), "disputed")
})

test("gone wrong: it is open again, and whoever got it wrong is refused", () => {
  const l = new Listed([part("p1")])
  const done = l.do("ben")
  l.check("chi", done, "wrong")
  assert.equal(whereIs(l.list, "p1", l.r.now), "open")
  assert.deepEqual([mayDo(l.list, "p1", "ben"), mayDo(l.list, "p1", "chi")], [false, true])
  l.r.refused("pact", "ben", { kind: "part.taken", list: "l1", part: "p1" }, /isn't theirs/)
  l.r.refused("person", "ana", { kind: "part.checked", list: "l1", part: "p1", done, how: "person", found: "right", why: fingerprint }, /nothing to check/)
  l.do("chi")
})

test("gone wrong: the asker, and only they, can still use what was said to be wrong", () => {
  const l = new Listed([part("p1")])
  const done = l.do("ben")
  l.check("chi", done, "wrong")
  const used: RoomBody = { kind: "part.used", list: "l1", part: "p1", done }
  l.r.refused("pact", "ana", used, /Only the person/)
  l.r.refused("person", "ben", used, /isn't theirs/)
  const taken = l.take("chi")
  l.r.refused("person", "ana", used, /nothing to use/)
  l.r.put("pact", "chi", { kind: "part.back", list: "l1", part: "p1", taken, why: "back" })
  l.r.put("person", "ana", used)
  assert.equal(whereIs(l.list, "p1", l.r.now), "settled")
  assert.equal(l.list.parts.p1!.done!.by, "ben")
  assert.equal(l.list.parts.p1!.checks.chi!.found, "wrong")
})

test("who checks: whoever helps and has checked least, then who offered first, the asker last, never who did it", () => {
  const l = new Listed([part("p1"), part("p2")], ["ben", "chi", "dee"])
  const one = l.do("ben")
  assert.deepEqual(checkers(l.list, "p1"), ["chi", "dee", "ana"])
  l.check("chi", one, "right")
  l.do("ben", "p2")
  assert.deepEqual(checkers(l.list, "p2"), ["dee", "chi", "ana"])
})

// ---------- Leaving ----------

test("leaving frees what they had and keeps what they finished; the asker leaving stops the list", () => {
  const l = new Listed([part("p1"), part("p2")])
  l.do("ben")
  l.take("ben", "p2")
  l.r.leave("ben")
  assert.deepEqual(l.list.helpers, ["chi"])
  assert.equal(whereIs(l.list, "p1", l.r.now), "done")
  assert.equal(whereIs(l.list, "p2", l.r.now), "open")
  l.take("chi", "p2")
  l.r.put("person", "chi", { kind: "help.ended", list: "l1" })
  assert.equal(whereIs(l.list, "p2", l.r.now), "open")
  l.r.leave("ana")
  assert.equal(l.list.ended, "stopped")
})

// ---------- Filling the record ----------

test("filling the record: three takings, fifty versions and ten offers, and no more", () => {
  const l = new Listed([part("p1")], [])
  for (let i = 0; i < limits.list.offers; i++) {
    l.offer("ben")
    l.r.put("person", "ben", { kind: "help.ended", list: "l1" })
  }
  l.r.refused("person", "ben", { kind: "help.offered", list: "l1" }, new RegExp(`offered ${limits.list.offers} times`))
  l.offer("chi")
  for (let i = 0; i < limits.list.takings; i++) l.r.put("pact", "chi", { kind: "part.back", list: "l1", part: "p1", taken: l.take("chi"), why: "back" })
  l.r.refused("pact", "chi", { kind: "part.taken", list: "l1", part: "p1" }, /isn't theirs/)
  assert.equal(mayDo(l.list, "p1", "chi"), false)
  for (let v = 2; v <= limits.list.versions; v++) l.r.put("person", "ana", made([part("p1")], v))
  l.r.refused("person", "ana", made([part("p1")], limits.list.versions + 1), /changed no more/)
})

test("filling the record: a full one takes nothing new, and whatever belongs to a part that somebody has", () => {
  const l = new Listed([part("p1"), part("p2"), part("p3")], ["ben", "chi"])
  const one = l.take("ben"), two = l.take("chi", "p2")
  const head = l.r.state.heads[l.r.state.n]!
  const fill = () => {
    l.r.state.heads[limits.entries] = l.r.state.heads[l.r.state.n]!
    l.r.state.n = limits.entries
  }
  fill()
  l.r.refused("person", "ben", made([part("p1")], 1, "l2"), /full/)
  l.r.refused("person", "ana", made([part("p1"), part("p2"), part("p3")], 2), /full/)
  l.r.refused("person", "dee", { kind: "help.offered", list: "l1" }, /full/)
  l.r.refused("pact", "ben", { kind: "part.taken", list: "l1", part: "p3" }, /full/)
  const done = l.done("ben", one)
  fill()
  l.check("chi", done, "right")
  fill()
  l.r.put("pact", "chi", { kind: "part.back", list: "l1", part: "p2", taken: two, why: "back" })
  fill()
  l.r.put("person", "ana", { kind: "part.used", list: "l1", part: "p1", done })
  fill()
  l.r.put("person", "ana", { kind: "list.ended", list: "l1", outcome: "stopped", from: [], result: fingerprint })
  assert.notEqual(head, l.r.state.heads[l.r.state.n])
})

test("what belongs to a part that somebody has is taken after the room's time, and nothing new", () => {
  const l = new Listed([part("p1"), part("p2")])
  const taken = l.take("ben")
  const at = l.r.state.terms!.until + HOUR
  l.r.refused("pact", "chi", { kind: "part.taken", list: "l1", part: "p2" }, /time is over/, { at })
  l.r.put("pact", "ben", { kind: "part.done", list: "l1", part: "p1", taken, result: fingerprint, ai: "claude" }, { at })
})

// ---------- A Mac that is taken out ----------

test("a Mac taken out: its part is open again, its answer isn't taken, and its right is gone only where nothing is settled", () => {
  const l = new Listed([part("p1"), part("p2"), part("p3")], ["ben", "chi", "dee"])
  l.r.put("person", "ben", { kind: "device.added", device: { id: "ben-mini", name: "Mac", key: keys(100).key } })
  const settled = l.do("chi"), disputed = l.do("chi", "p2")
  l.check("ben", settled, "right")
  l.check("ben", disputed, "right", "p2")
  l.check("dee", disputed, "wrong", "p2")
  const taken = l.take("ben", "p3")
  const before = who("ben").p.secret
  // a phone that goes takes nothing with it
  l.r.put("person", "ben", { kind: "device.added", device: { id: "ben-phone", name: "Phone", key: keys(101).key } })
  l.r.put("person", "ben", { kind: "device.removed", device: "ben-phone" })
  assert.equal(whereIs(l.list, "p3", l.r.now), "taken")
  l.r.put("person", "ben", { kind: "device.removed", device: "ben-mini", pact: keys(102).key })
  assert.equal(whereIs(l.list, "p3", l.r.now), "open")
  const hand: RoomBody = { kind: "part.done", list: "l1", part: "p3", taken, result: fingerprint, ai: "claude" }
  l.r.refused("pact", "ben", hand, /signed/, { secret: before })
  l.r.refused("pact", "ben", hand, /taking is over/, { secret: keys(102).secret })
  assert.deepEqual(Object.keys(l.list.parts.p1!.checks), ["ben"])
  // Dee's "wrong" stands alone on the other one now, so it is back on the list
  assert.equal(whereIs(l.list, "p2", l.r.now), "open")
  assert.deepEqual(Object.keys(l.list.parts.p2!.spoiled![0]!.checks), ["dee"])
  assert.deepEqual(l.list.helpers, ["ben", "chi", "dee"])
})

// ---------- A part of the record ----------

test("a part of it: one list's entries pass alone and give the same state, and what isn't shown is counted", () => {
  const l = new Listed([part("p1"), part("p2")])
  const asked = l.r.ask("chi")
  const done = l.do("ben")
  l.r.put("person", "ben", made([part("q1")], 1, "l2"))
  l.r.answer("ben", asked, true)
  l.check("chi", done, "right")
  l.do("chi", "p2")
  const shown = partOf(l.r.entries, ["l1"])
  const found = rooms.checkList(shown, ["l1"])
  assert.ok(typeof found !== "string", String(found))
  assert.deepEqual(found.state.lists.l1, l.r.state.lists.l1)
  assert.equal(found.state.lists.l2, undefined)
  // the question, its answer and Ben's list
  assert.equal(found.missing, 3)
  assert.equal(whereIs(found.state.lists.l1!, "p2", l.r.now), "done")
  const text = JSON.stringify(shown)
  assert.ok(!text.includes("q1") && !text.includes("step.asked"))
  assert.equal(rooms.checkList(shown, ["l9"]), "rule")
  assert.equal(rooms.checkList(shown.filter((_, i) => i !== 6), ["l1"]), "link")
  assert.equal(rooms.checkList(partOf(l.r.entries, ["l2"]), ["l1", "l2"]), "rule")
  // and a step's proof shows nothing of the lists
  const step = partOf(l.r.entries, [asked])
  assert.ok(!JSON.stringify(step).includes("list.made") && !JSON.stringify(step).includes("part.done"))
  const told = checkStep(step, [asked])
  assert.ok(typeof told !== "string", String(told))
})

// ---------- Size ----------

test("50 parts and 12 people: under 300 entries, and the next one is checked in under 10 ms", () => {
  const helpers = NAMES.slice(1)
  const l = new Listed(Array.from({ length: 50 }, (_, i) => part(`p${i}`, { after: i ? [`p${i - 1}`] : [] })), helpers, NAMES)
  const done: string[] = []
  for (let i = 0; i < 50; i++) {
    const doer = helpers[i % helpers.length]!
    done.push(l.do(doer, `p${i}`))
    l.check(helpers[(i + 1) % helpers.length]!, done[i]!, "right", `p${i}`)
  }
  const end = l.r.event("pact", "ana", { kind: "list.ended", list: "l1", outcome: "done", from: done, result: fingerprint })
  const times = Array.from({ length: 5 }, () => {
    const before = performance.now()
    assert.equal(rooms.acceptsRoom(l.r.state, end, l.r.now), null)
    return performance.now() - before
  })
  assert.ok(l.r.entries.length + 1 < 300, `${l.r.entries.length + 1} entries`)
  assert.ok(Math.min(...times) < 10, `checked in ${Math.min(...times)} ms`)
  console.log(`${l.r.entries.length + 1} entries, the next checked in ${Math.min(...times).toFixed(2)} ms`)
})

// ---------- What a Mac that is taken out had said ----------

/** Dee's second Mac is lost, and with it Dee's Pact key. Dee takes it out. */
const second = (l: Listed, n = "dee") => l.r.put("person", n, { kind: "device.added", device: { id: `${n}-mini`, name: "Mac", key: keys(100).key } })
const out = (l: Listed, n = "dee") => l.r.put("person", n, { kind: "device.removed", device: `${n}-mini`, pact: keys(102).key })

test("a Mac taken out: what its wrong threw out is there again for somebody else, and who did it isn't barred", () => {
  const l = new Listed([part("p1")], ["ben", "chi", "dee"])
  second(l)
  const done = l.do("ben")
  l.r.put("pact", "dee", l.checked(done, "wrong", "read"))
  out(l)
  assert.equal(whereIs(l.list, "p1", l.r.now), "done")
  assert.equal(l.list.parts.p1!.done!.hash, done)
  assert.deepEqual(l.list.parts.p1!.checks, {})
  assert.equal(mayDo(l.list, "p1", "ben"), true)
  l.check("chi", done, "right")
  assert.equal(whereIs(l.list, "p1", l.r.now), "settled")
})

test("a Mac taken out: what it threw out comes back over somebody who has only taken the part, and not over a newer result", () => {
  for (const handed of [false, true]) {
    const l = new Listed([part("p1")], ["ben", "chi", "dee"])
    second(l)
    const done = l.do("ben")
    l.check("dee", done, "wrong")
    const taken = l.take("chi")
    const newer = handed ? l.done("chi", taken) : undefined
    out(l)
    assert.equal(l.list.parts.p1!.done!.hash, newer ?? done)
    assert.equal(l.list.parts.p1!.taken, undefined)
    assert.equal(mayDo(l.list, "p1", "ben"), true)
  }
})

test("a Mac taken out: where only a wrong is left once its right is gone, the part is open again", () => {
  const l = new Listed([part("p1")], ["ben", "chi", "dee"])
  second(l)
  const done = l.do("ben")
  l.r.put("pact", "dee", l.checked(done, "right", "read"))
  l.check("chi", done, "wrong")
  out(l)
  assert.equal(whereIs(l.list, "p1", l.r.now), "open")
  assert.equal(mayDo(l.list, "p1", "ben"), false)
  l.do("chi")
})

test("a Mac can still be taken out after the room is closed or over, and then its key checks nothing", () => {
  for (const how of ["closed", "over"] as const) {
    const l = new Listed([part("p1")], ["ben", "chi", "dee"])
    second(l)
    const taken = l.take("ben")
    if (how === "closed") l.r.put("person", "ana", { kind: "room.closed", outcome: "done" })
    else l.r.now = l.r.state.terms!.until + HOUR
    const done = l.done("ben", taken)
    const before = who("dee").p.secret
    out(l)
    l.r.refused("pact", "dee", l.checked(done, "right", "read"), /signed/, { secret: before })
  }
})

test("who checks: a check that said wrong counts too", () => {
  const l = new Listed([part("p1"), part("p2")], ["ben", "chi", "dee"])
  l.check("chi", l.do("ben"), "wrong")
  l.do("ben", "p2")
  assert.deepEqual(checkers(l.list, "p2"), ["dee", "chi", "ana"])
})

// ---------- What one person can make another Mac hold ----------

test("one person makes a list or a new version 200 times in a room, and takes parts 200 times", () => {
  const l = new Listed([part("p1")], ["ben", "chi"])
  const stop = (list: string) => l.r.put("person", "chi", { kind: "list.ended", list, outcome: "stopped", from: [], result: fingerprint })
  for (let i = 0; i < limits.list.perPerson - 1; i++) {
    l.r.put("person", "chi", made([part("p1")], 1, `m${i}`))
    stop(`m${i}`)
  }
  l.r.put("person", "chi", made([part("p1")], 1, "last"))
  l.r.refused("person", "chi", made([part("p1")], 2, "last"), /as many lists/)
  stop("last")
  l.r.refused("person", "chi", made([part("p1")], 1, "more"), /as many lists/)
  // and everybody else still can
  l.r.put("person", "ben", made([part("p1")], 1, "bens"))

  // an asker who takes their own parts, with new ids each time round
  let v = 1, ids: string[] = []
  for (let i = 0; i < limits.list.perPerson; i++) {
    if (i % 30 === 0) {
      ids = Array.from({ length: 10 }, (_, k) => `q${i}-${k}`)
      l.r.put("person", "ana", made(ids.map(id => part(id)), ++v))
    }
    const id = ids[Math.floor((i % 30) / 3)]!
    l.r.put("pact", "ana", { kind: "part.back", list: "l1", part: id, taken: l.take("ana", id), why: "back" })
  }
  l.r.put("person", "ana", made([part("z")], ++v))
  l.r.refused("pact", "ana", { kind: "part.taken", list: "l1", part: "z" }, /as many parts/)
  l.take("chi", "z")
})

test("list.ended holds nothing but hashes, and no more of them than a list has parts", () => {
  const l = new Listed()
  const stopped = (from: string[]): RoomBody => ({ kind: "list.ended", list: "l1", outcome: "stopped", from, result: fingerprint })
  l.r.refused("person", "ana", stopped(["Ben never helps"]), /sense/)
  l.r.refused("person", "ana", stopped(["a".repeat(65)]), /sense/)
  l.r.refused("person", "ana", stopped(Array(limits.list.parts + 1).fill(fingerprint)), /sense/)
  l.r.put("person", "ana", stopped(Array(limits.list.parts).fill(fingerprint)))
})

test("the form: after, for and own have a most, and a part waits for another once", () => {
  const r = room()
  const no = (parts: Part[], pattern: RegExp) => r.refused("person", "ana", made(parts), pattern)
  no([part("p1"), part("p2", { after: ["p1", "p1"] })], /once/)
  no([part("p1"), part("p2", { after: Array(limits.list.parts + 1).fill("p1") })], /sense/)
  no([part("p1", { for: Array.from({ length: limits.people + 1 }, (_, i) => `x${i}`) })], /sense/)
  no([part("p1", { own: Array(limits.list.places + 1).fill("mail.example"), for: ["ben"] })], /sense/)
  r.put("person", "ana", made([part("p1", { own: Array.from({ length: limits.list.places }, (_, i) => `s${i}.example`), for: ["ben"] }), part("p2", { for: NAMES })]))
})

test("part.taken: the Mac it names is one of the person's own", () => {
  const l = new Listed([part("p1")])
  const on = (mac: string): RoomBody => ({ kind: "part.taken", list: "l1", part: "p1", mac })
  l.r.refused("pact", "ben", on(who("ana").device), /Mac of theirs/)
  l.r.refused("pact", "ben", on("no-such-mac"), /Mac of theirs/)
  l.r.put("person", "ben", { kind: "device.added", device: { id: "ben-phone", name: "Phone", key: keys(101).key } })
  l.r.refused("pact", "ben", on("ben-phone"), /Mac of theirs/)
  l.r.put("person", "ben", { kind: "device.added", device: { id: "ben-mini", name: "Mac", key: keys(100).key } })
  l.r.put("pact", "ben", on("ben-mini"))
})

// ---------- Four rules of the table ----------

test("a part that is for somebody is only theirs to take, the asker's too", () => {
  const l = new Listed([part("p1", { for: ["ben"] })])
  for (const n of ["ana", "chi"]) l.r.refused("pact", n, { kind: "part.taken", list: "l1", part: "p1" }, /isn't theirs/)
  l.take("ben")
})

test("each person checks a result once", () => {
  const l = new Listed()
  const done = l.do("ben")
  l.check("chi", done, "right")
  l.r.refused("person", "chi", l.checked(done, "wrong", "person"), /already checked/)
})

test("giving a part back names the taking that holds", () => {
  const l = new Listed()
  const back = (taken: string): RoomBody => ({ kind: "part.back", list: "l1", part: "p1", taken, why: "back" })
  const old = l.take("ben")
  l.r.put("pact", "ben", back(old))
  const taken = l.take("ben")
  l.r.refused("pact", "ben", back(old), /taking is over/)
  l.r.put("pact", "ben", back(taken))
})

test("a part is used once", () => {
  const l = new Listed()
  const used: RoomBody = { kind: "part.used", list: "l1", part: "p1", done: l.do("ben") }
  l.r.put("person", "ana", used)
  l.r.refused("person", "ana", used, /used already/)
})

test("the form: a place of an own part is a whole name, never an ending", () => {
  const r = room()
  const own = (name: string) => made([part("p1", { own: [name], for: ["ben"] })])
  for (const name of ["com", "com.", ".com", "example"]) r.refused("person", "ana", own(name), /whole name/)
  for (const name of ["www.com", "mail.example", "com.apple.Mail"]) assert.equal(r.why("person", "ana", own(name)), null, name)
})

// ---------- The proof of a list ----------

test("a list's proof: what was signed is told, results are compared with their fingerprints, and a changed one is caught", () => {
  const l = new Listed([part("p1"), part("p2")])
  const done = l.do("ben")
  l.check("chi", done, "right")
  const proof = { pact: 1 as const, lists: ["l1"], room: partOf(l.r.entries, ["l1"]) }
  const plain = listSays(proof)
  assert.ok(plain.ok, plain.lines.join(" "))
  assert.ok(plain.lines.includes("2 parts, 1 settled. The list hasn't ended.") && plain.lines.includes("1 checked by somebody else."), plain.lines.join(" "))
  assert.ok(plain.lines.at(-1)!.startsWith("The file holds no words"))
  // only what was handed in fits its fingerprint
  assert.ok(listSays({ ...proof, results: { [done]: { contents: "x", salt } } }).ok)
  assert.deepEqual(listSays({ ...proof, results: { [done]: { contents: "y", salt } } }), { ok: false, lines: ["A result is not what was handed in."] })
  assert.equal(listSays({ ...proof, results: { ["0".repeat(64)]: { contents: "x", salt } } }).ok, false)
  assert.equal(listSays({ ...proof, lists: ["l9"] }).ok, false)
  assert.equal(listSays({ ...proof, room: proof.room.filter((_, i) => i !== 3) }).ok, false)
  assert.deepEqual(verdict(proof), plain)
})
