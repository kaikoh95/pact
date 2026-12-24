// Runs the drawing and answers the page. The page owns every word and button; this owns the canvas.
import { due, framesPerSecond } from "./awake.ts"
import { firstView } from "./first.ts"
import { free, light } from "./light.ts"
import type { Avatar, Light } from "./light.ts"
import { clamp, mix } from "./path.ts"
import { createCast, createFace, createScene } from "./scene.ts"
import { asking, camera } from "./story.ts"
import type { Safe, View } from "./story.ts"
import { createTelling } from "./telling.ts"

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
    since = 0,
    now = 0,
    view: View | null = null
  const telling = createTelling({ onStep, onProgress, onAsk, onEnd }, still)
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

  // Measures the pick boxes, for the first view.
  function waiting() {
    const { w, h } = size(),
      frame = canvas.getBoundingClientRect(),
      boxes = Object.entries(slots()).map(([name, r]): Parameters<typeof firstView>[0][number] => {
        // Room for the tallest one. On a phone they stand shoulder to shoulder.
        const px = clamp(Math.min((r.height - NAME_SPACE) / 0.87, r.width * 1.25 + 20), 60, 470)
        return [
          name as Avatar,
          r.left + r.width / 2 - frame.left,
          r.bottom - NAME_SPACE - frame.top,
          px,
          r.width,
        ]
      })
    return firstView(boxes, w, h)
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
      target = camera(telling.story.t, { w, h }, room)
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
        telling.story.t,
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
    // Out of the circle it flies back to the circle's size, so it is made for the larger of the two and never enlarged.
    const wide = Math.max(to.clientWidth, away ? circle!.clientWidth : 0) || 1
    const px = Math.round(wide * Math.min(window.devicePixelRatio || 1, 2)),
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
  // Whether the film has the whole screen, as an element or in an iPhone's own player. Asked every time, never
  // remembered: an iPhone can leave its player without saying so.
  const film = document.querySelector<HTMLVideoElement & { webkitDisplayingFullscreen?: boolean }>(
    "video",
  )
  const full = () => !!document.fullscreenElement || !!film?.webkitDisplayingFullscreen
  const rate = () =>
    framesPerSecond({
      paused,
      still,
      hidden: document.hidden,
      full: full(),
      lost,
      over,
      inView,
      showing,
      face: !!mood,
    })
  const moving = () => rate() > 0
  function loop(time: number) {
    frame = 0
    const often = rate()
    if (!often) return
    if (last && !due((time - last) / 1000, often)) return wake()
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
      telling.move(dt)
      draw(dt)
      telling.report()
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
    telling.report()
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
    looked = null
    scene = createScene(L, kind, first?.places, (called = words))
    if (first) {
      clearTimeout(turn)
      turn = 0
      canvas.style.opacity = "1"
      refresh()
    } else fade()
    telling.begin()
  }
  function goTo(index: number) {
    if (mode !== "telling") return
    fade()
    telling.goTo(index)
  }
  function answer() {
    if (!asking(telling.story)) return
    if (still || paused) {
      fade()
      telling.answer()
    } else {
      telling.answer()
      refresh()
    }
  }
  function setStill(on: boolean) {
    still = on
    // A new story means it went to the still picture of its step, or on from it, which is a jump.
    const before = telling.story
    telling.setStill(on)
    if (telling.story === before) refresh()
    else fade()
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
  // These only wake it. An iPhone's player says so to the video alone, so they are heard on the way down to it.
  const SCREEN = ["fullscreenchange", "webkitbeginfullscreen", "webkitendfullscreen"]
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
    telling.leave()
    cancelAnimationFrame(frame)
    clearTimeout(turn)
    clearTimeout(wait)
    sized.disconnect()
    watched.disconnect()
    document.removeEventListener("visibilitychange", shown)
    for (const name of SCREEN) document.removeEventListener(name, shown, true)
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
  for (const name of SCREEN) document.addEventListener(name, shown, true)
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
      if (over) return
      const [{ canvas: old }, next] = yes ? [inside!, beyond] : [beyond, inside!]
      // While the graphics chip is gone nothing new can be drawn, so the last picture goes along with the avatar.
      if (lost) {
        next.canvas.width = old.width
        next.canvas.height = old.height
        next.drawImage(old, 0, 0)
      }
      // oxlint-disable-next-line eslint/no-self-assign -- setting a canvas's width, even to the same number, empties it
      old.width = old.width
      if (lost) return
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
      telling.push(steps)
      wake()
    },
    left: telling.left,
    intro() {
      paused = false
      mode = "intro"
      telling.leave()
      since = 0
      scene = null
      fade()
    },
    play() {
      paused = false
      telling.play()
      refresh()
    },
    pause() {
      paused = true
      telling.pause()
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
