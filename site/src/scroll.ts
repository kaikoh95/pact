// What a scroll does to the story. The page asks here; nothing in this file touches the page.
import type { State } from "./pact.ts"

export const EACH = 360 // pixels for each step, on every screen, because a flick is as long on a small one
export const WAIT = 900 // pixels to spare for what is left of a flick that is let go
export const SLIP = 0.08 // of a step: less than this isn't a scroll yet
export const REST = 150 // milliseconds without scrolling: it has stopped
export const LONG = 1200 // milliseconds: a scroll that goes on for longer than this counts again
// The page's steps, and the one that asks. Written out: story.ts comes with the drawing's code, which loads later.
export const COUNT = 10
export const ASK = 6

/** What the page knows of the story. left: steps before it stops, from journey.left(); 0 without a drawing. */
export type Told = {
  state: State
  index: number
  agreed: boolean
  stepwise: boolean
  tall: boolean
  left: number
}
export type Track = {
  at: number // where the page was last seen
  run: number // how far down the page the first screen stays where it is
  owed: number // steps scrolled that haven't moved anything yet
  moving: boolean // the page hasn't stopped yet
  landed: number | null // when a scroll arrived, while what is left of it is let go
  heading: 1 | -1 // which way that scroll was going
  against: number // pixels scrolled the other way since
  down: boolean // which way the last scroll that counted went
  rising: boolean // whether the page's last movement, of any kind, was upward
  unseated: boolean // the page is to be seated once the last finger has lifted
}
export type World = {
  now: number
  h: number
  gliding: boolean
  drawing: boolean
  fingers: number // touches on the page
}
export type Act =
  | { do: "nothing" }
  | { do: "begin" } // the story of whoever starts("scroll", …) names
  | { do: "yes" } // press the button, then answer
  | { do: "push"; by: number }
  | { do: "step"; leave: boolean; to: number | null; end: boolean } // leave the end, go to a step, show the end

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

/** How much further it can be scrolled before the first screen goes along: all that is left of the story, the question included. */
export function room(told: Told, owed: number): number {
  if (told.tall) return 0
  const after = (COUNT - 1 - ASK) * EACH + WAIT // the steps after the question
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

/** Nothing ever moves under someone who is reading further down. */
export function stretched(track: Track, told: Told, world: World): Track {
  if (world.gliding || track.at > track.run) return track
  return { ...track, run: track.at + room(told, track.owed) }
}

// What has played by itself needn't be scrolled through on the way down, but it can be scrolled back through.
// So at rest there is as much page above as there is story behind, and one step more, which leads up to home: no less, and no more,
// or a scroll back up would reach the first slide early and then change nothing. On the first screen there is nothing above.
// Moving along it while the first screen stays put can't be seen.
// The top is home: within a slip of it the resting screen sits there, held or not. Where it wasn't, that nudge is seen.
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
  // Under a finger the page stays where it is, held as far as it would be there, and the seat is owed.
  // Holding a page that wasn't held would move the first screen, so that waits too.
  if (unheld) return { ...track, unseated: true }
  return { ...track, run: track.at + room(told, track.owed), unseated: above !== track.at }
}

// A scroll has arrived, going down (1) or up (-1). What is left of it that way is let go.
const land = (track: Track, now: number, heading: 1 | -1 = 1): Track => ({
  ...track,
  landed: now,
  heading,
  against: 0,
})

type Scrolled = {
  track: Track
  act: Act
  settle: boolean // the page hasn't stopped: the timer starts again
  up: boolean // a scroll up that counts, so a press on the button is off
}
const nothing: Act = { do: "nothing" }

