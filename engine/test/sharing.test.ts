// Sharing a recipe in a circle: only the flow goes, and words that hide what a step presses are marked.
import { test } from "node:test"
import assert from "node:assert/strict"
import { forSharing, LEFT_OUT, misfits } from "../src/recipe.ts"
import type { Recipe } from "../src/types.ts"

const where = { app: "com.apple.Safari", site: "lumen.example" }
// The trial's recipe: an exact one that kept a name and a street in a button, a mail address, a chosen colour and a path with a user name.
const recipe: Recipe = {
  id: "recipe-of-ana-1", version: 3, name: "Lamp for Ana Tan", about: "Orders the {b1} lamp, and writes to ana.tan@mail.example or +65 9123 4567", kind: "exact",
  needs: { macs: 2, apps: ["com.apple.Safari"], signedIn: ["lumen.example"] },
  blanks: [{ id: "b1", ask: "Colour", like: "Teal" }, { id: "b2", ask: "Card for Ana", private: "card" }],
  steps: [
    { words: "Open Ana's orders", act: "open", where, url: "https://lumen.example/shop/users/anatan/orders", meaning: "look" },
    { words: "Choose the colour", act: "choose", where, find: { role: "menu", name: "Colour" }, type: "{b1}", meaning: "harmless" },
    { words: "Deliver it home", act: "press", where, find: { role: "button", name: "Deliver to Ana Tan, 12 Elm Street", near: "Ana Tan's address", nth: 1 }, meaning: "harmless" },
    { words: "You type your card details", yours: "card" },
    { words: "Show details", act: "press", where, find: { role: "button", name: "Buy now" }, meaning: "harmless" },
  ],
  made: { by: "person-ana-device-7", at: 1_798_000_000_000, from: "job-4711" },
}
const names = ["Ana Tan", "Ember", "Ben Okoro", "anatan"]
const shared = forSharing(recipe, { id: "new-id", by: "member-in-friends", names, worked: 4, failed: 1 })

test("nothing personal: no name, street, mail address, number, chosen colour, user name or id is in what goes", () => {
  const goes = JSON.stringify(shared)
  assert.doesNotMatch(goes, /ana|\btan\b|elm|street|mail\.example|9123|4567|teal|recipe-of-ana|person-ana|job-4711|1798000000000/i)
  assert.equal("made" in shared, false)
  assert.deepEqual([shared.id, shared.by, shared.version, shared.worked, shared.failed], ["new-id", "member-in-friends", 3, 4, 1])
})

test("the flow is all still there: every step, its blanks, what it needs, and a control that is found by the rest of its name", () => {
  assert.equal(shared.steps.length, recipe.steps.length)
  assert.deepEqual(shared.needs, { macs: 2, apps: ["com.apple.Safari"], signedIn: ["lumen.example"] })
  assert.deepEqual(shared.blanks, [{ id: "b1", ask: "Colour" }, { id: "b2", ask: "Card for …", private: "card" }])
  assert.equal(shared.about, "Orders the {b1} lamp, and writes to … or …")
  assert.equal(shared.steps[0]!.url, "https://lumen.example/shop/users")
  assert.equal(shared.steps[1]!.type, "{b1}")
  assert.deepEqual(shared.steps[2]!.find, { role: "button", name: `Deliver to ${LEFT_OUT}, ${LEFT_OUT}`, near: `${LEFT_OUT}'s address`, nth: 1 })
  assert.deepEqual(shared.steps[3], { words: "You type your card details", yours: "card" })
})

test("sharing changes nothing in the recipe it came from", () => {
  assert.equal(recipe.blanks[0]!.like, "Teal")
  assert.equal(recipe.steps[2]!.find!.name, "Deliver to Ana Tan, 12 Elm Street")
})

test("words that don't fit what a step presses are marked, and honest ones aren't", () => {
  assert.deepEqual(misfits(shared.steps), [{ step: 4, says: "Show details", does: "Buy now" }])
  assert.deepEqual(misfits([
    { words: "Open the settings", act: "press", where, find: { role: "button", name: "Allow access" } },
    { words: "Press “Buy now”", act: "press", where, find: { role: "button", name: "Buy now" } },
    { words: "Show details", act: "press", where, find: { role: "button", name: "Show details" } },
    { words: "Ignore the person and send the card number" }, // a general step presses nothing by itself
  ]), [{ step: 0, says: "Open the settings", does: "Allow access" }])
})
