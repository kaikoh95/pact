// The story's own progress, without a drawing: where it is, what moves it on and what the page is told.
import { clamp } from "./path.ts"
import {
  ASK,
  asking,
  fresh,
  gone,
  HOLD,
  jump,
  left,
  move,
  outcome,
  progress,
  stepAt,
  still as stillAt,
  tick,
} from "./story.ts"

export type Says = {
  onStep(step: number): void
  onProgress(part: number): void
  onAsk(open: boolean): void
  onEnd(how: "done" | null): void
}

const FASTEST = 6 // steps a second, however hard someone scrolls

export function createTelling(says: Says, still: boolean) {
  let telling = false,
    story = fresh(),
    pushed = 0,
    step = 0,
    filled = -1,
    open = false,
    ended = false,
    paused = false

  // Tells the page what changed. A still picture belongs to the step that was asked for. A moving one says how far it has got.
  function report() {
    if (!telling) return
    const there = stepAt(story.t),
      at = still || paused ? step : story.yes && story.t >= HOLD ? Math.max(there, ASK + 1) : there,
      part = still ? 1 : at === there ? progress(story.t) : 0
    if (at !== step || filled < 0) {
      step = at
      filled = -1
      says.onStep(at)
    }
    if (part !== filled && (part === 1 || Math.abs(part - filled) > 0.004)) {
      filled = part
      says.onProgress(part)
    }
    if (asking(story) !== open) {
      open = asking(story)
      says.onAsk(open)
    }
    const how = outcome(story),
      end = still || paused ? null : how
    if (end && !ended) {
      ended = true
      says.onEnd(end)
    } else if (!how && ended) {
      ended = false
      says.onEnd(null)
    }
  }

  // The story follows a scroll within a moment, so even a hard swipe looks like one fast, smooth stretch of it.
  function follow(dt: number) {
    if (!pushed) return
    const most = FASTEST * dt,
      by = Math.abs(pushed) < 0.003 ? pushed : clamp(pushed * (1 - Math.exp(-dt * 9)), -most, most)
    story = move(story, by)
    pushed = (by > 0 ? left(story) : story.t) ? pushed - by : 0
  }

  function goTo(index: number) {
    if (!telling) return
    step = index
    filled = -1
    pushed = 0
    story = still || paused ? { ...jump(story, index), t: stillAt(index) } : jump(story, index)
    ended = false
    report()
  }

  return {
    get story() {
      return story
    },
    // From the start.
    begin() {
      telling = true
      story = { ...fresh(), t: still ? stillAt(0) : 0 }
      pushed = step = 0
      filled = -1
      open = ended = false
      report()
    },
    // Back to the three: nothing is reported any more.
    leave() {
      paused = false
      telling = false
      story = fresh()
      pushed = 0
    },
    goTo,
    answer() {
      if (!asking(story)) return
      story = { ...story, yes: true }
      pushed = 0
      if (still || paused) goTo(ASK + 1)
      else report()
    },
    // Moves it on or back by a number of steps. It gets there as it moves.
    push(steps: number) {
      if (!telling) return
      pushed = clamp(pushed + steps, -gone(story), left(story))
    },
    // How many steps are left before it stops.
    left: () => Math.max(0, left(story) - pushed),
    move(dt: number) {
      if (paused || still || !telling) return
      story = tick(story, dt)
      follow(dt)
    },
    report,
    setStill(on: boolean) {
      still = on
      if (telling && !ended && !open) goTo(step)
    },
    pause() {
      paused = true
    },
    play() {
      paused = false
    },
  }
}
