// The Mac's side of the portal, against a stand-in for its meeting point.
import test, { type TestContext } from "node:test"
import assert from "node:assert/strict"
import { createPublicKey, verify } from "node:crypto"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { liar, type Liar } from "../../relay/test/liar.ts"
import { changed, clock, codeFor, listen, macAt, socketFor, talk, visit } from "../../relay/test/visit.ts"
import { pair } from "../../sealed/src/browser.ts"
import { meetOf, passOf, printOf, readCode, unb64, b64 } from "../../sealed/src/seal.ts"
import { openPortal } from "../src/portal.ts"

async function world(t: TestContext) {
  const meeting = await liar(), time = clock()
  const mac = macAt(meeting.at, { now: time.now, later: time.later })
  t.after(() => { mac.remove(); meeting.close() })
  await changed(mac.portal, () => mac.portal.reached())
  return { meeting, time, ...mac }
}
const let_in = (meeting: Liar) => meeting.said.filter(m => m.let).at(-1).let as string[]
const kept = (home: string) => JSON.parse(readFileSync(join(home, "portal.json"), "utf8"))
/** A browser that was let in, with a line that has spoken. */
async function inside(t: TestContext, w: Awaited<ReturnType<typeof world>>, o: Parameters<typeof visit>[2] = {}) {
  const heard = listen(w.portal)
  const v = await visit(w.portal, w.meeting.at, o)
  const paired = await v.done, phone = talk(paired, w.meeting.at)
  t.after(() => phone.close())
  await phone.until(() => phone.lines.length)
  phone.say("hello")
  await heard.until(() => heard.heard.length)
  return { paired, phone, heard }
}

test("its two keys are made once, and kept in a file for the owner only", async t => {
  const { home, meeting, portal } = await world(t)
  const file = join(home, "portal.json")
  assert.equal(statSync(file).mode & 0o777, 0o600)
  const before = readFileSync(file, "utf8"), first = meeting.greetings[0]!.url
  portal.close()
  chmodSync(file, 0o644)
  const again = openPortal({ home, at: meeting.at, now: Date.now })
  t.after(() => again.close())
  await changed(again, () => again.reached())
  assert.ok(readFileSync(file, "utf8") === before)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(meeting.greetings.at(-1)!.url, first, "the same meeting point")
})

