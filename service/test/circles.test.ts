// Circles on several Macs of one test, through the meeting point itself, in Cloudflare's local tool.
import test, { after, before, type TestContext } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { WebSocket } from "ws"
import { startLocal, type Local } from "../../relay/test/local.ts"
import { macKeys, macOpen, packet } from "../../relay/test/raw.ts"
import { newKeys as edKeys, sign } from "../../engine/src/crypto.ts"
import { b64, meetOf, newKeys, passOf, printOf, readCode, say, seal, unb64, writeCode } from "../../sealed/src/seal.ts"
import { open, pair } from "../../sealed/src/browser.ts"
import { socketFor } from "../../relay/test/visit.ts"
import { openCircles, passBetween, readCircle, writeCircle, type Circles } from "../src/circles.ts"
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
function mac(t: TestContext, name: string, later?: (ms: number, done: () => void) => () => void) {
  const home = mkdtempSync(join(tmpdir(), "pact-circle-")), heard: string[] = []
  let ahead = 0
  let circles: Circles, store: ReturnType<typeof openPrivate>, on = false
  const start = () => {
    store = openPrivate(home)
    on = true
    circles = openCircles({ home, at: meeting.at, private: store, now: () => Date.now() + ahead, later, heard: text => { heard.push(text); it.onHeard?.(text) } })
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
    onHeard: undefined as ((text: string) => void) | undefined,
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
  a.pictures({ member: id(ben, circle), mac: ben.circles.of(circle).cards[id(ben, circle)]!.macs[0]!.id }, picture)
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
  // their Pact starts again, and is still waiting, with the same keys
  mia.stop()
  mia.start()
  await until(() => mia.circles.joining()[0]?.waiting, 8000, "waiting again")
  assert.equal(mia.circles.joining()[0]!.id, first.id)
  assert.equal(readdirSync(join(mia.home, "circles")).length, 1)
  // opening the same link once more is the same wait, not a second one
  assert.equal((await mia.circles.handlers.joinCircle({ code, me: mia.me })).id, first.id)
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

// ---------- What the review of circles found ----------

/** A client that isn't Pact's own, which comes with an invitation. Its keys stay the same from one call to the next. */
function stranger(link: string, change: (draft: any) => any = d => d, who = "Zed", me = newKeys()) {
  const c = readCode(link.split("#join=")[1]!)!, k = edKeys(randomBytes(32))
  const draft = change({ member: `${who}-member`, name: who, avatar: "fire", pact: { id: `${who}-pact`, key: "a".repeat(64), name: who, ai: "" }, macs: [{ id: `${who}-mac`, key: k.key, line: b64(me.public), meet: "A".repeat(22) }], phones: [] })
  const said: string[] = []
  let hand = () => {} // sends the card on the newest line that was told to
  const come = (card = true) => {
    const ws = new WebSocket(`${meeting.ws}/line/${b64(c.meet)}`, ["pact.1", passOf(c.secret)], { origin: meeting.at })
    let feed: ((packet: Uint8Array) => void) | undefined
    ws.on("error", () => {})
    ws.on("close", code => said.push(`closed ${code}`))
    ws.on("message", (data: Buffer, binary) => {
      if (binary) return feed?.(new Uint8Array(data))
      if (String(data) !== "here" || feed) return
      feed = seal({
        pattern: "XKpsk3", role: "initiator", me, them: c.mac, secret: c.secret, meet: c.meet, hello: new TextEncoder().encode(JSON.stringify(draft)),
        put: p => ws.send(p), broken: () => ws.close(),
        ready(line) {
          said.push("words")
          line.onmessage = (_, d) => {
            const text = say(d), j = JSON.parse(text)
            said.push(text)
            if (!j.paired || !j.circle) return
          hand = () => line.send(0, JSON.stringify({ cards: [signed("card", { ...draft, circle: j.circle, v: 1 }, k)] }))
          if (card) hand()
          }
        },
      })
    })
    return ws
  }
  /** Whether it was told that it may send its card. */
  const let_ = () => said.some(text => text.includes('"paired":true'))
  return { said, come, let: let_, hand: () => hand(), closed: () => said.some(text => text.startsWith("closed")) }
}
const signed = <T>(word: string, what: T, k: { key: string; secret: string }) => ({ what, key: k.key, sig: sign([`pact/1 ${word}`, what], k.secret) })
const asked = (m: Mac, circle: string) => until(() => m.circle(circle)?.asks?.[0], 15_000, "the ask")
const yes = async (m: Mac, circle: string) => m.circles.handlers.letIn({ circle, id: (await asked(m, circle)).id, yes: true })
const keysIn = (m: Mac) => json(join(circleFolder(m), "keys.json")).person as { key: string; secret: string }
/** The next card of a person, signed with their own key and not yet taken in anywhere. */
const nextCard = (m: Mac, circle: string, change: object) => {
  const now = m.circles.of(circle).cards[id(m, circle)]!
  return signed("card", { ...now, v: now.v + 1, ...change }, keysIn(m))
}
async function three(t: TestContext) {
  const ana = mac(t, "Ana"), ben = mac(t, "Ben"), chi = mac(t, "Chi")
  const circle = await make(ana)
  await enter(ana, circle, ben)
  await enter(ana, circle, chi, [ben])
  return { ana, ben, chi, circle }
}
const folders = (m: Mac) => { try { return readdirSync(join(m.home, "circles")) } catch { return [] } }

// An invitation's life

test("the question stays for as long as the invitation does, past two minutes", { timeout: 60_000 }, async t => {
  const quick = (ms: number, done: () => void) => { const timer = setTimeout(done, ms === 120_000 ? 300 : ms); return () => clearTimeout(timer) }
  const ana = mac(t, "Ana", quick), mia = mac(t, "Mia")
  const circle = await make(ana)
  await mia.circles.handlers.joinCircle({ code: await invite(ana, circle), me: mia.me })
  await asked(ana, circle)
  await pause(1000)
  await yes(ana, circle)
  await until(() => mia.people(circle).length === 2, 8000, "in")
})

test("both Macs sleep and wake in the middle of the question: the invitation is still good, with new words", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia")
  const circle = await make(ana)
  const code = await invite(ana, circle)
  const first = await mia.circles.handlers.joinCircle({ code, me: mia.me })
  await asked(ana, circle)
  ana.stop()
  await until(() => mia.circles.joining()[0]?.waiting, 8000, "waiting, not over")
  mia.stop()
  ana.start()
  assert.equal(ana.circle(circle)!.invites.length, 1)
  mia.start()
  const ask = await asked(ana, circle)
  const words = await until(() => mia.circles.joining()[0]?.words, 8000, "new words")
  assert.deepEqual(ask.words, words)
  assert.notDeepEqual(words, first.words)
  await yes(ana, circle)
  await until(() => mia.people(circle).length === 2 && !mia.circles.joining().length, 8000, "in")
  assert.deepEqual(ana.circle(circle)!.invites, [])
})

test("whoever opened it first can come back to it, and nobody else can, at most 20 times", { timeout: 90_000 }, async t => {
  const ana = mac(t, "Ana")
  const circle = await make(ana)
  const code = await invite(ana, circle)
  const first = stranger(code), other = stranger(code, d => d, "Other")
  let ws = first.come()
  await asked(ana, circle)
  const second = other.come()
  await until(() => other.said.some(s => s.startsWith("closed")), 8000, "the other is shut out")
  assert.ok(!other.said.includes("words"))
  second.close()
  for (let n = 2; n <= 21; n++) {
    ws.close()
    await until(() => !ana.circle(circle)!.asks, 8000, "that question is over")
    const before = first.said.length
    ws = first.come()
    await until(() => first.said.slice(before).some(s => s === "words" || s.startsWith("closed")), 8000, `try ${n}`)
    if (n <= 20) await asked(ana, circle)
  }
  assert.equal(first.said.filter(s => s === "words").length, 20)
  ws.close()
})

test("after a yes that never reached them, the same Mac gets in without being asked about again", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana")
  const circle = await make(ana)
  const them = stranger(await invite(ana, circle))
  const lost = them.come(false) // their card never goes
  await yes(ana, circle)
  await until(() => them.said.some(s => s.includes('"paired":true')), 8000, "paired")
  lost.close()
  await pause(300)
  const again = them.come()
  await until(() => ana.people(circle).includes("Zed"), 8000, "in, with no question")
  assert.equal(ana.circle(circle)!.asks, undefined)
  again.close()
})

