import assert from "node:assert/strict"
import test from "node:test"
import { smooth } from "../src/journey/path.ts"
import {
  ASK,
  BOX,
  END,
  HOLD,
  RETURN,
  STEPS,
  asking,
  camera,
  fresh,
  jump,
  left,
  move,
  outcome,
  progress,
  stepAt,
  still,
  tick,
} from "../src/journey/story.ts"
import type { Story } from "../src/journey/story.ts"

const run = (state: Story, seconds: number) => {
  for (let i = 0; i < seconds * 60; i++) state = tick(state, 1 / 60)
  return state
}

const TIMES = [
  { name: "step 1", value: STEPS[0]!, want: 0 },
  { name: "step 2", value: STEPS[1]!, want: 3.9 },
  { name: "step 3", value: STEPS[2]!, want: 6.5 },
  { name: "step 4", value: STEPS[3]!, want: 9.8 },
  { name: "step 5", value: STEPS[4]!, want: 14.6 },
  { name: "step 6", value: STEPS[5]!, want: 19.9 },
  { name: "step 7", value: STEPS[6]!, want: 23.1 },
  { name: "step 8", value: STEPS[7]!, want: 25.2 },
  { name: "step 9", value: STEPS[8]!, want: 29.3 },
  { name: "step 10", value: STEPS[9]!, want: 32.6 },
  { name: "the end", value: END, want: 38.7 },
]

test("there are ten steps, each with time of its own", () => {
  assert.equal(STEPS.length, 10)
  STEPS.forEach((from, i) =>
    assert.ok((STEPS[i + 1] ?? END) - from >= 2, `step ${i + 1} is too short to read`),
  )
  for (const row of TIMES) assert.ok(Math.abs(row.value - row.want) < 1e-6, row.name)
})

test("a time belongs to the step that has started", () => {
  assert.equal(stepAt(0), 0)
  assert.equal(stepAt(STEPS[3]! - 0.01), 2)
  assert.equal(stepAt(STEPS[3]!), 3)
  assert.equal(stepAt(END), 9)
  assert.equal(progress(STEPS[2]!), 0)
  assert.equal(progress(END), 1)
})

test("the story waits at the question for as long as it takes", () => {
  const waiting = run(fresh(), 600)
  assert.equal(waiting.t, HOLD)
  assert.equal(stepAt(waiting.t), ASK)
  assert.equal(asking(waiting), true)
  assert.equal(outcome(waiting), null)
})

test("a yes carries on to the end", () => {
  const after = run({ ...run(fresh(), 60), yes: true }, 60)
  assert.equal(asking(after), false)
  assert.equal(after.t, END)
  assert.equal(outcome(after), "done")
})

test("there is no other answer: without a yes it never gets past the question", () => {
  assert.deepEqual(fresh(), { t: 0, yes: false })
  assert.equal(run(fresh(), 6000).t, HOLD)
})

test("a step past the question counts as the yes, and the question or an earlier one takes it back", () => {
  for (const i of [7, 8, 9]) assert.deepEqual(jump(fresh(), i), { t: STEPS[i], yes: true })
  for (const i of [6, 2, 0])
    assert.deepEqual(jump({ t: END, yes: true }, i), { t: STEPS[i], yes: false })
})

test("it can be moved by steps, however long each one takes to watch", () => {
  const two = move(fresh(), 2)
  assert.equal(two.t, STEPS[2])
  assert.equal(move(two, 0.5).t, (STEPS[2]! + STEPS[3]!) / 2)
  assert.equal(move(two, -1).t, STEPS[1])
  assert.equal(move(two, -5).t, 0)
})

test("moving it stops at the question and at the end, exactly", () => {
  const asked = move(fresh(), 40)
  assert.equal(asked.t, HOLD)
  assert.equal(asking(asked), true)
  assert.equal(left(asked), 0)
  const done = move({ ...asked, yes: true }, 40)
  assert.equal(done.t, END)
  assert.equal(outcome(done), "done")
  assert.equal(left(done), 0)
  for (const by of [0.1, 1, 3.7])
    assert.ok(Math.abs(left(fresh()) - left(move(fresh(), by)) - by) < 1e-9, `${by} fewer to go`)
})

test("going back keeps a yes until it passes the question", () => {
  const back = move({ t: STEPS[9]!, yes: true }, -2)
  assert.deepEqual(back, { t: STEPS[7], yes: true })
  const past = move(back, -0.5)
  assert.equal(past.yes, false)
  assert.ok(past.t < HOLD && stepAt(past.t) === ASK)
  assert.equal(asking(move(past, 40)), true, "and it asks again on the way down")
  // On from the question after a yes, however little, the yes stays.
  assert.equal(move({ t: HOLD, yes: true }, 0.01).yes, true)
})

