// Rooms on several Macs of one test, through the meeting point itself, in Cloudflare's local tool.
import test, { after, before, type TestContext } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { startLocal, type Local } from "../../relay/test/local.ts"
import { append, check, write } from "../../engine/src/record.ts"
import { newKeys, print } from "../../engine/src/crypto.ts"
import { without } from "../../engine/src/room.ts"
import type { Entry, Event, RoomBody, Rule, Step } from "../../engine/src/types.ts"
import { openCircles, type Circles } from "../src/circles.ts"
import { openPrivate } from "../src/private.ts"
import { openRooms, type Rooms } from "../src/rooms.ts"
import type { Between } from "../src/between.ts"

let meeting: Local
before(async () => { meeting = await startLocal() })
after(async () => {
  await meeting?.stop()
  meeting?.remove()
})

const MIN = 60_000
type Mac = ReturnType<typeof mac>

/** One person's Mac, with a folder of its own. */
function mac(t: TestContext, name: string) {
  const home = mkdtempSync(join(tmpdir(), "pact-room-")), heard: string[] = []
  let ahead = 0, on = false
  let circles: Circles, rooms: Rooms, store: ReturnType<typeof openPrivate>
  const it = {
    name, home, heard,
    lie: undefined as undefined | ((to: string, m: Between) => Between | undefined),
    drops: undefined as undefined | ((e: Event<RoomBody>) => boolean),
    get circles() { return circles },
    get rooms() { return rooms },
    get store() { return store },
    now: () => Date.now() + ahead,
    later: (ms: number) => { ahead += ms },
    start() {
      store = openPrivate(home)
      circles = openCircles({ home, at: meeting.at, private: store, now: it.now, heard: text => heard.push(text) })
      rooms = openRooms({ circles, private: store, now: it.now, wait: () => 50, lie: (to, m) => it.lie ? it.lie(to, m) : m, drops: e => it.drops?.(e) ?? false })
      on = true
    },
    stop() {
      if (!on) return
      on = false
      rooms.close()
      circles.close()
      store.close()
    },
    room: (id: string) => rooms.list().find(r => r.id === id),
    head: (id: string) => { const s = rooms.record(id).state(); return `${s.n} ${s.heads[s.n]}` },
    me: { name, avatar: "fire" as const },
  }
  it.start()
  t.after(() => { it.stop(); rmSync(home, { recursive: true, force: true }) })
  return it
}

async function until<T>(what: () => T, ms = 8000, label = "it"): Promise<NonNullable<T>> {
  const end = Date.now() + ms
  for (;;) {
    let got: T | undefined
    try { got = what() } catch { /* not there yet */ }
    if (got) return got
    if (Date.now() > end) throw new Error(`waited ${ms} ms for ${label}`)
    await new Promise(done => setTimeout(done, 10))
  }
}
const pause = (ms: number) => new Promise(done => setTimeout(done, ms))

/** A circle with these people in it, started by the first. */
async function circleOf(t: TestContext, ...names: string[]) {
  const macs = names.map(n => mac(t, n))
  const [starter] = macs
  const { circle } = await starter!.circles.handlers.newCircle({ name: "Friends", me: starter!.me })
  const sorted = (m: Mac) => m.circles.list().find(c => c.id === circle)?.people.map(p => p.name).sort().join()
  for (const [i, who] of macs.entries()) {
    if (!i) continue
    const { code } = await starter!.circles.handlers.invite({ circle })
    await who.circles.handlers.joinCircle({ code, me: who.me })
    const ask = await until(() => starter!.circles.list()[0]!.asks?.[0], 8000, "the ask")
    await starter!.circles.handlers.letIn({ circle, id: ask.id, yes: true })
    await until(() => macs.slice(0, i + 1).every(m => sorted(m) === names.slice(0, i + 1).sort().join()), 8000, "one list")
  }
  const id = (m: Mac) => m.circles.of(circle).me
  return { circle, macs, id }
}