test("a sixth open invitation of a circle is refused", async t => {
  const ana = mac(t, "Ana")
  const circle = await make(ana)
  for (let i = 0; i < 5; i++) await invite(ana, circle)
  await assert.rejects(invite(ana, circle), { message: "Five invitations are open. Take one back first." })
  assert.equal(ana.circle(circle)!.invites.length, 5)
  await ana.circles.handlers.circle({ id: circle, uninvite: ana.circle(circle)!.invites[0]!.id })
  await invite(ana, circle)
})

test("handing the circle over ends open invitations and open questions at once", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), ben = mac(t, "Ben"), mia = mac(t, "Mia")
  const circle = await make(ana)
  await enter(ana, circle, ben)
  await mia.circles.handlers.joinCircle({ code: await invite(ana, circle), me: mia.me })
  await asked(ana, circle)
  await ana.circles.handlers.circle({ id: circle, starter: id(ben, circle) })
  assert.equal(ana.circle(circle)!.asks, undefined)
  assert.deepEqual(ana.circle(circle)!.invites, [])
  await until(() => mia.circles.joining()[0]?.note, 8000, "told")
})

// Who is who

test("a key that can't be used is refused before anything is kept, in a card and from someone who comes in", { timeout: 60_000 }, async t => {
  const { ana, ben, chi, circle } = await three(t)
  const own = chi.circles.of(circle).cards[id(chi, circle)]!.macs[0]!
  chi.circles.of(circle).mesh.send(id(ben, circle), { cards: [nextCard(chi, circle, { macs: [own, { ...own, id: "m2", line: "A".repeat(43) }] })] })
  chi.circles.of(circle).mesh.send(id(ben, circle), { said: { room: "r", id: "after", words: "x", at: 1 } })
  await until(() => ben.heard.some(x => x.includes('"after"')), 8000, "it arrived")
  assert.equal(ben.circles.of(circle).history(id(chi, circle)).length, 1)
  const bad = stranger(await invite(ana, circle), d => ({ ...d, macs: [{ ...d.macs[0], line: "A".repeat(43) }] }))
  bad.come()
  await until(() => bad.said.some(s => s.startsWith("closed")), 8000, "refused")
  assert.equal(ana.circle(circle)!.asks, undefined)
  ana.stop()
  ana.start()
  ben.stop()
  ben.start()
  assert.equal(ana.people(circle).length, 3)
  assert.equal(ben.people(circle).length, 3)
})

test("one circle that can't be opened doesn't stop the rest, and can only be removed", async t => {
  const ana = mac(t, "Ana")
  const broken = await make(ana, "Broken")
  const before = new Set(folders(ana))
  const fine = await make(ana, "Fine")
  ana.stop()
  writeFileSync(join(ana.home, "circles", [...before][0]!, "keys.json"), "{")
  ana.start()
  assert.equal(ana.circle(broken)!.note, "Pact can't open this circle on this Mac.")
  assert.deepEqual(ana.circle(broken)!.people, [])
  assert.equal(ana.people(fine).length, 1)
  await invite(ana, fine)
  await assert.rejects(invite(ana, broken))
  await ana.circles.handlers.circle({ id: broken, leave: true })
  assert.deepEqual(ana.circles.list().map(c => c.id), [fine])
  assert.equal(folders(ana).length, 1)
})

