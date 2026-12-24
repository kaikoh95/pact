import assert from "node:assert/strict"
import { test } from "node:test"
import { eased, onBox, paceOf, seatAt, turn, via } from "../src/flight.ts"
import type { Turn } from "../src/flight.ts"
import type { Avatar } from "../src/journey/light.ts"
import { curve, soft } from "../src/journey/path.ts"
import type { Boxed, Spot } from "../src/places.ts"

function near(actual: readonly number[], expected: readonly number[], message: string) {
  const close =
    actual.length === expected.length &&
    actual.every((value, i) => Math.abs(value - expected[i]!) <= 1e-6)
  assert.ok(close, `${message}: got ${actual.join(", ")}, expected ${expected.join(", ")}`)
}

test("where it sits", () => {
  const rows: {
    name: string
    place: Boxed
    kind: Avatar
    width: number
    box: [left: number, top: number]
    text: [left: number, right: number, bottom: number]
    seat: [x: number, y: number, size: number, solid: number]
  }[] = [
    {
      name: "on the film's corner, wide window",
      place: "film",
      kind: "fire",
      width: 72,
      box: [160, 300],
      text: [400, 1040, 252],
      seat: [174.4, 262.6, 72, 1],
    },
    {
      name: "Dew's feet are higher, so it sits lower",
      place: "film",
      kind: "water",
      width: 72,
      box: [160, 300],
      text: [400, 1040, 252],
      seat: [174.4, 269, 72, 1],
    },
    {
      name: "on the answers",
      place: "faqs",
      kind: "water",
      width: 72,
      box: [160, 300],
      text: [650, 790, 262],
      seat: [174.4, 272.68, 72, 1],
    },
    {
      name: "smaller on the email field, clear of the words",
      place: "signup",
      kind: "fire",
      width: 72,
      box: [500, 600],
      text: [300, 900, 540],
      seat: [512.8, 573, 64, 1],
    },
    {
      name: "but never deeper than 13 px into the field",
      place: "signup",
      kind: "fire",
      width: 72,
      box: [500, 600],
      text: [300, 900, 560],
      seat: [512.8, 581, 64, 1],
    },
    {
      name: "with room to spare it stands on the edge",
      place: "signup",
      kind: "fire",
      width: 72,
      box: [500, 600],
      text: [300, 900, 500],
      seat: [512.8, 566.2, 64, 1],
    },
    {
      name: "on a phone, 2 px from the window's side",
      place: "film",
      kind: "fire",
      width: 48,
      box: [16, 500],
      text: [30, 410, 456],
      seat: [26, 481, 48, 1],
    },
    {
      name: "it shrinks where the words come close",
      place: "film",
      kind: "fire",
      width: 48,
      box: [16, 500],
      text: [30, 410, 470],
      seat: [22.8, 488, 34, 1],
    },
  ]
  for (const row of rows) {
    const [boxLeft, boxTop] = row.box,
      [textLeft, textRight, textBottom] = row.text
    // The box's width and height, and the words' top, don't matter.
    const box = { left: boxLeft, top: boxTop, right: boxLeft + 1120, bottom: boxTop + 630 }
    const text = { left: textLeft, right: textRight, top: textBottom - 100, bottom: textBottom }
    near(seatAt(row.place, row.kind, box, text, row.width), row.seat, row.name)
  }
})

// The window is 900 high, and its top 111 are the circle's. The box is 630 high; the words end 48 above it.
test("where it sits once its place has gone up behind the circle", () => {
  const rows: {
    name: string
    place: Boxed
    top: number
    seat: [x: number, y: number, size: number, solid: number]
  }[] = [
    { name: "as ever while it fits under the circle", place: "film", top: 186, seat: [174.4, 148.6, 72, 1] }, // prettier-ignore
    { name: "no higher than whole under the circle", place: "film", top: 100, seat: [174.4, 147, 72, 1] }, // prettier-ignore
    { name: "down the side of a box that starts above the window", place: "film", top: -300, seat: [174.4, 147, 72, 1] }, // prettier-ignore
    { name: "but never past the box's bottom", place: "film", top: -500, seat: [174.4, 130, 72, 1] }, // prettier-ignore
  ]
  for (const row of rows) {
    const box = { left: 160, right: 1280, top: row.top, bottom: row.top + 630 }
    const text = { left: 400, right: 1040, top: row.top - 78, bottom: row.top - 48 }
    near(seatAt(row.place, "fire", box, text, 72, { h: 900, top: 111 }), row.seat, row.name)
  }
})