test("a list that can't be read is said so, and left as it is", () => {
  const home = mkdtempSync(join(tmpdir(), "pact-portal-"))
  try {
    for (const bad of ["{", "{}", '{"me":{"secret":"x","public":"y"},"meet":"z","browsers":5}']) {
      writeFileSync(join(home, "portal.json"), bad)
      assert.throws(() => openPortal({ home, at: "http://127.0.0.1:1", now: Date.now }), { message: "Pact's list of paired browsers can't be read. Restore portal.json in Pact's folder from a backup." })
      assert.equal(readFileSync(join(home, "portal.json"), "utf8"), bad)
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test("it proves to its meeting point that it holds the key the meeting point is named after", async t => {
  const { meeting } = await world(t)
  const { url, headers } = meeting.greetings[0]!
  const [key, at, signature] = headers.authorization!.replace(/^Pact /, "").split(".") as [string, string, string]
  const meet = url!.slice("/mac/".length)
  assert.equal(meet, b64(meetOf(unb64(key))))
  const host = new URL(meeting.at).host
  const spki = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: key }, format: "jwk" })
  assert.ok(verify(null, Buffer.from(`pact/1 meet ${host} ${meet} ${at}`), spki, unb64(signature)))
  assert.ok(Math.abs(Date.now() - Number(at)) < 60_000)
})

test("a code is shown once the meeting point knows it, and it holds the meeting point, the Mac's key and a secret", async t => {
  const { meeting, portal, time } = await world(t)
  const { code, until } = await portal.code({ what: "mine" })
  assert.equal(until, time.now() + 120_000)
  const c = readCode(code)!
  assert.equal(b64(c.meet), meeting.greetings[0]!.url!.slice("/mac/".length))
  const told = meeting.said.find(m => m.once).once
  assert.ok(told.print === printOf(passOf(c.secret)) && told.until === until)
  assert.ok(!JSON.stringify(meeting.said).includes(b64(c.secret)), "the meeting point never gets the secret")
})

test("no code without a meeting point, and none that it never said it knows", async t => {
  const { meeting, portal, time } = await world(t)
  meeting.mute = true
  const unanswered = portal.code({ what: "mine" })
  await meeting.until(() => meeting.said.some(m => m.once))
  time.fire(10_000)
  await assert.rejects(unanswered, { name: "Sorry", message: "Pact can't reach its meeting point. Check that this Mac is online, then try again." })
  const home = mkdtempSync(join(tmpdir(), "pact-portal-"))
  const away = openPortal({ home, at: "http://127.0.0.1:1", now: Date.now })
  t.after(() => { away.close(); rmSync(home, { recursive: true, force: true }) })
  await assert.rejects(away.code({ what: "mine" }), { name: "Sorry" })
})

test("yes keeps the browser and tells the meeting point its pass's fingerprint", async t => {
  const { meeting, portal, home, time } = await world(t)
  const v = await visit(portal, meeting.at, { name: "Ana's phone" })
  const paired = await v.done
  assert.deepEqual(v.asked.words.length, 3)
  const [only] = portal.list()
  assert.deepEqual(only, { id: v.asked.id, name: "Ana's phone", what: "mine", here: false, seen: time.now() })
  assert.ok(let_in(meeting).join() === printOf(paired.pass))
  assert.equal(kept(home).browsers.length, 1)
  assert.ok(!readFileSync(join(home, "portal.json"), "utf8").includes(paired.pass), "only the fingerprint is kept")
  assert.deepEqual(portal.asks(), [])
})

test("no keeps nothing", async t => {
  const { meeting, portal, home } = await world(t)
  const v = await visit(portal, meeting.at, { yes: false })
  await assert.rejects(v.done, /The Mac said no/)
  assert.deepEqual([portal.list(), portal.asks(), kept(home).browsers], [[], [], []])
})

test("a friend is kept for their visit and no longer, and their line is cut when it is over", async t => {
  const w = await world(t)
  const { heard } = await inside(t, w, { name: "Ben", visit: { what: "friend", job: "job-1", may: "watch", minutes: 30 } })
  const [ben] = w.portal.list()
  assert.deepEqual([ben!.what, ben!.job, ben!.may, ben!.until, ben!.here], ["friend", "job-1", "watch", w.time.now() + 30 * 60_000, true])
  w.time.fire(30 * 60_000)
  await w.meeting.until(() => !let_in(w.meeting).length)
  assert.deepEqual([w.portal.list(), heard.ended], [[], [0]])
  assert.equal(kept(w.home).browsers.length, 0)
})

test("a friend whose time ran out while the Mac slept is not let in", async t => {
  const w = await world(t)
  const v = await visit(w.portal, w.meeting.at, { visit: { what: "friend", job: "j", may: "control", minutes: 5 } })
  const paired = await v.done, heard = listen(w.portal)
  w.time.jump(6 * 60_000) // no timer has had its turn
  const phone = talk(paired, w.meeting.at)
  t.after(() => phone.close())
  await w.meeting.until(() => w.meeting.said.some(m => m.close !== undefined))
  assert.deepEqual([heard.lines.length, w.portal.list()], [0, []])
})

test("end takes a browser out at once: from the list, from the meeting point and from its lines", async t => {
  const w = await world(t), { heard, phone } = await inside(t, w)
  w.portal.end(w.portal.list()[0]!.id)
  assert.deepEqual([w.portal.list(), heard.ended, kept(w.home).browsers], [[], [0], []])
  await w.meeting.until(() => !let_in(w.meeting).length)
  await phone.until(() => phone.ended.length)
})

test("here and last seen follow the line, and only once it has said something that opens", async t => {
  const w = await world(t)
  const v = await visit(w.portal, w.meeting.at), paired = await v.done, heard = listen(w.portal)
  w.time.jump(1000)
  const phone = talk(paired, w.meeting.at)
  t.after(() => phone.close())
  await phone.until(() => phone.lines.length)
  await heard.until(() => heard.lines.length)
  assert.equal(w.portal.list()[0]!.here, false, "an old first packet played again would look the same")
  phone.say("hello")
  await heard.until(() => heard.heard.length)
  assert.deepEqual([w.portal.list()[0]!.here, w.portal.list()[0]!.seen], [true, w.time.now()])
  w.time.jump(5000)
  phone.close()
  await changed(w.portal, () => !w.portal.list()[0]!.here)
  assert.deepEqual([w.portal.list()[0]!.seen, kept(w.home).browsers[0].seen, heard.ended], [w.time.now(), w.time.now(), [0]])
})

test("a line that the service closes is closed at the meeting point, and the browser opens another", async t => {
  const w = await world(t), { heard, phone } = await inside(t, w)
  heard.lines[0]!.close()
  await phone.until(() => phone.lines.length === 2)
  await heard.until(() => heard.lines.length === 2)
  assert.deepEqual(heard.ended, [0])
})

test("an unanswered question is a no after two minutes, and a yes that comes late does nothing", async t => {
  const { meeting, portal, time } = await world(t)
  const { code } = await portal.code({ what: "mine" })
  const done = pair(meeting.at, code, { name: "Phone", sign: "" }, { socket: socketFor(meeting.at), words() {} })
  done.catch(() => {})
  await changed(portal, () => portal.asks().length)
  const { id } = portal.asks()[0]!
  time.fire(120_000)
  assert.deepEqual(portal.asks(), [])
  portal.answer(id, true)
  await assert.rejects(done)
  assert.deepEqual(portal.list(), [])
})

test("a yes after the Mac slept through the two minutes lets nobody in", async t => {
  const { meeting, portal, time } = await world(t)
  const { code } = await portal.code({ what: "mine" })
  const done = pair(meeting.at, code, { name: "Phone", sign: "" }, { socket: socketFor(meeting.at), words() {} })
  done.catch(() => {})
  await changed(portal, () => portal.asks().length)
  time.jump(120_001) // no timer has had its turn
  portal.answer(portal.asks()[0]!.id, true)
  await assert.rejects(done, /The Mac said no/)
  assert.deepEqual([portal.list(), portal.asks()], [[], []])
})

test("a browser that leaves takes its question with it", async t => {
  const { meeting, portal } = await world(t)
  const { code } = await portal.code({ what: "mine" })
  const done = pair(meeting.at, code, { name: "Phone", sign: "" }, { socket: socketFor(meeting.at), words() {} })
  done.catch(() => {})
  await changed(portal, () => portal.asks().length)
  meeting.mac()!.send(JSON.stringify({ gone: meeting.lines()[0] }))
  await changed(portal, () => !portal.asks().length)
})

test("the Mac holds a code to its time itself, whatever the meeting point lets through", async t => {
  const { meeting, portal, time } = await world(t)
  const { code } = await codeFor(portal)
  time.jump(120_001)
  await assert.rejects(pair(meeting.at, code, { name: "Late", sign: "" }, { socket: socketFor(meeting.at), words() {} }), /used or too old/)
  assert.deepEqual(portal.asks(), [])
})

test("a browser's name can't move the words around it, and can't be endless", async t => {
  const { meeting, portal } = await world(t)
  const v = await visit(portal, meeting.at, { name: `\u202Egnp.exe\n${"x".repeat(500)}`, yes: false })
  await assert.rejects(v.done)
  assert.equal(v.asked.name, "gnp.exe" + "x".repeat(53))
})

test("a yes that can't be written down lets nobody in", async t => {
  const { meeting, portal, home } = await world(t)
  const { code } = await codeFor(portal)
  const done = pair(meeting.at, code, { name: "Phone", sign: "" }, { socket: socketFor(meeting.at), words() {} })
  done.catch(() => {})
  await changed(portal, () => portal.asks().length)
  mkdirSync(join(home, "portal.json.new")) // where the file is written first
  assert.throws(() => portal.answer(portal.asks()[0]!.id, true), { code: "EISDIR" })
  await assert.rejects(done)
  assert.deepEqual([portal.list(), meeting.said.filter(m => m.let?.length)], [[], []])
})

test("nonsense from the meeting point stops nothing", async t => {
  const { meeting, portal } = await world(t)
  for (const nonsense of ["", "{", "null", "5", "[1]", '{"came":"x"}', '{"came":1}', '{"came":-1,"print":"p"}', '{"lines":5}', '{"lines":[1,[2]]}', '{"gone":99}', '{"once":5}']) meeting.tell(nonsense)
  meeting.tell(Buffer.from([1, 2]))
  meeting.tell(Buffer.from([0, 0, 0, 9, 1, 2, 3]))
  meeting.tell(JSON.stringify({ came: 7, print: "nobody" }))
  await meeting.until(() => meeting.said.some(m => m.close === 7))
  await portal.code({ what: "mine" })
})

test("it looks at its line every 45 seconds, and dials again if the line died without a word", async t => {
  const { meeting, time, portal } = await world(t)
  time.fire(45_000)
  await meeting.until(() => meeting.pings() === 1)
  await changed(portal, () => !time.waiting().includes(1500))
  meeting.deaf = true
  time.fire(45_000) // the question goes out, and nothing hears it
  time.fire(1500)
  meeting.deaf = false
  await changed(portal, () => !portal.reached())
  time.fire(0)
  await meeting.until(() => meeting.greetings.length === 2)
  await changed(portal, () => portal.reached())
})

test("check, for when the Mac wakes: one question mark on a good line", async t => {
  const { meeting, time, portal } = await world(t)
  portal.check()
  portal.check()
  await meeting.until(() => meeting.pings() === 1)
  await changed(portal, () => !time.waiting().includes(1500))
  assert.equal(meeting.pings(), 1)
  assert.equal(meeting.greetings.length, 1)
})

test("only the answer to its last question shows that the line lives: what comes before that gives it another 1.5 s", async t => {
  const { meeting, time, portal } = await world(t)
  const patience = () => time.waiting().filter(ms => ms === 1500)
  /** Until the Mac has heard everything said to it so far. */
  const through = () => new Promise<void>(done => { meeting.mac()!.once("pong", () => done()); meeting.mac()!.ping() })
  meeting.deaf = true
  portal.check()
  for (let i = 0; i < 3; i++) meeting.tell(JSON.stringify({ gone: 99 })) // on its way since before the line died
  await through()
  assert.deepEqual(patience(), [1500])
  meeting.tell("!") // the answer, behind a lot of others
  await through()
  assert.deepEqual(patience(), [])

  portal.check()
  meeting.tell(JSON.stringify({ gone: 99 }))
  await through()
  time.fire(1500)
  meeting.deaf = false
  assert.equal(portal.reached(), false)
  time.fire(0)
  await meeting.until(() => meeting.greetings.length === 2)
})

test("a lost line is dialled again, unless another of this Mac's took its place", async t => {
  const { meeting, time, portal } = await world(t)
  meeting.mac()!.close()
  await changed(portal, () => !portal.reached())
  time.fire(0)
  await changed(portal, () => portal.reached())
  meeting.mac()!.close(4409)
  await changed(portal, () => !portal.reached())
  assert.deepEqual(time.waiting(), [45_000])
  portal.check() // waking the Mac still tries: the other one may be gone by now
  await changed(portal, () => portal.reached())
})