test("a Mac is named by its member and its id together: a card with another's Mac id gets nothing of theirs", { timeout: 60_000 }, async t => {
  const { ana, ben, chi, circle } = await three(t)
  const benMac = ben.circles.of(circle).cards[id(ben, circle)]!.macs[0]!, own = chi.circles.of(circle).cards[id(chi, circle)]!.macs[0]!
  const from: [string, string][] = []
  ana.circles.of(circle).mesh.on((f, m) => { if ("said" in m) from.push([f.member, m.said.words]) })
  const chiId = id(chi, circle), benId = id(ben, circle), anaId = id(ana, circle)
  chi.circles.of(circle).mesh.send(anaId, { cards: [nextCard(chi, circle, { macs: [{ ...own, id: benMac.id }] })] })
  await until(() => ana.circles.of(circle).history(chiId).length === 2, 8000, "taken")
  chi.circles.check()
  // said again until it arrives: the line that Chi had may be shut and not yet known to be
  let n = 0
  await until(() => {
    if (++n % 25 === 1) chi.circles.of(circle).mesh.send(anaId, { said: { room: "r", id: `x${n}`, words: "I am Chi", at: 1 } })
    return from.length
  }, 15_000, "said")
  assert.deepEqual(from[0], [chiId, "I am Chi"])
  assert.ok(from.every(one => one[0] === chiId))
  ben.stop()
  ana.circles.of(circle).mesh.send(benId, { said: { room: "r", id: "y", words: "only for Ben", at: 1 } })
  await pause(800)
  assert.ok(!chi.heard.some(x => x.includes("only for Ben")))
  ben.start()
  await until(() => ana.circles.of(circle).mesh.here(benId), 8000, "Ben is reached")
})

test("a card with a key or a meeting point of somebody else's is refused, and taken once the other is out", { timeout: 60_000 }, async t => {
  const { ana, ben, chi, circle } = await three(t)
  const chiId = id(chi, circle), benId = id(ben, circle), anaId = id(ana, circle)
  const own = chi.circles.of(circle).cards[chiId]!.macs[0]!, benCard = ben.circles.of(circle).cards[benId]!.macs[0]!
  for (const field of ["key", "line", "meet"] as const) {
    chi.circles.of(circle).mesh.send(anaId, { cards: [nextCard(chi, circle, { macs: [{ ...own, [field]: benCard[field] }] })] })
    await until(() => ana.circle(circle)!.note, 8000, field)
    assert.equal(ana.circle(circle)!.note, "Chi's card names a Mac that is Ben's. Pact didn't take it.")
    assert.equal(ana.circles.of(circle).history(chiId).length, 1)
  }
  // Chi got there first with what is in fact Ben's next Mac
  const second = { ...benCard, id: "second", key: "b".repeat(64), line: b64(newKeys().public), meet: "B".repeat(22) }
  ben.stop() // so that Ben's Mac hasn't got Chi's card when it makes its own
  chi.circles.of(circle).recard({ macs: [own, second] })
  await until(() => ana.circles.of(circle).history(chiId).length === 2, 8000, "Chi's is there")
  ben.start()
  ben.circles.of(circle).recard({ macs: [benCard, second] })
  await until(() => ana.circle(circle)!.note?.startsWith("Ben's card"), 8000, "Ben's is refused")
  await ana.circles.handlers.circle({ id: circle, remove: chiId })
  ben.circles.check()
  await until(() => ana.circles.of(circle).history(benId).length === 2, 8000, "taken at the next know")
  assert.equal(ana.circle(circle)!.note, undefined)
})

test("one rule for names: sixty signs as they are seen, never half a sign, for one's own and for everyone else's", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), ben = mac(t, "Ben"), dee = mac(t, "Dee")
  const circle = await make(ana), foxes = "🦊".repeat(60)
  await enter(ana, circle, ben)
  await dee.circles.handlers.joinCircle({ code: await invite(ana, circle), me: { name: foxes, avatar: "fire" } })
  await yes(ana, circle)
  await until(() => dee.people(circle).length === 3, 8000, "in")
  await ben.circles.handlers.circle({ id: circle, me: { name: `${foxes}🦊` } })
  await until(() => ana.people(circle).filter(n => n === foxes).length === 2, 8000, "cut to sixty")
  await ben.circles.handlers.circle({ id: circle, me: { name: "Ben \ud83e again\u202e" } })
  await until(() => ana.people(circle).includes("Ben  again"), 8000, "no half sign, nothing that turns text")
  const benId = id(ben, circle), versions = ana.circles.of(circle).history(benId).length
  for (const name of [" \u202e\n", " spaced ", "x".repeat(61)]) {
    ben.circles.of(circle).mesh.send(id(ana, circle), { cards: [nextCard(ben, circle, { name })] })
  }
  await pause(800)
  assert.equal(ana.circles.of(circle).history(benId).length, versions)
})

test("two people whose names look the same are told apart, and a question about such a name says so", { timeout: 60_000 }, async t => {
  const { ana, ben, chi, circle } = await three(t)
  const beside = () => ana.circle(circle)!.people.map(p => [p.name, p.beside])
  assert.deepEqual(beside(), [["Ana", undefined], ["Ben", undefined], ["Chi", undefined]])
  await chi.circles.handlers.circle({ id: circle, me: { name: "b en" } })
  await until(() => ana.people(circle).includes("b en"), 8000, "renamed")
  assert.deepEqual(beside(), [["Ana", undefined], ["Ben", "here first"], ["b en", "called Chi before"]])
  const dee = mac(t, "Dee")
  await dee.circles.handlers.joinCircle({ code: await invite(ana, circle), me: { name: "ANA", avatar: "fire" } })
  assert.equal((await asked(ana, circle)).note, "There is already a ANA in this circle.")
  await yes(ana, circle)
  await until(() => ana.circle(circle)!.people.length === 4, 8000, "in")
  assert.deepEqual(beside().filter(([n]) => n!.toLowerCase() === "ana"), [["Ana", "here first"], ["ANA", "joined later"]])
})

test("an invitation sent to someone in another circle says in the question whom it was for", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia")
  const friends = await make(ana, "Friends"), family = await make(ana, "Family")
  await enter(ana, friends, mia)
  const { code } = await ana.circles.handlers.invite({ circle: family, person: id(mia, friends), from: friends })
  stranger(code).come()
  assert.equal((await asked(ana, family)).note, "Zed opened the invitation you sent to Mia.")
})

// Coming in

test("someone whose card is refused is on nobody's list, and others can still come in", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), dee = mac(t, "Dee")
  const circle = await make(ana)
  const them = stranger(await invite(ana, circle), d => ({ ...d, practice: true }))
  them.come()
  await until(() => them.said.some(s => s.startsWith("closed")) || ana.circle(circle)!.asks, 8000, "refused or asked")
  if (ana.circle(circle)!.asks) await yes(ana, circle)
  await pause(500)
  assert.equal(ana.circles.of(circle).list.members.length, 1)
  await enter(ana, circle, dee)
})

