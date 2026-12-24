// Circles on several Macs of one test, through the meeting point itself, in Cloudflare's local tool.
import test, { after, before, type TestContext } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { WebSocket } from "ws"
import { startLocal, type Local } from "../../relay/test/local.ts"
import { sign } from "../../engine/src/crypto.ts"
import { b64, newKeys, printOf, readCode, unb64 } from "../../sealed/src/seal.ts"
import { open } from "../../sealed/src/browser.ts"
import { socketFor } from "../../relay/test/visit.ts"
import { openCircles, passBetween, type Circles } from "../src/circles.ts"
import { openPrivate } from "../src/private.ts"
import { start } from "../src/main.ts"
import { openWindow } from "./scripted.ts"

let meeting: Local
before(async () => { meeting = await startLocal() })
after(async () => {
  await meeting?.stop()
  meeting?.remove()
})

const DAY = 24 * 3_600_000
type Mac = ReturnType<typeof mac>

/** One person's Mac, with a folder of its own. heard: every word that another Mac has sent it. */
function mac(t: TestContext, name: string) {
  const home = mkdtempSync(join(tmpdir(), "pact-circle-")), heard: string[] = []
  let ahead = 0
  let circles: Circles, store: ReturnType<typeof openPrivate>, on = false
  const start = () => {
    store = openPrivate(home)
    on = true
    circles = openCircles({ home, at: meeting.at, private: store, now: () => Date.now() + ahead, heard: text => heard.push(text) })
  }
  const stop = () => {
    if (!on) return
    on = false
    circles.close()
    store.close()
  }
  start()
  t.after(() => { stop(); rmSync(home, { recursive: true, force: true }) })
  const it = {
    name, home, heard,
    get circles() { return circles },
    stop, start,
    later: (ms: number) => { ahead += ms },
    circle: (id: string) => circles.list().find(c => c.id === id),
    people: (id: string) => (it.circle(id)?.people ?? []).map(p => p.name).sort(),
    me: { name, avatar: "fire" as const },
  }
  return it
}

/** Waits until it is so, as looked at whenever something may have changed. */
async function until<T>(what: () => T, ms = 8000, label = "it"): Promise<NonNullable<T>> {
  const end = Date.now() + ms
  for (;;) {
    const got = what()
    if (got) return got
    if (Date.now() > end) throw new Error(`waited ${ms} ms for ${label}`)
    await new Promise(done => setTimeout(done, 20))
  }
}
const pause = (ms: number) => new Promise(done => setTimeout(done, ms))

const make = async (starter: Mac, name = "Friends") => (await starter.circles.handlers.newCircle({ name, me: starter.me })).circle
const invite = async (starter: Mac, circle: string) => (await starter.circles.handlers.invite({ circle })).code

/** Invites, compares the words, lets in, and waits until every Mac given has the new list. */
async function enter(starter: Mac, circle: string, who: Mac, others: Mac[] = []) {
  const { words } = await who.circles.handlers.joinCircle({ code: await invite(starter, circle), me: who.me })
  const ask = await until(() => starter.circle(circle)!.asks?.find(a => a.name === who.name), 8000, "the ask")
  assert.deepEqual(ask.words, words)
  await starter.circles.handlers.letIn({ circle, id: ask.id, yes: true })
  const all = [starter, who, ...others], names = all.map(m => m.name).sort()
  await until(() => all.every(m => m.people(circle).join() === names.join()), 8000, `${names} on every Mac`)
  return words
}
const id = (m: Mac, circle: string) => m.circle(circle)!.people.find(p => p.you)!.id

const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(folder, e.name)) : [join(folder, e.name)])
const circleFolder = (m: Mac) => join(m.home, "circles", readdirSync(join(m.home, "circles"))[0]!)
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"))

