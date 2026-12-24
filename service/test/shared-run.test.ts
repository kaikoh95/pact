// A recipe that was shared still runs: a button whose name lost a person's name and street is found by the rest of it.
import assert from "node:assert/strict"
import test from "node:test"
import { forSharing } from "../../engine/src/recipe.ts"
import type { Recipe } from "../../engine/src/types.ts"
import { fitting } from "../src/act.ts"
import type { Control } from "../src/hand.ts"

const where = { app: "com.apple.Safari", site: "lumen.example" }
const recipe: Recipe = {
  id: "recipe-of-ana-1", version: 1, name: "Lamp", about: "Orders a lamp", kind: "exact",
  needs: { macs: 1, apps: ["com.apple.Safari"], signedIn: [] }, blanks: [],
  steps: [
    { words: "Deliver it home", act: "press", where, find: { role: "button", name: "Deliver to Ana Tan, 12 Elm Street" }, meaning: "harmless" },
    { words: "Buy it", act: "press", where, find: { role: "button", name: "Buy now" }, meaning: "pay" },
  ],
  made: { by: "person-ana", at: 1, from: "job-1" },
}
const control = (mark: string, name: string): Control => ({ mark, role: "button", name, at: [0, 0, 10, 10], after: 0 })

test("in the shop, somebody else's page: each step of a shared recipe finds its own control, and never one of two", () => {
  const shared = forSharing(recipe, { id: "new", by: "member", names: ["Ana Tan"], worked: 1, failed: 0 })
  assert.doesNotMatch(JSON.stringify(shared), /Ana|Elm/)
  const page = [control("1", "Deliver to Ben Okoro, 5 Oak Road"), control("2", "Buy now"), control("3", "Details")]
  assert.deepEqual(fitting(page, shared.steps[0]!.find!).map(one => one.mark), ["1"])
  assert.deepEqual(fitting(page, shared.steps[1]!.find!).map(one => one.mark), ["2"])
  // two addresses that both fit: Pact picks neither by itself
  assert.deepEqual(fitting([...page, control("4", "Deliver to Chi Lim, 9 Pine Lane")], shared.steps[0]!.find!), [])
})
