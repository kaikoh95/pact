// The meeting point, as Cloudflare's local tool runs it.
import test, { after, before } from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { DatabaseSync } from "node:sqlite"
import { setTimeout as sleep } from "node:timers/promises"
import { passOf, readCode } from "../../sealed/src/seal.ts"
import { startLocal, type Local } from "./local.ts"
import { authorization, dial, lineDial, macDial, macKeys, macOpen, newPass, open, packet, printOf, refused, stubborn, upgrade, type MacKeys, type Peer } from "./raw.ts"
import { listen, macAt, talk, visit } from "./visit.ts"

let local: Local
before(async () => { local = await startLocal() })
after(async () => { await local.stop(); local.remove() })

/** A Mac that is there, and lets these passes in. */
async function mac(keys: MacKeys = macKeys(), ...passes: string[]) {
  const peer = await macOpen(local, keys)
  const lines = (await peer.json()).lines as [number, string][]
  if (passes.length) {
    peer.ws.send(JSON.stringify({ let: passes.map(printOf) }))
    await once(peer, newPass(), Date.now() - 1) // answered only after the list before it was taken
  }
  return { ...peer, keys, lines }
}
async function once(peer: Peer, pass: string, until = Date.now() + 60_000) {
  peer.ws.send(JSON.stringify({ once: { print: printOf(pass), until } }))
  const said = await peer.json()
  assert.equal(said.once, printOf(pass), JSON.stringify(Object.keys(said)))
}
async function line(keys: MacKeys, pass: string) {
  const peer = await lineDial(local, keys.meet, pass)
  if (typeof peer === "number") throw new Error(`refused with ${peer}`)
  return peer
}

test("the portal's own files are at every other address, and a socket's address asked plainly isn't one", async () => {
  const page = await fetch(local.at)
  assert.equal(page.status, 200)
  assert.match(await page.text(), /<title>Pact/)
  assert.equal((await fetch(`${local.at}/mac/short`)).status, 404)
  assert.equal((await fetch(`${local.at}/line/${macKeys().meet}`)).status, 426)
})

test("the page about this Mac is a page, though a Mac's line starts the same way", async () => {
  for (const address of ["/mac", "/mac?x=1"]) {
    // as a browser opening it asks, and as anything else does
    for (const headers of [{ "sec-fetch-mode": "navigate", accept: "text/html" }, {}] as Record<string, string>[]) {
      const got = await fetch(`${local.at}${address}`, { headers })
      assert.equal(got.status, 200, `${address} ${JSON.stringify(headers)}`)
      assert.match(await got.text(), /<title>Pact/)
    }
  }
  assert.equal((await fetch(`${local.at}/mac/${macKeys().meet}`)).status, 426)
})

test("nobody else can be the Mac", async () => {
  const keys = macKeys(), other = macKeys(), host = new URL(local.at).host, now = Date.now()
  const refused = {
    "a key the meeting point isn't named after": authorization(other, host, keys.meet),
    "a signature by another key": authorization({ key: keys.key, secret: other.secret }, host, keys.meet),
    "61 seconds old": authorization(keys, host, keys.meet, now - 61_000),
    "61 seconds early": authorization(keys, host, keys.meet, now + 62_000),
    "signed for another portal": authorization(keys, "pact.example", keys.meet),
    "signed for another meeting point": authorization(keys, host, other.meet),
    "nothing": "",
    "nonsense": "Pact a.b.c",
  }
  for (const [why, header] of Object.entries(refused)) assert.equal(await macDial(local, keys, header), 403, why)
  const peer = await macDial(local, keys, authorization(keys, host, keys.meet, now - 50_000))
  assert.ok(typeof peer !== "number")
  peer.ws.close()
})

