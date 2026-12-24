// A Mac and browsers through the real meeting point, as Cloudflare's local tool runs it.
import test, { after, before, type TestContext } from "node:test"
import assert from "node:assert/strict"
import { connect, createServer, type AddressInfo, type Socket } from "node:net"
import { pair, type Paired } from "../../sealed/src/browser.ts"
import { b64, newKeys, passOf, printOf, readCode, say, seal, type Sealed } from "../../sealed/src/seal.ts"
import { startLocal, type Local } from "./local.ts"
import { dial, lineDial, newPass, refused } from "./raw.ts"
import { changed, codeFor, listen, macAt, socketFor, talk, visit } from "./visit.ts"

let local: Local
before(async () => { local = await startLocal() })
after(async () => { await local.stop(); local.remove() })

function world(t: TestContext, reply = (words: string) => `got ${words.length}`) {
  const mac = macAt(local.at), heard = listen(mac.portal, reply)
  t.after(() => mac.remove())
  return { ...mac, heard }
}
function talking(t: TestContext, paired: Paired, at = local.at) {
  const phone = talk({ ...paired, at }, local.at)
  t.after(() => phone.close())
  return phone
}

test("a browser pairs with the same three words on both screens, then both ways are sealed, also 200 KB in pieces", async t => {
  const w = world(t)
  const v = await visit(w.portal, local.at, { name: "Ana's phone" }), paired = await v.done
  const { wordlist } = await import("@scure/bip39/wordlists/english.js")
  assert.deepEqual(v.onPhone().map(i => wordlist[i]), v.asked.words)
  const phone = talking(t, paired)
  await phone.until(() => phone.lines.length)
  phone.say("hello")
  await phone.until(() => phone.got.length === 1)
  phone.say("x".repeat(200_000))
  await phone.until(() => phone.got.length === 2)
  assert.deepEqual([phone.got, w.heard.who, w.heard.heard.map(h => h.length)], [["got 5", "got 200000"], ["Ana's phone"], [5, 200_000]])
})

test("someone photographed the code and is faster: the person's phone says so, and nothing is kept without a yes", async t => {
  const w = world(t), { code } = await codeFor(w.portal), c = readCode(code)!
  // The other one's program does what a browser does, and keeps its pass to try it afterwards.
  const pass = newPass(), url = `${local.ws}/line/${b64(c.meet)}`
  const other = await dial(url, { protocols: ["pact.1", passOf(c.secret)], origin: local.at })
  assert.ok(typeof other !== "number")
  assert.equal(await other.text(), "here")
  let theirs: Sealed | undefined
  const feed = seal({
    pattern: "XKpsk3", role: "initiator", me: newKeys(), them: c.mac, secret: c.secret, meet: c.meet,
    hello: new TextEncoder().encode(JSON.stringify({ print: printOf(pass), name: "Ana's phone", sign: "" })),
    put: p => other.ws.send(p), broken() {}, ready: line => { theirs = line },
  })
  feed(new Uint8Array(await other.binary()))
  feed(new Uint8Array(await other.binary())) // the bytes that the Mac held back

  let words = 0
  await assert.rejects(pair(local.at, code, { name: "Ana's phone", sign: "" }, { socket: socketFor(local.at), words: () => { words++ } }), { message: "That code didn't work. It may be used or too old. Ask your Mac for a new one." })
  assert.equal(words, 0, "the person's phone shows no words, so those on the Mac are on no screen of theirs")
  await changed(w.portal, () => w.portal.asks().length)
  assert.equal(w.portal.asks()[0]!.words.length, 3)
  assert.deepEqual(w.portal.list(), [])
  assert.equal(await refused(lineDial(local, b64(c.meet), pass)), 4403, "not before a yes")

  w.portal.answer(w.portal.asks()[0]!.id, false)
  const answers: string[] = []
  theirs!.onmessage = (_, d) => answers.push(say(d))
  feed(new Uint8Array(await other.binary()))
  assert.deepEqual(answers, ['{"paired":false}'])
  await other.closed
  assert.equal(await refused(lineDial(local, b64(c.meet), pass)), 4403, "nor after a no")
  assert.equal(await refused(lineDial(local, b64(c.meet), passOf(c.secret))), 4403, "and the code is dead")
})

