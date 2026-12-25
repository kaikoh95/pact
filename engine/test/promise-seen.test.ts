// What a price that was read is held to, when they asked to be told at once: only one plain amount is ever read out
// of their words, and anything else is left to whoever saw the page.
import assert from "node:assert/strict"
import { test } from "node:test"
import { meets } from "../src/promise.ts"

const usd = (cents: number) => ({ cents, currency: "USD" })

test("an amount to be under or over is held to the price, and other words are not guessed at", () => {
  const cases: [string | undefined, number | undefined, boolean | undefined][] = [
    ["under $150", 14900, true], ["under $150", 15000, false], ["it is below 150", 14999, true], ["it drops to $1,200", 120000, true], ["it drops to $1,200", 120001, false],
    ["over $200", 20001, true], ["at least 200", 20000, true], ["no more than €99.50", 9950, true], ["less than $150", 16200, false],
    ["it is back in stock", 100, undefined], ["under $150 or over $300", 100, undefined], ["under 20% off", 100, undefined], [undefined, 100, undefined], ["under $150", undefined, undefined],
  ]
  for (const [tell, cents, met] of cases) assert.equal(meets(tell, cents === undefined ? undefined : usd(cents)), met, `${tell} at ${cents}`)
})