test("getting in: three words on both sides, nothing before the yes, and then one list on all three Macs", async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia"), ben = mac(t, "Ben")
  const circle = await make(ana, "Lakeside")
  await enter(ana, circle, ben)
  const from = performance.now()
  const { words } = await mia.circles.handlers.joinCircle({ code: await invite(ana, circle), me: mia.me })
  const ask = await until(() => ana.circle(circle)!.asks?.[0])
  assert.equal(words!.length, 3)
  assert.deepEqual(ask.words, words)
  assert.equal(ask.name, "Mia")
  await pause(200)
  assert.deepEqual(mia.heard, [], "her Mac was told nothing")
  assert.equal(mia.circles.list().length, 0)
  assert.ok(!files(mia.home).some(f => /Lakeside|"Ana"/.test(readFileSync(f, "latin1"))))
  await ana.circles.handlers.letIn({ circle, id: ask.id, yes: true })
  await until(() => [ana, ben, mia].every(m => m.people(circle).join() === "Ana,Ben,Mia"), 8000, "three on every Mac")
  t.diagnostic(`in and known to all three in ${Math.round(performance.now() - from)} ms`)
  for (const m of [ben, mia]) assert.deepEqual(m.circle(circle)!.people.map(p => p.id), ana.circle(circle)!.people.map(p => p.id))
  assert.equal(mia.circle(circle)!.name, "Lakeside")
})

test("an old invitation: used, past 24 hours, taken back, or from before she was removed gets nobody in", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia"), zed = mac(t, "Zed")
  const circle = await make(ana)
  // used
  const used = await invite(ana, circle)
  await mia.circles.handlers.joinCircle({ code: used, me: mia.me })
  const ask = await until(() => ana.circle(circle)!.asks?.[0])
  await ana.circles.handlers.letIn({ circle, id: ask.id, yes: true })
  await until(() => mia.people(circle).length === 2)
  const nobody = async (code: string, why: string) => {
    await assert.rejects(zed.circles.handlers.joinCircle({ code, me: zed.me }), /work|new one/i, why)
    assert.deepEqual(ana.circle(circle)!.asks ?? [], [], why)
  }
  await nobody(used, "used")
  const late = await invite(ana, circle)
  ana.later(DAY + 1)
  await nobody(late, "late")
  const back = await invite(ana, circle)
  const [kept] = ana.circle(circle)!.invites
  await ana.circles.handlers.circle({ id: circle, uninvite: kept!.id })
  assert.deepEqual(ana.circle(circle)!.invites, [])
  await nobody(back, "taken back")
  const before = await invite(ana, circle)
  await ana.circles.handlers.circle({ id: circle, remove: id(mia, circle) })
  await nobody(before, "from before she was removed")
  assert.deepEqual(ana.people(circle), ["Ana"])
})

test("five at once with one invitation: one gets in", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), five = ["B", "C", "D", "E", "F"].map(n => mac(t, n))
  const circle = await make(ana)
  const code = await invite(ana, circle)
  const got = await Promise.allSettled(five.map(m => m.circles.handlers.joinCircle({ code, me: m.me })))
  assert.equal(got.filter(g => g.status === "fulfilled").length, 1)
  await until(() => ana.circle(circle)!.asks, 8000, "the one ask")
  await pause(200)
  assert.equal(ana.circle(circle)!.asks!.length, 1)
})

test("a restart keeps an open invitation, and its secret is only in portal.json, for the owner", async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia")
  const circle = await make(ana)
  const code = await invite(ana, circle)
  const secret = b64(readCode(code.split("#join=")[1]!)!.secret)
  ana.stop()
  const holding = files(ana.home).filter(f => readFileSync(f, "latin1").includes(secret))
  assert.deepEqual(holding.map(f => f.endsWith("portal.json")), [true])
  assert.equal(statSync(holding[0]!).mode & 0o777, 0o600)
  ana.start()
  assert.equal(ana.circle(circle)!.invites.length, 1)
  await mia.circles.handlers.joinCircle({ code, me: mia.me })
  const ask = await until(() => ana.circle(circle)!.asks?.[0])
  await ana.circles.handlers.letIn({ circle, id: ask.id, yes: true })
  await until(() => mia.people(circle).length === 2)
})

