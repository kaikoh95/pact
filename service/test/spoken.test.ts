// A yes out loud: what the person's setting covers, and which words count. Pure, with a clock and a choice that are told.
import assert from "node:assert/strict"
import { test } from "node:test"
import type { Action, Reason } from "../../engine/src/types.ts"
import { covers, heardCounts, openSpokenYes, spokenShape, WORDS, type Spoken } from "../src/spoken.ts"

const action = (more: Partial<Action> = {}): Action => ({ id: "a1", grant: "g1", act: "press", meaning: "pay", where: { app: "com.apple.Safari", site: "lamps.example" }, money: { cents: 2000, currency: "USD" }, what: "00", ...more })
const deed = (more: Partial<Action> = {}, reason: Reason = "needs_yes", rest: { also?: "month_unknown"; second?: true } = {}) => ({ action: action(more), reason, ...rest })
const setting: Spoken = { cents: 2000, also: ["book"] }

test("what a spoken yes may answer", () => {
  const cases: [string, boolean, boolean][] = [
    ["2000 cents with a limit of 2000", covers(setting, deed(), "USD"), true],
    ["2400 cents with a limit of 2000", covers(setting, deed({ money: { cents: 2400, currency: "USD" } }), "USD"), false],
    ["no setting", covers(undefined, deed(), "USD"), false],
    ["an unclear amount", covers(setting, deed({}, "amount_unclear"), "USD"), false],
    ["paying with no amount", covers(setting, deed({ money: undefined }), "USD"), false],
    ["over the month", covers(setting, deed({}, "over_month"), "USD"), false],
    ["over their limit", covers(setting, deed({}, "over_limit"), "USD"), false],
    ["a month that isn't known", covers(setting, deed({}, "needs_yes", { also: "month_unknown" }), "USD"), false],
    ["a second yes needed", covers(setting, deed({}, "needs_second"), "USD"), false],
    ["a second yes once asked for", covers(setting, deed({}, "needs_yes", { second: true }), "USD"), false],
    ["unsure", covers(setting, deed({ meaning: "unsure", money: undefined }, "unsure"), "USD"), false],
    ["a room's step", covers(setting, deed({ step: "s1" }), "USD"), false],
    ["another currency", covers(setting, deed({ money: { cents: 100, currency: "EUR" } }), "USD"), false],
    ["a kind that is ticked", covers(setting, deed({ meaning: "book", money: undefined }), "USD"), true],
    ["a kind that isn't ticked", covers(setting, deed({ meaning: "send", money: undefined }), "USD"), false],
    ["booking with a price over the amount", covers(setting, deed({ meaning: "book", money: { cents: 5000, currency: "USD" } }), "USD"), false],
  ]
  for (const [what, got, wanted] of cases) assert.equal(got, wanted, what)
})

test("the setting's shape", () => {
  assert.ok(spokenShape({ cents: 2000, also: [] }))
  assert.ok(!spokenShape({ cents: -1, also: [] }))
  assert.ok(!spokenShape({ cents: 1, also: ["pay"] }))
  assert.ok(!spokenShape({ cents: 1, also: [], more: true }))
  assert.ok(!spokenShape(null))
})

test("the word is new each time, and the same while one question is asked", () => {
  const yes = openSpokenYes({ now: () => 0, pick: () => 0 })
  assert.equal(yes.ask("q1"), "river")
  assert.equal(yes.ask("q1"), "river")
  assert.equal(yes.ask("q2"), "mountain", "never the one before")
  assert.equal(WORDS.length, 18)
})

test("1,000 made-up turns around a question: none counts but the right word, whole, after the question's end, within 30 seconds", () => {
  // A generator of its own, so that every run makes the same turns.
  let seed = 7
  const next = (below: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % below
  const wrong = [
    (word: string) => word, (_: string) => "yes", (_: string) => "Yes.", (word: string) => `Yes ${word} and pay it twice`, (word: string) => `I said yes ${word}`,
    (word: string) => `yes, ${WORDS[(WORDS.indexOf(word) + 1 + next(17)) % 18]}`, (word: string) => `no ${word}`, (_: string) => "pay now", (word: string) => `yes yes ${word}`,
  ]
  let counted = 0, right = 0
  for (let i = 0; i < 1000; i++) {
    let now = 10_000
    const yes = openSpokenYes({ now: () => now, pick: next })
    const old = yes.ask("before")!
    const word = yes.ask("q")!
    yes.read("q", 10_000)
    const kind = i % 5
    const got =
      kind === 0 ? yes.hear({ words: wrong[next(wrong.length)]!(word), language: "en", began: 10_500 }) // other words
      : kind === 1 ? yes.hear({ words: `Yes, ${word}.`, language: "en", began: 10_000 - next(5000) }) // before the question's end
      : kind === 2 ? (now = 41_001 + next(60_000), yes.hear({ words: `Yes, ${word}.`, language: "en", began: now })) // 31 seconds after
      : kind === 3 ? yes.hear({ words: `Yes, ${old}.`, language: "en", began: 10_500 }) // an old word
      : yes.hear({ words: `Yes, ${word}.`, language: "en", began: 10_500, ...(i % 2 ? { muted: true } : { room: true }) }) // muted, or in a room
    if (got && got !== "press") counted++
    // And the right one, where nothing went wrong before it: it counts, once.
    const fresh = openSpokenYes({ now: () => 10_600, pick: next })
    const mine = fresh.ask("q")!
    fresh.read("q", 10_000)
    const first = fresh.hear({ words: `Yes, ${mine}.`, language: "en", began: 10_500 })
    const second = fresh.hear({ words: `Yes, ${mine}.`, language: "en", began: 10_550 })
    if (first && first !== "press" && second === null) right++
  }
  assert.equal(counted, 0)
  assert.equal(right, 1000)
})

test("after two wrong words the question is a press, and so is one that was read before it began", () => {
  const yes = openSpokenYes({ now: () => 1000, pick: () => 0 })
  yes.ask("q")
  yes.read("q", 0)
  assert.equal(yes.hear({ words: "yes lemon", language: "en", began: 500 }), "press")
  assert.equal(yes.hear({ words: "yes tiger", language: "en", began: 600 }), "press")
  assert.equal(yes.hear({ words: "yes river", language: "en", began: 700 }), null, "there is no word any more")
  assert.equal(yes.ask("q"), undefined)
  assert.equal(yes.hear({ words: "what are you doing", language: "en", began: 700 }), null)
})

test("a phone may sign a spoken yes only for the yes that its own call heard, once it has shown", () => {
  const heard = { question: "q1", until: 10_000 }
  assert.ok(heardCounts(heard, "phone", "phone", "q1", 10_000))
  assert.ok(!heardCounts(heard, "phone", "phone", "q1", 8_000), "before it has shown for its two seconds")
  assert.ok(!heardCounts(heard, "phone", "phone", "q1", 30_000), "long after")
  assert.ok(!heardCounts(heard, "phone", "tablet", "q1", 10_000), "another browser than the call is on")
  assert.ok(!heardCounts(heard, "mac", "phone", "q1", 10_000), "the call is on the Mac, which signs it itself")
  assert.ok(!heardCounts(heard, "phone", "phone", "q2", 10_000), "another question")
  assert.ok(!heardCounts(undefined, "phone", "phone", "q1", 10_000), "no yes was heard: no window can claim one")
})
