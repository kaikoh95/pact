import assert from "node:assert/strict"
import test from "node:test"
import { print } from "../../engine/src/crypto.ts"
import type { PartLine } from "../../service/src/contract.ts"
import { checkBody } from "../src/app/check-body.ts"
import { receiptLines } from "../src/look/receipt-lines.ts"

const at = (when: number) => `t${when}`
const name = (id: string) => ({ ben: "Ben", chi: "Chi" })[id] ?? id
const mac = () => "Ben’s Mac"
const part = (more: Partial<PartLine>): PartLine => ({ id: "p1", n: 1, title: "Lamps", state: "open", minutes: 30, after: [], checks: [], times: {}, ...more })

test("a receipt says who asked, who did it with which AI on whose Mac, who checked it and how, each with its time", () => {
  assert.deepEqual(receiptLines(part({}), "Ana", name, mac, at), ["Asked by Ana", "Nobody has taken it yet"])
  assert.deepEqual(
    receiptLines(part({ state: "right", who: "ben", ai: "claude", times: { taken: 1, done: 2 }, checks: [{ by: "chi", how: "looked", right: true, at: 3 }] }), "Ana", name, mac, at),
    ["Asked by Ana", "Done by Ben, on Ben’s Mac, t2", "With Claude, as their Pact says", "Its pages were opened again by Chi: right, t3"],
  )
  // used with nobody else's check: it says so
  assert.deepEqual(
    receiptLines(part({ state: "used", who: "ben", ai: "codex", times: { done: 2, used: 4 } }), "you", name, mac, at),
    ["Asked by you", "Done by Ben, on Ben’s Mac, t2", "With Codex, as their Pact says", "Nobody else has checked this", "Used by you, t4"],
  )
})

test("what a phone signs about a part names the entry it checks, and salts the reason with it", () => {
  assert.equal(checkBody({ id: "l1" }, { id: "p1" }, true, ""), undefined, "nothing was handed in")
  assert.deepEqual(checkBody({ id: "l1" }, { id: "p1", done: "d".repeat(64) }, false, " One price is old "),
    { kind: "part.checked", list: "l1", part: "p1", done: "d".repeat(64), how: "person", found: "wrong", why: print("One price is old", "d".repeat(64)) })
})
