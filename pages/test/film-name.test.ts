import assert from "node:assert/strict"
import test from "node:test"
import { filmName } from "../src/look/words.ts"

test("a saved recording is named after its job, and numbered when it has several parts", () => {
  assert.equal(filmName("Play game", 0, 1), "Play game.mp4")
  assert.equal(filmName("Play game", 1, 3), "Play game 2.mp4")
  assert.equal(filmName("a/b: c?", 0, 1), "a b c.mp4")
  assert.equal(filmName("  ", 0, 1), "Pact recording.mp4")
})