test("removed: no line is left within 1 s, the next try hears it, and a sleeping Mac hears it at its first line", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), ben = mac(t, "Ben"), chi = mac(t, "Chi")
  const circle = await make(ana)
  await enter(ana, circle, ben)
  await enter(ana, circle, chi, [ben])
  const chiId = id(chi, circle), anaId = id(ana, circle)
  // what Chi's Mac would dial Ana with, kept from before she is removed
  const state = json(join(circleFolder(chi), "portal.json"))
  const anaCard = ana.circles.of(circle).cards[anaId]!.macs[0]!
  const dial = () => {
    const seen: string[] = []
    const handle = open({ at: meeting.at, meet: anaCard.meet, mac: anaCard.line, me: state.me, pass: passBetween(state.me, unb64(anaCard.line), unb64(state.me.public), circle) },
      { socket: socketFor(meeting.at), state: s => seen.push(s), ready: () => seen.push("in") })
    t.after(() => handle.close())
    return seen
  }
  ben.stop() // asleep
  ana.circles.of(circle).mesh.send(chiId, { said: { room: "r", id: "s", words: "hello", at: 1 } })
  await until(() => chi.circles.of(circle).mesh.here(anaId), 8000, "a line that Ana's Mac dialled")
  const from = performance.now()
  await ana.circles.handlers.circle({ id: circle, remove: chiId })
  await until(() => !ana.circles.of(circle).mesh.here(chiId) && chi.circle(circle)!.people.length === 1, 1000, "no line left")
  t.diagnostic(`no line left after ${Math.round(performance.now() - from)} ms`)
  assert.match(chi.circle(circle)!.note ?? "", /no longer/)
  // a room opened with their card, or a proof of one, can still be checked
  assert.equal(ana.circles.of(circle).card(chiId, 1)?.name, "Chi")
  const next = dial()
  await until(() => next.includes("removed"), 8000, "removed")
  assert.ok(!next.includes("in"))
  ben.start()
  await until(() => ben.people(circle).join() === "Ana,Ben", 8000, "Ben has the new list")
  assert.ok(!ben.circles.of(circle).mesh.here(chiId))
})

test("left: every Mac that hears it stops at once, also while the starter is away", async t => {
  const ana = mac(t, "Ana"), ben = mac(t, "Ben"), chi = mac(t, "Chi")
  const circle = await make(ana)
  await enter(ana, circle, ben)
  await enter(ana, circle, chi, [ben])
  const chiId = id(chi, circle)
  ana.stop()
  await chi.circles.handlers.circle({ id: circle, leave: true })
  assert.equal(chi.circles.list().length, 0)
  await until(() => ben.people(circle).join() === "Ana,Ben", 8000, "Ben has dropped Chi")
  assert.ok(!ben.circles.of(circle).mesh.here(chiId))
  ana.start()
  await until(() => ana.people(circle).join() === "Ana,Ben", 12_000, "the starter hears it")
  await until(() => ben.circles.of(circle).list.members.length === 2, 8000, "and signs a new list")
})

