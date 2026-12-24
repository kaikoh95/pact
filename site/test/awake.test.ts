import assert from "node:assert/strict"
import { test } from "node:test"
import { due, framesPerSecond } from "../src/journey/awake.ts"
import type { Sight } from "../src/journey/awake.ts"

// The first screen is in view, with no avatar in the round window yet.
const PLAYING: Sight = {
  paused: false,
  still: false,
  hidden: false,
  full: false,
  lost: false,
  over: false,
  inView: true,
  showing: true,
  face: false,
}
const GONE = { inView: false, showing: false }

function check(rows: { name: string; sight: Partial<Sight>; rate: number }[]) {
  for (const { name, sight, rate } of rows)
    assert.equal(framesPerSecond({ ...PLAYING, ...sight }), rate, name)
}

test("it rests when nothing it draws can be seen or nothing moves", () => {
  check([
    { name: "a hidden tab", sight: { hidden: true, face: true }, rate: 0 },
    { name: "paused", sight: { paused: true, face: true }, rate: 0 },
    { name: "reduced motion", sight: { still: true, face: true }, rate: 0 },
    { name: "the film in full screen", sight: { full: true, ...GONE, face: true }, rate: 0 },
    { name: "full screen, with the first screen counted in view", sight: { full: true }, rate: 0 },
    { name: "the graphics chip gone", sight: { lost: true }, rate: 0 },
    { name: "thrown away", sight: { over: true }, rate: 0 },
    { name: "out of view with no avatar", sight: GONE, rate: 0 },
    { name: "too little in view with no avatar", sight: { inView: false }, rate: 0 },
  ])
})

test("every frame with the first screen in view, 30 a second with only the small avatar", () => {
  check([
    { name: "the story", sight: {}, rate: Infinity },
    { name: "the story and the round window", sight: { face: true }, rate: Infinity },
    { name: "a strip of the first screen left", sight: { inView: false, face: true }, rate: Infinity }, // prettier-ignore
    { name: "only the small avatar", sight: { ...GONE, face: true }, rate: 30 },
  ])
})

test("at 30 a second it takes every other frame of a 60 Hz screen", () => {
  const rows = [
    { name: "one frame on", gap: 0.0167, rate: 30, due: false },
    { name: "two frames on, a little early", gap: 0.0322, rate: 30, due: true },
    { name: "three frames of a 120 Hz screen", gap: 0.025, rate: 30, due: false },
    { name: "four frames of a 120 Hz screen", gap: 0.0333, rate: 30, due: true },
    { name: "every frame", gap: 0.0083, rate: Infinity, due: true },
  ]
  for (const row of rows) assert.equal(due(row.gap, row.rate), row.due, row.name)
})
