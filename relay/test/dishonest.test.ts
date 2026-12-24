// The Dishonest relay: the meeting point belongs to the attacker, who sees every packet and does what they like with it.
import test, { type TestContext } from "node:test"
import assert from "node:assert/strict"
import { WebSocket } from "ws"
import { pair, type Paired } from "../../sealed/src/browser.ts"
import { b64, meetOf, newKeys, passOf, printOf, readCode, seal, unb64 } from "../../sealed/src/seal.ts"
import { liar, type Liar, type Trick } from "./liar.ts"
import { codeFor, listen, macAt, socketFor, talk, visit } from "./visit.ts"

const NAME = "Marlowe Quint"
const said = Array.from({ length: 8 }, (_, i) => `${i}: pay $24.00 to the lamp shop`)

async function world(t: TestContext) {
  const relay = await liar(), mac = macAt(relay.at), heard = listen(mac.portal)
  t.after(() => { mac.remove(); relay.close() })
  return { relay, portal: mac.portal, heard }
}
/** A paired browser with an open line that has spoken. Three packets have gone up: two of pairing and one of the new line.
 *  Four have come down, as the Mac also sends the bytes that it held back for the words. */
async function inside(t: TestContext, w: Awaited<ReturnType<typeof world>>, name = NAME) {
  const v = await visit(w.portal, w.relay.at, { name }), paired = await v.done
  const before = w.heard.lines.length
  const phone = talk(paired, w.relay.at)
  t.after(() => phone.close())
  await phone.until(() => phone.lines.length)
  await w.heard.until(() => w.heard.lines.length > before)
  return { paired, phone }
}

// What the attacker does to the packet with the fourth of the eight sentences: 7 on the way up, 8 on the way down.
const tricks: Record<string, { trick?: (at: number) => Trick; arrives: number }> = {
  "only reads": { arrives: 8 },
  "changes one bit": {
    arrives: 3,
    trick: at => (p, i, line) => {
      if (i !== at) return [[line, p]]
      const changed = Buffer.from(p)
      changed[changed.length - 20]! ^= 1
      return [[line, changed]]
    },
  },
  "repeats one": { arrives: 4, trick: at => (p, i, line) => i === at ? [[line, p], [line, p]] : [[line, p]] },
  "leaves one out": { arrives: 3, trick: at => (p, i, line) => i === at ? [] : [[line, p]] },
  "swaps two": {
    arrives: 3,
    trick: at => {
      let held: Buffer | undefined
      return (p, i, line) => i === at ? (held = p, []) : i === at + 1 ? [[line, p], [line, held!]] : [[line, p]]
    },
  },
}

const nothingReadable = (relay: Liar) => {
  const all = Buffer.concat(relay.seen)
  for (const word of ["lamp", "$24.00", NAME, "Marlowe"]) assert.ok(!all.includes(word), "nothing in the clear")
}

for (const [what, { trick, arrives }] of Object.entries(tricks)) {
  test(`a relay that ${what}: the Mac hears the start of what was said, in order and once`, async t => {
    const w = await world(t)
    w.relay.tricks.up = trick?.(7)
    const { phone } = await inside(t, w)
    for (const sentence of said) phone.say(sentence)
    if (trick) {
      await w.heard.until(() => w.heard.ended.length === 1)
      await phone.until(() => phone.lines.length === 2)
      await w.heard.until(() => w.heard.lines.length === 2)
    } else await w.heard.until(() => w.heard.heard.length === 8)
    assert.deepEqual(w.heard.heard, said.slice(0, arrives))
    if (trick) {
      phone.say("on the new line") // a new line opens, with new keys
      await w.heard.until(() => w.heard.heard.at(-1) === "on the new line")
      assert.equal(w.heard.heard.length, arrives + 1)
      const firsts = [...new Set(w.relay.up.map(([line]) => line))].map(line => w.relay.up.find(([l]) => l === line)![1].subarray(0, 32))
      assert.ok(Buffer.compare(firsts.at(-1)!, firsts.at(-2)!) !== 0)
    }
    nothingReadable(w.relay)
  })

  test(`a relay that ${what}, to the Mac's answers: the browser hears the start of what was said, in order and once`, async t => {
    const w = await world(t)
    w.relay.tricks.down = trick?.(8)
    const { phone } = await inside(t, w)
    for (const sentence of said) w.heard.lines[0]!.send(0, sentence)
    if (trick) {
      await phone.until(() => phone.ended.length === 1 && phone.lines.length === 2)
      await w.heard.until(() => w.heard.lines.length === 2)
    } else await phone.until(() => phone.got.length === 8)
    assert.deepEqual(phone.got, said.slice(0, arrives))
    if (trick) {
      w.heard.lines[1]!.send(0, "on the new line")
      await phone.until(() => phone.got.at(-1) === "on the new line")
      assert.equal(phone.got.length, arrives + 1)
    }
    nothingReadable(w.relay)
  })
}

