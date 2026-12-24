// What a paired browser signs for the group's question: put together from the view, and signed as the engine signs.
import assert from "node:assert/strict"
import { test } from "node:test"
import { newKeys, signed } from "../../engine/src/crypto.ts"
import { write } from "../../engine/src/record.ts"
import { checks, votes, type PhoneSign } from "../src/look/vote.ts"

const sign: PhoneSign = { log: "room-log", asked: "a".repeat(64), circle: "circle-1", seen: { n: 7, head: "b".repeat(64) }, me: "member-1" }

test("a yes names the entry that asked, the person in this circle and this browser, and its signature holds", () => {
  const parts = votes(sign, "step-1", "phone-1", true)!
  assert.deepEqual(parts, {
    log: "room-log", by: { as: "person", id: "member-1", device: "phone-1" }, seen: { n: 7, head: "b".repeat(64) },
    body: { kind: "step.answered", step: "step-1", asked: "a".repeat(64), yes: true },
  })
  const keys = newKeys(new Uint8Array(32).fill(7))
  const { sig, ...unsigned } = write(parts.log, "nonce-1", parts.by, parts.body, keys.secret, parts.seen)
  assert.deepEqual(unsigned, { log: "room-log", nonce: "nonce-1", by: parts.by, seen: parts.seen, body: parts.body })
  assert.equal(signed(unsigned, sig, keys.key), true)
})

test("without the record's newest entry or the member's id nothing is signed, and a check needs the entry that says done", () => {
  // A Mac with an older Pact sends neither.
  assert.equal(votes({ ...sign, seen: undefined } as unknown as PhoneSign, "step-1", "phone-1", false), undefined)
  assert.equal(votes({ ...sign, me: undefined } as unknown as PhoneSign, "step-1", "phone-1", false), undefined)
  assert.equal(checks(sign, "step-1", "phone-1", true), undefined)
  assert.deepEqual(checks({ ...sign, done: "c".repeat(64) }, "step-1", "phone-1", false)?.body, { kind: "step.checked", step: "step-1", done: "c".repeat(64), found: "wrong" })
})
