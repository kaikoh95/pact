import assert from "node:assert/strict"
import { test } from "node:test"
import { bundle, eachOnce, packetFrom, readPacket, soundWay, unbundle, writePacket } from "../src/sound.ts"

const bytes = (n: number, from = 1) => Uint8Array.from({ length: n }, (_, i) => (from + i) % 256)

test("a packet goes there and back, with the one before it or without", () => {
  const one = writePacket({ voice: 2, number: 70_000, opus: bytes(60) })
  assert.deepEqual([...one.subarray(0, 7)], [2, 0, 1, 0x11, 0x70, 0, 60])
  assert.deepEqual(readPacket(one), { voice: 2, number: 70_000, opus: bytes(60) })
  const two = writePacket({ voice: 0, number: 1, opus: bytes(60), before: bytes(55, 9) })
  assert.deepEqual(readPacket(two), { voice: 0, number: 1, opus: bytes(60), before: bytes(55, 9) })
})
test("a length of nothing means hush", () => assert.deepEqual(readPacket(writePacket({ voice: 1, number: 5, opus: new Uint8Array() })), { voice: 1, number: 5, opus: new Uint8Array() }))
test("what was read is found where it lies, also inside a larger buffer", () => {
  const packet = writePacket({ voice: 1, number: 9, opus: bytes(10) }), framed = new Uint8Array(packet.length + 3)
  framed.set(packet, 3)
  assert.deepEqual(readPacket(framed.subarray(3)), readPacket(packet))
})
test("what is no packet gives nothing and never throws", () => {
  const good = writePacket({ voice: 0, number: 3, opus: bytes(40) })
  for (let cut = 0; cut < good.length; cut++) assert.equal(readPacket(good.subarray(0, cut)), null, `cut at ${cut}`)
  const long = good.slice()
  long[6] = 200 // says more than there is
  assert.equal(readPacket(long), null)
  assert.equal(readPacket(writePacket({ voice: 0, number: 3, opus: bytes(1500) })), null)
  assert.ok(readPacket(writePacket({ voice: 0, number: 3, opus: bytes(1493) })))
  let seed = 7
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let round = 0; round < 5000; round++) assert.doesNotThrow(() => readPacket(Uint8Array.from({ length: next(80) }, () => next(256))))
})
test("sound from a browser that isn't on the call is dropped before it is read", () => {
  const packet = writePacket({ voice: 0, number: 1, opus: bytes(20) })
  assert.ok(packetFrom("phone", "phone", packet))
  for (const [from, on] of [["other", "phone"], ["phone", undefined], ["mac", "phone"]] as const) assert.equal(packetFrom(from, on, packet), null)
  let read = 0
  packetFrom("other", "phone", new Proxy(packet, { get: (all, key) => (read++, Reflect.get(all, key)) }))
  assert.equal(read, 0)
})

const one = (number: number, more: Partial<Parameters<typeof writePacket>[0]> = {}) => writePacket({ voice: 0, number, opus: bytes(20, number), ...more })

test("several packets in one message come apart again, and a message that isn't all packets gives none", () => {
  const all = [one(1), one(2), one(3)]
  assert.deepEqual(unbundle(bundle(all)), all)
  assert.deepEqual(unbundle(bundle([one(1)])), [one(1)])
  for (const bad of [new Uint8Array(), bytes(3), bundle(all).subarray(0, 40), new Uint8Array(5000)]) assert.deepEqual(unbundle(bad), [])
})
test("over the sealed line packets go three to a message, without the one before; a hush goes at once", () => {
  const sent: Uint8Array[] = []
  const way = soundWay({ send: message => sent.push(message), together: 3 })
  way.send(one(1, { before: bytes(9) }))
  way.send(one(2))
  assert.equal(sent.length, 0)
  way.send(one(3, { before: bytes(9) }))
  assert.deepEqual(unbundle(sent[0]!), [one(1), one(2), one(3)])
  way.send(writePacket({ voice: 0, number: 4, opus: new Uint8Array() }))
  assert.equal(sent.length, 2)
})
test("while there is a direct line each packet goes over it as it is, and what was waiting goes first", () => {
  const sealed: Uint8Array[] = [], direct: Uint8Array[] = []
  const way = soundWay({ send: message => sealed.push(message), together: 3 })
  way.send(one(1))
  way.over(packet => direct.push(packet))
  way.send(one(2, { before: bytes(9) }))
  assert.deepEqual([sealed.map(unbundle), direct], [[[one(1)]], [one(2, { before: bytes(9) })]])
  way.over(undefined)
  for (const n of [3, 4, 5]) way.send(one(n))
  assert.deepEqual(unbundle(sealed[1]!), [one(3), one(4), one(5)])
})
test("each number of each voice is given once, the one before first, whatever way it came", () => {
  const fresh = eachOnce()
  const numbers = (packet: Uint8Array) => fresh(readPacket(packet)!).map(([number]) => number)
  assert.deepEqual(numbers(one(5)), [5])
  assert.deepEqual(numbers(one(7, { before: bytes(9) })), [6, 7])
  assert.deepEqual(numbers(one(6, { before: bytes(9) })), []) // it came late, over the other line
  assert.deepEqual(numbers(one(7)), [])
  assert.deepEqual(numbers(writePacket({ voice: 1, number: 7, opus: bytes(3) })), [7])
})