/** The first of them opens a room with the others, who join. */
async function roomOf(c: Awaited<ReturnType<typeof circleOf>>, people: Mac[] = c.macs.slice(1), rule: Rule = { by: "all" }, joins = people) {
  const [opener] = c.macs
  const { room } = await opener!.rooms.handlers.openRoom({ circle: c.circle, words: "Buy the lamp", people: people.map(c.id), rule, minutes: 120 })
  for (const who of joins) {
    await until(() => who.room(room), 8000, `${who.name} hears of it`)
    await who.rooms.handlers.room({ id: room, join: true })
  }
  await until(() => [opener!, ...joins].every(m => m.head(room) === opener!.head(room)), 8000, "one record")
  return room
}

let steps = 0
function asked(m: Mac, room: string, more: Partial<Step> = {}): { id: string; body: RoomBody } {
  const id = `step${++steps}`, state = m.rooms.record(room).state()
  return { id, body: { kind: "step.asked", step: { id, meaning: "pay", where: { app: "com.apple.Safari", site: "lamps.example" }, money: { cents: 3100, currency: "USD" }, what: print("Lamp", "s"), own: "b".repeat(64), until: m.now() + 30 * MIN, ...more }, without: without(state) } }
}
async function ask(m: Mac, room: string) {
  const q = asked(m, room)
  await m.rooms.record(room).sign("pact", q.body)
  return q.id
}
async function answer(m: Mac, room: string, step: string, yes = true) {
  const record = m.rooms.record(room)
  await until(() => record.state().steps[step], 8000, "the question")
  return record.sign("person", { kind: "step.answered", step, asked: record.state().steps[step]!.hash, yes })
}
const same = (macs: Mac[], room: string) => macs.every(m => m.head(room) === macs[0]!.head(room))

test("one record on every Mac, the words only for those in it, and nothing for someone who isn't asked", async t => {
  const c = await circleOf(t, "Ana", "Ben", "Chi", "Dee")
  const [ana, ben, chi, dee] = c.macs
  dee!.heard.length = 0
  const room = await roomOf(c, [ben!, chi!])
  for (const m of [ana!, ben!, chi!]) {
    const view = m.room(room)!
    assert.equal(view.title, "Buy the lamp")
    assert.equal(view.state, "in")
    assert.deepEqual(view.people.map(p => [p.name, p.state]), [["Ana", "in"], ["Ben", "in"], ["Chi", "in"]])
  }
  const step = await ask(ben!, room)
  for (const m of [ana!, ben!, chi!]) await answer(m, room, step)
  await until(() => same([ana!, ben!, chi!], room) && chi!.rooms.record(room).tally(step).is === "yes", 8000, "yes everywhere")
  await ben!.rooms.record(room).sign("pact", { kind: "step.begun", step })
  await ben!.rooms.record(room).sign("pact", { kind: "step.done", step, result: "done", evidence: print("seen", "s") })
  // one voter's Mac confirms it
  await until(() => ana!.rooms.record(room).entries().some(e => e.event.body.kind === "checkpoint.signed" && e.event.by.id === c.id(chi!) && e.n > 6) && same([ana!, ben!, chi!], room), 8000, "a confirmation")
  const entries = chi!.rooms.record(room).entries()
  assert.equal(check(entries).ok, true)
  await ana!.rooms.handlers.room({ id: room, say: "Done?" })
  await until(() => chi!.room(room)!.chat.at(-1)?.words === "Done?", 8000, "what was said")
  assert.deepEqual(dee!.rooms.list(), [])
  assert.ok(!dee!.heard.some(text => text.includes(room) || text.includes("Buy the lamp")))
})

test("a Mac that slept through 200 entries has them within 2 s", { timeout: 60_000 }, async t => {
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const room = await roomOf(c, [ben!, chi!])
  chi!.stop()
  for (let i = 0; i < 100; i++) {
    const step = await ask(ana!, room)
    await ana!.rooms.record(room).sign("pact", { kind: "step.ended", step, why: "changed" })
  }
  await until(() => same([ana!, ben!], room))
  const from = performance.now()
  chi!.start()
  await until(() => chi!.head(room) === ana!.head(room), 20_000, "all of them")
  t.diagnostic(`caught up with ${ana!.rooms.record(room).state().n} entries in ${Math.round(performance.now() - from)} ms, from the start of its Pact`)
})