test("signatures: what isn't signed by the right one, is older, or is for practice is refused, and two with one number say so", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), ben = mac(t, "Ben"), chi = mac(t, "Chi")
  const circle = await make(ana)
  await enter(ana, circle, ben)
  await enter(ana, circle, chi, [ben])
  const keys = (m: Mac) => json(join(circleFolder(m), "keys.json")).person as { key: string; secret: string }
  const list = () => ben.circles.of(circle).list, card = (m: Mac) => ben.circles.of(circle).cards[id(m, circle)]!
  const before = { list: list(), chi: card(chi), ana: card(ana) }
  const signedBy = <T>(what: T, k: { key: string; secret: string }, word: string) => ({ what, key: k.key, sig: sign([word, what], k.secret) })
  let n = 0
  const send = async (m: Parameters<ReturnType<Circles["of"]>["mesh"]["send"]>[1]) => {
    chi.circles.of(circle).mesh.send(id(ben, circle), m)
    chi.circles.of(circle).mesh.send(id(ben, circle), { said: { room: "r", id: `s${++n}`, words: "after", at: 1 } })
    await until(() => ben.heard.some(text => text.includes(`"s${n}"`)), 8000, "it arrived")
  }
  // a list by anyone but the starter
  await send({ lists: [signedBy({ ...list(), v: list().v + 1, name: "Chi's now" }, keys(chi), "pact/1 list")] })
  // an older number
  await send({ lists: [signedBy({ ...list(), v: list().v - 1, name: "Old" }, keys(ana), "pact/1 list")] })
  // a card by a key that wasn't on the one before
  await send({ cards: [signedBy({ ...card(ana), v: card(ana).v + 1, name: "Not Ana" }, keys(chi), "pact/1 card")] })
  // a practice card
  await send({ cards: [signedBy({ ...card(chi), v: card(chi).v + 1, practice: true as const }, keys(chi), "pact/1 card")] })
  assert.deepEqual({ list: list(), chi: card(chi), ana: card(ana) }, before)
  assert.equal(ben.circle(circle)!.note, undefined)
  // two lists with one number: the starter's key says two things
  await send({ lists: [signedBy({ ...list(), name: "Another" }, keys(ana), "pact/1 list")] })
  assert.deepEqual(list(), before.list)
  assert.match(ben.circle(circle)!.note ?? "", /two different/i)
  // and two cards
  await send({ cards: [signedBy({ ...card(chi), name: "Another Chi" }, keys(chi), "pact/1 card")] })
  assert.deepEqual(card(chi), before.chi)
})

test("quiet: with no room no line between Macs is open 11 s after the last word, and then nothing but pings goes", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), ben = mac(t, "Ben")
  const circle = await make(ana)
  await enter(ana, circle, ben)
  const [a, b] = [ana.circles.of(circle).mesh, ben.circles.of(circle).mesh]
  const [anaId, benId] = [id(ana, circle), id(ben, circle)]
  await pause(11_000)
  assert.equal(a.here(benId), false)
  assert.equal(b.here(anaId), false)
  const words = ana.heard.length + ben.heard.length
  await pause(3000)
  assert.equal(ana.heard.length + ben.heard.length, words)
  // while it is kept open for a reason it stays, and closes once that is called off
  const off = a.open("a room")
  await until(() => a.here(benId))
  await pause(11_000)
  assert.equal(a.here(benId), true)
  off()
  await until(() => !a.here(benId) && !b.here(anaId), 12_000, "closed again")
})

test("introduction: Mia comes from Friends into Family without words, and nothing of Friends goes with her", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia"), ben = mac(t, "Ben")
  const friends = await make(ana, "Climbing Friends")
  await enter(ana, friends, mia)
  const family = await make(ana, "The Tans")
  await enter(ana, family, ben)
  const miaInFriends = id(mia, friends)
  await ana.circles.handlers.invite({ circle: family, person: miaInFriends, from: friends })
  const brought = await until(() => mia.circle(friends)!.brought, 8000, "the invitation arrives")
  assert.equal(brought.circle, "The Tans")
  await mia.circles.handlers.joinCircle({ code: brought.code, me: { name: "Mia T", avatar: "water" } })
  const ask = await until(() => ana.circle(family)!.asks?.[0])
  assert.equal(ask.by, "Mia", "the starter is told who she brought")
  await ana.circles.handlers.letIn({ circle: family, id: ask.id, yes: true })
  await until(() => [ana, ben, mia].every(m => m.people(family).join() === "Ana,Ben,Mia T"), 8000, "three in Family")
  const friendsStrings = [friends, "Climbing", ...mia.circle(friends)!.people.flatMap(p => [p.id]),
    ...Object.values(ana.circles.of(friends).cards).flatMap(c => [c.pact.id, c.pact.key, ...c.macs.flatMap(m => [m.id, m.key, m.line, m.meet])])]
  const bens = [...ben.heard, ...files(ben.home).map(f => readFileSync(f, "latin1"))].join("\n")
  for (const one of friendsStrings) assert.ok(!bens.includes(one), one)
  for (const card of Object.values(ben.circles.of(family).cards)) {
    assert.deepEqual(card.phones, [])
    assert.deepEqual(card.macs.map(m => Object.keys(m).sort()), [["id", "key", "line", "meet"]], "nothing of what the Mac is called")
  }
  // and Mia is another person there, to anyone who compares the two
  const inFamily = Object.values(ana.circles.of(family).cards).find(c => c.name === "Mia T")!
  const inFriends = ana.circles.of(friends).cards[miaInFriends]!
  for (const one of [inFriends.member, inFriends.pact.id, inFriends.pact.key, inFriends.macs[0]!.key, inFriends.macs[0]!.line, inFriends.macs[0]!.meet]) {
    assert.ok(!JSON.stringify(inFamily).includes(one))
  }
})

