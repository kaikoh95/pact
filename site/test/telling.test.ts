import assert from "node:assert/strict"
import test from "node:test"
import { gone } from "../src/journey/story.ts"
import { createTelling } from "../src/journey/telling.ts"

type Call = [name: "step" | "progress" | "ask" | "end", value: number | boolean | string | null]

// A telling that writes down everything it says.
function recorded(still = false) {
  const calls: Call[] = []
  const telling = createTelling(
    {
      onStep: step => calls.push(["step", step]),
      onProgress: part => calls.push(["progress", part]),
      onAsk: open => calls.push(["ask", open]),
      onEnd: how => calls.push(["end", how]),
    },
    still,
  )
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / 0.05); i++) {
      telling.move(0.05)
      telling.report()
    }
  }
  // What was said since the last look, without the progress.
  const said = () => calls.splice(0).filter(([name]) => name !== "progress")
  return { telling, calls, run, said }
}
const near = (value: number, want: number) => Math.abs(value - want) < 1e-6
const steps = (...all: number[]): Call[] => all.map(step => ["step", step])

test("it starts at the first step", () => {
  const { telling, calls } = recorded()
  telling.begin()
  assert.deepEqual(calls, [
    ["step", 0],
    ["progress", 0],
  ])
})

test("it plays to the question and waits there", () => {
  const { telling, run, said } = recorded()
  telling.begin()
  run(60)
  assert.deepEqual(said(), [...steps(0, 1, 2, 3, 4, 5, 6), ["ask", true]])
  assert.ok(near(telling.story.t, 25.1), `${telling.story.t}`)
})

test("a yes carries it to the end", () => {
  const { telling, run, said } = recorded()
  telling.begin()
  run(60)
  said()
  telling.answer()
  assert.deepEqual(said(), [...steps(7), ["ask", false]])
  run(20)
  assert.deepEqual(said(), [...steps(8, 9), ["end", "done"]])
  telling.answer()
  assert.deepEqual(said(), [])
})

test("paused, nothing moves, and any step can be looked at", () => {
  const { telling, run, said } = recorded()
  telling.begin()
  run(2)
  telling.pause()
  run(10)
  assert.ok(near(telling.story.t, 2), `${telling.story.t}`)
  said()
  telling.goTo(6)
  assert.deepEqual(said(), [...steps(6), ["ask", true]])
  telling.goTo(9)
  assert.deepEqual(said(), [...steps(9), ["ask", false]])
  telling.play()
  telling.report()
  assert.deepEqual(said(), [["end", "done"]])
})

test("with reduced motion each step is one still picture", () => {
  const { telling, calls, run, said } = recorded(true)
  telling.begin()
  assert.deepEqual(calls, [
    ["step", 0],
    ["progress", 1],
  ])
  run(10)
  assert.ok(near(telling.story.t, 2.9), `${telling.story.t}`)
  said()
  telling.goTo(6)
  assert.deepEqual(said(), [...steps(6), ["ask", true]])
  telling.answer()
  assert.deepEqual(said(), [...steps(7), ["ask", false]])
  assert.ok(near(telling.story.t, 29), `${telling.story.t}`)
})

test("a scroll carries it along, never faster than six steps a second", () => {
  const { telling } = recorded()
  telling.begin()
  telling.push(3)
  assert.ok(near(telling.left(), 3.9523809523809526), `${telling.left()}`)
  telling.move(0.05)
  const by = gone(telling.story)
  assert.ok(by > 0.3 && by <= 0.32, `${by}`)
})

test("a scroll stops at the question exactly", () => {
  const { telling, run, said } = recorded()
  telling.begin()
  telling.push(20)
  run(5)
  assert.ok(near(telling.story.t, 25.1), `${telling.story.t}`)
  assert.equal(said().filter(([name, value]) => name === "ask" && value === true).length, 1)
  assert.ok(near(telling.left(), 0), `${telling.left()}`)
})

test("going back past the question takes the yes back", () => {
  const { telling, run, said } = recorded()
  telling.begin()
  telling.goTo(9)
  telling.push(-4)
  run(2)
  assert.equal(telling.story.yes, false)
  assert.ok(telling.story.t < 25.1, `${telling.story.t}`)
  said()
  run(60)
  const after = said()
  assert.deepEqual(
    after.filter(([name]) => name === "ask"),
    [["ask", true]],
  )
  assert.deepEqual(
    after.filter(([name]) => name === "end"),
    [],
  )
  assert.ok(near(telling.story.t, 25.1), `${telling.story.t}`)
})

test("reduced motion switched on part-way", () => {
  const { telling, calls, run } = recorded()
  telling.begin()
  run(5)
  calls.length = 0
  telling.setStill(true)
  assert.deepEqual(calls, [
    ["step", 1],
    ["progress", 1],
  ])
  assert.ok(near(telling.story.t, 5.7), `${telling.story.t}`)
})

test("switched on at the question", () => {
  const { telling, calls, run } = recorded()
  telling.begin()
  run(60)
  calls.length = 0
  const story = telling.story
  telling.setStill(true)
  assert.deepEqual(calls, [])
  assert.equal(telling.story, story)
})

test("after leaving, nothing is said", () => {
  const { telling, calls, run } = recorded()
  telling.begin()
  telling.pause()
  telling.leave()
  calls.length = 0
  telling.goTo(3)
  run(1)
  assert.deepEqual(calls, [])
  telling.begin()
  run(2)
  assert.ok(near(telling.story.t, 2), `${telling.story.t}`)
})
