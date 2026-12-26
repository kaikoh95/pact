import assert from "node:assert/strict"
import { test } from "node:test"
import { endWords, mayEnd, noted, searchPage, type Effort, type Facts } from "../src/may-end.ts"

test("a results page of a search engine is a known host with something asked", () => {
  const rows: [string, boolean][] = [
    ["https://www.google.com/search?q=how+to+move+in+this+game", true],
    ["https://duckduckgo.com/?q=lamp+shop+change+address", true],
    ["https://html.duckduckgo.com/html/?q=controls", true],
    ["search.brave.com/search?q=controls", true],
    ["https://search.yahoo.com/search?p=controls", true],
    ["https://www.google.com/", false],
    ["https://www.google.com/search?q=", false],
    ["https://lamps.example/search?q=brass", false],
    ["https://notgoogle.com/search?q=brass", false],
    ["file:///google.com/search?q=x", false],
    ["not an address", false],
  ]
  for (const [address, is] of rows) assert.equal(searchPage(address), is, address)
})

test("ways are counted from the first act that didn't work, and looking it up or a no is not a way", () => {
  const act = (way: string, worked = true, more: { no?: boolean; addresses?: string[] } = {}) => ({ way, worked, addresses: [], ...more })
  const after = (...all: ReturnType<typeof act>[]) => all.reduce<Effort>(noted, { ways: [] })
  assert.deepEqual(after(act("open a"), act("press 1 at a")), { ways: ["open a", "press 1 at a"] })
  assert.deepEqual(after(act("open a"), act("press 1 at a"), act("keys Up at a", false)), { ways: ["keys Up at a"], failed: true })
  assert.deepEqual(after(act("keys Up at a", false), act("keys Up at a", false)), { ways: ["keys Up at a"], failed: true })
  assert.deepEqual(after(act("keys Up at a", false), act("point 3,4 at a", false)), { ways: ["keys Up at a", "point 3,4 at a"], failed: true })
  assert.deepEqual(after(act("keys Up at a", false), act("open g", true, { addresses: ["https://www.google.com/search?q=game+controls"] })), { ways: ["keys Up at a"], failed: true, searched: true })
  assert.deepEqual(after(act("press 2 at a", false, { no: true })), { ways: [], blocked: true })
})

test("a job of their own ends only when its goal shows, or after other ways, a search and an ask", () => {
  const facts: Facts = { own: true, done: false, goal: "The lamp is in the basket", ways: 2, searched: true, blocked: false, asked: false }
  const rows: [string, Partial<Facts>, string | true][] = [
    ["done with what shows it", { done: true, shows: "The basket lists Lamp B" }, true],
    ["done without a goal", { done: true, shows: "The basket lists Lamp B", goal: undefined }, endWords.noGoal],
    ["done without what shows it", { done: true, shows: " " }, endWords.noShows],
    ["one way only", { ways: 1 }, endWords.another],
    ["never looked up", { searched: false }, endWords.search],
    ["tried and looked up, not asked", {}, endWords.ask],
    ["asked and answered", { asked: true }, true],
    ["a no or a limit stood in the way", { ways: 0, searched: false, blocked: true }, true],
    ["not their own job", { own: false, ways: 0, searched: false }, true],
    ["not their own job, done", { own: false, done: true, goal: undefined }, true],
  ]
  for (const [name, change, want] of rows) {
    const got = mayEnd({ ...facts, ...change })
    assert.equal(got.ok ? true : got.say, want, name)
  }
  assert.equal((mayEnd(facts) as { ask?: true }).ask, true)
})
