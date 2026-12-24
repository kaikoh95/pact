// Pact's words in another language: the English sentence is the key, and a missing one shows in English.
import assert from "node:assert/strict"
import { afterEach, test } from "node:test"
import { check, keyOf, many, say, speak, spoken } from "../src/say.ts"

afterEach(() => speak("en"))

const german = { "Pay {0}?": "{0} bezahlen?", "{0} asked {1}": "{1} wurde von {0} gefragt", "{0} step": "{0} Schritt", "{0} steps": "{0} Schritte" }

test("English is said as it is written", () => {
  assert.equal(say`Pay ${"$24.00"}?`, "Pay $24.00?")
  assert.equal(say`Not now`, "Not now")
  assert.deepEqual([many(1, "step", "steps"), many(3, "step", "steps"), many(1200, "step", "steps")], ["1 step", "3 steps", "1,200 steps"])
  assert.equal(spoken(), "en")
})

test("another language takes the sentence's place, with the blanks where it wants them", () => {
  speak("de", german)
  assert.equal(say`Pay ${"24,00 €"}?`, "24,00 € bezahlen?")
  assert.equal(say`${"Ana"} asked ${"Ben"}`, "Ben wurde von Ana gefragt")
  assert.deepEqual([many(1, "step", "steps"), many(1200, "step", "steps")], ["1 Schritt", "1.200 Schritte"])
  assert.equal(say`Not now`, "Not now", "a missing one shows in English")
  assert.equal(say`Pay ${"{1}"}?`, "{1} bezahlen?", "a blank is never read as a place")
  assert.equal(spoken(), "de")
})

test("a language with more forms names them by its own rule", () => {
  speak("pl", { "{0} steps|few": "{0} kroki", "{0} steps|many": "{0} kroków", "{0} step": "{0} krok" })
  assert.deepEqual([many(1, "step", "steps"), many(3, "step", "steps"), many(5, "step", "steps")], ["1 krok", "3 kroki", "5 kroków"])
})

test("a list is held against what the code says", () => {
  const said = ["Pay {0}?", "{0} asked {1}", "{0} step", "{0} steps", "Not now"]
  assert.equal(keyOf(["Pay ", "?"]), "Pay {0}?")
  assert.deepEqual(check(german, said), ["missing: Not now"])
  assert.deepEqual(check({ ...german, "Not now": "Nicht jetzt", "Pay {0}?": "Bezahlen?", "Gone": "Weg" }, said), ["other blanks: Pay {0}?", "not said anywhere: Gone"])
})
