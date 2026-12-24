// When each step comes, where everything stands and what the view looks at. No drawing here.
import { clamp, curve, mix, soft } from "./path.ts"

export interface Story {
  t: number
  yes: boolean
}
export interface View {
  x: number
  y: number
  zoom: number
}
export interface Size {
  w: number
  h: number
}
// How much of the canvas the words cover, from each side.
export interface Safe {
  top: number
  right: number
  bottom: number
  left: number
}
// x, y, width and height.
export type Rect = [number, number, number, number]
interface Frame {
  move: [number, number]
  along?: [number, number]
  wide: Rect
  tall: Rect
}

// Seconds at which each step starts. The story stops at HOLD until the visitor says yes, and later times count from there.
export const HOLD = 25.1,
  STEPS = [0, 3.9, 6.5, 9.8, 14.6, 19.9, 23.1, HOLD + 0.1, HOLD + 4.2, HOLD + 7.5],
  END = HOLD + 13.6
export const ASK = 6
const STILL = [2.9, 5.7, 8.9, 13.9, 18.3, 22.8, HOLD, HOLD + 3.9, HOLD + 7.2, END]

const stop = (s: Story) => (s.yes ? END : HOLD)
export const fresh = (): Story => ({ t: 0, yes: false })
export const tick = (s: Story, dt: number): Story => ({ ...s, t: Math.min(s.t + dt, stop(s)) })
// A step past the question counts as the yes. The question's step, or an earlier one, takes it back.
export const jump = (s: Story, i: number): Story => ({ t: STEPS[i]!, yes: i > ASK })
export const asking = (s: Story) => !s.yes && s.t >= HOLD
export const outcome = (s: Story) => (s.t >= END ? "done" : null)
export const stepAt = (t: number) => STEPS.findLastIndex(from => t >= from)
export const progress = (t: number) => {
  const i = stepAt(t)
  return clamp((t - STEPS[i]!) / ((STEPS[i + 1] ?? END) - STEPS[i]!))
}

// The same story counted in steps, for someone who scrolls through it. Every step is then equally long.
const place = (t: number) => stepAt(t) + progress(t)
const timeAt = (p: number) => {
  const i = Math.min(Math.floor(p), STEPS.length - 1)
  return mix(STEPS[i]!, STEPS[i + 1] ?? END, p - i)
}
// How many steps are behind it, and how many are left before it stops.
export const gone = (s: Story) => place(s.t)
export const left = (s: Story) => place(stop(s)) - gone(s)
// On or back by a number of steps. Going back past the question takes the yes back, so that it asks again.
export function move(s: Story, by: number): Story {
  const to = gone(s) + by,
    t = to >= place(stop(s)) ? stop(s) : timeAt(Math.max(0, to))
  return { t, yes: s.yes && (by >= 0 || t >= STEPS[ASK + 1]!) }
}
export const still = (i: number) => STILL[i]!

// The world, in its own units: x, y, width and height.
export const BOX = {
  person: [30, 577, 324, 435],
  avatar: [497, 475, 406, 525],
  orbs: [952, 542, 166, 446],
  mac: [1190, 496, 799, 489],
  card: [1366, 615, 476, 330],
  ben: [1995, 640, 330, 360],
  ana: [2305, 640, 330, 360],
  gate: [2695, 340, 190, 640],
  home: [2830, 467, 762, 568],
  step: [3090, 790, 210, 140],
}

// The light that comes back to the person: when it sets off, how long it takes and the way it goes.
export const RETURN = {
  t: HOLD + 8.3,
  T: 3.2,
  path: curve(
    [3194, 900],
    [3180, 1000],
    [3080, 1130],
    [2780, 1204],
    [2100, 1222],
    [1300, 1222],
    [720, 1192],
    [486, 1120],
    [400, 990],
    [348, 850],
    [316, 752],
  ),
}

// What the view holds in each step, for wide and tall screens, and when it moves there.
// In the last one it pulls back first, so the light has room above the words. A tall screen then travels along with the light.
const FRAMES: Frame[] = [
  { move: [0, 0], wide: [0, 440, 960, 640], tall: [10, 540, 470, 520] },
  { move: [2.9, 4.6], wide: [130, 430, 1060, 640], tall: [430, 440, 540, 610] },
  { move: [6.1, 7.9], wide: [470, 430, 1160, 640], tall: [830, 480, 620, 560] },
  { move: [8.9, 10.4], wide: [1130, 430, 920, 620], tall: [1180, 450, 820, 580] },
  { move: [14.3, 15.9], wide: [1186, 474, 808, 518], tall: [1352, 484, 492, 508] },
  { move: [19.0, 20.8], wide: [1850, 370, 1020, 700], tall: [1975, 370, 680, 690] },
  { move: [22.8, 24.5], wide: [2230, 310, 1080, 740], tall: [2510, 310, 560, 720] },
  { move: [HOLD + 0.9, HOLD + 2.5], wide: [2600, 320, 1080, 770], tall: [2760, 400, 860, 690] },
  { move: [HOLD + 3.9, HOLD + 5.4], wide: [2790, 440, 830, 640], tall: [2900, 580, 600, 490] },
  {
    move: [HOLD + 7.5, HOLD + 9.5],
    along: [HOLD + 8.15, HOLD + 11.35],
    wide: [10, 300, 3600, 960],
    tall: [10, 440, 930, 800],
  },
]
const middle = ([x, y, w, h]: Rect): Rect => [x + w / 2, y + h / 2, w, h]
const between = (a: Rect, b: Rect, k: number, along = k): Rect => [
  mix(a[0], b[0], along),
  mix(a[1], b[1], k),
  a[2] * (b[2] / a[2]) ** k,
  a[3] * (b[3] / a[3]) ** k,
]

// The view: the world point in the middle of the canvas, and pixels per unit.
export function camera(t: number, size: Size, safe: Safe): View {
  const w = size.w - safe.left - safe.right,
    h = size.h - safe.top - safe.bottom,
    wide = soft(w / h, 0.8, 1.4)
  const frame = (i: number) =>
    middle(FRAMES[i]!.tall.map((v, j) => mix(v, FRAMES[i]!.wide[j]!, wide)) as Rect)
  let rect = frame(0)
  for (let i = 1; i < FRAMES.length; i++) {
    const { move, along = move } = FRAMES[i]!
    rect = between(
      rect,
      frame(i),
      soft(t, ...move),
      soft(t, ...(along.map((at, j) => mix(at, move[j]!, wide)) as [number, number])),
    )
  }
  const zoom = Math.min(w / rect[2], h / rect[3])
  return {
    x: rect[0] + (safe.right - safe.left) / 2 / zoom,
    y: rect[1] + (safe.bottom - safe.top) / 2 / zoom,
    zoom,
  }
}
