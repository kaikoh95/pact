import assert from "node:assert/strict"
import test from "node:test"
import { another, arrives, atTop, byChance, rests, starts } from "../src/pact.ts"
import type { Mine, State } from "../src/pact.ts"
import type { Avatar } from "../src/journey/light.ts"

const pacts = (kind: Avatar | null = null, had: Avatar | null = null): Mine => ({ kind, had })

// The row's number, or a failure where the answer mustn't depend on chance.
const chance = (roll: number | null) => () => {
  if (roll === null) throw new Error("chance was asked for")
  return roll
}

test("chance gives each of the three a third", () => {
  const rows: { name: string; roll: number; expected: Avatar }[] = [
    { name: "0", roll: 0, expected: "water" },
    { name: ".333", roll: 0.333, expected: "water" },
    { name: ".334", roll: 0.334, expected: "fire" },
    { name: ".5", roll: 0.5, expected: "fire" },
    { name: ".666", roll: 0.666, expected: "fire" },
    { name: ".667", roll: 0.667, expected: "grass" },
    { name: ".999", roll: 0.999, expected: "grass" },
  ]
  for (const row of rows) assert.equal(byChance(row.roll), row.expected, row.name)
})

type Start = {
  name: string
  why: "scroll" | "play"
  state: State
  mine: Mine
  roll: number | null
  expected: Avatar | null
}

test("whose story starts", () => {
  // prettier-ignore
  const rows: Start[] = [
    { name: "a scroll without a pick", why: "scroll", state: "intro", mine: pacts(), roll: 0.5, expected: "fire" },
    { name: "a scroll after “Pick another Pact” is by chance too", why: "scroll", state: "intro", mine: pacts(null, "grass"), roll: 0, expected: "water" },
    { name: "a scroll on the resting screen starts their own", why: "scroll", state: "chosen", mine: pacts("fire"), roll: null, expected: "fire" },
    { name: "a scroll in the story starts nothing", why: "scroll", state: "telling", mine: pacts("fire"), roll: null, expected: null },
    { name: "a scroll at the question starts nothing", why: "scroll", state: "asking", mine: pacts("fire"), roll: null, expected: null },
    { name: "a scroll at the end starts nothing", why: "scroll", state: "done", mine: pacts("fire"), roll: null, expected: null },
    { name: "Play on the resting screen", why: "play", state: "chosen", mine: pacts("grass"), roll: null, expected: "grass" },
    { name: "Play on the first visit's screen starts nothing", why: "play", state: "intro", mine: pacts("fire"), roll: null, expected: null },
    { name: "Play in the story starts nothing", why: "play", state: "telling", mine: pacts("fire"), roll: null, expected: null },
    { name: "Play at the question starts nothing", why: "play", state: "asking", mine: pacts("fire"), roll: null, expected: null },
    { name: "Play at the end starts nothing", why: "play", state: "done", mine: pacts("fire"), roll: null, expected: null },
  ]
  for (const row of rows)
    assert.equal(starts(row.why, row.state, row.mine, chance(row.roll)), row.expected, row.name)
})

type Rest = {
  name: string
  why: "home" | "key" | "past" | "top"
  state: State
  mine: Mine
  roll: number | null
  expected: Avatar | null
}

