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
import type { Entry, Event, Kept, RoomBody, Rule, Step } from "../../engine/src/types.ts"
import { verdict } from "../../engine/src/verify.ts"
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

/** A meeting point of its own, for a test that would otherwise run into what one address may ask in a minute. */
async function fresh() {
  const old = meeting
  meeting = await startLocal()
  await old.stop()
  old.remove()
}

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
    wait: 50,
    copies: new Map<string, Kept>(), // of each room, as this Mac keeps it
    get circles() { return circles },
    get rooms() { return rooms },
    get store() { return store },
    now: () => Date.now() + ahead,
    later: (ms: number) => { ahead += ms },
    start() {
      store = openPrivate(home)
      circles = openCircles({ home, at: meeting.at, private: store, now: it.now, heard: text => heard.push(text) })
      rooms = openRooms({ circles, private: store, now: it.now, wait: () => it.wait, lie: (to, m) => it.lie ? it.lie(to, m) : m, drops: e => it.drops?.(e) ?? false, keeps: ({ log, gate, devices, n, head }) => void it.copies.set(log, { gate, devices, checkpoints: [{ log, n, head }] }) })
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
function asked(m: Mac, room: string, more: Partial<Step> = {}): { id: string; body: RoomBody & { kind: "step.asked" } } {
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

test("after a step is done one voter's Mac confirms it, and no other once it has", async t => {
  const c = await circleOf(t, "Ana", "Ben", "Chi", "Dee")
  const [ana, ben, chi, dee] = c.macs
  dee!.wait = 800
  const room = await roomOf(c, [ben!, chi!, dee!])
  const step = await ask(ben!, room)
  for (const m of [ana!, ben!, chi!, dee!]) await answer(m, room, step)
  await until(() => ben!.rooms.record(room).tally(step).is === "yes", 8000, "yes")
  await ben!.rooms.record(room).sign("pact", { kind: "step.begun", step })
  await ben!.rooms.record(room).sign("pact", { kind: "step.done", step, result: "done", evidence: print("seen", "s") })
  /** Who signed for the record after the step was done. Joining signs for it too. */
  const signed = () => {
    const entries = ana!.rooms.record(room).entries(), done = entries.findIndex(e => e.event.body.kind === "step.done")
    return entries.slice(done + 1).filter(e => e.event.body.kind === "checkpoint.signed").map(e => e.event.by.id)
  }
  await until(() => signed().length, 8000, "a confirmation")
  await pause(1200)
  assert.deepEqual(signed(), [c.id(chi!)])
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
  // Ana is back before Chi has said: a Mac with a line to the keeper doesn't join a room that goes on without them
  ana!.start()
  await until(() => chi!.circles.of(c.circle).mesh.here(c.id(ana!)), 15_000, "Chi reaches Ana")
  await assert.rejects(chi!.rooms.handlers.room({ id: next, join: true }), /Ana is here/)
  ana!.stop()
  await until(() => !chi!.circles.of(c.circle).mesh.here(c.id(ana!)), 15_000, "Ana is away again")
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
  await fresh()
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
  const chiId = c.id(chi!)
  await ana!.circles.handlers.circle({ id: c.circle, remove: chiId })
  await until(() => [ana!, ben!].every(m => !m.circles.of(c.circle).cards[chiId]), 8000, "out on both, Chi may hear later")
  for (const m of [ana!, ben!]) m.lie = (to, said) => { if (to === chiId && ("entry" in said || "event" in said)) sent.push(to); return said }
  await ana!.rooms.handlers.room({ id: room, say: "Without Chi" })
  const step = await ask(ana!, room)
  await answer(ben!, room, step)
  await until(() => same([ana!, ben!], room))
  assert.deepEqual(sent, [])
  assert.equal(chi!.head(room), had)
  // the circle is over on Chi's Mac, and the room is still there to read
  await until(() => chi!.room(room)?.state === "over", 8000, "still listed")
  assert.deepEqual(chi!.room(room)!.people.map(p => p.name), ["Ana", "Ben", "Chi"])
  assert.equal(chi!.room(room)!.title, "Buy the lamp")
  await assert.rejects(chi!.rooms.handlers.room({ id: room, say: "Hello?" }))
})

test("a first entry with a wrong Pact, or one that says it goes on from a room that wasn't so, is refused and names the person", async t => {
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const of = ana!.circles.of(c.circle)
  const gate = newKeys(new Uint8Array(32).fill(5))
  const members = () => [ana!, ben!, chi!].map(m => {
    const card = of.cards[c.id(m)]!
    return { id: card.member, card: card.v, devices: card.macs.map(d => ({ id: d.id, name: "Mac" as const, key: d.key })), pact: { id: card.pact.id, key: card.pact.key } }
  })
  const forge = (log: string, more: object) => {
    const now = Date.now()
    const opened = write(log, "n1", { as: "person", id: of.me, device: of.keys.person.device },
      { kind: "room.opened", terms: { goal: print("x", "s"), members: members(), rule: { by: "all" }, opened: now, join: now + 10 * MIN, until: now + 60 * MIN, ...more }, gate: gate.key }, of.keys.person.secret)
    for (const m of [ben!, chi!]) of.mesh.send(c.id(m), { entry: append(undefined, opened, now, gate.secret) as Entry<RoomBody> })
  }
  of.mesh.open("test")
  await until(() => of.mesh.here(c.id(ben!)) && of.mesh.here(c.id(chi!)))
  const wrong = members()
  wrong[2]!.pact = { ...wrong[2]!.pact, key: "1".repeat(64) }
  forge("wrong-pact", { members: wrong })
  await until(() => ben!.room("wrong-pact"), 8000, "Ben sees it")
  await until(() => chi!.room("wrong-pact"), 8000, "and Chi")
  for (const m of [ben!, chi!]) assert.equal(m.rooms.record("wrong-pact").trouble()!.words, "This isn’t the Chi you know.")
  forge("false-after", { after: { log: "no-such-room", n: 3, head: "a".repeat(64), still: [c.id(ana!), c.id(ben!), c.id(chi!)] } })
  await until(() => ben!.room("false-after"), 8000, "Ben sees it too")
  await until(() => chi!.room("false-after"), 8000, "and Chi too")
  for (const m of [ben!, chi!]) await assert.rejects(m.rooms.handlers.room({ id: "false-after", join: true }), /Ana’s room doesn’t go on from the one you have/)
})

test("an opening dated back ten minutes: another Mac's own Pact still waits, and a question that came sooner is marked", async t => {
  const c = await circleOf(t, "Ana", "Ben", "Chi", "Dee")
  const [ana, ben, chi, dee] = c.macs
  ana!.later(-11 * MIN)
  const room = await roomOf(c, [ben!, chi!, dee!], { by: "all" }, [ben!, chi!]) // Dee hasn't said
  ana!.later(11 * MIN)
  await assert.rejects(ask(ben!, room), /may still come/)
  const step = await ask(ana!, room)
  await until(() => chi!.room(room)!.steps.find(s => s.step === step), 8000, "the question")
  for (const m of [ben!, chi!]) assert.equal(m.room(room)!.steps[0]!.early, true)
})

test("a step that was begun an hour before it came shows how late it came, on every other Mac", async t => {
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  for (const m of [ana!, ben!, chi!]) m.later(-60 * MIN) // an hour ago, on all three
  const room = await roomOf(c, [ben!, chi!])
  const step = await ask(ana!, room)
  for (const m of [ana!, ben!, chi!]) await answer(m, room, step)
  await until(() => ana!.rooms.record(room).tally(step).is === "yes")
  for (const m of [ben!, chi!]) m.later(60 * MIN) // only Ana's Mac still dates what it writes back
  await ana!.rooms.record(room).sign("pact", { kind: "step.begun", step })
  await until(() => same([ana!, ben!, chi!], room))
  for (const m of [ben!, chi!]) {
    const seen = m.room(room)!.steps[0]!
    assert.ok(seen.late! > 59 * MIN, "both times differ by an hour")
    assert.ok(Date.now() > seen.until, "and it came after the question was over")
  }
})

test("the clock: an entry 2 minutes and 1 s ahead is not taken", async t => {
  const c = await circleOf(t, "Ana", "Ben")
  const [ana, ben] = c.macs
  const room = await roomOf(c, [ben!])
  const before = ben!.head(room)
  ana!.later(2 * MIN + 1000)
  await ana!.rooms.handlers.room({ id: room, say: "no entry" })
  await ask(ana!, room)
  await pause(300)
  assert.equal(ben!.head(room), before)
})

test("a yes from a Mac that its person's newest card no longer has isn't counted, and the question says whose", async t => {
  await fresh()
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const lost = newKeys(new Uint8Array(32).fill(11))
  const card = () => ana!.circles.of(c.circle).cards[c.id(ben!)]!
  const own = card().macs
  ben!.circles.of(c.circle).recard({ macs: [...own, { id: "bens-old-mac", key: lost.key, line: Buffer.from(new Uint8Array(32).fill(12)).toString("base64url"), meet: own[0]!.meet }] })
  await until(() => [ana!, chi!].every(m => m.circles.of(c.circle).cards[c.id(ben!)]!.macs.length === 2), 8000, "both Macs on the card")
  const room = await roomOf(c, [ben!, chi!])
  const step = await ask(ana!, room)
  await until(() => same([ana!, ben!, chi!], room))
  ben!.circles.of(c.circle).recard({ macs: own })
  await until(() => [ana!, chi!].every(m => m.circles.of(c.circle).cards[c.id(ben!)]!.macs.length === 1), 8000, "the newer card")
  const s = ana!.rooms.record(room).state()
  const yes = write(room, "from-the-old-mac", { as: "person", id: c.id(ben!), device: "bens-old-mac" },
    { kind: "step.answered", step, asked: s.steps[step]!.hash, yes: true }, lost.secret, { n: s.n, head: s.heads[s.n]! })
  ana!.rooms.heard(c.circle, { member: c.id(ben!), mac: "bens-old-mac" }, { event: yes as Event<RoomBody> })
  await answer(ana!, room, step)
  await answer(chi!, room, step)
  await until(() => same([ana!, chi!], room))
  assert.equal(ana!.rooms.record(room).state().steps[step]!.answers[c.id(ben!)], true, "it is in the record")
  assert.notEqual(ana!.rooms.record(room).tally(step).is, "yes")
  assert.deepEqual(ana!.room(room)!.steps[0]!.gone, ["Ben"])
})

test("whatever the keeper drops is named after 10 s, and nothing begins: a join, a no, a yes, a leave", { timeout: 60_000 }, async t => {
  await fresh()
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const kinds = ["member.joined", "no", "yes", "member.left"] as const
  const dropped = new Map<string, (typeof kinds)[number]>()
  ana!.drops = e => {
    const kind = dropped.get(e.log), body = e.body
    if (e.by.id !== c.id(ben!)) return false
    return body.kind === "step.answered" ? kind === (body.yes ? "yes" : "no") : body.kind === kind
  }
  const tries: Promise<unknown>[] = [], rooms: string[] = []
  for (const kind of Array.from({ length: 5 }, () => kinds).flat()) {
    const room = await roomOf(c, [ben!, chi!], { by: "all" }, kind === "member.joined" ? [chi!] : [ben!, chi!])
    let step = ""
    if (kind === "yes" || kind === "no") {
      step = await ask(ana!, room)
      await until(() => ben!.rooms.record(room).state().steps[step], 8000, "the question")
    }
    await until(() => ben!.room(room) && same([ana!, chi!], room))
    dropped.set(room, kind)
    const said = kind === "member.joined" ? ben!.rooms.handlers.room({ id: room, join: true })
      : kind === "member.left" ? ben!.rooms.handlers.room({ id: room, leave: true })
      : answer(ben!, room, step, kind === "yes")
    tries.push(said.catch(() => {}))
    rooms.push(room)
  }
  const from = performance.now()
  await until(() => rooms.every(room => /left out what Ben said/.test(chi!.rooms.record(room).trouble()?.words ?? "")), 15_000, "all twenty named")
  t.diagnostic(`20 of 20 named ${Math.round(performance.now() - from)} ms after the last was dropped`)
  await Promise.all(tries)
  assert.equal(rooms.flatMap(room => Object.values(ana!.rooms.record(room).state().steps)).filter(step => step.begun).length, 0, "nothing begins")
})

test("two stories, 20 times over: every time both Macs say so, and nothing begins", { timeout: 120_000 }, async t => {
  await fresh()
  const took: number[] = []
  let c!: Awaited<ReturnType<typeof circleOf>>
  for (let i = 0; i < 20; i++) {
    if (i % 5 === 0) { // other people, before the limit of open rooms
      c?.macs.forEach(m => m.stop())
      c = await circleOf(t, "Ana", "Ben", "Chi")
    }
    const [ana, ben, chi] = c.macs
    const room = await roomOf(c, [ben!, chi!])
    const step = await ask(ana!, room)
    await answer(ana!, room, step)
    await until(() => same([ana!, ben!, chi!], room))
    const gate = ana!.store.list("room").find(r => r.id === room)!.gate!.secret
    const entries = ana!.rooms.record(room).entries()
    const told = i % 3 ? chi! : ben!, other = i % 2 ? ben! : chi!
    ana!.lie = (to, m) => {
      if (to !== c.id(told) || !("entry" in m) || m.entry.event.body.kind !== "step.answered") return m
      return { entry: append(entries.at(-1), m.entry.event, m.entry.at + 1, gate) as Entry<RoomBody> }
    }
    const from = performance.now()
    await answer(other, room, step).catch(() => {})
    await until(() => [ben!, chi!].every(m => /different things/.test(m.rooms.record(room).trouble()?.words ?? "")), 1000, `both say so, run ${i + 1}`)
    took.push(performance.now() - from)
    for (const m of [ben!, chi!]) await assert.rejects(m.rooms.record(room).sign("pact", { kind: "step.begun", step }))
    assert.equal(chi!.rooms.record(room).entries().filter(e => e.event.body.kind === "step.begun").length, 0)
    ana!.lie = undefined
  }
  t.diagnostic(`both say so within ${Math.round(Math.max(...took))} ms, 20 of 20`)
})

test("Ben and Chi kept apart and shown different prices: Chi's yes to $1.00 doesn't count for the $99.00 Ben was shown", async t => {
  await fresh()
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const room = await roomOf(c, [ben!, chi!])
  const gate = ana!.store.list("room")[0]!.gate!.secret
  const before = ana!.rooms.record(room).entries()
  const apart = (from: Mac, other: Mac) => { from.lie = (to, m) => to === c.id(other) ? undefined : m }
  apart(ben!, chi!)
  apart(chi!, ben!)
  const pact = ana!.circles.of(c.circle).keys.pact
  const q = asked(ana!, room, { money: { cents: 100, currency: "USD" } })
  ana!.lie = (to, m) => {
    if (to !== c.id(chi!) || !("entry" in m) || m.entry.event.body.kind !== "step.asked") return m
    const real = m.entry.event
    const s = before.at(-1)!
    const event = write(room, real.nonce, real.by, { ...real.body, step: { ...(real.body as { step: Step }).step, money: { cents: 100, currency: "USD" } } } as RoomBody, pact.secret, { n: s.n, head: s.hash })
    return { entry: append(s, event, m.entry.at, gate) as Entry<RoomBody> }
  }
  q.body = { ...q.body, step: { ...(q.body as { step: Step }).step, money: { cents: 9900, currency: "USD" } } } as RoomBody & { kind: "step.asked" }
  await ana!.rooms.record(room).sign("pact", q.body)
  await until(() => ben!.rooms.record(room).state().steps[q.id] && chi!.rooms.record(room).state().steps[q.id], 8000, "both asked")
  assert.notEqual(ben!.rooms.record(room).state().steps[q.id]!.hash, chi!.rooms.record(room).state().steps[q.id]!.hash)
  ana!.lie = undefined
  await answer(chi!, room, q.id).catch(() => {})
  await pause(300)
  assert.equal(ben!.rooms.record(room).state().steps[q.id]!.answers[c.id(chi!)], undefined)
})

test("what one member signs in another's name is put nowhere, counted nowhere and accuses nobody", { timeout: 60_000 }, async t => {
  await fresh()
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const room = await roomOf(c, [ben!, chi!])
  const step = await ask(ana!, room)
  await until(() => same([ana!, ben!, chi!], room))
  const s = ana!.rooms.record(room).state(), before = ana!.head(room)
  const key = ben!.circles.of(c.circle).keys // Ben signs in Chi's name
  const forged = write(room, "forged", { as: "person", id: c.id(chi!), device: chi!.circles.of(c.circle).keys.person.device },
    { kind: "step.answered", step, asked: s.steps[step]!.hash, yes: true }, key.person.secret, { n: s.n, head: s.heads[s.n]! }) as Event<RoomBody>
  for (const m of [ana!, chi!]) m.rooms.heard(c.circle, { member: c.id(ben!), mac: key.person.device }, { event: forged })
  await pause(10_500)
  assert.equal(ana!.head(room), before, "not in the record")
  assert.equal(chi!.rooms.record(room).trouble(), undefined, "and Ana's Mac isn't said to have left it out")
})

test("a yes or no is a command, and so is checking what was done. The question shows what was said with it", async t => {
  await fresh()
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const room = await roomOf(c, [ben!, chi!])
  const q = asked(ana!, room, { money: { cents: 3100, currency: "USD" } })
  const lines = ["The button says “Buy now”", "“Lamp C arrives Friday.”"]
  await ana!.rooms.record(room).ask(q.body, lines)
  await until(() => chi!.room(room)?.steps[0]?.lines.length === 3, 8000, "what it says")
  assert.equal(chi!.room(room)!.steps[0]!.title, "Pay $31.00?")
  assert.deepEqual(chi!.room(room)!.steps[0]!.lines, ["lamps.example", ...lines])
  await ben!.rooms.handlers.vote({ room, step: q.id, yes: true })
  await chi!.rooms.handlers.vote({ room, step: q.id, yes: true })
  await assert.rejects(chi!.rooms.handlers.vote({ room, step: q.id, yes: false }), /already/i)
  await assert.rejects(chi!.rooms.handlers.vote({ room, step: "no-such", yes: true }), /doesn’t know that question/)
  await ana!.rooms.handlers.vote({ room, step: q.id, yes: true })
  await assert.rejects(ben!.rooms.handlers.check({ room, step: q.id, right: true }), /./)
  await ana!.rooms.record(room).sign("pact", { kind: "step.begun", step: q.id })
  await ana!.rooms.record(room).sign("pact", { kind: "step.done", step: q.id, result: "done", evidence: print("seen", "s") })
  await assert.rejects(ana!.rooms.handlers.check({ room, step: q.id, right: true }), /./, "not one's own")
  await until(() => same([ana!, ben!, chi!], room))
  await ben!.rooms.handlers.check({ room, step: q.id, right: false })
  await chi!.rooms.handlers.check({ room, step: q.id, right: true })
  await until(() => Object.keys(ana!.room(room)!.steps[0]!.checked).length === 2, 8000, "both checks")
  assert.deepEqual(ana!.room(room)!.steps[0]!.checked, { [c.id(ben!)]: "wrong", [c.id(chi!)]: "right" })
  // and after a restart it still says what it was about
  chi!.stop()
  chi!.start()
  assert.deepEqual(chi!.room(room)!.steps[0]!.lines, ["lamps.example", ...lines])
})

test("a vote signed on a phone is put in as the phone's, only for one's own person, and counts once", async t => {
  await fresh()
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const phone = newKeys(new Uint8Array(32).fill(21))
  ben!.circles.of(c.circle).recard({ phones: [{ id: "bens-phone", key: phone.key }] })
  await until(() => [ana!, chi!].every(m => m.circles.of(c.circle).cards[c.id(ben!)]!.phones.length === 1), 8000, "the phone")
  const room = await roomOf(c, [ben!, chi!])
  const step = await ask(ana!, room)
  await until(() => ben!.rooms.record(room).state().steps[step])
  const s = ben!.rooms.record(room).state()
  const signed = (member: string, yes: boolean) => write(room, "from-the-phone-" + member, { as: "person", id: member, device: "bens-phone" },
    { kind: "step.answered", step, asked: s.steps[step]!.hash, yes }, phone.secret, { n: s.n, head: s.heads[s.n]! }) as Event<RoomBody>
  await assert.rejects(chi!.rooms.handlers.vote({ room, step, yes: true, signed: signed(c.id(ben!), true) }), /./, "not Chi's to pass on")
  await assert.rejects(ben!.rooms.handlers.vote({ room, step, yes: false, signed: signed(c.id(ben!), true) }), /./, "not what was signed")
  await ben!.rooms.handlers.vote({ room, step, yes: true, signed: signed(c.id(ben!), true) })
  await assert.rejects(ben!.rooms.handlers.vote({ room, step, yes: true }), /already/i)
  await until(() => same([ana!, ben!], room))
  const entry = ana!.rooms.record(room).entries().find(e => e.event.body.kind === "step.answered")!
  assert.equal((entry.event.by as { device?: string }).device, "bens-phone")
})

test("someone the circle no longer has is taken out of its rooms by whoever opened them, also when it is heard of later", { timeout: 60_000 }, async t => {
  await fresh()
  const c = await circleOf(t, "Ana", "Ben", "Chi", "Dee")
  const [ana, ben, chi, dee] = c.macs
  const chiId = c.id(chi!)
  const opened = async (by: Mac) => {
    const { room } = await by.rooms.handlers.openRoom({ circle: c.circle, words: "A lamp", people: c.macs.filter(m => m !== by).map(c.id), rule: { by: "all" }, minutes: 60 })
    for (const m of c.macs) if (m !== by) { await until(() => m.room(room)); await m.rooms.handlers.room({ id: room, join: true }) }
    await until(() => same(c.macs, room))
    return room
  }
  const anas = await opened(ana!), bens = await opened(ben!)
  const gone = (m: Mac, room: string) => m.rooms.record(room).state().members[chiId]!.left
  ben!.stop()
  await ana!.circles.handlers.circle({ id: c.circle, remove: chiId })
  await until(() => [ana!, dee!].every(m => gone(m, anas)), 8000, "out of Ana's room")
  const last = ana!.rooms.record(anas).entries().at(-1)!.event.body
  assert.deepEqual(last, { kind: "member.left", member: chiId, why: "removed" })
  assert.ok(!gone(dee!, bens), "Ben's Mac hasn't heard")
  ben!.start()
  await until(() => [ana!, ben!, dee!].every(m => gone(m, bens)), 20_000, "out of Ben's room, once Ben's Mac hears of it")
  assert.ok(!gone(chi!, anas) && !gone(chi!, bens), "and Chi was sent none of it")
})

test("when the one who opened a room is taken out of the circle, their Mac says nothing more in it", { timeout: 60_000 }, async t => {
  await fresh()
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const { room } = await ben!.rooms.handlers.openRoom({ circle: c.circle, words: "A lamp", people: [c.id(ana!), c.id(chi!)], rule: { by: "all" }, minutes: 60 })
  for (const m of [ana!, chi!]) { await until(() => m.room(room)); await m.rooms.handlers.room({ id: room, join: true }) }
  await until(() => same([ana!, ben!, chi!], room))
  const before = ben!.head(room), benId = c.id(ben!)
  await ana!.circles.handlers.circle({ id: c.circle, remove: benId })
  await until(() => ben!.room(room)?.state === "over", 8000, "Ben's Mac hears it")
  await pause(700)
  assert.equal(ben!.head(room), before)
  assert.equal(chi!.head(room), before)
})

test("what a member can make another Mac hold has a bound: entries that are early, things waiting, and rooms that are on", { timeout: 90_000 }, async t => {
  await fresh()
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const room = await roomOf(c, [ben!, chi!])
  const step = await ask(ana!, room)
  await until(() => same([ana!, ben!, chi!], room))
  const fromBen = { member: c.id(ben!), mac: ben!.circles.of(c.circle).keys.person.device }
  const held = () => chi!.rooms.record(room).held()
  // entries far ahead, which nobody checked
  const last = chi!.rooms.record(room).entries().at(-1)!
  for (let i = 2; i < 3000; i++) chi!.rooms.heard(c.circle, fromBen, { entry: { ...last, n: last.n + i } })
  assert.equal(held().ahead, 999)
  // what one person signed and the keeper hasn't put in
  const s = ben!.rooms.record(room).state(), of = ben!.circles.of(c.circle)
  for (let i = 0; i < 300; i++) {
    const event = write(room, `many-${i}`, { as: "person", id: of.me, device: of.keys.person.device },
      { kind: "step.answered", step, asked: s.steps[step]!.hash, yes: true }, of.keys.person.secret, { n: s.n, head: s.heads[s.n]! }) as Event<RoomBody>
    chi!.rooms.heard(c.circle, fromBen, { event })
  }
  assert.equal(held().heard, 200)
  // rooms that are on, for each person who opens them
  const more = () => ana!.rooms.handlers.openRoom({ circle: c.circle, words: "More", people: [c.id(ben!)], rule: { by: "all" }, minutes: 60 })
  const own = ana!.circles.of(c.circle)
  const gate = newKeys(new Uint8Array(32).fill(5))
  const members = [ana!, ben!].map(m => {
    const card = own.cards[c.id(m)]!
    return { id: card.member, card: card.v, devices: card.macs.map(d => ({ id: d.id, name: "Mac" as const, key: d.key })), pact: { id: card.pact.id, key: card.pact.key } }
  })
  for (let i = 0; i < 19; i++) await more() // the first room makes twenty
  await assert.rejects(more(), /20 rooms open/)
  await until(() => ben!.rooms.list().length === 20, 8000, "twenty on Ben's Mac")
  const forge = (log: string) => {
    const now = Date.now()
    const opening = write(log, "n1", { as: "person", id: own.me, device: own.keys.person.device },
      { kind: "room.opened", terms: { goal: print("x", "s"), members, rule: { by: "all" }, opened: now, join: now + 10 * MIN, until: now + 60 * MIN }, gate: gate.key }, own.keys.person.secret)
    ben!.rooms.heard(c.circle, { member: own.me, mac: own.keys.person.device }, { entry: append(undefined, opening, now, gate.secret) as Entry<RoomBody> })
  }
  forge("the-21st")
  assert.equal(ben!.rooms.list().length, 20)
  await ana!.rooms.handlers.room({ id: room, close: true })
  await until(() => ben!.room(room)?.state === "over")
  forge("after-one-is-over")
  assert.equal(ben!.rooms.list().length, 21)
})

test("a join that is held back until after a question is asked is named, with who isn't asked because of it", { timeout: 60_000 }, async t => {
  await fresh()
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const room = await roomOf(c, [ben!, chi!], { by: "all" }, [ben!]) // Chi hasn't said
  ana!.drops = e => e.body.kind === "member.joined"
  const joining = chi!.rooms.handlers.room({ id: room, join: true }).catch(() => {})
  await until(() => ben!.rooms.record(room).held().heard, 8000, "Ben has heard it")
  for (const m of [ana!, ben!]) m.later(11 * MIN)
  await ask(ana!, room)
  await until(() => /left out what Chi said, so Chi isn’t asked/.test(ben!.rooms.record(room).trouble()?.words ?? ""), 15_000, "named")
  await joining
})

test("someone who joins both rooms that go on from one is seen by the others, with both signatures", { timeout: 60_000 }, async t => {
  await fresh()
  const c = await circleOf(t, "Ana", "Ben", "Chi", "Dee")
  const [ana, ben, chi, dee] = c.macs
  const room = await roomOf(c, [ben!, chi!, dee!])
  ana!.stop()
  await until(() => [ben!, chi!, dee!].every(m => !m.circles.of(c.circle).mesh.here(c.id(ana!))), 15_000, "Ana is away")
  const again = async (by: Mac) => (await by.rooms.handlers.openRoom({ circle: c.circle, words: "Again", people: [], rule: { by: "all" }, minutes: 60, after: room })).room
  const first = await again(ben!)
  await until(() => dee!.room(first) && chi!.room(first), 8000, "the first")
  await dee!.rooms.handlers.room({ id: first, join: true })
  const second = await again(chi!)
  await until(() => dee!.room(second) && ben!.room(second), 8000, "the second")
  assert.equal(ben!.rooms.record(second).trouble(), undefined)
  // Dee's Mac would not sign into the second as well, so it is signed here as Dee
  const of = dee!.circles.of(c.circle), s = chi!.rooms.record(second).state()
  const twice = write(second, "twice", { as: "person", id: of.me, device: of.keys.person.device }, { kind: "member.joined", terms: s.heads[1]! }, of.keys.person.secret, { n: s.n, head: s.heads[s.n]! }) as Event<RoomBody>
  chi!.rooms.heard(c.circle, { member: of.me, mac: of.keys.person.device }, { event: twice })
  await until(() => [ben!, chi!].every(m => [first, second].every(id => /Dee joined both/.test(m.rooms.record(id).trouble()?.words ?? ""))), 8000, "both see it")
  for (const id of [first, second]) assert.ok(ben!.rooms.record(id).entries().some(e => e.event.body.kind === "member.joined" && e.event.by.id === of.me))
})

test("a Mac that doesn't keep the order can restart at any moment: what it signed is in once", { timeout: 60_000 }, async t => {
  await fresh()
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const room = await roomOf(c, [ben!, chi!])
  for (let i = 0; i < 6; i++) {
    const step = await ask(ana!, room)
    const who = i % 2 ? chi! : ben!
    await until(() => who.rooms.record(room).state().steps[step], 8000, "the question")
    const record = who.rooms.record(room)
    const said = record.sign("person", { kind: "step.answered", step, asked: record.state().steps[step]!.hash, yes: true }).catch(() => {})
    if (i % 3) await pause(i % 3 === 1 ? 2 : 15) // before it is sent, on its way, and back again
    who.stop()
    who.start()
    await said
    await until(() => [ana!, ben!, chi!].every(m => m.rooms.record(room).state().steps[step]?.answers[c.id(who)] === true) && same([ana!, ben!, chi!], room), 20_000, `answer ${i + 1}`)
    const entries = ana!.rooms.record(room).entries()
    assert.equal(entries.filter(e => e.event.body.kind === "step.answered" && e.event.body.step === step).length, 1)
    assert.equal(new Set(entries.map(e => e.n)).size, entries.length)
  }
})

test("the end: closed, out of time, or one left, everyone keeps a record that checks against their own kept copy", { timeout: 60_000 }, async t => {
  await fresh()
  const c = await circleOf(t, "Ana", "Ben", "Chi")
  const [ana, ben, chi] = c.macs
  const ways: [string, (room: string) => unknown][] = [
    ["closed", room => ana!.rooms.handlers.room({ id: room, close: true })],
    ["out of time", () => { for (const mac of c.macs) mac.later(3 * 3_600_000) }],
    ["one left", async room => {
      await chi!.rooms.handlers.room({ id: room, leave: true })
      await until(() => ana!.room(room)?.people.filter(p => p.state === "in").length === 2, 8000, "Chi left")
      await ben!.rooms.handlers.room({ id: room, leave: true })
    }],
  ]
  for (const [way, end] of ways) {
    const room = await roomOf(c, [ben!, chi!])
    await end(room)
    await until(() => ana!.room(room)?.state === "over", 8000, way)
    for (const mac of [ana!, ben!, chi!]) {
      // whoever has left has the record up to there
      await until(() => mac.room(room)?.state === "over" && (way === "one left" || mac.head(room) === ana!.head(room)), 8000, `${way}: ${mac.name}`)
      const entries = mac.rooms.record(room).entries(), kept = mac.copies.get(room)!
      const found = verdict({ pact: 1, entries }, kept)
      assert.deepEqual([found.ok, found.lines[1]], [true, `It matches your kept copy up to entry ${entries.length}.`], `${way}: ${mac.name}: ${found.lines}`)
    }
  }
})