test("a pass that isn't known never reaches the Mac", async () => {
  const known = newPass(), m = await mac(macKeys(), known)
  const tries = await Promise.all(Array.from({ length: 50 }, () => refused(lineDial(local, m.keys.meet, newPass()))))
  assert.deepEqual(tries, Array(50).fill(4403))
  assert.equal(await lineDial(local, m.keys.meet, known, "https://elsewhere.example"), 403, "another page's origin")
  assert.equal(await dial(`${local.ws}/line/${m.keys.meet}`, { protocols: ["pact.1", known] }), 403, "no origin")
  assert.equal(await dial(`${local.ws}/line/${m.keys.meet}`, { protocols: ["other", known], origin: local.at }), 403)
  const good = await line(m.keys, known)
  assert.equal((await m.json()).print, printOf(known), "the first thing the Mac hears of a line is the good one")
  assert.equal(good.protocol, "pact.1")
  m.ws.close()
})

test("a meeting point that was never given a list tells nobody that they were removed", async () => {
  const keys = macKeys()
  assert.equal(await lineDial(local, keys.meet, newPass()), 403, "no Mac has ever come")
  const m = await mac(keys)
  await once(m, newPass()) // a code is not a list
  assert.equal(await lineDial(local, keys.meet, newPass()), 403)
  m.ws.send(JSON.stringify({ let: [] }))
  await once(m, newPass())
  assert.equal(await refused(lineDial(local, keys.meet, newPass())), 4403, "an empty list is a list")
  m.ws.close()
  assert.equal(await refused(lineDial(local, keys.meet, newPass())), 4403, "and it is remembered while the Mac is away")
})

test("both ways of writing the two protocols are taken", async () => {
  const known = newPass(), m = await mac(macKeys(), known)
  for (const written of [`pact.1, ${known}`, `pact.1,${known}`]) assert.equal(await upgrade(local, `/line/${m.keys.meet}`, { origin: local.at, "sec-websocket-protocol": written }), 101)
  m.ws.close()
})

test("packets go through both ways, with the line's number in front at the Mac's end", async () => {
  const a = newPass(), b = newPass(), m = await mac(macKeys(), a, b)
  const one = await line(m.keys, a), na = (await m.json()).came
  const two = await line(m.keys, b), nb = (await m.json()).came
  assert.equal(await one.text(), "here")
  assert.notEqual(na, nb)
  one.ws.send(Buffer.from("up from one"))
  assert.deepEqual(await m.binary(), packet(na, "up from one"))
  m.ws.send(packet(nb, "down to two"))
  m.ws.send(packet(na, "down to one"))
  assert.equal(String(await one.binary()), "down to one")
  assert.equal(await two.text(), "here")
  assert.equal(String(await two.binary()), "down to two")
  const from = performance.now()
  one.ws.close()
  assert.deepEqual(await m.json(), { gone: na })
  await new Promise(done => one.ws.once("close", done))
  assert.ok(performance.now() - from < 2000, "a browser that hangs up is let go at once")
  m.ws.send(JSON.stringify({ close: nb }))
  assert.equal(await two.closed, 4401)
  m.ws.close()
})

test("a code works once", async () => {
  const m = await mac(), first = newPass(), second = newPass()
  await once(m, first)
  const got = await line(m.keys, first)
  assert.equal((await m.json()).print, printOf(first))
  assert.equal(await lineDial(local, m.keys.meet, first), 403)
  got.ws.close()
  await m.json()
  await once(m, second)
  const both = await Promise.all([lineDial(local, m.keys.meet, second), lineDial(local, m.keys.meet, second)])
  assert.equal(both.filter(r => r === 403).length, 1, "two in the same moment: one gets in")
  assert.equal(both.filter(r => typeof r !== "number").length, 1)
  m.ws.close()
})

test("a code doesn't work after its time", async () => {
  const m = await mac(), pass = newPass()
  await once(m, pass, Date.now() - 1)
  assert.equal(await lineDial(local, m.keys.meet, pass), 403)
  m.ws.close()
})