test("after 201 versions of one card somebody new still comes in, and there are never more than 500", { timeout: 90_000 }, async t => {
  const ana = mac(t, "Ana"), chi = mac(t, "Chi"), dee = mac(t, "Dee")
  const circle = await make(ana)
  await enter(ana, circle, chi)
  const chiId = id(chi, circle), now = chi.circles.of(circle).cards[chiId]!, keys = keysIn(chi)
  const all = Array.from({ length: 500 }, (_, i) => signed("card", { ...now, v: i + 2 }, keys))
  const send = (from: number, to: number) => { for (let at = from; at < to; at += 50) chi.circles.of(circle).mesh.send(id(ana, circle), { cards: all.slice(at, Math.min(at + 50, to)) }) }
  send(0, 200)
  await until(() => ana.circles.of(circle).history(chiId).length === 201, 20_000, "201")
  await enter(ana, circle, dee, [chi])
  await until(() => dee.circles.of(circle).history(chiId).length === 201, 8000, "all of them")
  send(200, 500)
  chi.circles.of(circle).mesh.send(id(ana, circle), { said: { room: "r", id: "after", words: "x", at: 1 } })
  await until(() => ana.heard.some(x => x.includes('"after"')), 30_000, "all arrived")
  assert.equal(ana.circles.of(circle).history(chiId).length, 500)
})

test("one's own Mac says when it has changed too often", { timeout: 90_000 }, async t => {
  const ana = mac(t, "Ana")
  const circle = await make(ana)
  for (let i = 1; i < 500; i++) ana.circles.of(circle).recard({})
  const often = { message: "You’ve changed this too often in this circle. Leave it and come back with a new invitation." }
  assert.throws(() => ana.circles.of(circle).recard({}), often)
  await assert.rejects(ana.circles.handlers.circle({ id: circle, me: { name: "Ana B" } }), often)
})

test("their Pact stops right after the yes: after a restart they are in", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia")
  const circle = await make(ana)
  await mia.circles.handlers.joinCircle({ code: await invite(ana, circle), me: mia.me })
  await asked(ana, circle)
  mia.onHeard = text => { if (text.includes('"lists"')) { mia.onHeard = undefined; mia.stop() } }
  await yes(ana, circle)
  await until(() => !mia.onHeard, 8000, "stopped")
  await pause(500)
  mia.start()
  await until(() => mia.people(circle).join() === "Ana,Mia" && !mia.circles.joining().length, 15_000, "in")
  assert.equal(folders(mia).length, 1)
})

test("an ended circle is replaced when they are invited back, and by no list that its people didn't sign", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), ben = mac(t, "Ben"), eve = mac(t, "Eve")
  const circle = await make(ana)
  await enter(ana, circle, ben)
  await ana.circles.handlers.circle({ id: circle, remove: id(ben, circle) })
  await until(() => ben.circle(circle)!.note === "You are no longer in this circle.", 8000, "removed")
  // somebody makes up a circle with the same id
  const made = await make(eve, "Book club")
  const store = openPrivate(eve.home), kept = readCircle(store, made)!, keys = keysIn(eve)
  store.close()
  eve.stop()
  const db = openPrivate(eve.home)
  db.remove("circle", made)
  writeCircle(db, { ...kept, id: circle, lists: [signed("list", { ...kept.lists[0]!.what, circle }, keys)], cards: { [kept.me]: [signed("card", { ...kept.cards[kept.me]![0]!.what, circle }, keys)] } })
  db.close()
  eve.start()
  await ben.circles.handlers.joinCircle({ code: await invite(eve, circle), me: ben.me })
  await yes(eve, circle)
  await until(() => ben.circles.joining()[0]?.note, 8000, "it came to nothing")
  assert.match(ben.circle(circle)!.note!, /no longer/)
  // and the real one does replace it
  await ben.circles.handlers.joinCircle({ code: await invite(ana, circle), me: ben.me })
  await yes(ana, circle)
  await until(() => ben.people(circle).join() === "Ana,Ben" && !ben.circle(circle)!.note, 8000, "back in")
  assert.equal(folders(ben).length, 1)
})

test("at the start, folders that belong to nothing are removed, and only those with a name that Pact gives", async t => {
  const ana = mac(t, "Ana")
  const circle = await make(ana)
  ana.stop()
  const left = "A".repeat(22), mine = "my own folder"
  for (const name of [left, mine]) mkdirSync(join(ana.home, "circles", name))
  ana.start()
  assert.equal(folders(ana).length, 2)
  assert.ok(folders(ana).includes(mine) && !folders(ana).includes(left))
  assert.equal(ana.people(circle).length, 1)
})

// Going, and what others hear of it

test("ended while the others sleep: they hear it when they wake, and the folder goes when all have the words", { timeout: 60_000 }, async t => {
  const { ana, ben, chi, circle } = await three(t)
  ben.stop()
  chi.stop()
  await ana.circles.handlers.circle({ id: circle, leave: true })
  assert.deepEqual(ana.circles.list(), [])
  assert.equal(folders(ana).length, 1)
  ana.stop() // and so is her own Mac, for a while
  ana.start()
  assert.deepEqual(ana.circles.list(), [])
  ben.start()
  await until(() => /no longer/.test(ben.circle(circle)?.note ?? ""), 15_000, "Ben hears")
  await assert.rejects(invite(ben, circle))
  assert.equal(folders(ana).length, 1, "Chi hasn't heard")
  chi.start()
  await until(() => chi.circle(circle)?.note && folders(ana).length === 0, 15_000, "all have it")
  ana.stop()
  const after = openPrivate(ana.home)
  assert.deepEqual(after.list("cards"), [], "nothing of the cards is left either")
  after.close()
  ana.start()
  for (const m of [ben, chi]) assert.ok(!files(m.home).some(f => /(keys|portal)\.json$/.test(f)), `${m.name}'s keys are gone`)
})

test("removed while asleep: their Mac gets the list that says so", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), ben = mac(t, "Ben")
  const circle = await make(ana)
  await enter(ana, circle, ben)
  const benId = id(ben, circle)
  ben.stop()
  await ana.circles.handlers.circle({ id: circle, remove: benId })
  ana.stop()
  ana.start()
  ben.start()
  await until(() => ben.circle(circle)?.note === "You are no longer in this circle.", 15_000, "Ben hears")
  assert.ok(ben.people(circle).includes("Ben"), "names stay")
})

