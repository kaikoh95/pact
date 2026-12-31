// Practice is used because all its Macs are in one process. Its rooms are the same code as anyone's.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { newKeys } from "../../engine/src/crypto.ts"
import { write } from "../../engine/src/record.ts"
import { checkStep } from "../../engine/src/room.ts"
import type { RoomBody } from "../../engine/src/types.ts"
import { Sorry } from "../src/line.ts"
import { openPractice, PRACTICE, withPractice } from "./room-of-friends.ts"
import { openPrivate } from "../src/private.ts"
import { openRooms, type Under } from "../src/rooms.ts"

const soon = (_: number, done: () => void) => { const timer = setImmediate(done); return () => clearImmediate(timer) }
const none: Under = { list: () => [], of() { throw new Sorry("That circle isn't here.") }, attach() {}, touched() {}, onChange: () => () => {} }

test("a room takes what a browser signed with its key for the circle, and nothing signed with another key", async t => {
  const home = mkdtempSync(join(tmpdir(), "pact-phone-"))
  const open = () => openPractice({ home, people: [{ name: "Mo", avatar: "water", joins: 0, buys: true }], now: () => 1_000_000, later: soon, me: () => ({ name: "Ana", avatar: "fire" }), currency: () => "USD" })
  let practice = open()
  const store = openPrivate(home)
  const rooms = openRooms({ circles: withPractice(none, practice.under), private: store, now: () => 1_000_000 })
  t.after(() => {
    rooms.close()
    store.close()
    practice.close()
    rmSync(home, { recursive: true, force: true })
  })
  const { room } = await rooms.handlers.openRoom({ circle: PRACTICE, words: "Try an example", people: practice.start(), rule: { by: "all" }, minutes: 120 })
  const view = () => rooms.list().find(one => one.id === room)!
  for (let turn = 0; turn < 2000 && !view().steps.length; turn++) await new Promise(setImmediate)
  const step = view().steps[0]!, me = step.sign.me, device = "browser-1"
  const body: RoomBody = { kind: "step.answered", step: step.step, asked: step.sign.asked, yes: true }
  const signedWith = (secret: string, nonce: string) => write(step.sign.log, nonce, { as: "person", id: me, device }, body, secret, view().sign!.seen)
  const circleKey = newKeys(new Uint8Array(32).fill(7)), other = newKeys(new Uint8Array(32).fill(8))

  await assert.rejects(rooms.handlers.vote({ room, step: step.step, yes: true, signed: signedWith(circleKey.secret, "nonce-1") }), /not signed by someone who may write it/)
  practice.phone({ id: device, key: circleKey.key })
  await assert.rejects(rooms.handlers.vote({ room, step: step.step, yes: true, signed: signedWith(other.secret, "nonce-2") }), /not signed by someone who may write it/)
  assert.equal(rooms.record(room).state().steps[step.step]!.answers[me], undefined)

  await rooms.handlers.vote({ room, step: step.step, yes: true, signed: signedWith(circleKey.secret, "nonce-3") })
  assert.equal(rooms.record(room).state().steps[step.step]!.answers[me], true)
  assert.deepEqual(view().sign!.devices.includes(device), true, "the room knows the browser, so the page tells the Mac of it no more")

  practice.close()
  practice = open()
  practice.resume()
  assert.deepEqual(practice.under.of(PRACTICE).cards[me]!.phones, [{ id: device, key: circleKey.key }])
  assert.deepEqual(practice.under.of(PRACTICE).history(me).map(card => card.v), [1, 2])
})

test("a browser that lost its key signs with a new one under the id it had, and the old key signs nothing more", async t => {
  const home = mkdtempSync(join(tmpdir(), "pact-phone-"))
  const practice = openPractice({ home, people: [{ name: "Mo", avatar: "water", joins: 0, buys: true }], now: () => 1_000_000, later: soon, me: () => ({ name: "Ana", avatar: "fire" }), currency: () => "USD" })
  const store = openPrivate(home)
  const rooms = openRooms({ circles: withPractice(none, practice.under), private: store, now: () => 1_000_000 })
  t.after(() => {
    rooms.close()
    store.close()
    practice.close()
    rmSync(home, { recursive: true, force: true })
  })
  const { room } = await rooms.handlers.openRoom({ circle: PRACTICE, words: "Try an example", people: practice.start(), rule: { by: "all" }, minutes: 120 })
  const view = () => rooms.list().find(one => one.id === room)!, record = rooms.record(room)
  for (let turn = 0; turn < 2000 && !view().steps.length; turn++) await new Promise(setImmediate)
  const step = view().steps[0]!, me = step.sign.me, device = "browser-1"
  const old = newKeys(new Uint8Array(32).fill(7)), next = newKeys(new Uint8Array(32).fill(9))
  const signed = (body: RoomBody, secret: string, nonce: string) => write(step.sign.log, nonce, { as: "person", id: me, device }, body, secret, view().sign!.seen)
  const checkpoint = (): RoomBody => ({ kind: "checkpoint.signed", n: view().sign!.seen.n, head: view().sign!.seen.head })
  const yes: RoomBody = { kind: "step.answered", step: step.step, asked: step.sign.asked, yes: true }

  practice.phone({ id: device, key: old.key })
  const first = checkpoint()
  await record.sign("person", first, signed(first, old.secret, "nonce-1"))
  assert.deepEqual(view().sign!.keys!.includes(old.key), true)

  practice.phone({ id: device, key: next.key })
  assert.deepEqual(practice.under.of(PRACTICE).cards[me]!.phones, [{ id: device, key: next.key }])
  assert.deepEqual(practice.under.of(PRACTICE).history(me).map(card => card.v), [1, 2, 3])

  await assert.rejects(rooms.handlers.vote({ room, step: step.step, yes: true, signed: signed(yes, old.secret, "nonce-2") }), /not signed by someone who may write it/)
  assert.equal(record.state().steps[step.step]!.answers[me], undefined)
  await rooms.handlers.vote({ room, step: step.step, yes: true, signed: signed(yes, next.secret, "nonce-3") })
  assert.equal(record.state().steps[step.step]!.answers[me], true)
  assert.deepEqual(record.state().members[me]!.devices.filter(one => one.id === device), [{ id: device, name: "Phone", key: next.key }])
  assert.deepEqual([view().sign!.keys!.includes(next.key), view().sign!.keys!.includes(old.key)], [true, false], "the page sees which key the room has")

  const mine = record.entries().filter(entry => entry.event.by.as === "person" && entry.event.by.device === device).map(entry => entry.event.nonce)
  assert.deepEqual(mine, ["nonce-1", "nonce-3"])
  const between = record.entries().map(entry => entry.event.body).filter(body => body.kind === "device.added" || body.kind === "device.removed").map(body => body.kind === "device.added" ? body.device.key : body.device)
  assert.deepEqual(between, [old.key, device, next.key])
  assert.equal(typeof checkStep(record.entries(), [step.step]), "object")
})
