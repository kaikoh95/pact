// A call in a room, with four Macs whose lines are a list in memory: whose packets reach whom, and whose turn it is.
import assert from "node:assert/strict"
import { test } from "node:test"
import { openRoomCalls, pactOf, voiceOf, type RoomSaid } from "../src/room-call.ts"
import { bundle, readPacket, writePacket } from "../src/sound.ts"

const NAMES = ["ana", "ben", "cy", "mia"]

function society() {
  let now = 0
  const gone = new Set<string>(), cuts: string[] = []
  const macs = new Map(NAMES.map(me => {
    const got: { voice: number; number: number; person: boolean }[] = [], said: string[] = []
    const calls = openRoomCalls({
      now: () => now,
      net: {
        room: () => gone.has(me) ? undefined : { people: NAMES.map(id => ({ id, name: id, in: !gone.has(id) })), me },
        tell: (_, to, message) => { for (const other of NAMES) if (other !== me && (to === "all" || to === other)) macs.get(other)!.calls.heard(me, structuredClone(message)) },
        sound: (_, to, message) => macs.get(to)!.calls.sounded(me, message.slice()),
        cut: (_, member) => void cuts.push(`${me} cut ${member}`),
      },
    })
    const join = () => calls.join("r1", { packet: (bytes, person) => { const p = readPacket(bytes)!; got.push({ voice: p.voice, number: p.number, person }) }, said: one => void said.push(`${one.name}: ${one.words}`), changed: () => {} }, false)!
    return [me, { calls, got, said, join }] as const
  }))
  return { macs, gone, cuts, pass: (ms: number) => void (now += ms) }
}

test("Ana speaks: the others on the call get the same packets, in order, each once. Cy, who hasn't joined, gets none", () => {
  const { macs } = society()
  const ana = macs.get("ana")!.join()
  macs.get("ben")!.join()
  macs.get("mia")!.join()
  for (let n = 0; n < 9; n++) ana.voice(n, Uint8Array.of(n + 1))
  for (const name of ["ben", "mia"]) assert.deepEqual(macs.get(name)!.got, Array.from({ length: 9 }, (_, n) => ({ voice: voiceOf(0), number: n, person: true })), name)
  assert.deepEqual(macs.get("cy")!.got, [])
  assert.deepEqual(macs.get("ana")!.got, [], "nobody hears themselves")
  assert.deepEqual(macs.get("cy")!.calls.view("r1")!.people.map(one => one.on), [true, true, false, true], "Cy sees who is on, and Join")
  ana.said("c1", "Hello", false)
  ana.said("c2", "One moment.", true)
  assert.deepEqual(macs.get("ben")!.said, ["ana: Hello", "ana’s Pact: One moment."])
  assert.deepEqual(macs.get("cy")!.said, [])
})

test("sound with somebody else's number ends that Mac's line, and nothing of it is taken", () => {
  const { macs, cuts } = society()
  macs.get("ana")!.join()
  macs.get("ben")!.join()
  macs.get("ana")!.calls.sounded("ben", bundle([writePacket({ voice: voiceOf(0), number: 0, opus: Uint8Array.of(1) })])) // Ben, with Ana's number
  assert.deepEqual(cuts, ["ana cut ben"])
  assert.deepEqual(macs.get("ana")!.got, [])
  macs.get("ana")!.calls.heard("ben", { call: { room: "r1", on: true, voice: voiceOf(3), pact: pactOf(3), recording: false } } satisfies RoomSaid)
  assert.deepEqual(cuts, ["ana cut ben", "ana cut ben"])
})

test("someone who was removed: not one packet after it arrives, in either direction", () => {
  const { macs, gone } = society()
  const ana = macs.get("ana")!.join(), ben = macs.get("ben")!.join()
  gone.add("ben")
  ana.voice(0, Uint8Array.of(1))
  ben.voice(0, Uint8Array.of(1))
  assert.deepEqual(macs.get("ben")!.got, [])
  assert.deepEqual(macs.get("ana")!.got, [])
})

test("one Pact at a time: each waits for a quiet second and its place, and again when another begins first", () => {
  const { macs, pass } = society()
  const legs = NAMES.map(name => macs.get(name)!.join())
  pass(5000)
  for (let n = 0; n < 3; n++) legs[0]!.voice(n, Uint8Array.of(1)) // Ana, a person, speaks now: three packets go in one message
  assert.deepEqual(legs.map(leg => leg.wait()), [1000, 1250, 1500, 1750])
  pass(1000)
  assert.deepEqual(legs.map(leg => leg.wait()), [0, 250, 500, 750])
  for (let n = 0; n < 3; n++) legs[0]!.pact(n, Uint8Array.of(1)) // Ana's Pact begins
  assert.deepEqual(legs.map(leg => leg.wait()), [1000, 1250, 1500, 1750], "the others wait again")
  assert.equal(macs.get("ben")!.got.at(-1)!.person, false)
  legs[1]!.leave()
  assert.deepEqual(macs.get("ana")!.calls.view("r1")!.people.map(one => one.on), [true, false, true, true])
})

test("a call's recording shows to everyone while anybody's does", () => {
  const { macs } = society()
  const ana = macs.get("ana")!.join()
  macs.get("ben")!.join()
  assert.equal(macs.get("cy")!.calls.view("r1")!.recording, false)
  ana.recording(true)
  assert.equal(macs.get("ben")!.calls.view("r1")!.recording, true)
  assert.equal(macs.get("cy")!.calls.view("r1")!.recording, true)
  ana.recording(false)
  assert.equal(macs.get("cy")!.calls.view("r1")!.recording, false)
})

test("someone who comes into the room late asks once, and learns who is on its call", () => {
  const { macs, gone } = society()
  gone.add("mia") // not in the room yet
  macs.get("ana")!.join()
  macs.get("ben")!.join()
  assert.equal(macs.get("mia")!.calls.view("r1"), null)
  gone.delete("mia")
  macs.get("mia")!.calls.looked("r1")
  assert.deepEqual(macs.get("mia")!.calls.view("r1")!.people.map(one => one.on), [true, true, false, false], "she sees Join")
  assert.deepEqual(macs.get("mia")!.said, [], "and nothing that was said before")
})