test("a stranger who knows every card is turned away 20 times of 20", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), ben = mac(t, "Ben")
  const circle = await make(ana)
  await enter(ana, circle, ben)
  const cards = Object.values(ana.circles.of(circle).cards)
  const anaMac = cards.find(c => c.name === "Ana")!.macs[0]!, benMac = cards.find(c => c.name === "Ben")!.macs[0]!
  let turned = 0
  for (let i = 0; i < 20; i++) {
    const me = newKeys(), mine = { secret: b64(me.secret), public: b64(me.public) }
    // their own pass, or one made up from what is on the cards
    const pass = i % 2 ? passBetween(mine, unb64(anaMac.line), me.public, circle) : printOf(anaMac.line + benMac.line + circle + i)
    const socket = new WebSocket(`${meeting.ws}/line/${anaMac.meet}`, ["pact.1", pass], { origin: meeting.at })
    const got = await new Promise<string>(done => {
      socket.on("message", data => done(String(data)))
      socket.on("close", code => done(`closed ${code}`))
      socket.on("error", () => done("refused"))
    })
    if (got === "refused" || got === "closed 4403") turned++
    socket.close()
  }
  assert.equal(turned, 20)
})

test("without a portal's address nothing is connected to, and a circle says that it needs one", async t => {
  const home = mkdtempSync(join(tmpdir(), "pact-circle-")), store = openPrivate(home)
  const circles = openCircles({ home, private: store, now: Date.now })
  t.after(() => { circles.close(); store.close(); rmSync(home, { recursive: true, force: true }) })
  assert.deepEqual(circles.list(), [])
  await assert.rejects(circles.handlers.newCircle({ name: "F", me: { name: "Ana", avatar: "fire" } }), /meeting point/)
  await assert.rejects(circles.handlers.joinCircle({ code: "x".repeat(86), me: { name: "Ana", avatar: "fire" } }), /meeting point/)
})

test("a picture goes from one Mac to another over their line", async t => {
  const ana = mac(t, "Ana"), ben = mac(t, "Ben")
  const circle = await make(ana)
  await enter(ana, circle, ben)
  const [a, b] = [ana.circles.of(circle).mesh, ben.circles.of(circle).mesh]
  const got: Uint8Array[] = []
  b.onPictures((from, bytes) => { assert.equal(from.member, id(ana, circle)); got.push(bytes) })
  const off = a.open("watching")
  t.after(off)
  await until(() => a.here(id(ben, circle)))
  const picture = new Uint8Array(12_000).fill(7)
  a.pictures(ben.circles.of(circle).cards[id(ben, circle)]!.macs[0]!.id, picture)
  await until(() => got.length, 8000, "the picture")
  assert.deepEqual(got[0], picture)
})

test("in the service a window makes a circle, and without a portal it is told that one is needed", async t => {
  for (const portal of [meeting.at, undefined]) {
    const home = mkdtempSync(join(tmpdir(), "pact-circle-"))
    const service = await start({ home, port: 0, secret: "the-apps-own-secret-32-characters", portal })
    t.after(async () => { await service.close(); rmSync(home, { recursive: true, force: true }) })
    const window = await openWindow(service.address, service.code)
    const made = window.ask("newCircle", { name: "Friends", me: { name: "Ana", avatar: "fire" } })
    if (!portal) {
      await assert.rejects(made, /meeting point/)
      continue
    }
    const { circle } = await made
    const views = await window.view("circles", all => all.length === 1)
    assert.equal(views[0]!.id, circle)
    assert.equal(views[0]!.people[0]!.name, "Ana")
  }
})