// The window is 900 high, its top 111 are the circle's, and the avatar measures 72: half of it is 36.
test("with its box out of sight it is in the circle", () => {
  const rows: { name: string; box: [top: number, height: number]; was: boolean; gliding?: boolean; on: boolean }[] = [
    { name: "gone up behind the circle", box: [-519, 630], was: true, on: false },
    { name: "gone above the window", box: [-900, 630], was: true, on: false },
    { name: "a pixel of it left under the circle: it stays", box: [-518, 630], was: true, on: true },
    { name: "a pixel back: not yet", box: [-518, 630], was: false, on: false },
    { name: "almost half the avatar back: not yet", box: [-484, 630], was: false, on: false },
    { name: "half the avatar back under the circle", box: [-483, 630], was: false, on: true },
    { name: "gone below the window", box: [900, 630], was: true, on: false },
    { name: "a pixel of it left at the bottom: it stays", box: [899, 630], was: true, on: true },
    { name: "a pixel in from below: not yet", box: [899, 630], was: false, on: false },
    { name: "almost half the avatar in: not yet", box: [865, 630], was: false, on: false },
    { name: "half the avatar in from below", box: [864, 630], was: false, on: true },
    { name: "a glide flies ahead of the page, above", box: [-900, 630], was: false, gliding: true, on: true },
    { name: "and below", box: [2000, 630], was: false, gliding: true, on: true },
  ] // prettier-ignore
  for (const { name, box, was, gliding = false, on } of rows) {
    const [top, height] = box
    const room = { h: 900, top: 111 }
    assert.equal(onBox({ top, bottom: top + height }, room, 72, was, gliding), on, name)
  }
})

test("it sets off at the speed it had, and lands at rest", () => {
  const rows = [
    { name: "from rest, at the start", k: 0, pace: 0, along: 0, speed: 0 },
    { name: "from rest, a quarter in", k: 0.25, pace: 0, along: 0.15625, speed: 1.125 },
    { name: "from rest, half way", k: 0.5, pace: 0, along: 0.5, speed: 1.5 },
    { name: "already moving, half way", k: 0.5, pace: 2, along: 0.75, speed: 1 },
    { name: "already moving, at the start", k: 0, pace: 2, along: 0, speed: 2 },
    { name: "from rest, landed", k: 1, pace: 0, along: 1, speed: 0 },
    { name: "from full speed, landed", k: 1, pace: 3, along: 1, speed: 0 },
  ]
  for (const row of rows) {
    const { along, speed } = eased(row.k, row.pace)
    near([along, speed], [row.along, row.speed], row.name)
  }
})

test("it never turns back on its way", () => {
  const rows: { name: string; velocity: [number, number]; way: [number, number]; pace: number }[] =
    [
      { name: "at rest", velocity: [0, 0], way: [500, 0], pace: 0 },
      { name: "moving", velocity: [1000, 0], way: [500, 0], pace: 2 },
      { name: "no faster than three", velocity: [5000, 0], way: [500, 0], pace: 3 },
      { name: "no distance left", velocity: [2, 0], way: [0, 0], pace: 2 },
    ]
  for (const row of rows) near([paceOf(row.velocity, row.way)], [row.pace], row.name)

  for (const pace of [0, 1, 2, 3]) {
    let before = eased(0, pace).along
    for (let i = 1; i <= 100; i++) {
      const { along } = eased(i / 100, pace)
      assert.ok(along >= before, `pace ${pace} turns back at k ${i / 100}`)
      before = along
    }
  }
})

test("turned back, it doesn't set off at full speed", () => {
  const rows: { name: string; way: [number, number]; pace: number }[] = [
    { name: "straight back", way: [-500, 0], pace: 0 },
    { name: "straight on", way: [500, 0], pace: 2 },
    { name: "at a right angle", way: [0, 500], pace: 0 },
  ]
  for (const row of rows) near([paceOf([1000, 0], row.way)], [row.pace], row.name)
})

test("the way bows", () => {
  const rows: {
    name: string
    a: [number, number]
    b: [number, number]
    side: number
    by: [number, number]
  }[] = [
    { name: "to the right, one side", a: [0, 0], b: [100, 0], side: 1, by: [50, -12] },
    { name: "to the right, the other side", a: [0, 0], b: [100, 0], side: -1, by: [50, 12] },
    { name: "back to the left", a: [100, 0], b: [0, 0], side: 1, by: [50, 12] },
    { name: "straight down, a smaller bow", a: [0, 0], b: [0, 100], side: 0.8, by: [9.6, 50] },
  ]
  for (const row of rows) near(via(row.a, row.b, row.side), row.by, row.name)
})

test("no flight with reduced motion", () => {
  const rows: { name: string; place: Spot; away: boolean; still: boolean; turn: Turn }[] = [
    { name: "still, at home", place: "film", away: false, still: true, turn: "settle" },
    { name: "still, while away", place: "film", away: true, still: true, turn: "settle" },
    { name: "home and told to go home", place: "home", away: false, still: false, turn: "stay" },
    { name: "leaving home", place: "film", away: false, still: false, turn: "fly" },
    { name: "going back home", place: "home", away: true, still: false, turn: "fly" },
    { name: "from one box to another", place: "faqs", away: true, still: false, turn: "fly" },
  ]
  for (const row of rows) assert.equal(turn(row.place, row.away, row.still), row.turn, row.name)
})

test("a curve passes through its points and keeps an even pace", () => {
  const line = curve([0, 0], [100, 0], [200, 100])
  assert.deepEqual(line.at(0).slice(0, 2), [0, 0])
  const [x, y] = line.at(line.length)
  assert.ok(Math.hypot(x - 200, y - 100) < 0.01)
  const steps = Array.from({ length: 21 }, (_, i) => line.at((line.length * i) / 20)),
    gaps = steps.slice(1).map((p, i) => Math.hypot(p[0] - steps[i]![0], p[1] - steps[i]![1]))
  assert.ok(Math.max(...gaps) / Math.min(...gaps) < 1.05)
  assert.equal(soft(0, 1, 2), 0)
  assert.equal(soft(3, 1, 2), 1)
})
