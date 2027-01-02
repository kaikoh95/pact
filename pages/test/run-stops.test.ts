import assert from "node:assert/strict"
import { test } from "node:test"
import type { Walk } from "../../service/src/contract.ts"
import { highOf, said, spotAt, stopsOf, wayOf } from "../src/app/run-stops.ts"

const one = (id: string, kind: Walk["kind"], how: Walk["how"]): Walk => ({ at: 1, id, kind, how })

test("a run's path becomes stops by place, a new one where all of it is new", () => {
  const stops = stopsOf([one("you", "you", "given"), one("r", "recipe", "given"), one("a", "note", "helped"), one("n", "note", "new"), one("gone", "note", "given"), one("b", "button", "new")],
    [{ id: "you", title: "What you told Pact" }, { id: "r", title: "Cut" }, { id: "a", title: "Ask for Mia", where: "Salon.example" }, { id: "n", title: "It signs out", where: "salon.example" }, { id: "b", title: "“Pay”", where: "pay.example" }])
  assert.deepEqual(stops.map((stop) => [stop.name, stop.passed.length, stop.fresh]), [["You", 1, false], ["Cut", 1, false], ["Salon.example", 2, false], ["pay.example", 1, true]])
  assert.equal(said(stops), "Used 3 things it knew, 1 of which really helped and learned 2 things")
  assert.equal(said(stopsOf([one("b", "button", "new")], [{ id: "b", title: "x", where: "y" }])), "Used nothing it knew and learned 1 thing")
})

test("the way goes down through every stop, and none lies outside it", () => {
  for (const n of [1, 2, 40]) {
    assert.equal(wayOf(n, 300).split(" C").length, n + 1)
    for (let i = 1; i <= n; i++) assert.ok(spotAt(i).y > spotAt(i - 1).y && spotAt(i).y + 52 < highOf(n))
  }
})