const WAITING = "Waiting for the other Mac. It goes on by itself when it’s there."
/** Waits for the three words of an invitation that was opened while the other Mac was away, and lets them in. */
async function letIn(starter: Mac, circle: string, who: Mac) {
  const { words } = await until(() => who.circles.joining().find(j => j.words), 15_000, `words for ${who.name}`)
  const ask = await until(() => starter.circle(circle)!.asks?.[0], 8000, "the ask")
  assert.deepEqual(ask.words, words)
  await starter.circles.handlers.letIn({ circle, id: ask.id, yes: true })
  await until(() => who.people(circle).length === 2 && who.circles.joining().length === 0, 8000, `${who.name} in`)
}

test("opened while the other Mac is away: it waits, also past a restart of one's own Pact, and goes on by itself", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia")
  const circle = await make(ana)
  const code = await invite(ana, circle)
  ana.stop()
  const first = await mia.circles.handlers.joinCircle({ code, me: mia.me })
  assert.equal(first.words, undefined)
  assert.deepEqual(mia.circles.joining(), [{ id: first.id, waiting: WAITING }])
  // their Pact starts again, and the same link works
  mia.stop()
  mia.start()
  assert.deepEqual(mia.circles.joining(), [])
  assert.equal(readdirSync(join(mia.home, "circles")).length, 0, "nothing is left of the first try")
  await mia.circles.handlers.joinCircle({ code, me: mia.me })
  await pause(1500) // much longer than the 15 s are not needed to see that nothing gives up
  ana.start()
  await letIn(ana, circle, mia)
})

test("stopping to wait leaves nothing, and the link still works", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia")
  const circle = await make(ana)
  const code = await invite(ana, circle)
  ana.stop()
  const { id: waiting } = await mia.circles.handlers.joinCircle({ code, me: mia.me })
  await mia.circles.handlers.stopJoining({ id: waiting })
  assert.deepEqual(mia.circles.joining(), [])
  assert.equal(readdirSync(join(mia.home, "circles")).length, 0)
  await mia.circles.handlers.joinCircle({ code, me: mia.me })
  ana.start()
  await letIn(ana, circle, mia)
})

test("five waiting with one invitation: one gets in", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), five = ["B", "C", "D", "E", "F"].map(n => mac(t, n))
  const circle = await make(ana)
  const code = await invite(ana, circle)
  ana.stop()
  for (const m of five) await m.circles.handlers.joinCircle({ code, me: m.me })
  ana.start()
  await until(() => five.every(m => m.circles.joining()[0]?.words || m.circles.joining()[0]?.note), 15_000, "an end for each")
  assert.equal(five.filter(m => m.circles.joining()[0]!.words).length, 1)
  for (const m of five.filter(m => !m.circles.joining()[0]!.words)) assert.match(m.circles.joining()[0]!.note!, /work/)
  await letIn(ana, circle, five.find(m => m.circles.joining()[0]!.words)!)
})

test("the 24 hours pass while they wait: nobody gets in, and they are told", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia")
  const circle = await make(ana)
  const code = await invite(ana, circle)
  ana.stop()
  const { id: waiting } = await mia.circles.handlers.joinCircle({ code, me: mia.me })
  // the meeting point goes by its own clock, which worker.test.ts looks at. Here the starter's Mac finds the time over
  const kept = join(circleFolder(ana), "portal.json"), saved = json(kept)
  saved.codes[0].until = Date.now() - 1
  writeFileSync(kept, JSON.stringify(saved))
  ana.start()
  const told = await until(() => mia.circles.joining().find(j => j.note), 15_000, "a word")
  assert.equal(told.id, waiting)
  assert.match(told.note!, /work/)
  assert.deepEqual(ana.circle(circle)!.asks ?? [], [])
  await mia.circles.handlers.stopJoining({ id: waiting })
  assert.deepEqual(mia.circles.joining(), [])
})
