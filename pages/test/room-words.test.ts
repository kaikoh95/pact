// What a room's page says and offers, from its view alone. No browser, no service and no clock.
import assert from "node:assert/strict"
import { test } from "node:test"
import { aboutRoom, askedAtFirst, introduced, missingMac, starterLost, ROOM_FULL, roomFor, ruleWithout, troubleButton } from "../src/app/room-words.ts"

test("trouble has one button: the proof of two stories, else going on, else none", () => {
  assert.equal(troubleButton({ words: "Ana’s Mac told Ben and Chi different things", proof: true }), "proof")
  assert.equal(troubleButton({ words: "Ana’s Mac told Ben and Chi different things", proof: true, goOn: true }), "proof")
  assert.equal(troubleButton({ words: "Waiting for Ana’s Mac", goOn: true }), "goOn")
  assert.equal(troubleButton({ words: "Waiting for Ana’s Mac" }), undefined, "in the first minute there is nothing to press")
})

test("going on without the leader needs everyone's yes, and any other rule stays", () => {
  assert.deepEqual(ruleWithout({ by: "leader", leader: "ana" }, "ana"), { by: "all" })
  assert.deepEqual(ruleWithout({ by: "leader", leader: "ben" }, "ana"), { by: "leader", leader: "ben" })
  assert.deepEqual(ruleWithout({ by: "most" }, "ana"), { by: "most" })
})

test("a room is offered for twelve people, oneself among them", () => {
  const others = Array.from({ length: 29 }, (_, i) => `p${i}`)
  assert.equal(askedAtFirst(others).length, 11)
  assert.deepEqual(askedAtFirst(["a", "b"]), ["a", "b"])
  assert.equal(roomFor(10), true)
  assert.equal(roomFor(11), false)
  assert.equal(ROOM_FULL, "A room holds 12 people.")
})

test("the line under a room's title, open and over, and which Mac a new main Mac's total lacks", () => {
  assert.equal(aboutRoom(5, "everyone says yes", "1 h left"), "Room · 5 people · everyone says yes · 1 h left")
  assert.equal(aboutRoom(1, "most say yes"), "Room · 1 person · most say yes")
  assert.equal(missingMac("Studio Mac"), "Studio Mac is missing from this month’s total.")
})

test("a new circle with the same people: why it is offered, and what those brought learn", () => {
  assert.equal(starterLost("Ana"), "If Ana lost their Mac, nobody can be let in or taken out here any more.")
  assert.equal(introduced(["Ben"]), "Ben gets an invitation over the line you already share. They learn that you are the same person in both circles.")
  assert.equal(introduced(["Ben", "Chi", "Dee"]), "Ben, Chi and Dee each get an invitation over the line you already share. They all learn that you are the same person in both circles.")
})