test("removed means out at once", async () => {
  const a = newPass(), b = newPass(), m = await mac(macKeys(), a, b)
  const one = await line(m.keys, a), na = (await m.json()).came
  const two = await line(m.keys, b), nb = (await m.json()).came
  m.ws.send(JSON.stringify({ let: [printOf(b)] }))
  assert.equal(await one.closed, 4403)
  assert.deepEqual(await m.json(), { gone: na })
  assert.equal(await refused(lineDial(local, m.keys.meet, a)), 4403)
  two.ws.send(Buffer.from("still here"))
  assert.deepEqual(await m.binary(), packet(nb, "still here"))
  m.ws.close()
})

test("the Mac comes back: open lines hear here again, and away while it is gone", async () => {
  const a = newPass(), b = newPass(), keys = macKeys(), m = await mac(keys, a, b)
  const one = await line(keys, a), na = (await m.json()).came
  assert.equal(await one.text(), "here")
  m.ws.close()
  assert.equal(await one.text(), "away")
  const two = await line(keys, b)
  assert.equal(await two.text(), "away", "a browser that comes while the Mac is gone")
  const again = await mac(keys)
  assert.deepEqual(again.lines.map(([, print]) => print).sort(), [printOf(a), printOf(b)].sort())
  assert.ok(again.lines.some(([n, print]) => n === na && print === printOf(a)), "the same number as before")
  assert.equal(await one.text(), "here")
  assert.equal(await two.text(), "here")
  const newer = await mac(keys) // a second connection takes the first one's place, and nobody is told the Mac is away
  assert.equal(await again.closed, 4409)
  assert.equal(await one.text(), "here")
  one.ws.send(Buffer.from("to the newer one"))
  assert.equal(String((await newer.binary()).subarray(4)), "to the newer one")
  newer.ws.close()
  assert.equal(await one.text(), "away")
})

test("limits: 32 lines, 65,535 bytes to a packet, and no text but a question mark", async () => {
  const pass = newPass(), m = await mac(macKeys(), pass), lines: Peer[] = [], numbers: number[] = []
  for (let i = 0; i < 32; i++) {
    lines.push(await line(m.keys, pass))
    numbers.push((await m.json()).came)
  }
  assert.equal(await lineDial(local, m.keys.meet, pass), 429, "its own 33rd")

  const [first, second, third] = lines as [Peer, Peer, Peer]
  first.ws.send(Buffer.alloc(65_535, 1))
  assert.equal((await m.binary()).length, 4 + 65_535)
  first.ws.send(Buffer.alloc(65_536, 1))
  assert.equal(await first.closed, 1009)
  assert.deepEqual(await m.json(), { gone: numbers[0] })

  assert.equal(await second.text(), "here")
  second.ws.send("?")
  assert.equal(await second.text(), "!")
  second.ws.send("hello")
  assert.equal(await second.closed, 1008)
  for (;;) { const told = await m.json(); if (told.gone === numbers[1]) break }
  third.ws.send(Buffer.from("only this reached the Mac"))
  assert.equal(String((await m.binary()).subarray(4)), "only this reached the Mac")
  for (const l of lines) l.ws.close()
  m.ws.close()
})