test("handed over and left while the new starter sleeps", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), ben = mac(t, "Ben")
  const circle = await make(ana)
  await enter(ana, circle, ben)
  ben.stop()
  await ana.circles.handlers.circle({ id: circle, starter: id(ben, circle) })
  await ana.circles.handlers.circle({ id: circle, leave: true })
  ben.start()
  await until(() => ben.people(circle).join() === "Ben", 15_000, "Ben hears both")
  await invite(ben, circle)
  await until(() => folders(ana).length === 0, 8000, "done")
})

test("removing someone who sleeps while something else changes: both happen", { timeout: 60_000 }, async t => {
  const { ana, ben, chi, circle } = await three(t)
  const chiId = id(chi, circle)
  chi.stop()
  const removing = ana.circles.handlers.circle({ id: circle, remove: chiId })
  const renaming = ana.circles.handlers.circle({ id: circle, name: "New name" })
  await Promise.all([removing, renaming])
  assert.deepEqual(ana.people(circle), ["Ana", "Ben"])
  chi.start()
  await until(() => chi.circle(circle)?.note, 15_000, "Chi hears")
  await until(() => ben.circle(circle)!.name === "New name" && ben.people(circle).length === 2, 8000, "Ben has both")
})

test("turned away by every Mac that was reached: the circle says so, until one lets this Mac in", { timeout: 60_000 }, async t => {
  const { ana, ben, chi, circle } = await three(t)
  const chiId = id(chi, circle)
  chi.stop()
  // the starter's Mac signs the removal, only Ben's hears it, and the starter's sleeps before Chi's wakes
  await ana.circles.handlers.circle({ id: circle, remove: chiId })
  await until(() => ben.people(circle).length === 2, 8000, "Ben knows")
  ana.stop()
  chi.start()
  await until(() => chi.circle(circle)!.note === "Nobody in this circle lets this Mac in. You may have been taken out.", 15_000, "the word")
  ana.start()
  await until(() => chi.circle(circle)!.note === "You are no longer in this circle.", 15_000, "and then it is known")
})

test("an introduction waits for a Mac that sleeps, and goes once it is used", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia")
  const friends = await make(ana, "Friends"), family = await make(ana, "The Tans")
  await enter(ana, friends, mia)
  const miaId = id(mia, friends)
  mia.stop()
  await ana.circles.handlers.invite({ circle: family, person: miaId, from: friends })
  assert.equal(ana.circle(family)!.invites[0]!.note, "For Mia. Their Mac gets it when it wakes.")
  await pause(12_000) // longer than a dialled line lasts
  ana.stop()
  ana.start()
  mia.start()
  const brought = await until(() => mia.circle(friends)!.brought, 15_000, "it arrives")
  await until(() => !ana.circle(family)!.invites[0]!.note, 8000, "and is known to have")
  await mia.circles.handlers.joinCircle({ code: brought.code, me: mia.me })
  await yes(ana, family)
  await until(() => mia.circle(family), 8000, "in")
  assert.equal(mia.circle(friends)!.brought, undefined)
  await mia.circles.handlers.circle({ id: family, leave: true })
  mia.stop()
  const after = openPrivate(mia.home)
  assert.ok(!JSON.stringify(after.get("circle", friends)).includes("The Tans"))
  after.close()
})

test("an introduction whose time is over is shown no more", async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia")
  const friends = await make(ana, "Friends"), family = await make(ana, "Family")
  await enter(ana, friends, mia)
  await ana.circles.handlers.invite({ circle: family, person: id(mia, friends), from: friends })
  await until(() => mia.circle(friends)!.brought, 8000, "it arrives")
  mia.later(DAY + 60_000)
  assert.equal(mia.circle(friends)!.brought, undefined)
})

// The smaller ones

test("a card that is old already costs no checking of its signature", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), chi = mac(t, "Chi")
  const circle = await make(ana)
  await enter(ana, circle, chi)
  const old = signed("card", chi.circles.of(circle).cards[id(chi, circle)]!, keysIn(chi))
  for (const name of ["Chi 2", "Chi 3"]) {
    await chi.circles.handlers.circle({ id: circle, me: { name } })
    await until(() => ana.people(circle).includes(name), 8000, name)
  }
  let worst = 0, last = performance.now()
  const tick = setInterval(() => { worst = Math.max(worst, performance.now() - last); last = performance.now() }, 5)
  for (let i = 0; i < 3; i++) chi.circles.of(circle).mesh.send(id(ana, circle), { cards: Array(200).fill(old) })
  chi.circles.of(circle).mesh.send(id(ana, circle), { said: { room: "r", id: "after", words: "x", at: 1 } })
  await until(() => ana.heard.some(x => x.includes('"after"')), 15_000, "all arrived")
  clearInterval(tick)
  assert.ok(worst < 400, `stood still for ${Math.round(worst)} ms`)
})

test("two versions says whose, and goes when the next one is in", { timeout: 60_000 }, async t => {
  const { ana, ben, chi, circle } = await three(t)
  const card = chi.circles.of(circle).cards[id(chi, circle)]!
  chi.circles.of(circle).mesh.send(id(ben, circle), { cards: [signed("card", { ...card, name: "Another Chi" }, keysIn(chi))] })
  await until(() => ben.circle(circle)!.note, 8000, "told")
  assert.equal(ben.circle(circle)!.note, "Chi sent two different versions with one number. Pact kept the one it had.")
  await chi.circles.handlers.circle({ id: circle, me: { name: "Chi B" } })
  await until(() => ben.people(circle).includes("Chi B"), 8000, "the next")
  assert.equal(ben.circle(circle)!.note, undefined)
})