test("a second scan of a code gets nowhere", async t => {
  const w = world(t)
  const v = await visit(w.portal, local.at)
  await v.done
  await assert.rejects(pair(local.at, v.code, { name: "b", sign: "" }, { socket: socketFor(local.at), words() {} }), /used or too old/)
  assert.equal(w.portal.list().length, 1)
})

test("remove on the Mac ends it at once, and it can't come back", async t => {
  const w = world(t)
  const v = await visit(w.portal, local.at), paired = await v.done, phone = talking(t, paired)
  await phone.until(() => phone.lines.length)
  phone.say("hello")
  await phone.until(() => phone.got.length)
  w.portal.end(w.portal.list()[0]!.id)
  assert.deepEqual([w.portal.list(), w.heard.ended], [[], [0]])
  phone.say("after the end")
  await phone.until(() => phone.states.includes("removed"))
  assert.deepEqual(w.heard.heard, ["hello"])
  assert.equal(await refused(lineDial(local, paired.meet, paired.pass)), 4403)
})

test("removed while it was away: the browser is told when it comes back, and stops asking", async t => {
  const w = world(t)
  const v = await visit(w.portal, local.at), paired = await v.done
  w.portal.end(w.portal.list()[0]!.id)
  const from = performance.now(), phone = talking(t, paired)
  await phone.until(() => phone.states.includes("removed"))
  assert.ok(performance.now() - from < 2000, "and is told at once")
  assert.deepEqual([phone.states, phone.lines.length, w.heard.lines.length], [["removed"], 0, 0])
})

test("the Mac goes away and comes back: the browser is told, and gets new keys without asking", async t => {
  const w = world(t)
  const v = await visit(w.portal, local.at), paired = await v.done, phone = talking(t, paired)
  await phone.until(() => phone.lines.length)
  w.portal.close()
  await phone.until(() => phone.states.includes("away"))
  assert.equal(phone.ended.length, 1)
  const again = macAt(local.at, { home: w.home }), heard = listen(again.portal, words => words)
  t.after(() => again.close())
  await phone.until(() => phone.lines.length === 2)
  phone.say("still here")
  await phone.until(() => phone.got.includes("still here"))
  assert.equal(heard.lines.length, 1)
})

/** A way to the meeting point that can go quiet without saying so, as for a phone that slept or left the house. */
async function quietable() {
  const cuts = new Set<() => void>(), sockets = new Set<Socket>(), port = Number(new URL(local.at).port)
  const server = createServer(a => {
    const b = connect(port, "127.0.0.1")
    let cut = false
    cuts.add(() => { cut = true })
    sockets.add(a).add(b)
    a.on("data", d => { if (!cut) b.write(d) })
    b.on("data", d => { if (!cut) a.write(d) })
    for (const s of [a, b]) s.on("error", () => {})
    a.on("close", () => b.destroy())
  })
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  return {
    at: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    cut: () => { for (const cut of cuts) cut() },
    close: () => { for (const s of sockets) s.destroy(); server.close() },
  }
}

test("a phone that slept: looked at when shown again, a dead line is replaced within 1.6 s", async t => {
  const w = world(t), net = await quietable()
  t.after(() => net.close())
  const v = await visit(w.portal, local.at), paired = await v.done, phone = talking(t, paired, net.at)
  await phone.until(() => phone.lines.length)
  phone.say("before")
  await phone.until(() => phone.got.length)
  net.cut() // nobody is told
  const from = performance.now()
  phone.check()
  await phone.until(() => phone.lines.length === 2)
  const took = performance.now() - from
  assert.ok(took < 1600, `replaced after ${took.toFixed(0)} ms`)
  assert.deepEqual([phone.states, phone.ended], [["here", "gone", "here"], [0]])
  phone.say("after")
  await phone.until(() => phone.got.length === 2)
  assert.deepEqual(w.heard.heard, ["before", "after"])
})