test("all 32 lines taken: whoever holds the most gives up their oldest to someone who holds fewer", async () => {
  const friend = newPass(), owner = newPass(), third = newPass(), m = await mac(macKeys(), friend, owner, third)
  const come = async (pass: string) => {
    const peer = await line(m.keys, pass)
    assert.equal(await peer.text(), "here")
    const told = await m.json()
    return { peer, n: told.came as number, told }
  }
  const theirs = []
  for (let i = 0; i < 32; i++) theirs.push(await come(friend))

  // The owner comes. The friend's oldest goes, and the Mac hears that before it hears who came.
  const dialled = line(m.keys, owner)
  assert.deepEqual(await m.json(), { gone: theirs[0]!.n })
  assert.equal((await m.json()).print, printOf(owner))
  assert.equal(await theirs[0]!.peer.closed, 4429)
  const first = await dialled
  assert.equal(await first.text(), "here")

  // The owner opens more, until both hold 16. After that nobody can push the other out.
  for (let i = 1; i < 16; i++) {
    const another = line(m.keys, owner)
    assert.deepEqual(await m.json(), { gone: theirs[i]!.n }, "the oldest each time")
    await m.json()
    await another
  }
  assert.equal(await lineDial(local, m.keys.meet, friend), 429)
  assert.equal(await lineDial(local, m.keys.meet, owner), 429)

  // A third takes one of the friend's or the owner's, whose line is older.
  const late = line(m.keys, third)
  assert.deepEqual(await m.json(), { gone: theirs[16]!.n })
  await m.json()
  await late

  // A code is a newcomer too.
  const code = newPass()
  m.ws.send(JSON.stringify({ once: { print: printOf(code), until: Date.now() + 60_000 } }))
  await m.json()
  const scanned = line(m.keys, code)
  assert.equal(typeof (await m.json()).gone, "number")
  assert.equal((await m.json()).print, printOf(code))
  await scanned
  m.ws.close()
})

test("32 who hold one each: nobody gives up theirs, and a code isn't used up by being refused", async () => {
  const passes = Array.from({ length: 32 }, newPass), late = newPass(), m = await mac(macKeys(), ...passes, late)
  for (const pass of passes) {
    await line(m.keys, pass)
    await m.json()
  }
  assert.equal(await lineDial(local, m.keys.meet, late), 429)
  const code = newPass()
  await once(m, code)
  assert.equal(await lineDial(local, m.keys.meet, code), 429)
  m.ws.send(JSON.stringify({ let: [...passes.slice(1), late].map(printOf) }))
  assert.equal(typeof (await m.json()).gone, "number")
  const scanned = await line(m.keys, code)
  assert.equal((await m.json()).print, printOf(code))
  scanned.ws.close()
  m.ws.close()
})

test("lines that are shut and never agree don't pile up: after 32 of them that browser gets 429, and nobody else does", async t => {
  const theirs = newPass(), owner = newPass(), m = await mac(macKeys(), theirs, owner), held: { hangUp(): void }[] = []
  t.after(() => { for (const one of held) one.hangUp() })
  for (let i = 0; i < 32; i++) {
    const got = await stubborn(local, m.keys.meet, theirs)
    assert.ok(typeof got !== "number", `the ${i + 1}st is let in`)
    held.push(got)
    const n = (await m.json()).came
    m.ws.send(JSON.stringify({ close: n }))
    assert.deepEqual(await m.json(), { gone: n })
  }
  assert.equal(await stubborn(local, m.keys.meet, theirs), 429)
  const mine = await line(m.keys, owner)
  assert.equal(await mine.text(), "here")
  mine.ws.close()
  m.ws.close()
})

test("the turned away don't pile up: with 64 that never agree still there, the next is refused at the door", async t => {
  const known = newPass(), m = await mac(macKeys(), known), held: { hangUp(): void }[] = []
  t.after(() => { for (const one of held) one.hangUp() })
  for (let i = 0; i < 64; i++) {
    const got = await stubborn(local, m.keys.meet, newPass())
    assert.ok(typeof got !== "number")
    held.push(got)
  }
  assert.equal(await lineDial(local, m.keys.meet, newPass()), 403)
  const good = await line(m.keys, known)
  assert.equal((await m.json()).print, printOf(known), "the Mac heard of none of them")
  for (const one of held) one.hangUp()
  let again = 403 // until the meeting point has seen them go
  while (again === 403) again = await refused(lineDial(local, m.keys.meet, newPass()))
  assert.equal(again, 4403)
  for (let i = 0; i < 80; i++) assert.equal(await refused(lineDial(local, m.keys.meet, newPass())), 4403, "one that agrees to the close leaves no place taken")
  good.ws.close()
  m.ws.close()
})