test("after close() nothing keeps the process alive", { timeout: 60_000 }, async t => {
  const home = mkdtempSync(join(tmpdir(), "pact-circle-"))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const script = `
    import { openCircles } from ${JSON.stringify(new URL("../src/circles.ts", import.meta.url).href)}
    import { openPrivate } from ${JSON.stringify(new URL("../src/private.ts", import.meta.url).href)}
    const store = openPrivate(${JSON.stringify(home)}), me = { name: "Ana", avatar: "fire" }
    const circles = openCircles({ home: ${JSON.stringify(home)}, at: ${JSON.stringify(meeting.at)}, private: store, now: Date.now })
    const { circle } = await circles.handlers.newCircle({ name: "F", me })
    const { code } = await circles.handlers.invite({ circle })
    await circles.handlers.joinCircle({ code, me }).catch(() => {})
    circles.close()
    store.close()
  `
  const child = spawn(process.execPath, ["--input-type=module-typescript", "-e", script], { stdio: ["ignore", "inherit", "inherit"] })
  const done = await new Promise<number | null>(resolve => {
    const timer = setTimeout(() => { child.kill("SIGKILL"); resolve(null) }, 15_000)
    child.on("exit", code => { clearTimeout(timer); resolve(code) })
  })
  assert.equal(done, 0)
})

test("a Pact that stopped between keeping the circle and forgetting the invitation loses nothing", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia")
  const circle = await make(ana)
  const code = await invite(ana, circle)
  await mia.circles.handlers.joinCircle({ code, me: mia.me })
  await yes(ana, circle)
  await until(() => mia.people(circle).length === 2 && !mia.circles.joining().length, 8000, "in")
  mia.stop()
  const store = openPrivate(mia.home), folder = readCircle(store, circle)!.folder
  store.put("joining", "left-over", { id: "left-over", folder, link: code, name: "Mia", avatar: "fire", until: Date.now() + DAY, circle })
  store.close()
  mia.start()
  await pause(1000)
  assert.deepEqual(mia.circles.joining(), [])
  assert.equal(mia.people(circle).length, 2)
  assert.equal(folders(mia).length, 1)
  mia.stop()
  mia.start()
  assert.equal(mia.people(circle).length, 2)
})

test("an invitation shows new words at most 20 times to whoever opened it, whatever the other side does", { timeout: 60_000 }, async t => {
  const mia = mac(t, "Mia")
  // a Mac that isn't Pact's own, which breaks every line once it has words, to get new ones
  const keys = macKeys(), sealing = newKeys(), secret = randomBytes(16)
  const there = await macOpen(meeting, keys)
  await there.json()
  there.ws.send(JSON.stringify({ once: { print: printOf(passOf(secret)), until: Date.now() + 60_000, again: true } }))
  await there.json()
  const feeds = new Map<number, (packet: Uint8Array) => void>()
  let pairings = 0
  there.ws.on("message", (data: Buffer, binary) => {
    if (binary) return feeds.get(data.readUInt32BE(0))?.(new Uint8Array(data.subarray(4)))
    const n = JSON.parse(String(data)).came as number | undefined
    if (n === undefined) return
    feeds.set(n, seal({
      pattern: "XKpsk3", role: "responder", me: sealing, secret, meet: meetOf(keys.key), put: p => there.ws.send(packet(n, p)), broken() {},
      ready: () => { pairings++; setTimeout(() => there.ws.send(JSON.stringify({ close: n })), 50) },
    }))
  })
  await mia.circles.handlers.joinCircle({ code: writeCode({ meet: meetOf(keys.key), mac: sealing.public, secret }), me: mia.me })
  await until(() => mia.circles.joining()[0]?.note, 30_000, "it stops")
  assert.ok(pairings <= 21, `${pairings} pairings`)
  there.ws.close()
})

test("the last words hold nothing from before the one who gets them was in the circle", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), chi = mac(t, "Chi")
  const circle = await make(ana, "Before Chi")
  await ana.circles.handlers.circle({ id: circle, name: "With Chi" })
  await enter(ana, circle, chi)
  const chiId = id(chi, circle)
  chi.stop()
  await ana.circles.handlers.circle({ id: circle, remove: chiId })
  chi.start()
  await until(() => chi.circle(circle)?.note === "You are no longer in this circle.", 15_000, "Chi hears")
  assert.ok(!chi.heard.some(text => text.includes("Before Chi")))
})

// The second look

test("one yes writes one card, the one that was shown: nobody else comes in on it", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), circle = await make(ana), code = await invite(ana, circle), key = newKeys()
  const mia = stranger(code, d => d, "Mia", key)
  mia.come(false)
  await yes(ana, circle)
  await until(mia.let, 8000, "let in")
  const zed = stranger(code, d => d, "Zed", key) // the same key on the line, another card
  zed.come(false)
  await until(() => zed.closed() || zed.let(), 8000, "an answer to Zed")
  assert.equal(zed.let(), false)
  mia.hand()
  await until(() => ana.people(circle).join() === "Ana,Mia", 8000, "Mia is in")
  zed.hand()
  await pause(500)
  assert.deepEqual(ana.people(circle), ["Ana", "Mia"])
})

test("a card that names another line key than the handshake's is no card at all", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), circle = await make(ana)
  const zed = stranger(await invite(ana, circle), d => ({ ...d, macs: [{ ...d.macs[0], line: b64(newKeys().public) }] }))
  zed.come()
  await pause(700)
  assert.equal(ana.circle(circle)!.asks, undefined)
})

test("removed, and the card sent once more on an old line: they stay out", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), circle = await make(ana), code = await invite(ana, circle), key = newKeys()
  const mia = stranger(code, d => d, "Mia", key)
  mia.come(false)
  await yes(ana, circle)
  await until(mia.let, 8000, "let in")
  const first = mia.hand
  const old = mia.said.length
  mia.come(false) // a second line with the same card, before it is in
  await until(() => mia.said.slice(old).some(text => text.includes('"paired":true')), 8000, "told again")
  mia.hand()
  await until(() => ana.people(circle).length === 2, 8000, "in")
  await until(() => mia.said.filter(text => text.startsWith("closed")).length === 2, 8000, "both lines of the code close")
  await ana.circles.handlers.circle({ id: circle, remove: ana.circle(circle)!.people.find(p => !p.you)!.id })
  first()
  mia.hand()
  await pause(500)
  assert.deepEqual(ana.people(circle), ["Ana"])
})

test("taken back after the yes and before the card: nobody is written, and the line closes", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), circle = await make(ana), mia = stranger(await invite(ana, circle), d => d, "Mia")
  mia.come(false)
  await yes(ana, circle)
  await until(mia.let, 8000, "let in")
  await ana.circles.handlers.circle({ id: circle, uninvite: ana.circle(circle)!.invites[0]!.id })
  await until(mia.closed, 8000, "shut")
  mia.hand()
  await pause(500)
  assert.deepEqual(ana.people(circle), ["Ana"])
})