test("whose first screen goes to rest", () => {
  // prettier-ignore
  const rows: Rest[] = [
    { name: "a leap past the first screen without a Pact", why: "past", state: "intro", mine: pacts(), roll: 0.99, expected: "grass" },
    { name: "the same after “Pick another Pact”", why: "past", state: "intro", mine: pacts(null, "grass"), roll: null, expected: "grass" },
    { name: "leaving it in the story changes nothing", why: "past", state: "telling", mine: pacts("fire"), roll: null, expected: null },
    { name: "leaving it at the question changes nothing", why: "past", state: "asking", mine: pacts("fire"), roll: null, expected: null },
    { name: "leaving it at the end changes nothing", why: "past", state: "done", mine: pacts("fire"), roll: null, expected: null },
    { name: "already at rest", why: "past", state: "chosen", mine: pacts("fire"), roll: null, expected: null },
    { name: "back at the very top in the story", why: "top", state: "telling", mine: pacts("fire"), roll: null, expected: "fire" },
    { name: "back at the very top at the question", why: "top", state: "asking", mine: pacts("fire"), roll: null, expected: "fire" },
    { name: "back at the very top at the end", why: "top", state: "done", mine: pacts("fire"), roll: null, expected: "fire" },
    { name: "the three stay while nobody has picked", why: "top", state: "intro", mine: pacts(null, "grass"), roll: null, expected: null },
    { name: "at rest already", why: "top", state: "chosen", mine: pacts("fire"), roll: null, expected: null },
    { name: "Home with a Pact", why: "home", state: "done", mine: pacts("fire", "water"), roll: null, expected: "fire" },
    { name: "Home in the middle of the story", why: "home", state: "telling", mine: pacts("fire"), roll: null, expected: "fire" },
    { name: "Home after “Pick another Pact”", why: "home", state: "intro", mine: pacts(null, "grass"), roll: null, expected: "grass" },
    { name: "Home on a first visit only goes to the top", why: "home", state: "intro", mine: pacts(), roll: null, expected: null },
    { name: "Home when already at rest only goes to the top", why: "home", state: "chosen", mine: pacts("fire"), roll: null, expected: null },
    { name: "the Home key in the story", why: "key", state: "telling", mine: pacts("fire"), roll: null, expected: "fire" },
    { name: "the Home key at the question", why: "key", state: "asking", mine: pacts("fire"), roll: null, expected: "fire" },
    { name: "the Home key at the end", why: "key", state: "done", mine: pacts("fire"), roll: null, expected: "fire" },
    { name: "the Home key outside a story is the browser's", why: "key", state: "intro", mine: pacts(null, "grass"), roll: null, expected: null },
    { name: "the Home key at rest is the browser's", why: "key", state: "chosen", mine: pacts("fire"), roll: null, expected: null },
    { name: "the Home key without the drawing is the browser's", why: "key", state: "plain", mine: pacts("fire"), roll: null, expected: null },
    { name: "without the drawing Home rests nothing", why: "home", state: "plain", mine: pacts("fire", "grass"), roll: null, expected: null },
    { name: "without the drawing a leap rests nothing", why: "past", state: "plain", mine: pacts("fire", "grass"), roll: null, expected: null },
    { name: "without the drawing the top rests nothing", why: "top", state: "plain", mine: pacts("fire", "grass"), roll: null, expected: null },
  ]
  for (const row of rows)
    assert.equal(rests(row.why, row.state, row.mine, chance(row.roll)), row.expected, row.name)
})

test("the very top, after a movement up", () => {
  // prettier-ignore
  const rows = [
    { name: "at the top", at: 0, up: true, tall: false, expected: true },
    { name: "a slip short of it", at: 28, up: true, tall: false, expected: true },
    { name: "more than a slip", at: 29, up: true, tall: false, expected: false },
    { name: "after a movement down", at: 0, up: false, tall: false, expected: false },
    { name: "a first screen that has to move to be read", at: 0, up: true, tall: true, expected: false },
  ]
  for (const row of rows)
    assert.equal(atTop(row.at, row.up, row.tall, 28.8), row.expected, row.name)
})

test("“Pick another Pact” remembers the one they had", () => {
  const rows = [
    { name: "fire", mine: pacts("fire"), expected: pacts(null, "fire") },
    { name: "grass after water", mine: pacts("grass", "water"), expected: pacts(null, "grass") },
  ]
  for (const row of rows) assert.deepEqual(another(row.mine), row.expected, row.name)
})

test("when the circle arrives", () => {
  // prettier-ignore
  const rows: { name: string; drawing: boolean; shown: boolean; state: State; barBottom: number; expected: boolean }[] = [
    { name: "the first screen is still there", drawing: true, shown: false, state: "telling", barBottom: 1, expected: false },
    { name: "it has gone past the top", drawing: true, shown: false, state: "telling", barBottom: 0, expected: true },
    { name: "gone past while at rest", drawing: true, shown: false, state: "chosen", barBottom: 0, expected: true },
    { name: "the story has ended", drawing: true, shown: false, state: "done", barBottom: 880, expected: true },
    { name: "waiting at the question", drawing: true, shown: false, state: "asking", barBottom: 880, expected: false },
    { name: "it is there already", drawing: true, shown: true, state: "done", barBottom: -5, expected: false },
    { name: "there is no drawing", drawing: false, shown: false, state: "plain", barBottom: -5, expected: false },
  ]
  for (const { name, expected, ...now } of rows) assert.equal(arrives(now), expected, name)
})

test("never the three again once someone has a Pact", () => {
  let mine = pacts()
  const step = (name: string, got: Avatar | null) => {
    assert.equal(got, "fire", name)
    mine = { ...mine, kind: got }
  }
  step("a first visit leaps past", rests("past", "intro", mine, chance(0.5)))
  step("Play on the resting screen", starts("play", "chosen", mine, chance(null)))
  step("back at the very top", rests("top", "telling", mine, chance(null)))
  mine = another(mine)
  step("Home after asking for another", rests("home", "intro", mine, chance(null)))
  step("a scroll on the resting screen", starts("scroll", "chosen", mine, chance(null)))
})