test("a Mac that says something else is not listened to", async () => {
  const pass = newPass(), m = await mac(macKeys(), pass)
  for (const nonsense of ["nonsense", "null", "[1]", '{"let":5}', '{"once":{}}', '{"close":"x"}']) m.ws.send(nonsense)
  m.ws.send(Buffer.from([1]))
  const l = await line(m.keys, pass)
  assert.equal((await m.json()).print, printOf(pass))
  l.ws.close()
  m.ws.close()
})

test("it sleeps: after 14 silent seconds the next message is answered at once, on the same lines", async t => {
  const tool = await startLocal({ main: fileURLToPath(new URL("watched.ts", import.meta.url)) })
  t.after(async () => { await tool.stop(); tool.remove() })
  const keys = macKeys(), pass = newPass()
  const m = await macOpen(tool, keys)
  await m.json()
  m.ws.send(JSON.stringify({ let: [printOf(pass)] }))
  m.ws.send(JSON.stringify({ once: { print: printOf(newPass()), until: 0 } }))
  await m.json()
  const l = await open(`${tool.ws}/line/${keys.meet}`, { protocols: ["pact.1", pass], origin: tool.at })
  const n = (await m.json()).came
  assert.equal(await l.text(), "here")
  const there = async () => {
    const from = performance.now()
    l.ws.send(Buffer.from("there"))
    assert.deepEqual(await m.binary(), packet(n, "there"))
    m.ws.send(packet(n, "back"))
    assert.equal(String(await l.binary()), "back")
    return performance.now() - from
  }
  const wakes = () => [...tool.output().matchAll(/woke (\d+)/g)].map(found => Number(found[1]))
  await there()
  await tool.saw(() => wakes().length >= 1)
  const before = wakes().length
  await new Promise(done => setTimeout(done, 14_000)) // the silence itself is what is measured
  l.ws.send("?")
  assert.equal(await l.text(), "!")
  m.ws.send("?")
  assert.equal(await m.text(), "!")
  const from = Date.now()
  const took = await there()
  await tool.saw(() => wakes().length > before)
  assert.equal(wakes().length, before + 1, "it had gone to sleep")
  assert.ok(wakes().at(-1)! >= from, "and the message woke it, not the question mark before")
  assert.ok(took < 100, `there and back after sleeping took ${took.toFixed(0)} ms`)
})

test("nothing readable: after a whole visit, neither the browser's name nor what was said is in the tool's log or its files", async t => {
  const tool = await startLocal(), mac = macAt(tool.at), heard = listen(mac.portal, () => "Desk lamp, $24.00")
  t.after(async () => { mac.remove(); await tool.stop(); tool.remove() })
  const v = await visit(mac.portal, tool.at, { name: "Marlowe Quint" }), paired = await v.done
  const phone = talk(paired, tool.at)
  await phone.until(() => phone.lines.length)
  phone.say("Desk lamp")
  await phone.until(() => phone.got.length)
  phone.close()
  assert.deepEqual([heard.heard, phone.got], [["Desk lamp"], ["Desk lamp, $24.00"]])
  mac.close()
  await tool.stop() // so that everything is written

  const files = readdirSync(tool.folder, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => readFileSync(join(f.parentPath, f.name)))
  const all = Buffer.concat([Buffer.from(tool.output()), ...files])
  assert.ok(all.includes(printOf(paired.pass)), "the search reaches what the meeting point stored")
  const secret = readCode(v.code)!.secret
  const never = { "the name": "Marlowe", "what was said": "Desk lamp", "the price": "$24.00", "the browser's pass": paired.pass, "the code's pass": passOf(secret), "the code": v.code }
  for (const [what, value] of Object.entries(never)) assert.ok(!all.includes(value), what)
})