/** Eve takes a circle that she is in, or one of her own, and makes a list of its id that only she signed. */
function madeUp(eve: Mac, from: string, circle: string) {
  eve.stop()
  const store = openPrivate(eve.home), kept = readCircle(store, from)!, k = keysIn(eve)
  const me = kept.me, card = signed("card", { ...kept.cards[me]!.at(-1)!.what, circle, v: 1 }, k)
  store.remove("circle", from)
  writeCircle(store, { ...kept, id: circle, owed: undefined, lefts: [], lists: [signed("list", { circle, v: 1, name: "Book club", starter: me, members: [{ id: me, root: k.key }] }, k)], cards: { [me]: [card] } })
  store.close()
  eve.start()
}

test("a member's made-up circle with the id of a live one gets nowhere, and the live one isn't touched", { timeout: 60_000 }, async t => {
  const { ana, ben, chi, circle } = await three(t)
  madeUp(chi, circle, circle)
  const before = ben.people(circle)
  await ben.circles.handlers.joinCircle({ code: await invite(chi, circle), me: ben.me })
  await yes(chi, circle)
  await until(() => ben.circles.joining()[0]?.note, 8000, "it came to nothing")
  assert.equal(ben.circle(circle)!.name, "Friends")
  assert.deepEqual(ben.people(circle), before)
  assert.deepEqual(ana.people(circle), before)
})

test("removed while asleep and invited back before hearing it: the newer list of the known starter replaces the circle", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), ben = mac(t, "Ben"), circle = await make(ana)
  await enter(ana, circle, ben)
  ben.stop()
  await ana.circles.handlers.circle({ id: circle, remove: ana.circle(circle)!.people.find(p => !p.you)!.id })
  ana.stop() // and Ben never gets the last words
  const store = openPrivate(ana.home)
  writeCircle(store, { ...readCircle(store, circle)!, owed: [] })
  store.close()
  ana.start()
  ben.start()
  await ben.circles.handlers.joinCircle({ code: await invite(ana, circle), me: ben.me })
  await yes(ana, circle)
  await until(() => ben.circles.list().length === 1 && ben.people(circle).join() === "Ana,Ben" && !ben.circles.joining().length, 8000, "back in")
})

test("something else opens the invitation first, such as a phone's camera: the right person still comes in", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia"), circle = await make(ana), code = await invite(ana, circle)
  await assert.rejects(pair(meeting.at, code.split("#join=")[1]!, { name: "Phone", sign: "" }, { socket: socketFor(meeting.at), words: () => {} }))
  await mia.circles.handlers.joinCircle({ code, me: mia.me })
  await yes(ana, circle)
  await until(() => mia.people(circle).length === 2, 8000, "in")
})

test("handed over before the newcomer's Mac is back: they still come in", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), ben = mac(t, "Ben"), mia = mac(t, "Mia"), circle = await make(ana)
  await enter(ana, circle, ben)
  await mia.circles.handlers.joinCircle({ code: await invite(ana, circle), me: mia.me })
  mia.onHeard = text => { if (text.includes('"lists"')) { mia.onHeard = undefined; mia.stop() } }
  await yes(ana, circle)
  await pause(800)
  await ana.circles.handlers.circle({ id: circle, starter: id(ben, circle) })
  await pause(500)
  mia.start()
  await until(() => mia.people(circle).join() === "Ana,Ben,Mia" && !mia.circles.joining().length, 8000, "in")
  assert.equal(mia.circle(circle)!.starter, id(ben, circle))
})

/** Puts `people` more into Ana's circle, each with a card changed `versions` times, as years of use would. */
function crowd(ana: Mac, circle: string, people: number, versions: number) {
  ana.stop()
  const store = openPrivate(ana.home), kept = readCircle(store, circle)!, k = keysIn(ana), members = [...kept.lists[0]!.what.members], cards = { ...kept.cards }
  for (let i = 0; i < people; i++) {
    const own = edKeys(new Uint8Array(32).fill(i + 1)), member = `member-${i}`, line = b64(newKeys().public)
    members.push({ id: member, root: own.key })
    cards[member] = Array.from({ length: versions }, (_, v) => signed("card", {
      circle, member, v: v + 1, name: `Person ${i}`, avatar: "fire" as const, pact: { id: `pact-${i}`, key: edKeys(new Uint8Array(32).fill(i + 101)).key, name: `Person ${i}'s Pact`, ai: "" },
      macs: [{ id: `mac-${i}`, key: own.key, line, meet: `meet-${i}-`.padEnd(22, "x") }], phones: [],
    }, own))
  }
  writeCircle(store, { ...kept, lists: [...kept.lists, signed("list", { ...kept.lists[0]!.what, v: 2, members }, k)], cards })
  store.close()
  ana.start()
}
/** The longest that this thread worked without a moment for anything else, in ms. By its own time, so that a busy machine doesn't count. */
function stalls() {
  let worst = 0, last = process.threadCpuUsage()
  const tick = setInterval(() => {
    const now = process.threadCpuUsage()
    worst = Math.max(worst, (now.user - last.user + now.system - last.system) / 1000)
    last = now
  }, 2)
  return () => { clearInterval(tick); return Math.round(worst) }
}
const cardsIn = (heard: string[]) => heard.filter(text => text.startsWith('{"cards"')).flatMap(text => (JSON.parse(text).cards as { sig: string }[]).map(c => c.sig))

test("a circle of 29 with 500 cards each: somebody new gets in, nothing stands still meanwhile, and it never starts over", { timeout: 110_000 }, async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia"), circle = await make(ana)
  crowd(ana, circle, 28, 500)
  await mia.circles.handlers.joinCircle({ code: await invite(ana, circle), me: mia.me })
  const ask = await asked(ana, circle), from = performance.now(), worst = stalls()
  await ana.circles.handlers.letIn({ circle, id: ask.id, yes: true })
  await until(() => mia.circles.list().length, 90_000, "in")
  const stood = worst()
  t.diagnostic(`in after ${Math.round(performance.now() - from)} ms; stood still at most ${stood} ms`)
  assert.equal(mia.people(circle).length, 30)
  assert.equal(mia.heard.filter(text => text.startsWith('{"lists"')).length, 1, "started once")
  const cards = cardsIn(mia.heard)
  assert.equal(new Set(cards).size, cards.length, "nothing came twice")
  assert.ok(stood <= 50, `stood still for ${stood} ms`)
})

