import assert from "node:assert/strict"
import { test } from "node:test"
import { NOTICE, QUIET, turn, yielding, type Screen, type Waiting } from "../src/desktop.ts"

test("the desktop stays with the job that holds it, and then goes to the one that joined first and can go", () => {
  const a: Waiting = { id: "a", joined: 1, able: true }, b: Waiting = { id: "b", joined: 2, able: true }, c: Waiting = { id: "c", joined: 3, able: true }
  const not = (one: Waiting): Waiting => ({ ...one, able: false })
  const rows: [string, Waiting[], string | undefined, string | undefined][] = [
    ["nobody waits", [], undefined, undefined],
    ["nobody waits and the holder has gone", [], "a", undefined],
    ["the first to join", [b, a, c], undefined, "a"],
    ["nothing takes it from the holder", [a, b, c], "c", "c"],
    ["the holder ended", [b, c], "a", "b"],
    ["the holder sleeps or has no AI", [not(a), b, c], "a", "b"],
    ["one that can't go is passed over", [not(a), c, b], undefined, "b"],
    ["none can go", [not(a), not(b)], "a", undefined],
    ["joined at the same moment, the earlier in the list", [{ ...c, joined: 2 }, b], undefined, "c"],
  ]
  for (const [name, waiting, holder, next] of rows) assert.equal(turn(waiting, holder), next, name)
})

test("the screen is theirs at any touch, and Pact's again after the quiet and the notice with none", () => {
  const pact: Screen = { is: "pact" }
  const theirs = (last: number, used = false): Screen => ({ is: "theirs", used, last })
  const returning = (from: number, used = false): Screen => ({ is: "returning", used, from })
  const rows: [string, Screen, { at: number; input?: "move" | "use" }, Screen][] = [
    ["time alone changes nothing", pact, { at: 1000 }, pact],
    ["the pointer moved", pact, { at: 1000, input: "move" }, theirs(1000)],
    ["a button or a key", pact, { at: 1000, input: "use" }, theirs(1000, true)],
    ["a move after a use is still a use", theirs(1000, true), { at: 2000, input: "move" }, theirs(2000, true)],
    ["a use after a move", theirs(1000), { at: 2000, input: "use" }, theirs(2000, true)],
    ["not quiet for long enough", theirs(1000), { at: 1000 + QUIET - 1 }, theirs(1000)],
    ["quiet for long enough", theirs(1000, true), { at: 1000 + QUIET }, returning(1000 + QUIET, true)],
    ["the notice starts when it is seen, however late", theirs(1000), { at: 1000 + QUIET + 700 }, returning(1000 + QUIET + 700)],
    ["a touch during the notice", returning(9000), { at: 9500, input: "move" }, theirs(9500)],
    ["a touch during the notice keeps the use", returning(9000, true), { at: 9500, input: "move" }, theirs(9500, true)],
    ["the notice is not over", returning(9000), { at: 9000 + NOTICE - 1 }, returning(9000)],
    ["the notice is over", returning(9000, true), { at: 9000 + NOTICE }, pact],
  ]
  for (const [name, was, news, next] of rows) assert.deepEqual(yielding(was, news), next, name)
  const same = theirs(1000)
  assert.equal(yielding(same, { at: 1001 }), same, "the same value where nothing changed")
})
