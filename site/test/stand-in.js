// Takes the drawing's place in tests: same contract, short timers, three plain circles.
const ASK = 6
const LAST = 9

export async function createJourney(canvas, { circle, flyer, slots, safe, dark, still, onStep, onProgress, onAsk, onEnd }) {
  const mode = window.standIn ?? {}
  if (mode.fail) throw new Error("stand-in: no drawing")
  if (mode.hang) await new Promise(done => { window.releaseDrawing = done })

  const calls = window.calls = []
  window.circle = circle
  window.flyer = flyer
  const pen = canvas.getContext("2d")
  let index = 0, part = 0, asked = false, said = false, ended = false, paused = false, timer = 0, started = false

  const note = (...call) => calls.push(call)

  // Before a pick they stand in their slots. After it they sit in the space the words leave free.
  function places() {
    const stage = canvas.getBoundingClientRect()
    if (!started) return Object.entries(slots()).map(([kind, box]) =>
      [kind, box.x - stage.x + box.width / 2, box.y - stage.y + box.height * 0.45, Math.min(box.width, box.height) / 4])
    const clear = safe()
    const height = stage.height - clear.top - clear.bottom
    const radius = Math.max(Math.min(stage.width / 10, height / 3), 0)
    return ["water", "fire", "grass"].map((kind, i) => [kind, stage.width * (i + 1) / 4, clear.top + height / 2, radius])
  }

  function draw() {
    canvas.width = canvas.clientWidth
    canvas.height = canvas.clientHeight
    for (const [kind, x, y, radius] of places()) {
      pen.fillStyle = { water: "#4d8dff", fire: "#ff5a3c", grass: "#5fbf4a" }[kind]
      pen.beginPath()
      pen.arc(x, y, radius, 0, Math.PI * 2)
      pen.fill()
    }
  }

  function ask(open) {
    asked = open
    onAsk(open)
  }

  function end(how) {
    ended = !!how
    onEnd(how)
  }

  // "back" is set when a scroll comes back to the question's step from after it: the question is then still ahead.
  function enter(next, back) {
    clearTimeout(timer)
    if (asked) ask(false)
    index = next
    part = 0
    onStep(index)
    onProgress(still ? 1 : 0.5)
    if (index === ASK && !said && !back) return ask(true)
    wait()
  }

  function wait() {
    clearTimeout(timer)
    if (still || paused || asked) return
    timer = setTimeout(() => {
      onProgress(1)
      if (index === ASK && !said) ask(true)
      else if (index === LAST) end("done")
      else enter(index + 1)
    }, mode.tick ?? 150)
  }

  draw()
  return {
    look: kind => note("look", kind),
    mood: (what, name) => note("mood", what, name),
    out: yes => note("out", yes),
    start(kind, name) { note("start", kind, name); said = asked = ended = false; started = true; enter(0) },
    intro() { note("intro"); clearTimeout(timer); paused = said = asked = ended = false; index = part = 0; started = false; draw() },
    play() { note("play"); paused = false; wait() },
    pause() { note("pause"); paused = true; clearTimeout(timer) },
    goTo(next) { note("goTo", next); ended = false; said = next > ASK; enter(next) },
    push(steps) {
      note("push", steps)
      if (steps > 0 && !said && !asked && index === ASK && part > 0) return ask(true)
      const from = ended ? LAST + 1 : index + part
      const to = Math.min(Math.max(from + steps, 0), said ? LAST + 1 : Math.max(ASK, from))
      if (to === from) return
      if (to < ASK + 1) said = false
      const next = Math.min(Math.floor(to + 1e-6), LAST)
      if (ended) end(null)
      if (next !== index) enter(next, next < index)
      part = to - next
      if (to > LAST + 1 - 1e-6) {
        clearTimeout(timer)
        end("done")
      }
    },
    left: () => ended ? 0 : Math.max(0, (said ? LAST + 1 : ASK) - index - part),
    answer() {
      note("answer")
      said = true
      ask(false)
      enter(ASK + 1)
    },
    setDark(value) { dark = value; note("setDark", value) },
    setStill(value) { still = value; note("setStill", value); wait() },
    resize() { note("resize", safe()); draw() },
    destroy() { note("destroy"); clearTimeout(timer) },
  }
}
