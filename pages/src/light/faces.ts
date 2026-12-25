// Every round window on a page is drawn by one graphics context, on a canvas nobody sees, and copied into place.
// One loop serves them all and stops when none of them is both seen and moving. What has the keyboard or was clicked
// last never stops it. It is calm while they only work, and at
// most 30 times a second while one of them does something brief.
import { HUE, light, type Light } from "../../../site/src/journey/light.ts"
import { createFace } from "../../../site/src/journey/scene.ts"
import { clamp } from "../../../site/src/journey/path.ts"
import type { Kind } from "../../../engine/src/types.ts"
import type { Mood } from "../look/face.tsx"
import { ART, NEST, address, dark, nextFrame, onLook, still } from "./draw.ts"
import { moves, pose } from "./pose.ts"

/** The canvas is this much wider than the circle, so its glow has room. */
export const ROOM = 1.5
const LOOKS = 0.9

type Window = { canvas: HTMLCanvasElement; kind: Kind; mood: Mood; size: number; since: number; seen: boolean; woke: boolean; fresh: boolean }
type Shared = { canvas: HTMLCanvasElement; L: Light; faces: Map<Kind, ReturnType<typeof createFace>>; side: number }

const windows = new Set<Window>()
let shared: Promise<Shared> | undefined
let drawing: Shared | undefined
let next: (() => void) | undefined
let calm = false
let drawn = -Infinity
// What each canvas last showed, to know that eyes have just opened again.
const before = new WeakMap<HTMLCanvasElement, Mood>()

function start(): Promise<Shared> {
  return shared ??= (async () => {
    const canvas = document.createElement("canvas")
    const L = await light(canvas, { art: Object.values(ART).flat().filter((name) => name !== "fire-reach"), address })
    // Kept inside the circle. Clipping goes through here because scene.js draws the face without it.
    const clipped: Light = { ...L, avatar: (kind, x, y, size, look) => L.avatar(kind, x, y, size, { ...look, clip: [0, 0, 99] }) }
    const faces = new Map((["fire", "water", "grass"] as const).map((kind) => [kind, createFace(clipped, kind)]))
    // Stillness taken back starts the loop again: nothing else would, until an avatar came or went.
    onLook(() => (paint(true), wake()))
    return drawing = { canvas, L: clipped, faces, side: 0 }
  })()
}

function one(shared: Shared, face: Window, now: number) {
  const { canvas, L, faces } = shared
  const px = Math.round(face.size * ROOM * Math.min(devicePixelRatio || 1, 2))
  // The shared canvas only grows, so faces of different sizes don't make it anew each time. Each takes its middle.
  if (shared.side < px) L.resize((shared.side = px), px, 1)
  const side = shared.side
  const night = dark(), held = still(), [size, floor] = NEST[face.kind], hue = HUE[face.kind], look = pose(face.mood, now), felt = now - face.since
  L.begin(held ? 2.4 : now, { x: 0, y: 0, zoom: px / ROOM / 200 }, night)
  if (look.as !== "gone") {
    L.homeBack(0, 0, 100, 0, hue)
    if (face.woke && !held && felt < LOOKS) {
      // Eyes open again, and it looks to each side.
      L.avatar(face.kind, 0, floor, size, { lean: 0.16 * Math.sin(felt / LOOKS * Math.PI * 2), blink: felt < 0.1 ? 1 : 0, sway: 0.4 })
    } else if (look.as === "feeling") faces.get(face.kind)!.draw("calm", look.s, now, held && face.mood !== "resting", undefined, night)
    else if (look.as === "hiding") L.avatar(face.kind, 0, floor, size, { pose: "hide", sway: held ? 0 : 0.3 })
    else {
      // One small hop, then it stands there.
      const up = held ? 0 : Math.sin(Math.PI * clamp(felt / 0.45)) * 18
      L.avatar(face.kind, 0, floor - up, size, { sway: held ? 0 : 0.6 })
      if (!held && felt < 0.7) L.ripple(0, 0, 60 + 70 * felt, 0.5 * (1 - felt / 0.7), 5, hue)
    }
    L.homeFront(0, 0, 100, hue)
  }
  const out = face.canvas.getContext("2d")!
  if (face.canvas.width !== px || face.canvas.height !== px) face.canvas.width = face.canvas.height = px
  out.clearRect(0, 0, px, px)
  out.drawImage(canvas, (side - px) / 2, (side - px) / 2, px, px, 0, 0, px, px)
  fade(out, px)
}

// The glow and shadow reach further than the canvas does. They fade to nothing before its edge, so no square shows.
function fade(out: CanvasRenderingContext2D, px: number) {
  const middle = px / 2, rim = px / ROOM / 2 * 1.06, mask = out.createRadialGradient(middle, middle, rim, middle, middle, middle - 1)
  for (const [at, keep] of [[0, 1], [0.35, 0.65], [0.7, 0.2], [1, 0]]) mask.addColorStop(at!, `rgb(0 0 0 / ${keep})`)
  out.globalCompositeOperation = "destination-in"
  out.fillStyle = mask
  out.fillRect(0, 0, px, px)
  out.globalCompositeOperation = "source-over"
}

// A still face is drawn when it changes. A moving one, when its turn comes.
function paint(all: boolean, only?: Window) {
  if (!drawing) return
  const now = performance.now() / 1000
  for (const face of only ? [only] : windows) if (face.seen && (all || moving(face))) one(drawing, face, now)
}

// Only what is seen and lively moves, wherever the pointer and the keyboard are.
const moving = (face: Window) => moves(face.mood, performance.now() / 1000 - face.since, face.seen, still())

// Work and sleep go on for as long as they take, so they are drawn calmly. Opening its eyes, and every mood that soon settles, is not.
const brief = (face: Window) => (face.mood !== "working" && face.mood !== "resting") || (face.woke && performance.now() / 1000 - face.since < LOOKS)

function tick(at: number) {
  next = undefined
  // A display may refresh more often than the full rate asks for.
  if (calm || at - drawn >= 1000 / 30 - 4) {
    drawn = at
    paint(false)
  }
  wake()
}

function wake() {
  const moved = [...windows].filter(moving), slow = !moved.some(brief)
  if (next && !(calm && !slow)) return
  next?.()
  next = moved.length ? nextFrame(tick, (calm = slow)) : undefined
}

/** Shows an avatar in this canvas until told otherwise. Rejects where there is no WebGL2. */
export async function show(canvas: HTMLCanvasElement, kind: Kind, mood: Mood, size: number): Promise<() => void> {
  await start()
  const face: Window = { canvas, kind, mood, size, since: performance.now() / 1000, seen: false, woke: before.get(canvas) === "eyes shut" && mood !== "eyes shut" && mood !== "away", fresh: true }
  before.set(canvas, mood)
  const watch = new IntersectionObserver((entries) => {
    face.seen = entries.at(-1)!.isIntersecting
    if (!face.fresh) paint(true, face) // the first word only says where it is, and it has just been drawn
    face.fresh = false
    wake()
  })
  // A whole frame is there before whoever asked takes the still picture away.
  one(drawing!, face, face.since)
  windows.add(face)
  watch.observe(canvas)
  return () => {
    watch.disconnect()
    windows.delete(face)
  }
}