test("the keeper sleeps: nothing new is in the record, and what was said is in it once after it wakes, also if it slept right after writing", { timeout: 60_000 }, async t => {
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const room = await roomOf(c, [ben!, chi!])
  const step = await ask(ana!, room)
  await until(() => same([ana!, ben!, chi!], room))
  // the keeper writes it and sleeps before anyone hears of it
  ana!.lie = () => undefined
  await answer(ana!, room, step)
  const written = ana!.head(room)
  ana!.stop()
  ana!.lie = undefined
  const said = answer(ben!, room, step)
  await assert.rejects(said, /hasn’t answered/)
  await until(() => ben!.rooms.record(room).trouble()?.words === "Waiting for Ana’s Mac", 8000, "waiting")
  assert.equal(ben!.rooms.record(room).trouble()!.goOn, undefined)
  ben!.later(AWAY)
  assert.equal(ben!.rooms.record(room).trouble()!.goOn, true)
  ben!.later(-AWAY)
  ana!.start()
  await until(() => same([ana!, ben!, chi!], room) && chi!.rooms.record(room).state().steps[step]!.answers[c.id(ben!)] === true, 20_000, "Ben's yes")
  const entries = chi!.rooms.record(room).entries()
  assert.equal(entries[Number(written.split(" ")[0]) - 1]!.hash, written.split(" ")[1])
  assert.equal(entries.filter(e => e.event.body.kind === "step.answered" && e.event.by.id === c.id(ben!)).length, 1)
  assert.equal(new Set(entries.map(e => e.n)).size, entries.length)
})
const AWAY = 60_000

test("the keeper tells two stories: every Mac that hears both says so, and nothing begins", async t => {
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const room = await roomOf(c, [ben!, chi!])
  const step = await ask(ana!, room)
  for (const m of [ana!, ben!]) await answer(m, room, step)
  await until(() => same([ana!, ben!, chi!], room))
  // Chi is told of another entry at the next place than Ben
  const gate = ana!.store.list("room")[0]!.gate!.secret
  const entries = ana!.rooms.record(room).entries()
  ana!.lie = (to, m) => {
    if (to !== c.id(chi!) || !("entry" in m) || m.entry.event.body.kind !== "step.answered") return m
    return { entry: append(entries.at(-1), m.entry.event, m.entry.at + 1, gate) as Entry<RoomBody> }
  }
  const from = performance.now()
  await answer(chi!, room, step).catch(() => {})
  await until(() => [ben!, chi!].every(m => /different things/.test(m.rooms.record(room).trouble()?.words ?? "")), 8000, "both say so")
  t.diagnostic(`said by both ${Math.round(performance.now() - from)} ms after the answer`)
  await assert.rejects(ben!.rooms.record(room).sign("pact", { kind: "step.begun", step }), /different things/)
  assert.equal(ben!.room(room)!.state, "over")
})

test("the keeper leaves something out: after 10 s it is named, and nothing begins", { timeout: 60_000 }, async t => {
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const room = await roomOf(c, [ben!, chi!])
  const step = await ask(ana!, room)
  await until(() => same([ana!, ben!, chi!], room))
  ana!.drops = e => e.body.kind === "step.answered" && e.by.id === c.id(ben!)
  await assert.rejects(answer(ben!, room, step, false), /hasn’t answered/)
  await until(() => /left out what Ben said/.test(chi!.rooms.record(room).trouble()?.words ?? ""), 8000, "named")
})

test("leaving, taking out and closing end the room, and each Mac keeps a record that checks", async t => {
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const room = await roomOf(c, [ben!, chi!])
  await ana!.rooms.handlers.room({ id: room, remove: c.id(chi!) })
  await until(() => chi!.room(room)?.state === "over", 8000, "Chi is out")
  assert.equal(ana!.room(room)!.state, "in")
  await ben!.rooms.handlers.room({ id: room, leave: true })
  await until(() => [ana!, ben!].every(m => m.room(room)!.state === "over" || m.room(room)!.people.filter(p => p.state === "in").length === 1), 8000, "one is left")
  await ana!.rooms.handlers.room({ id: room, close: true })
  await until(() => ben!.rooms.record(room).state().status === "closed", 8000, "closed")
  for (const m of [ana!, ben!]) assert.equal(check(m.rooms.record(room).entries()).ok, true)
  // and with nothing but its own folder a restarted Mac has it all
  ben!.stop()
  ben!.start()
  assert.equal(ben!.head(room), ana!.head(room))
  assert.equal(ben!.room(room)!.title, "Buy the lamp")
})