test("a relay plays a whole old line to the Mac again: it answers the first packet and accepts nothing after it", async t => {
  const w = await world(t), { paired, phone } = await inside(t, w)
  phone.say(said[0]!)
  await w.heard.until(() => w.heard.heard.length === 1)
  const [first] = w.relay.up.at(-1)!
  const old = w.relay.up.filter(([line]) => line === first).map(([, p]) => p)
  assert.equal(old.length, 2)
  phone.close()
  await w.heard.until(() => w.heard.ended.length === 1)

  const replay = new WebSocket(`${w.relay.at.replace("http", "ws")}/line/${paired.meet}`, ["pact.1", paired.pass])
  const closed = new Promise<number>(done => replay.once("close", done))
  await new Promise<void>(done => replay.on("message", (data, binary) => { if (!binary && String(data) === "here") done() }))
  const sent = w.relay.down.length
  for (const packet of old) replay.send(packet)
  assert.equal(await closed, 4401)
  assert.equal(w.relay.down.length - sent, 1)
  assert.deepEqual(w.heard.heard, [said[0]])
  assert.equal(w.portal.list()[0]!.here, false)
})

test("a relay plays a whole old line to the browser again: it takes none of it", async t => {
  const w = await world(t), { phone } = await inside(t, w)
  w.heard.lines[0]!.send(0, said[0]!)
  await phone.until(() => phone.got.length === 1)
  const [first] = w.relay.down.at(-1)!
  const old = w.relay.down.filter(([line]) => line === first).map(([, p]) => p)
  assert.equal(old.length, 2)
  let played = false
  w.relay.tricks.down = (p, _, line) => played ? [[line, p]] : (played = true, old.map(o => [line, o] as [number, Buffer]))
  w.heard.lines[0]!.close()
  await phone.until(() => phone.states.filter(s => s === "gone").length === 2)
  assert.deepEqual([phone.lines.length, phone.got], [1, [said[0]]])
  await phone.until(() => phone.lines.length === 2) // and the next one, left alone, works
})

test("a relay answers the pairing itself: neither screen ever shows words", async t => {
  const w = await world(t)
  w.relay.tricks.up = (p, i, line) => {
    if (i !== 1) return [[line, p]]
    w.relay.toPhone(line, Buffer.concat([newKeys().public, newKeys().public.subarray(0, 16)])) // a key of its own, and a guess
    return []
  }
  const { code } = await codeFor(w.portal)
  let words = 0
  await assert.rejects(pair(w.relay.at, code, { name: NAME }, { socket: socketFor(w.relay.at), words: () => { words++ } }), /Ask your Mac for a new code/)
  assert.deepEqual([words, w.portal.asks(), w.portal.list()], [0, [], []])
})

test("a relay that pairs with the pass it saw, and no secret, gets no question onto the Mac's screen", async t => {
  const w = await world(t)
  const { code } = await codeFor(w.portal), c = readCode(code)!
  // Everything the relay can have: the pass, and even the Mac's key. Not the secret.
  const attacker = new WebSocket(`${w.relay.at.replace("http", "ws")}/line/${b64(c.meet)}`, ["pact.1", passOf(c.secret)])
  let feed: ((p: Uint8Array) => void) | undefined
  const closed = new Promise<void>(done => attacker.once("close", () => done()))
  attacker.on("message", (data: Buffer, binary) => {
    if (binary) return feed!(new Uint8Array(data))
    feed = seal({
      pattern: "XKpsk3", role: "initiator", me: newKeys(), them: c.mac, secret: new Uint8Array(16), meet: c.meet,
      hello: new TextEncoder().encode(JSON.stringify({ print: printOf("x"), name: NAME, sign: "0".repeat(64) })),
      put: p => attacker.send(p), broken() {}, ready() {},
    })
  })
  await closed
  assert.deepEqual([w.portal.asks(), w.portal.list()], [[], []])
})

test("a relay answers a paired browser's new line itself: the browser never takes it for the Mac", async t => {
  const w = await world(t), v = await visit(w.portal, w.relay.at), paired: Paired = await v.done
  assert.equal(paired.meet, b64(meetOf(unb64(w.relay.greetings[0]!.headers.authorization!.split(" ")[1]!.split(".")[0]!))))
  w.relay.tricks.up = (_, __, line) => {
    w.relay.toPhone(line, Buffer.concat([newKeys().public, newKeys().public.subarray(0, 16)]))
    return []
  }
  const phone = talk(paired, w.relay.at)
  t.after(() => phone.close())
  await phone.until(() => phone.states.includes("gone"))
  assert.deepEqual([phone.lines.length, w.heard.heard], [0, []])
})

for (const way of ["up", "down"] as const) {
  test(`a relay gives one browser's packets to another's line (${way}): both lines end, and nothing of it is heard`, async t => {
    const w = await world(t)
    const one = await inside(t, w, "One"), two = await inside(t, w, "Two")
    const [first, second] = w.relay.lines() as [number, number]
    let moved = false
    w.relay.tricks[way] = (p, _, line) => !moved && line === first ? (moved = true, [[second, p]]) : [[line, p]]
    const send = (words: string) => way === "up" ? one.phone.say(words) : w.heard.lines[0]!.send(0, words)
    send(said[0]!) // lands on the other's line, which ends
    await (way === "up" ? w.heard.until(() => w.heard.ended.includes(1)) : two.phone.until(() => two.phone.ended.length))
    send(said[1]!) // and its own line misses the first
    await (way === "up" ? w.heard.until(() => w.heard.ended.includes(0)) : one.phone.until(() => one.phone.ended.length))
    assert.deepEqual([w.heard.heard, one.phone.got, two.phone.got], [[], [], []])
  })
}
