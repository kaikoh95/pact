// A paired browser in a room: only its own key for the circle, once the Mac has heard of it, signs for its person.
// Practice is used because all its Macs are in one process. Its rooms are the same code as anyone's.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { newKeys } from "../../engine/src/crypto.ts"
import { write } from "../../engine/src/record.ts"
import type { RoomBody } from "../../engine/src/types.ts"
import { Sorry } from "../src/line.ts"
import { openPractice, PRACTICE, withPractice } from "../src/practice.ts"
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
  // Mo joins and asks the room for a lamp: a question that waits for this person's yes
  for (let turn = 0; turn < 2000 && !view().steps.length; turn++) await new Promise(setImmediate)
  const step = view().steps[0]!, me = step.sign.me, device = "browser-1"
  const body: RoomBody = { kind: "step.answered", step: step.step, asked: step.sign.asked, yes: true }
  const signedWith = (secret: string, nonce: string) => write(step.sign.log, nonce, { as: "person", id: me, device }, body, secret, view().sign!.seen)
  const circleKey = newKeys(new Uint8Array(32).fill(7)), other = newKeys(new Uint8Array(32).fill(8))

  // before the Mac has heard of the key, and with any key that isn't on the card, such as the one a browser has for its Mac
  await assert.rejects(rooms.handlers.vote({ room, step: step.step, yes: true, signed: signedWith(circleKey.secret, "nonce-1") }), /not signed by someone who may write it/)
  practice.phone({ id: device, key: circleKey.key })
  await assert.rejects(rooms.handlers.vote({ room, step: step.step, yes: true, signed: signedWith(other.secret, "nonce-2") }), /not signed by someone who may write it/)
  assert.equal(rooms.record(room).state().steps[step.step]!.answers[me], undefined)

  await rooms.handlers.vote({ room, step: step.step, yes: true, signed: signedWith(circleKey.secret, "nonce-3") })
  assert.equal(rooms.record(room).state().steps[step.step]!.answers[me], true)
  assert.deepEqual(view().sign!.devices.includes(device), true, "the room knows the browser, so the page tells the Mac of it no more")

  // the key is still on the card when Pact starts again, or the room would take it out
  practice.close()
  practice = open()
  practice.resume()
  assert.deepEqual(practice.under.of(PRACTICE).cards[me]!.phones, [{ id: device, key: circleKey.key }])
  assert.deepEqual(practice.under.of(PRACTICE).history(me).map(card => card.v), [1, 2])
})