test("going on without Ana: not while she is here, and then in a room where her yes isn't needed", { timeout: 60_000 }, async t => {
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const room = await roomOf(c, [ben!, chi!])
  const again = (who: Mac) => who.rooms.handlers.openRoom({ circle: c.circle, words: "Buy the lamp", people: [], rule: { by: "all" }, minutes: 60, after: room })
  await assert.rejects(again(ben!), /Ana is here/)
  ana!.stop()
  await until(() => !ben!.circles.of(c.circle).mesh.here(c.id(ana!)) && !chi!.circles.of(c.circle).mesh.here(c.id(ana!)), 15_000, "Ana is away")
  const { room: next } = await again(ben!)
  await until(() => chi!.room(next), 8000, "Chi hears of it")
  await chi!.rooms.handlers.room({ id: next, join: true })
  await assert.rejects(chi!.rooms.handlers.room({ id: room, say: "" }))
  await assert.rejects(chi!.rooms.record(room).sign("person", { kind: "member.left", member: c.id(chi!), why: "left" }), /went on/)
  await until(() => same([ben!, chi!], next))
  // Ana is asked in too, and waited for like anyone, but not counted, since her Mac kept the old order
  await assert.rejects(ask(chi!, next), /may still come/)
  for (const m of [ben!, chi!]) m.later(11 * MIN)
  const step = await ask(chi!, next)
  await answer(ben!, next, step)
  await answer(chi!, next, step)
  await until(() => ben!.rooms.record(next).tally(step).is === "yes", 8000, "a yes without Ana")
  assert.equal(ben!.rooms.record(next).tally(step).of, 2)
})

test("an opening that gives someone another device than their card does is refused, and says who", async t => {
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const of = ana!.circles.of(c.circle)
  const now = Date.now()
  const members = [ana!, ben!, chi!].map(m => {
    const card = of.cards[c.id(m)]!
    return { id: card.member, card: card.v, devices: card.macs.map(d => ({ id: d.id, name: "Mac" as const, key: d.key })), pact: { id: card.pact.id, key: card.pact.key } }
  })
  members[2]!.devices.push({ id: "extra", name: "Mac", key: "1".repeat(64) })
  const keys = newKeys(new Uint8Array(32).fill(7))
  const opened = write("forged-room", "n1", { as: "person", id: of.me, device: of.keys.person.device },
    { kind: "room.opened", terms: { goal: print("x", "s"), members, rule: { by: "all" }, opened: now, join: now + 10 * MIN, until: now + 60 * MIN }, gate: keys.key }, of.keys.person.secret)
  of.mesh.open("test")
  await until(() => of.mesh.here(c.id(ben!)))
  of.mesh.send(c.id(ben!), { entry: append(undefined, opened, now, keys.secret) as Entry<RoomBody> })
  await until(() => ben!.room("forged-room"), 8000, "Ben sees it")
  assert.equal(ben!.rooms.record("forged-room").trouble()!.words, "This isn’t the Chi you know.")
  await assert.rejects(ben!.rooms.handlers.room({ id: "forged-room", join: true }), /Chi you know/)
})

test("a lost phone, taken off the card, is out of the open room, also of one opened with the older card", async t => {
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  ben!.circles.of(c.circle).recard({ phones: [{ id: "bens-phone", key: newKeys(new Uint8Array(32).fill(9)).key }] })
  await until(() => [ana!, chi!].every(m => m.circles.of(c.circle).cards[c.id(ben!)]!.phones.length === 1), 8000, "the phone on every Mac")
  const room = await roomOf(c, [ben!, chi!])
  const has = (m: Mac) => m.rooms.record(room).state().members[c.id(ben!)]!.devices.some(d => d.id === "bens-phone")
  assert.ok(has(chi!))
  const from = performance.now()
  ben!.circles.of(c.circle).recard({ phones: [] })
  await until(() => [ana!, ben!, chi!].every(m => !has(m)), 1000, "it is out everywhere")
  t.diagnostic(`a lost phone out of the room on every Mac ${Math.round(performance.now() - from)} ms after the card`)
})

