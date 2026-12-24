// Runs the drawing and answers the page. The page owns every word and button; this owns the canvas.
import { free, light } from "./light.ts"
import type { Avatar, Light } from "./light.ts"
import { clamp, mix } from "./path.ts"
import { createCast, createFace, createScene, SHARE } from "./scene.ts"
import type { Place, Places } from "./scene.ts"
import {
  ASK,
  asking,
  camera,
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
import type { Safe, View } from "./story.ts"

export interface JourneyOptions {
  circle?: HTMLCanvasElement | null
  flyer?: HTMLCanvasElement | null
  slots: () => Record<string, DOMRect>
  safe: () => Safe
  onStep: (step: number) => void
  onProgress: (part: number) => void
  onAsk: (open: boolean) => void
  onEnd: (how: "done" | null) => void
  onFail: (error: unknown) => void
  dark: boolean
  still: boolean
}
export type Journey = Awaited<ReturnType<typeof createJourney>>

// Room for the name under an avatar, and the one moment used for still pictures.
const NAME_SPACE = 70,
  CALM = 2.4
// How sharp, and how long to wait for a graphics chip that dropped out.
const PIXELS = 4.6e6,
  SHARPEST = 2,
  PATIENCE = 4000
const FASTEST = 6 // steps a second, however hard someone scrolls
// The story waits while less of it than ENOUGH is in view. AWAKE is where in its turns the avatar in the circle is once it has calmed down.
const ENOUGH = 0.3,
  AWAKE = 17.8

export async function createJourney(canvas: HTMLCanvasElement, options: JourneyOptions) {
  const { circle, flyer, slots, safe, onStep, onProgress, onAsk, onEnd, onFail } = options,
    inside = circle?.getContext("2d"),
    beyond = flyer?.getContext("2d")
  let { dark, still } = options,
    away = false,
    L: Light,
    cast: ReturnType<typeof createCast>,
    scene: ReturnType<typeof createScene> | null = null
  let mode: "intro" | "telling" = "intro",
    kind: Avatar | null = null,
    called: string | undefined,
    story = fresh(),
    pushed = 0,
    since = 0,
    now = 0,
    view: View | null = null,
    step = 0,
    filled = -1,
    open = false,
    ended = false
  let paused = false,
    inView = true,
    showing = true,
    mood: string | null = null,
    own: Avatar | null = null,
    felt = 0,
    startled = -1e9,
    face: ReturnType<typeof createFace> | null = null,
    frame = 0,
    last = 0,
    limit = SHARPEST,
    ready = false,
    lost = false,
    over = false,
    turn: ReturnType<typeof setTimeout> | number = 0,
    wait: ReturnType<typeof setTimeout> | number = 0
  const look = { water: 0, fire: 0, grass: 0 }
  let looked: Avatar | null = null

  const size = () => ({ w: canvas.clientWidth || 1, h: canvas.clientHeight || 1 })
  const ratio = () => {
    const { w, h } = size()
    return Math.min(window.devicePixelRatio || 1, limit, Math.sqrt(PIXELS / (w * h)))
  }

  // The first view puts the middle avatar where it will live, so picking it is one small hop.
  function waiting() {
    const { w, h } = size(),
      frame = canvas.getBoundingClientRect(),
      boxes = Object.entries(slots()).map(([name, r]): [string, number, number, number, number] => {
        // Room for the tallest one. On a phone they stand shoulder to shoulder.
        const px = clamp(Math.min((r.height - NAME_SPACE) / 0.87, r.width * 1.25 + 20), 60, 470)
        return [
          name,
          r.left + r.width / 2 - frame.left,
          r.bottom - NAME_SPACE - frame.top,
          px,
          r.width,
        ]
      })
    const middle = boxes.find(([name]) => name === "fire")
    if (!middle || !boxes.every(b => b[4] > 0)) return null
    const zoom = middle[3] / 560,
      view = { x: 700 - (middle[1] - w / 2) / zoom, y: 1000 - (middle[2] - h / 2) / zoom, zoom }
    const places = Object.fromEntries(
      boxes.map(([name, x, y, px]): [string, Place] => {
        const at = [(x - w / 2) / zoom + view.x, (y - h / 2) / zoom + view.y] as Place
        at.size = (px / zoom) * SHARE[name as Avatar]
        return [name, at]
      }),
    ) as Places
    return { view, places }
  }

  function draw(dt: number) {
    const { w, h } = size(),
      room = safe(),
      k = still || !view ? 1 : 1 - Math.exp(-dt * 8)
    let target, places
    if (mode === "intro") {
      const first = waiting()
      if (!first) return
      target = view = first.view
      places = first.places
    } else {
      target = camera(story.t, { w, h }, room)
      view = view
        ? {
            x: mix(view.x, target.x, k),
            y: mix(view.y, target.y, k),
            zoom: view.zoom * (target.zoom / view.zoom) ** k,
          }
        : target
    }
    L.begin(now, view, dark)
    if (mode === "intro") cast.draw(places!, still ? 99 : since, now, dark, look)
    else
      scene!.draw(
        story.t,
        now,
        { ...view, half: w / 2 / view.zoom, word: [0, h / 2 - room.bottom * 0.5] },
        dark,
      )
  }

  // The avatar in the page's own round window. It is drawn on the big canvas and copied before anyone sees it there, so there is one set of pictures and one graphics chip in use.
  function drawFace() {
    const pen = away ? beyond : inside
    if (!pen || !mood) return
    face ??= createFace(L, own!)
    const to = pen.canvas
    const px = Math.round((to.clientWidth || 1) * Math.min(window.devicePixelRatio || 1, 2)),
      [left, top] = [canvas.width, canvas.height].map(all => Math.floor((all - px) / 2)) as [
        number,
        number,
      ]
    if (to.width !== px || to.height !== px) to.width = to.height = px
    L.begin(now, { x: 0, y: 0, zoom: px / 200 / ratio() }, dark)
    face.draw(mood, now - felt, now, still || paused, now - startled, dark)
    pen.clearRect(0, 0, px, px)
    pen.drawImage(canvas, left, top, px, px, 0, 0, px, px)
    L.clear()
  }

  // Tells the page what changed. A still picture belongs to the step that was asked for. A moving one says how far it has got.
  function report() {
    if (mode !== "telling" || over) return
    const there = stepAt(story.t),
      at = still || paused ? step : story.yes && story.t >= HOLD ? Math.max(there, ASK + 1) : there,
      part = still ? 1 : at === there ? progress(story.t) : 0
    if (at !== step || filled < 0) {
      step = at
      filled = -1
      onStep(at)
    }
    if (part !== filled && (part === 1 || Math.abs(part - filled) > 0.004)) {
      filled = part
      onProgress(part)
    }
    if (asking(story) !== open) {
      open = asking(story)
      onAsk(open)
    }
    const how = outcome(story),
      end = still || paused ? null : how
    if (end && !ended) {
      ended = true
      onEnd(end)
    } else if (!how && ended) {
      ended = false
      onEnd(null)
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

  // Drawing gets less sharp before it gets slow. If that doesn't help, the wait was somewhere else and it goes back.
  const pace = { sum: 0, n: 0, before: 0, done: false }
  function keepPace(dt: number) {
    if (pace.done || dt > 0.2) return
    pace.sum += dt
    pace.n += 1
    if (pace.n < 50) return
    const each = pace.sum / pace.n
    pace.sum = pace.n = 0
    if (pace.before && each > pace.before * 0.88) {
      limit = Math.min(SHARPEST, limit / 0.72)
      pace.done = true
      fit()
      return
    }
    if (each < 0.021 || limit <= 0.7) {
      pace.before = 0
      pace.done = limit <= 0.7
      return
    }
    pace.before = each
    limit = Math.max(0.7, ratio() * 0.72)
    fit()
  }

  // A new size empties the canvas, so it is drawn again before anyone sees it.
  function fit() {
    const { w, h } = size()
    if (L.resize(w, h, ratio()) && !lost && !over) draw(0)
  }
  const moving = () => !paused && !still && (inView || mood) && !document.hidden && !lost && !over
  function loop(time: number) {
    frame = 0
    if (!moving()) return
    const gap = last ? (time - last) / 1000 : 1 / 60,
      dt = Math.min(gap, 0.05)
    last = time
    now += dt
    since += dt
    for (const name in look)
      look[name as Avatar] = mix(
        look[name as Avatar],
        looked === name ? 1 : 0,
        1 - Math.exp(-dt * 10),
      )
    drawFace()
    if (!turn && inView) {
      if (mode === "telling") {
        story = tick(story, dt)
        follow(dt)
      }
      draw(dt)
      report()
      keepPace(gap)
    } else if (showing) draw(0)
    wake()
  }
  function wake() {
    if (!frame && moving()) frame = requestAnimationFrame(loop)
  }
  // One picture, for when nothing is moving.
  function once() {
    if (lost || over) return
    if (still) now = CALM
    drawFace()
    draw(1)
    report()
  }
  const refresh = () => {
    last = 0
    if (moving()) wake()
    else once()
  }

  // Changes the picture behind a short fade, so a jump never looks like a glitch. The story itself has already moved, so no press is lost.
  function fade() {
    clearTimeout(turn)
    canvas.style.transition = "opacity .16s"
    canvas.style.opacity = "0"
    view = null
    turn = setTimeout(() => {
      turn = 0
      canvas.style.opacity = "1"
      refresh()
    }, 170)
  }

  function begin(name: Avatar, words: string) {
    const first = mode === "intro" && !still ? waiting() : null
    kind = name
    mode = "telling"
    story = { ...fresh(), t: still ? stillAt(0) : 0 }
    pushed = step = 0
    filled = -1
    open = ended = false
    looked = null
    scene = createScene(L, kind, first?.places, (called = words))
    if (first) {
      clearTimeout(turn)
      turn = 0
      canvas.style.opacity = "1"
      refresh()
    } else fade()
    report()
  }
  function goTo(index: number) {
    if (mode !== "telling") return
    step = index
    filled = -1
    pushed = 0
    story = still || paused ? { ...jump(story, index), t: stillAt(index) } : jump(story, index)
    ended = false
    fade()
    report()
  }
  function answer() {
    if (!asking(story)) return
    story = { ...story, yes: true }
    pushed = 0
    if (still || paused) goTo(ASK + 1)
    else {
      report()
      refresh()
    }
  }
  function setStill(on: boolean) {
    still = on
    if (mode === "telling" && !ended && !open) return goTo(step)
    refresh()
  }

  // A graphics chip that drops the drawing is usually back within a second or two. If it isn't, the page carries on without a drawing.
  const patience = () => {
    clearTimeout(wait)
    wait = setTimeout(
      () => document.hidden || fail(new Error("The graphics chip did not come back")),
      PATIENCE,
    )
  }
  const drop = (e: Event) => {
    e.preventDefault()
    lost = true
    if (ready) patience()
  }
  const mend = async () => {
    if (!ready) return
    try {
      L = await light(canvas)
      if (over) return
      clearTimeout(wait)
      cast = createCast(L)
      face = null
      if (scene) scene = createScene(L, kind!, null, called)
      lost = false
      fit()
      refresh()
    } catch (error) {
      fail(error)
    }
  }
  const shown = () => {
    last = 0
    wake()
    if (lost) patience()
  }
  const sized = new ResizeObserver(() => {
      fit()
      refresh()
    }),
    watched = new IntersectionObserver(
      ([e]) => {
        showing = e!.isIntersecting
        inView = e!.intersectionRatio >= ENOUGH
        last = 0
        wake()
      },
      { threshold: [0, ENOUGH] },
    )
  function destroy() {
    over = true
    cancelAnimationFrame(frame)
    clearTimeout(turn)
    clearTimeout(wait)
    sized.disconnect()
    watched.disconnect()
    document.removeEventListener("visibilitychange", shown)
    canvas.removeEventListener("webglcontextlost", drop)
    canvas.removeEventListener("webglcontextrestored", mend)
    free(canvas)
  }
  function fail(error: unknown) {
    if (over) return
    destroy()
    onFail(error)
  }

  canvas.addEventListener("webglcontextlost", drop)
  canvas.addEventListener("webglcontextrestored", mend)
  try {
    L = await light(canvas)
    await document.fonts?.load("600 45px Figtree").catch(() => {})
    if (lost) throw new Error("The graphics chip dropped out while the pictures loaded")
  } catch (error) {
    destroy()
    throw error
  }
  ready = true
  cast = createCast(L)
  document.addEventListener("visibilitychange", shown)
  sized.observe(canvas)
  watched.observe(canvas)
  fit()
  refresh()

  return {
    look(name: Avatar | null) {
      looked = name
    },
    // How the avatar in the page's round window feels, "calm" or "surprised", and which of the three it is. Null while the window isn't there.
    mood(what: string | null, name: Avatar) {
      if (what === mood && name === own) return
      if (name !== own) {
        own = name
        face = null
      }
      if (what !== mood) {
        const was = mood
        mood = what
        felt = now
        startled = -1e9
        if (was === "surprised" && what) {
          felt = now - AWAKE
          startled = now
        }
      }
      refresh()
    },
    out(yes: boolean) {
      if (yes === away || !beyond) return
      away = yes
      const { canvas: old } = (yes ? inside : beyond)!
      // oxlint-disable-next-line eslint/no-self-assign -- setting a canvas's width, even to the same number, empties it
      old.width = old.width
      if (lost || over) return
      if (moving()) {
        drawFace()
        if (showing) draw(0)
      } else once()
    },
    start: begin,
    goTo,
    answer,
    setStill,
    destroy,
    // Moves it on or back by a number of steps, smoothly, and says how many are left before it stops.
    push(steps: number) {
      if (mode !== "telling") return
      pushed = clamp(pushed + steps, -gone(story), left(story))
      wake()
    },
    left: () => Math.max(0, left(story) - pushed),
    intro() {
      paused = false
      mode = "intro"
      story = fresh()
      pushed = since = 0
      scene = null
      fade()
    },
    play() {
      paused = false
      refresh()
    },
    pause() {
      paused = true
    },
    setDark(on: boolean) {
      dark = on
      refresh()
    },
    resize() {
      fit()
      refresh()
    },
  }
}