/** The page has been scrolled to here. */
export function scrolled(track: Track, to: number, told: Told, world: World): Scrolled {
  if (Math.abs(to - track.at) < 1) {
    // Arriving at the very top always counts, or the page could stay "at 0.9", where a scroll down starts nothing.
    const top = to === 0 && track.at !== 0
    return { track: top ? { ...track, at: 0 } : track, act: nothing, settle: false, up: false }
  }
  let next: Track = { ...track, rising: to < track.at }
  // A leap to somewhere else on the page isn't scrolling through it.
  if (world.gliding || Math.abs(to - track.at) > world.h) {
    let settle = false
    if (!world.gliding) {
      // One that comes up from below into where the first screen is held has arrived there, like a scroll that does:
      // what is left of it, such as the browser's own glide to the top slowing down, is let go.
      if (track.at > track.run && to <= track.run)
        next = { ...land(next, world.now, -1), down: false }
      // It has come to rest only once these leaps have stopped too, and then the page is brought into step with the story.
      // So has a leap to the very top, which is home.
      settle = (next.landed !== null && next.heading < 0 && to < track.at) || to <= SLIP * EACH
    }
    next = { ...next, at: to, moving: settle || next.moving }
    return { track: next, act: nothing, settle, up: false }
  }

  if (!next.moving) next = stretched(next, told, world)
  // What was scrolled of the part where the first screen is held, in steps.
  const by = (Math.min(to, next.run) - Math.min(next.at, next.run)) / EACH
  if (next.at > next.run && to <= next.run) next = land(next, world.now, -1)
  const onward = (to - next.at) * next.heading
  next = { ...next, at: to, moving: true }
  const only = (track: Track): Scrolled => ({ track, act: nothing, settle: true, up: false })
  if (next.landed !== null) {
    // The first screen holds still for the rest of the flick, however far that goes. A scroll the other way is a new one.
    next.against = onward < 0 ? next.against - onward : 0
    if (next.against <= SLIP * EACH && world.now - next.landed < LONG)
      return only(to <= next.run ? { ...next, run: Math.max(next.run, to + WAIT) } : next)
    next = stretched({ ...next, landed: null }, told, world)
  }
  if (!by) return only(next)
  next.down = by > 0

  const { state } = told
  if (state === "intro" || state === "chosen") {
    // At rest, only a scroll while the first screen is held starts the story. From half-way off the page it just scrolls.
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
      // The rest of this flick mustn't run on through the next steps.
      const track = land({ ...next, owed: 0 }, world.now)
      return { track, act: { do: "yes" }, settle: true, up }
    }
  }
  if (!told.stepwise) {
    // It has asked for all that is left. The drawing takes a moment to get there, but the scroll has arrived.
    if (!up && Math.max(0, told.left - by) < 0.001) next = land(next, world.now)
    return { track: next, act: { do: "push", by }, settle: true, up }
  }
  const { owed, act } = picture(next.owed, by, told)
  return { track: { ...next, owed }, act, settle: true, up }
}

// Paused, or with reduced motion, it goes from one still picture to the next: whole steps are taken out of what is owed.
function picture(before: number, by: number, told: Told): { owed: number; act: Act } {
  const { state, index, agreed } = told
  const from = state === "done" ? COUNT : index
  const owed = from ? before + by : Math.max(0, before + by)
  const whole = Math.trunc(owed)
  // Paused on the way to the question, a scroll down shows the question.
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

// After every change of state. A scroll that gets down to the question or to the end stops there, and what is left of it is let go.
export function reached(track: Track, told: Told, world: World): Track {
  const next = told.state === "telling" ? track : { ...track, owed: 0 }
  if (!next.moving) return seated(stretched(next, told, world), told, world)
  return told.state !== "telling" && next.down ? land(next, world.now) : next
}

/**
 * A pick, Play or a press on their Pact has begun a story. The rest that was waiting is forgotten, or it would send the page home again,
 * and the page goes to the first step with its room above, wherever it was. With enlarged text nothing is held: only a glide lands, at the top.
 */
export function pressed(track: Track, told: Told, world: World): Track {
  const still = { ...track, moving: false, landed: null, rising: false, unseated: false }
  if (told.tall) return world.gliding ? { ...still, at: 0 } : still
  return { ...still, at: EACH, run: EACH + room(told, track.owed) }
}

/**
 * A press that moves the story along: Back, Next, a step's dot, Yes. The rest that was waiting would send the page home and undo it,
 * so its work is done now, without that question, and the press finds the page as it would at rest.
 */
export function movedOn(track: Track, told: Told, world: World): Track {
  return rested({ ...track, rising: false }, told, world)
}

/**
 * A finger on the page may be in mid-drag while nothing moves, so nothing is moved under it, and it doesn't go home: that waits, and is owed.
 * The rest's other work, which moves nothing, is done at once.
 * due: the time is up, or a glide has ended. lifted: a touch has ended. fingers: how many are still down.
 */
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

/** The page has stopped. Whether that is home has to be asked first, because this can move the page back down. */
export function rested(track: Track, told: Told, world: World): Track {
  const still = { ...track, moving: false, landed: null, unseated: false }
  return seated(stretched(still, told, world), told, world)
}

/** The way that was scrolled while the first screen stayed put is taken back. That can't be seen. */
export function startedOver(track: Track): Track {
  const at = track.at - Math.min(track.at, track.run)
  return { ...track, at, run: 0, owed: 0, landed: null, moving: false, unseated: false }
}

/**
 * What the browser does about the place on a reload; null: say nothing.
 * A place where the first screen is held belongs to a story that a reload won't have, so the browser isn't to go back there. Further down it may.
 * At the very top nothing is said, or this would undo the browser's own going back before it has happened.
 */
export function restores(track: Track, tall: boolean): "manual" | "auto" | null {
  if (!track.at) return null
  return track.at <= track.run && !tall ? "manual" : "auto"
}