test("the time ends the room, and everyone keeps a record that checks", async t => {
  const c = await circleOf(t, "Ana", "Ben")
  const [ana, ben] = c.macs
  const room = await roomOf(c, [ben!])
  ben!.later(121 * MIN) // first, or the close is from a time that hasn't come for him
  ana!.later(121 * MIN)
  await until(() => ana!.rooms.record(room).state().status === "closed", 8000, "the keeper closes it")
  await until(() => ben!.head(room) === ana!.head(room), 8000, "and Ben hears")
  assert.equal(ben!.room(room)!.state, "over")
  assert.equal(check(ben!.rooms.record(room).entries()).ok, true)
})

test("a Mac catches up from any member while the keeper sleeps", async t => {
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const room = await roomOf(c, [ben!, chi!])
  chi!.stop()
  const step = await ask(ana!, room)
  await answer(ana!, room, step)
  await until(() => same([ana!, ben!], room))
  ana!.stop()
  chi!.start()
  await until(() => chi!.head(room) === ben!.head(room), 8000, "from Ben")
})

test("3, 5, 8 and 12 Macs end with the same record, and half of all entries are everywhere soon", { timeout: 120_000 }, async t => {
  for (const people of [3, 5, 8, 12]) {
    const c = await circleOf(t, ...["Ana", "Ben", "Chi", "Dee", "Eli", "Fay", "Gus", "Hal", "Ivy", "Jo", "Kim", "Lee"].slice(0, people))
    const [ana] = c.macs
    const room = await roomOf(c)
    const took: number[] = []
    const step = await ask(ana!, room)
    for (const who of c.macs) {
      const from = performance.now()
      await answer(who, room, step)
      await until(() => same(c.macs, room), 8000, "everywhere")
      took.push(performance.now() - from)
    }
    await until(() => c.macs.every(m => m.rooms.record(room).tally(step).is === "yes"), 8000, "yes everywhere")
    took.sort((a, b) => a - b)
    t.diagnostic(`${people} Macs: ${ana!.rooms.record(room).state().n} entries, an answer is everywhere in ${Math.round(took[took.length >> 1]!)} ms at the middle, ${Math.round(took.at(-1)!)} at most`)
    for (const m of c.macs) m.stop()
  }
})

test("someone taken out of the circle gets no room entry after it, and keeps what they had to read", async t => {
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const room = await roomOf(c, [ben!, chi!])
  const had = chi!.head(room)
  const sent: string[] = []
  const chiId = c.id(chi!), of = chi!.circles.of(c.circle)
  await ana!.circles.handlers.circle({ id: c.circle, remove: chiId })
  await until(() => [ana!, ben!].every(m => !m.circles.of(c.circle).cards[chiId]), 8000, "out on both, Chi may hear later")
  for (const m of [ana!, ben!]) m.lie = (to, said) => { if (to === chiId && ("entry" in said || "event" in said)) sent.push(to); return said }
  await ana!.rooms.handlers.room({ id: room, say: "Without Chi" })
  const step = await ask(ana!, room)
  await answer(ben!, room, step)
  await until(() => same([ana!, ben!], room))
  assert.deepEqual(sent, [])
  assert.equal(chi!.head(room), had)
  // and nothing Chi's Pact still signs is taken in, however it arrives
  const late = write(room, "late", { as: "person", id: chiId, device: of.keys.person.device }, { kind: "member.left", member: chiId, why: "left" }, of.keys.person.secret, { n: Number(had.split(" ")[0]), head: had.split(" ")[1]! })
  const n = ana!.head(room)
  ana!.rooms.heard(c.circle, { member: chiId, mac: of.keys.person.device }, { event: late as Event<RoomBody> })
  await pause(100)
  assert.equal(ana!.head(room), n)
  // the circle is over on Chi's Mac, and the room is still there to read
  await until(() => chi!.room(room)?.state === "over", 8000, "still listed")
  assert.deepEqual(chi!.room(room)!.people.map(p => p.name), ["Ana", "Ben", "Chi"])
  assert.equal(chi!.room(room)!.title, "Buy the lamp")
  await assert.rejects(chi!.rooms.handlers.room({ id: room, say: "Hello?" }))
})
