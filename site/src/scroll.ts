import type { State } from "./pact.ts"

export const EACH = 360 // pixels for each step, on every screen, because a flick is as long on a small one
export const WAIT = 900 // pixels to spare for what is left of a flick that is let go
export const SLIP = 0.08 // of a step: less than this isn't a scroll yet
export const REST = 150 // milliseconds without scrolling: it has stopped
export const LONG = 1200 // milliseconds: a scroll that goes on for longer than this counts again
// The page's steps, and the one that asks. Written out: story.ts comes with the drawing's code, which loads later.
export const COUNT = 10
export const ASK = 6

export type Told = {
  state: State
  index: number
  agreed: boolean
  stepwise: boolean
  tall: boolean
  left: number
}
export type Track = {
  at: number
  run: number
  owed: number
  moving: boolean
  landed: number | null
  heading: 1 | -1
  against: number
  down: boolean
  rising: boolean
  unseated: boolean
}
export type World = {
  now: number
  h: number
  gliding: boolean
  drawing: boolean
  fingers: number
}
export type Act =
  | { do: "nothing" }
  | { do: "begin" }
  | { do: "yes" }
  | { do: "push"; by: number }
  | { do: "step"; leave: boolean; to: number | null; end: boolean }

export const fresh = (at: number): Track => ({
  at,
  run: 0,
  owed: 0,
  moving: false,
  landed: null,
  heading: 1,
  against: 0,
  down: true,
  rising: false,
  unseated: false,
})

export function room(told: Told, owed: number): number {
  if (told.tall) return 0
  const after = (COUNT - 1 - ASK) * EACH + WAIT
  switch (told.state) {
    case "intro":
    case "chosen":
      return (COUNT + 1) * EACH + WAIT
    case "telling": {
      const left = told.stepwise ? (told.agreed ? COUNT : ASK) - told.index - owed : told.left
      return Math.max(0, left) * EACH + (told.agreed ? WAIT : after)
    }
    case "asking":
      return after
    default:
      return 0
  }
}

export function stretched(track: Track, told: Told, world: World): Track {
  if (world.gliding || track.at > track.run) return track
  return { ...track, run: track.at + room(told, track.owed) }
}

export function seated(track: Track, told: Told, world: World): Track {
  const { state, index } = told
  const resting = state === "intro" || state === "chosen"
  const unheld = track.at > track.run
  if (track.moving || world.gliding || !world.drawing || told.tall) return track
  if (state === "plain" || (unheld && !(resting && track.at <= SLIP * EACH))) return track
  let above = 0
  if (!resting) {
    const behind = state === "done" && index === COUNT - 1 ? COUNT : index
    above = (behind + 1) * EACH
    // On the way up from the first step the page stays where it is, or a slow scroll would be put back each time and never reach home.
    if (!behind && track.rising && track.at > SLIP * EACH && track.at < above) return track
  }
  if (!world.fingers)
    return { ...track, at: above, run: above + room(told, track.owed), unseated: false }
  if (unheld) return { ...track, unseated: true }
  return { ...track, run: track.at + room(told, track.owed), unseated: above !== track.at }
}

const land = (track: Track, now: number, heading: 1 | -1 = 1): Track => ({
  ...track,
  landed: now,
  heading,
  against: 0,
})

type Scrolled = {
  track: Track
  act: Act
  settle: boolean
  up: boolean
}
const nothing: Act = { do: "nothing" }

