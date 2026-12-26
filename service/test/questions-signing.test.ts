import assert from "node:assert/strict"
import test from "node:test"
import { needsSigning } from "../src/questions.ts"

test("only a yes or no about an action has to be signed by the browser it is pressed in", () => {
  assert.equal(needsSigning({ kind: "yes", sign: { log: "job", action: "a", asked: "h" } }), true)
  assert.equal(needsSigning({ kind: "yes" }), false)
  assert.equal(needsSigning({ kind: "words", sign: {} }), false)
  assert.equal(needsSigning(undefined), false)
})