test("the starter's Pact stops in the middle of a large welcome: what had arrived isn't sent again", { timeout: 90_000 }, async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia"), circle = await make(ana)
  crowd(ana, circle, 28, 150)
  await mia.circles.handlers.joinCircle({ code: await invite(ana, circle), me: mia.me })
  let parts = 0
  mia.onHeard = text => { if (text.startsWith('{"cards"') && ++parts === 20) { mia.onHeard = undefined; ana.stop(); ana.start() } }
  await yes(ana, circle)
  await until(() => mia.circles.list().length, 60_000, "in")
  assert.equal(mia.people(circle).length, 30)
  const cards = cardsIn(mia.heard)
  assert.equal(new Set(cards).size, cards.length, "nothing came twice")
})

test("what a removed person's Mac is told afterwards is as it was when they were removed", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), zed = mac(t, "Zed"), circle = await make(ana)
  await enter(ana, circle, zed)
  const zedId = id(zed, circle)
  zed.stop()
  await ana.circles.handlers.circle({ id: circle, remove: zedId })
  await ana.circles.handlers.circle({ id: circle, me: { name: "Ana Newname" } })
  zed.heard.length = 0
  zed.start()
  await until(() => zed.circle(circle)?.note === "You are no longer in this circle.", 15_000, "Zed hears")
  assert.ok(!zed.heard.join().includes("Ana Newname"))
})

test("removed while asleep, and then the starter leaves: their Mac still hears it", { timeout: 60_000 }, async t => {
  const { ana, ben, chi, circle } = await three(t), chiId = id(chi, circle)
  chi.stop()
  await ana.circles.handlers.circle({ id: circle, remove: chiId })
  await ana.circles.handlers.circle({ id: circle, leave: true })
  await until(() => /no longer/.test(ben.circle(circle)?.note ?? ""), 15_000, "Ben hears")
  chi.start()
  await until(() => chi.circle(circle)?.note === "You are no longer in this circle." && folders(ana).length === 0, 15_000, "Chi hears, and all is gone at Ana's")
})

/** What a line that knows only a code's secret hears from the meeting point. */
async function knock(code: string) {
  const c = readCode(code.split("#join=")[1]!)!, said: string[] = []
  const ws = new WebSocket(`${meeting.ws}/line/${b64(c.meet)}`, ["pact.1", passOf(c.secret)], { origin: meeting.at })
  ws.on("error", () => {})
  ws.on("message", (data: Buffer, binary) => { if (!binary) said.push(String(data)) })
  ws.on("close", closed => said.push(`closed ${closed}`))
  await until(() => said.length, 8000, "an answer")
  await pause(200)
  ws.close()
  return said
}

test("a code that is used up or taken back is forgotten by the meeting point", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia"), circle = await make(ana)
  const used = await invite(ana, circle)
  assert.deepEqual(await knock(used), ["here"])
  await mia.circles.handlers.joinCircle({ code: used, me: mia.me })
  await yes(ana, circle)
  await until(() => mia.people(circle).length === 2, 8000, "in")
  assert.deepEqual(await knock(used), ["closed 4403"])
  const back = await invite(ana, circle)
  await ana.circles.handlers.circle({ id: circle, uninvite: ana.circle(circle)!.invites[0]!.id })
  await pause(200)
  assert.deepEqual(await knock(back), ["closed 4403"])
})

test("a guest who isn't let in is said so at the invitation, and the note goes with it", { timeout: 60_000 }, async t => {
  const { ana, ben, circle } = await three(t)
  const line = ben.circles.of(circle).cards[id(ben, circle)]!.macs[0]!.line, key = newKeys()
  // a card that names Ben's meeting point
  const meet = ben.circles.of(circle).cards[id(ben, circle)]!.macs[0]!.meet
  stranger(await invite(ana, circle), d => ({ ...d, name: "Zed", macs: [{ ...d.macs[0], meet }] }), "Zed", key).come()
  const note = "Zed's card names a Mac that is Ben's. Pact didn't take it."
  await until(() => ana.circle(circle)!.invites[0]?.note === note, 8000, "said at the invitation")
  assert.equal(ana.circle(circle)!.note, undefined)
  ana.stop()
  ana.start()
  assert.equal(ana.circle(circle)!.invites[0]!.note, note, "also after a restart")
  await ana.circles.handlers.circle({ id: circle, uninvite: ana.circle(circle)!.invites[0]!.id })
  assert.ok(!JSON.stringify(ana.circle(circle)).includes("Zed"))
  assert.ok(line)
})

test("somebody who stops waiting after the yes leaves again, also when the starter's Mac is away just then", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), mia = mac(t, "Mia"), circle = await make(ana)
  await mia.circles.handlers.joinCircle({ code: await invite(ana, circle), me: mia.me })
  mia.onHeard = text => { if (text.includes('"lists"')) { mia.onHeard = undefined; mia.stop() } }
  await yes(ana, circle)
  await pause(500)
  ana.stop()
  mia.start()
  await pause(500)
  await mia.circles.handlers.stopJoining({ id: mia.circles.joining()[0]!.id })
  assert.deepEqual(mia.circles.joining(), [])
  mia.stop() // and their own Pact stops before it could be said
  mia.start()
  assert.deepEqual(mia.circles.joining(), [])
  ana.start()
  await until(() => ana.people(circle).join() === "Ana" && folders(mia).length === 0, 30_000, "Mia is out again")
  assert.deepEqual(mia.circles.list(), [])
})

test("eight invitations asked for at once: five, and the others are told", { timeout: 60_000 }, async t => {
  const ana = mac(t, "Ana"), circle = await make(ana)
  const all = await Promise.allSettled(Array.from({ length: 8 }, () => invite(ana, circle)))
  assert.equal(all.filter(one => one.status === "fulfilled").length, 5)
  assert.equal(ana.circle(circle)!.invites.length, 5)
  for (const one of all) if (one.status === "rejected") assert.match((one.reason as Error).message, /Five invitations are open/)
})