test("a code opened while the Mac is away waits for it, and of several the first gets it", async () => {
  const keys = macKeys(), known = newPass(), code = newPass()
  const first = await mac(keys, known)
  await once(first, code)
  first.ws.close()
  const one = await line(keys, code)
  assert.equal(await one.text(), "away")
  const two = await line(keys, code)
  assert.equal(await two.text(), "away", "it isn't used up by being opened")
  const back = await mac(keys)
  assert.deepEqual(back.lines.map(([, print]) => print), [printOf(code)])
  assert.equal(await one.text(), "here")
  assert.equal(await two.closed, 4403)
  assert.equal(await refused(lineDial(local, keys.meet, code)), 4403, "and now it is used")
  back.ws.close()
})

test("a code ends at its own time, also for one who waits with it", async () => {
  const keys = macKeys(), code = newPass()
  const first = await mac(keys, newPass())
  await once(first, code, Date.now() + 800)
  first.ws.close()
  const waits = await line(keys, code)
  assert.equal(await waits.text(), "away")
  assert.equal(await waits.closed, 4403)
  const back = await mac(keys)
  assert.deepEqual(back.lines, [])
  back.ws.close()
})

test("whoever waited and left hasn't used the code up", async () => {
  const keys = macKeys(), code = newPass()
  const first = await mac(keys, newPass())
  await once(first, code)
  first.ws.close()
  const gone = await line(keys, code)
  await gone.text()
  gone.ws.close()
  await new Promise(done => setTimeout(done, 100))
  const later = await line(keys, code)
  await later.text()
  const back = await mac(keys)
  assert.deepEqual(back.lines.map(([, print]) => print), [printOf(code)])
  back.ws.close()
})

test("a code that works again lets the same pass in until its time, also one who waited with it while the Mac was away", async () => {
  const m = await mac(), pass = newPass(), until = Date.now() + 2500
  m.ws.send(JSON.stringify({ once: { print: printOf(pass), until, again: true } }))
  assert.equal((await m.json()).once, printOf(pass))
  for (let i = 0; i < 2; i++) {
    const got = await line(m.keys, pass)
    assert.equal(await got.text(), "here")
    assert.equal((await m.json()).print, printOf(pass))
    got.ws.close()
    await m.json() // gone
  }
  m.ws.close()
  const waits = await line(m.keys, pass), too = await line(m.keys, pass)
  assert.equal(await waits.text(), "away")
  const back = await macOpen(local, m.keys)
  assert.equal(((await back.json()).lines as unknown[]).length, 2)
  assert.deepEqual([await waits.text(), await too.text()], ["here", "away"]) // "too" was told "away" first
  assert.equal(await too.text(), "here")
  await new Promise(done => setTimeout(done, until - Date.now() + 200))
  assert.equal(await lineDial(local, m.keys.meet, pass), 403)
  waits.ws.close()
  too.ws.close()
  back.ws.close()
})

/** The fingerprints of codes that any meeting point of the tool still keeps. */
const codesKept = () => readdirSync(join(local.folder, "state"), { recursive: true }).map(String).filter(f => f.endsWith(".sqlite")).flatMap(f => {
  const db = new DatabaseSync(join(local.folder, "state", f), { readOnly: true })
  try { return db.prepare("SELECT print FROM passes WHERE until IS NOT NULL").all().map(row => (row as { print: string }).print) }
  catch { return [] } // not a meeting point's
  finally { db.close() }
})

test("nothing is kept of a code whose time is over, or that the Mac says to forget", async () => {
  const m = await mac(), short = newPass(), forgotten = newPass()
  await once(m, short, Date.now() + 800)
  await once(m, forgotten)
  assert.ok([short, forgotten].every(pass => codesKept().includes(printOf(pass))))
  m.ws.send(JSON.stringify({ forget: printOf(forgotten) }))
  await sleep(2500)
  assert.deepEqual([short, forgotten].filter(pass => codesKept().includes(printOf(pass))), [])
  m.ws.close()
})
