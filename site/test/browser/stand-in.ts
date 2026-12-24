// The drawing, without a picture: the real story's progress in a frame loop, and a note of what the page asked for.
// The browser tests answer the request for the drawing with this.
import type { Journey, JourneyOptions } from "../../src/journey/journey.ts"
import { createTelling } from "../../src/journey/telling.ts"

declare global {
  interface Window {
    calls: unknown[][]
    /** Loses the drawing, as a graphics chip that does not come back would. */
    fail: () => void
  }
}

export async function createJourney(
  _canvas: HTMLCanvasElement,
  { onStep, onProgress, onAsk, onEnd, onFail, still }: JourneyOptions,
): Promise<Journey> {
  const telling = createTelling({ onStep, onProgress, onAsk, onEnd }, still)
  const note = (...call: unknown[]) => void window.calls.push(call)
  window.calls = []

  let last = 0
  const loop = (time: number) => {
    const dt = Math.min(last ? (time - last) / 1000 : 1 / 60, 0.05)
    last = time
    telling.move(dt)
    telling.report()
    frame = requestAnimationFrame(loop)
  }
  let frame = requestAnimationFrame(loop)

  window.fail = () => {
    cancelAnimationFrame(frame)
    telling.leave()
    onFail(new Error("lost, by the test"))
  }

  return {
    look: name => note("look", name),
    mood: (what, name) => note("mood", what, name),
    out: yes => note("out", yes),
    start(name, words) {
      note("start", name, words)
      telling.begin()
    },
    goTo(index) {
      note("goTo", index)
      telling.goTo(index)
    },
    answer() {
      note("answer")
      telling.answer()
    },
    setStill(on) {
      note("setStill", on)
      telling.setStill(on)
    },
    destroy() {
      note("destroy")
      telling.leave()
      cancelAnimationFrame(frame)
    },
    push(steps) {
      note("push", steps)
      telling.push(steps)
    },
    left: telling.left,
    intro() {
      note("intro")
      telling.leave()
    },
    play() {
      note("play")
      telling.play()
    },
    pause() {
      note("pause")
      telling.pause()
    },
    setDark: on => note("setDark", on),
    resize: () => note("resize"),
  }
}
