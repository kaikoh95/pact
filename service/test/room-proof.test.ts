import assert from "node:assert/strict"
import test from "node:test"
import { append } from "../../engine/src/record.ts"
import { gate } from "../../engine/test/fixtures.test.ts"
import { Room, terms } from "../../engine/test/rooms.fixtures.test.ts"
import { provesTwoStories, storiesProof } from "../src/room-proof.ts"

test("two entries with one number, both signed by the Mac that keeps the order, are a proof that anyone can check", () => {
  const room = new Room()
  room.put("person", "ana", { kind: "room.opened", terms: terms(["ana", "ben", "chi"]), gate: gate.key })
  const one = room.event("person", "ben", { kind: "member.joined", terms: room.state.heads[1]! })
  const other = room.event("person", "chi", { kind: "member.joined", terms: room.state.heads[1]! })
  const a = append(room.entries.at(-1), one, room.now, gate.secret), b = append(room.entries.at(-1), other, room.now, gate.secret)
  const proof = storiesProof([a, b], gate.key)
  assert.ok(proof)
  assert.equal(provesTwoStories(proof), true)
  assert.equal(provesTwoStories(proof.replace(b.sig, a.sig)), false, "one changed signature")
  assert.equal(storiesProof([a, a], gate.key), undefined, "the same entry twice proves nothing")
  assert.equal(storiesProof(undefined, gate.key), undefined)
})