export function scrolled(track: Track, to: number, told: Told, world: World): Scrolled {
  if (Math.abs(to - track.at) < 1) {
    // Arriving at the very top always counts, or the page could stay "at 0.9", where a scroll down starts nothing.
    const top = to === 0 && track.at !== 0
    return { track: top ? { ...track, at: 0 } : track, act: nothing, settle: false, up: false }
  }
  let next: Track = { ...track, rising: to < track.at }
  if (world.gliding || Math.abs(to - track.at) > world.h) {
    let settle = false
    if (!world.gliding) {
      if (track.at > track.run && to <= track.run)
        next = { ...land(next, world.now, -1), down: false }
      settle = (next.landed !== null && next.heading < 0 && to < track.at) || to <= SLIP * EACH
    }
    next = { ...next, at: to, moving: settle || next.moving }
    return { track: next, act: nothing, settle, up: false }
  }

  if (!next.moving) next = stretched(next, told, world)
  const by = (Math.min(to, next.run) - Math.min(next.at, next.run)) / EACH
  if (next.at > next.run && to <= next.run) next = land(next, world.now, -1)
  const onward = (to - next.at) * next.heading
  next = { ...next, at: to, moving: true }
  const only = (track: Track): Scrolled => ({ track, act: nothing, settle: true, up: false })
  if (next.landed !== null) {
    next.against = onward < 0 ? next.against - onward : 0
    if (next.against <= SLIP * EACH && world.now - next.landed < LONG)
      return only(to <= next.run ? { ...next, run: Math.max(next.run, to + WAIT) } : next)
    next = stretched({ ...next, landed: null }, told, world)
  }
  if (!by) return only(next)
  next.down = by > 0

  const { state } = told
  if (state === "intro" || state === "chosen") {
    if (state === "chosen" && to > next.run) return only(next)
    next.owed = Math.max(0, next.owed + by)
    if (next.owed <= SLIP || !world.drawing) return only(next)
    const track = land({ ...next, owed: 0 }, world.now)
    return { track, act: { do: "begin" }, settle: true, up: false }
  }

  const up = by < 0
  if (state === "done" && !up) return only(next)
  if (state === "asking") {
    next.owed = up ? Math.min(0, next.owed) : Math.max(0, next.owed) + by
    if (!up) {
      if (next.owed <= SLIP) return only(next)
      const track = land({ ...next, owed: 0 }, world.now)
      return { track, act: { do: "yes" }, settle: true, up }
    }
  }
  if (!told.stepwise) {
    if (!up && Math.max(0, told.left - by) < 0.001) next = land(next, world.now)
    return { track: next, act: { do: "push", by }, settle: true, up }
  }
  const { owed, act } = picture(next.owed, by, told)
  return { track: { ...next, owed }, act, settle: true, up }
}

function picture(before: number, by: number, told: Told): { owed: number; act: Act } {
  const { state, index, agreed } = told
  const from = state === "done" ? COUNT : index
  const owed = from ? before + by : Math.max(0, before + by)
  const whole = Math.trunc(owed)
  if (state === "telling" && from === ASK && !agreed && whole > 0)
    return { owed: 0, act: { do: "step", leave: false, to: ASK, end: false } }
  const to = Math.min(Math.max(from + whole, 0), agreed ? COUNT : Math.max(from, ASK))
  const rest = to === from + whole ? owed - whole : 0
  if (to === from) return { owed: rest, act: nothing }
  const leave = from > index
  const step = Math.min(to, COUNT - 1)
  return {
    owed: rest,
    act: { do: "step", leave, to: index !== step || leave ? step : null, end: to > COUNT - 1 },
  }
}

export function reached(track: Track, told: Told, world: World): Track {
  const next = told.state === "telling" ? track : { ...track, owed: 0 }
  if (!next.moving) return seated(stretched(next, told, world), told, world)
  return told.state !== "telling" && next.down ? land(next, world.now) : next
}

export function pressed(track: Track, told: Told, world: World): Track {
  const still = { ...track, moving: false, landed: null, rising: false, unseated: false }
  if (told.tall) return world.gliding ? { ...still, at: 0 } : still
  return { ...still, at: EACH, run: EACH + room(told, track.owed) }
}

export function movedOn(track: Track, told: Told, world: World): Track {
  return rested({ ...track, rising: false }, told, world)
}

export function restStep(
  track: Track,
  why: "due" | "lifted",
  told: Told,
  world: World,
): { track: Track; do: "rest" | "start" | "nothing" } {
  if (why === "lifted") {
    const owed = track.moving || track.unseated
    return { track, do: !world.fingers && owed ? "start" : "nothing" }
  }
  if (!world.fingers) return { track, do: "rest" }
  const held = stretched({ ...track, landed: null }, told, world)
  return { track: { ...held, moving: true }, do: "nothing" }
}

export function rested(track: Track, told: Told, world: World): Track {
  const still = { ...track, moving: false, landed: null, unseated: false }
  return seated(stretched(still, told, world), told, world)
}

export function startedOver(track: Track): Track {
  const at = track.at - Math.min(track.at, track.run)
  return { ...track, at, run: 0, owed: 0, landed: null, moving: false, unseated: false }
}

// At the very top nothing is said, or this would undo the browser's own going back before it has happened.
export function restores(track: Track, tall: boolean): "manual" | "auto" | null {
  if (!track.at) return null
  return track.at <= track.run && !tall ? "manual" : "auto"
}
