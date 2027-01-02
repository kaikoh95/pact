import assert from "node:assert/strict"
import test from "node:test"
import type { JobLine } from "../../service/src/contract.ts"
import { cardsOf, lastSaid, NEW, opensOn } from "../src/app/cards.ts"

const job = (id: string, more: Partial<JobLine> = {}): JobLine => ({ id, title: id, line: "", state: "working", started: 1, ...more })

test("the card that opens is the one that needs you, then the one that is here, then the only one", () => {
  const rows: [JobLine[], { job: string }[], string | undefined, string][] = [
    [[], [], undefined, NEW],
    [[job("a")], [], undefined, "a"],
    [[job("a"), job("b")], [], undefined, NEW],
    [[job("a"), job("b")], [], "b", "b"],
    [[job("a"), job("b", { state: "asking" })], [], "a", "b"],
    [[job("a"), job("b")], [{ job: "b" }, { job: "a" }], "b", "b"],
    [[job("a", { state: "done" })], [], "a", NEW],
    [[job("a"), job("p", { state: "waiting", promise: { what: "x", asleep: true } })], [], undefined, "a"],
    [[job("a"), job("b", { state: "waiting", carry: true })], [], undefined, "b"],
  ]
  for (const [jobs, asks, here, opens] of rows) assert.equal(opensOn(cardsOf(jobs, asks), here), opens, JSON.stringify({ jobs: jobs.map((one) => one.id), here }))
})

test("what needs you is first, and a promise that waits for its time is no card", () => {
  const { cards, asleep } = cardsOf([job("a"), job("p", { promise: { what: "x", asleep: true } }), job("b", { state: "yours" }), job("old", { state: "done" })], [])
  assert.deepEqual([cards.map((one) => one.id), asleep.map((one) => one.id)], [["b", "a"], ["p"]])
})

test("the line under a plan is what Pact asks, else its result, else what it said last", () => {
  const chat = [{ id: "1", from: "pact" as const, words: "Two so far", at: 1 }, { id: "2", from: "you" as const, words: "Only brass", at: 2 }]
  assert.equal(lastSaid({ questions: [], chat }), "Two so far")
  assert.equal(lastSaid({ questions: [], chat, result: "Found it" }), "Found it")
  assert.equal(lastSaid({ questions: [{ title: "Buy it?" }] as never, chat, result: "Found it" }), "Buy it?")
  assert.equal(lastSaid({ questions: [], chat: [] }), undefined)
})
