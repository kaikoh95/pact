import { test } from "node:test"
import assert from "node:assert/strict"
import { why } from "../src/why.ts"
import { action, fingerprint, gatekeeper, job, Log, pact, person } from "./fixtures.test.ts"

const words = fingerprint
const store = {
  wish: "Get me a desk lamp",
  deed: (id: string) => ({ a0: { does: "Open the shop" }, a1: { does: "Buy Lamp B for $18.00", because: "It's the cheapest with next day delivery" } })[id],
  said: (p: string) => ({ ["b".repeat(64)]: "The cheaper one" })[p],
}
const lines = (log: Log, from = store) => why(log.entries, from).map(l => `${l.who}: ${l.words}${l.note ? ` (${l.note})` : ""}`)

function bought(): Log {
  const log = job()
  log.add(pact, { kind: "action.asked", action: action("a0", "look") })
  log.add(gatekeeper, { kind: "action.decided", action: "a0", outcome: "allow", reason: "ok" })
  log.add(gatekeeper, { kind: "action.done", action: "a0", result: "done", evidence: words })
  log.add(pact, { kind: "action.asked", action: action("a1", "pay") })
  log.add(gatekeeper, { kind: "action.decided", action: "a1", outcome: "ask", reason: "needs_yes" })
  log.add(person, { kind: "action.answered", action: "a1", yes: true })
  log.checkpoint()
  log.add(gatekeeper, { kind: "action.decided", action: "a1", outcome: "allow", reason: "ok" })
  log.add(gatekeeper, { kind: "action.done", action: "a1", result: "done", evidence: words })
  log.add(gatekeeper, { kind: "pact.closed", outcome: "done", result: words })
  return log
}

test("why a lamp was bought, in order", () => {
  assert.deepEqual(lines(bought()), [
    "you: Get me a desk lamp",
    "pact: Open the shop",
    "ai: Buy Lamp B for $18.00 (It's the cheapest with next day delivery)",
    "pact: Pact asked you first (It always asks before paying)",
    "you: You said yes (On A MacBook)",
    "gate: Allowed, because you said yes",
    "gate: Done: Buy Lamp B for $18.00",
    "gate: Nobody else has checked it yet",
  ])
})
test("each line has when it happened, and nothing changes the entries", () => {
  const log = bought()
  const before = structuredClone(log.entries)
  assert.deepEqual(why(log.entries, store).map(l => l.at), [1, 6, 7, 8, 9, 11, 12, 13])
  assert.deepEqual(log.entries, before)
})
test("in someone else's proof there are no words, and it says less", () => {
  assert.deepEqual(lines(bought(), { deed: () => undefined, said: () => undefined } as never), [
    "you: A job was asked for",
    "pact: Pact looked",
    "ai: Its AI chose to pay",
    "pact: Pact asked you first (It always asks before paying)",
    "you: You said yes (On A MacBook)",
    "gate: Allowed, because you said yes",
    "gate: It was done",
    "gate: Nobody else has checked it yet",
  ])
})
test("taking over, steering, saying no and stopping show as the person's own lines", () => {
  const log = job()
  log.add(person, { kind: "steer.given", words: "b".repeat(64) })
  log.add(pact, { kind: "action.asked", action: action("a1", "pay") })
  log.add(gatekeeper, { kind: "action.decided", action: "a1", outcome: "ask", reason: "over_limit" })
  log.add(person, { kind: "action.answered", action: "a1", yes: false })
  log.add(gatekeeper, { kind: "action.decided", action: "a1", outcome: "refuse", reason: "declined" })
  log.add(person, { kind: "control.taken", why: "touched" })
  log.add(person, { kind: "private.done", what: "card" })
  log.add(person, { kind: "control.returned" })
  log.add(person, { kind: "passport.paused" })
  log.add(person, { kind: "passport.resumed" })
  log.add(person, { kind: "pact.closed", outcome: "stopped", result: words })
  assert.deepEqual(lines(log).slice(1), [
    "you: You told it: The cheaper one",
    "ai: Buy Lamp B for $18.00 (It's the cheapest with next day delivery)",
    "pact: Pact asked you first (It is over your limit)",
    "you: You said no (On A MacBook)",
    "gate: Not allowed, because you said no",
    "you: You touched the window, so Pact stopped",
    "you: You typed your card details",
    "you: You handed back",
    "you: You paused Pact",
    "you: You let Pact go on",
    "you: You stopped it",
  ])
})
test("an unsure thing that may or may not have happened says so", () => {
  const log = job()
  log.add(pact, { kind: "action.asked", action: action("a7", "unsure") })
  log.add(gatekeeper, { kind: "action.decided", action: "a7", outcome: "allow", reason: "allowed_ahead" })
  log.add(gatekeeper, { kind: "action.done", action: "a7", result: "unknown", evidence: words })
  assert.deepEqual(lines(log).slice(1), [
    "ai: Its AI chose something Pact didn't know",
    "gate: Allowed, because it is an ordinary button that needs no yes",
    "gate: It may or may not have happened",
    "gate: Nobody else has checked it yet",
  ])
})
test("no entries, no lines", () => assert.deepEqual(why([], store), []))

test("a job that ran out or didn't work says so", () => {
  for (const [outcome, line] of [["expired", "pact: The job ran out of time"], ["failed", "pact: The job didn't work"]] as const) {
    const log = job()
    log.add(gatekeeper, { kind: "pact.closed", outcome, result: words })
    assert.equal(lines(log).at(-1), line)
  }
})
test("an unclear button allowed in a part isn't said to change nothing", () => {
  const log = job()
  log.add(pact, { kind: "action.asked", action: action("a7", "unsure") })
  log.add(gatekeeper, { kind: "action.decided", action: "a7", outcome: "allow", reason: "ok" })
  assert.equal(lines(log).at(-1), "gate: Allowed, because nothing of yours is in that window")
})
