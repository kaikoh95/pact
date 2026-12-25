// What a room's page says and offers, from its view alone. No browser, no service and no clock.
import assert from "node:assert/strict"
import { test } from "node:test"
import { starterAsked, waitingToBring, wouldBring, aboutRoom, askedFirst, bringFrom, bringing, introduced, missingMac, starterLost, roomRuleLine, ruleAtFirst, ruleIsTheirs, ruleToRead, ruleWithout, troubleButton } from "../src/app/room-words.ts"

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

test("a room's rule in one line: set, not set, and with a leader who is gone", () => {
  const people = [{ id: "a", name: "Ana", you: true as const }, { id: "b", name: "Ben" }]
  assert.equal(roomRuleLine(undefined, people), "No rule set yet: each shared job chooses.")
  assert.equal(roomRuleLine({ by: "all" }, people), "Rule: everyone says yes before a shared job pays, sends or deletes.")
  assert.equal(roomRuleLine({ by: "most" }, people), "Rule: most say yes before a shared job pays, sends or deletes.")
  assert.equal(roomRuleLine({ by: "leader", leader: "b" }, people), "Rule: Ben says yes before a shared job pays, sends or deletes.")
  assert.equal(roomRuleLine({ by: "leader", leader: "a" }, people), "Rule: you say yes before a shared job pays, sends or deletes.")
  assert.equal(roomRuleLine({ by: "leader", leader: "gone" }, people), "Rule: everyone says yes before a shared job pays, sends or deletes. Whoever decided is no longer here.")
  assert.equal(ruleIsTheirs("Ana", true), "Only Ana can change it.")
  assert.equal(ruleIsTheirs("Ana", false), "Only Ana can set one.")
  assert.equal(ruleToRead({ by: "leader", leader: "Ana" }), "This room’s rule: Ana says yes before a shared job pays, sends or deletes.")
})

test("a form starts with the room's rule, and with everyone's yes where there is none or its leader is gone", () => {
  assert.deepEqual(ruleAtFirst(undefined, ["a", "b"]), { by: "all" })
  assert.deepEqual(ruleAtFirst({ by: "most" }, ["a", "b"]), { by: "most" })
  assert.deepEqual(ruleAtFirst({ by: "leader", leader: "b" }, ["a", "b"]), { by: "leader", leader: "b" })
  assert.deepEqual(ruleAtFirst({ by: "leader", leader: "c" }, ["a", "b"]), { by: "all" })
})

test("the line under a room's title, open and over, and which Mac a new main Mac's total lacks", () => {
  assert.equal(aboutRoom(5, "everyone says yes", "1 h left"), "Shared job · 5 people · everyone says yes · 1 h left")
  assert.equal(aboutRoom(1, "most say yes"), "Shared job · 1 person · most say yes")
  assert.equal(missingMac("Studio Mac"), "Studio Mac is missing from this month’s total.")
})

test("a new circle with the same people: why it is offered, and what those brought learn", () => {
  assert.equal(starterLost("Ana"), "If Ana lost their Mac, nobody can be let in or taken out here any more.")
  assert.equal(introduced(["Ben"]), "Ben gets an invitation over the line you already share. They learn that you are the same person in both rooms.")
  assert.equal(introduced(["Ben", "Chi", "Dee"]), "Ben, Chi and Dee each get an invitation over the line you already share. They all learn that you are the same person in both rooms.")
})

test("bringing one person from another circle: from where, and what is said first", () => {
  const circles = [
    { id: "friends", people: [{ you: true as const }, {}] },
    { id: "family", people: [{ you: true as const }, {}] },
    { id: "alone", people: [{ you: true as const }] },
    { id: "practice", people: [{ you: true as const }, { practice: true as const }] },
  ]
  assert.deepEqual(bringFrom(circles, "friends").map((circle) => circle.id), ["family"])
  assert.equal(bringing("Mia"), "You know that both are Mia. The others don’t learn it from Pact.")
  assert.equal(askedFirst("Ana", "Ben"), "Ana is asked first: “Ben would like to bring someone in.”")
})

test("the starter is asked first: what the asker, their panel and the starter read", () => {
  assert.equal(starterAsked("Ana", "Mia"), "Ana is asked. The invitation goes to Mia by itself once they say yes.")
  assert.equal(waitingToBring("Ana"), "Waiting for Ana to let you bring someone in.")
  assert.equal(wouldBring("Ben"), "Ben would like to bring someone in.")
})