test("each still picture shows its own step, and the seventh shows the question", () => {
  STEPS.forEach((_, i) => assert.equal(stepAt(still(i)), i))
  assert.equal(asking({ ...fresh(), t: still(ASK) }), true)
})

const screens: [number, number][] = [
  [320, 568],
  [390, 844],
  [430, 932],
  [820, 1180],
  [1024, 768],
  [1440, 900],
  [1920, 1080],
  [2560, 1080],
]
const subjects: (keyof typeof BOX)[][] = [
  ["person"],
  ["avatar"],
  ["orbs"],
  ["mac"],
  ["card"],
  ["ben", "ana"],
  ["gate"],
  ["home"],
  ["step"],
  ["person"],
]
test("what a step is about is in clear view on every screen", () => {
  for (const [w, h] of screens)
    for (let i = 0; i < 10; i++) {
      const safe = { top: 72, right: 16, bottom: Math.min(250, h * 0.36), left: 16 },
        c = camera(still(i), { w, h }, safe)
      for (const name of subjects[i]!) {
        const [x, y, bw, bh] = BOX[name],
          left = (x! - c.x) * c.zoom + w / 2,
          top = (y! - c.y) * c.zoom + h / 2
        const inside =
          left >= -1 &&
          top >= safe.top - 1 &&
          left + bw! * c.zoom <= w + 1 &&
          top + bh! * c.zoom <= h - safe.bottom + 1
        assert.ok(
          inside,
          `${name} is cut off in step ${i + 1} at ${w} by ${h}: ${[left, top, bw! * c.zoom, bh! * c.zoom].map(Math.round).join()}`,
        )
      }
    }
})

test("the view never jumps while the story plays", () => {
  const size = { w: 390, h: 844 },
    safe = { top: 72, right: 16, bottom: 250, left: 16 }
  let last = camera(0, size, safe)
  for (let t = 0; t <= END; t += 1 / 60) {
    const c = camera(t, size, safe),
      moved = Math.hypot(c.x - last.x, c.y - last.y) * c.zoom
    assert.ok(moved < 60, `the view jumps ${Math.round(moved)} pixels at ${t.toFixed(2)} s`)
    last = c
  }
})

// Screens, and how much of the bottom the words really take up on each.
const rooms: [number, number, number][] = [
  [320, 620, 337],
  [390, 844, 310],
  [430, 932, 310],
  [820, 1180, 289],
  [844, 620, 290],
  [1024, 768, 224],
  [1280, 720, 229],
  [1440, 900, 231],
  [1920, 1080, 231],
  [2560, 1080, 231],
]
test("the laptop's base stays clear of the words while the card is entered", () => {
  for (const [w, h, bottom] of rooms)
    for (const t of [16, still(4), 18.9]) {
      const c = camera(t, { w, h }, { top: 72, right: 0, bottom, left: 0 }),
        over = (BOX.mac[1]! + BOX.mac[3]! - c.y) * c.zoom + h / 2 - (h - bottom)
      assert.ok(over <= 1, `it reaches ${Math.round(over)} pixels into the words at ${w} by ${h}`)
    }
})

const LAG = 1 / 8 // the view follows the camera this far behind
test("the light that comes back stays in view and never runs through the words", () => {
  for (const [w, h, bottom] of rooms)
    for (let t = RETURN.t + 0.1; t <= END; t += 1 / 30) {
      const { path, T } = RETURN,
        c = camera(t - LAG, { w, h }, { top: 72, right: 0, bottom, left: 0 }),
        head = path.length * smooth((t - RETURN.t) / T),
        across = (x: number) => (x - c.x) * c.zoom + w / 2
      for (let u = 0; u <= head; u += 40) {
        const [x, y] = path.at(u),
          over = (y + 16 - c.y) * c.zoom + h / 2 - (h - bottom)
        assert.ok(
          across(x) < 0 || across(x) > w || over <= 0,
          `it dips ${Math.round(over)} pixels into the words at ${w} by ${h}, ${(t - HOLD).toFixed(1)} s after the yes`,
        )
      }
      const front = across(path.at(head)[0])
      assert.ok(
        front >= 0 && front <= w,
        `its front is out of view at ${w} by ${h}, ${(t - HOLD).toFixed(1)} s after the yes`,
      )
    }
})
