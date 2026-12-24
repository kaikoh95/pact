// Where everything on the layer stands, in points from the window's top left. Nothing here draws or measures.
// The page knows only where the target is, so "free room" means: beside the target, inside the window, and clear
// of Pact's own circle, line, card and bar.
import { curve, type Point } from "../../../site/src/journey/path.ts"

export type Rect = { x: number; y: number; w: number; h: number }
export type Win = { w: number; h: number }
export type Circle = { cx: number; cy: number; r: number }
export type Side = "right" | "left" | "below" | "above"
export type Stand = { box: Rect; cx: number; cy: number; side: Side }
export type Bar = Rect & { compact: boolean }

export const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by })
const within = (r: Rect, win: Win, edge: number) => r.x >= edge && r.y >= edge && r.x + r.w <= win.w - edge && r.y + r.h <= win.h - edge
const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), Math.max(a, b))
const apart = (a: Rect, b: Rect) => Math.hypot(Math.max(a.x - b.x - b.w, b.x - a.x - a.w, 0), Math.max(a.y - b.y - b.h, b.y - a.y - a.h, 0))
const has = (r: Rect, x: number, y: number) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h

export const targetAt = (win: Win, [x, y, w, h]: [number, number, number, number]): Rect => ({ x: x * win.w, y: y * win.h, w: w * win.w, h: h * win.h })

/** The avatar's home. Its top is the window's top edge, always. */
export function circleAt(win: Win, resting: boolean): Circle {
  const r = resting ? 28 : 36 // the circle in look.css: 56 across when resting, 72 otherwise
  return { cx: win.w / 2, cy: r, r }
}

/** The short line under the circle. */
export function pillAt(win: Win, circle: Circle, width: number): Rect {
  const w = Math.min(width, win.w - 24)
  return { x: circle.cx - w / 2, y: circle.cy + circle.r + 3, w, h: 30 }
}

// ---------- The avatar on the screen ----------

const RING = 5

/** A piece of Pact's own this close to the target turns see-through and lets the avatar by. */
export const yields = (piece: Rect, target: Rect) => meets(piece, grow(target, 56))

/**
 * Where the avatar stops: just beside the target, on the side with more room. Null if nowhere is free.
 * keep: the circle and its line, which can turn see-through for it. solid: the card and the bar, which can't.
 */
export function stand(win: Win, target: Rect, keep: Rect[], held?: Stand | null, solid: Rect[] = []): Stand | null {
  const theirs = [...keep.filter((piece) => !yields(piece, target)), ...solid]
  const free = (box: Rect) => within(box, win, 2) && !meets(box, grow(target, RING)) && !theirs.some((other) => meets(box, other))
  if (held && apart(held.box, target) <= 80 && free(held.box)) return held
  const a = win.w < 500 ? 40 : 48, gap = 10
  const middle = { x: target.x + target.w / 2, y: target.y + target.h / 2 }
  const beside: Side[] = win.w - target.x - target.w >= target.x ? ["right", "left"] : ["left", "right"]
  // The words of a dot or a tick box are next to it.
  const small = target.w <= 24 && target.h <= 24
  for (const side of small ? (["below", "above", ...beside] as Side[]) : ([...beside, "below", "above"] as Side[])) {
    for (const along of [0, a / 2, -a / 2, a, -a]) {
      const level = side === "right" || side === "left"
      const x = level ? (side === "right" ? target.x + target.w + gap : target.x - gap - a) : clamp(middle.x - a / 2 + along, 2, win.w - a - 2)
      const y = level ? clamp(middle.y - a / 2 + along, 2, win.h - a - 2) : side === "below" ? target.y + target.h + gap : target.y - gap - a
      const box = { x, y, w: a, h: a }
      if (free(box) && apart(box, target) <= 20) return { box, cx: x + a / 2, cy: y + a / 2, side }
    }
  }
  return null
}

// ---------- The bar ----------

/** Along the bottom. A target under it moves it to one side, or makes it small in the other corner, or lifts it above. */
export function barAt(win: Win, target?: Rect): Bar {
  const narrow = win.w < 640
  const w = narrow ? win.w - 16 : Math.min(win.w - 24, 880), h = narrow ? 100 : 60, edge = narrow ? 8 : 10
  const usual = { x: (win.w - w) / 2, y: win.h - edge - h, w, h, compact: false }
  if (!target || !meets(usual, grow(target, 6))) return usual
  // Whole, to one side of the target, if there is room for everything in one row.
  const right = target.x + target.w + 8, left = target.x - 8 - edge
  const beside = [{ ...usual, x: right, w: Math.min(win.w - edge - right, w) }, { ...usual, x: edge, w: Math.min(left, w) }].sort((a, b) => b.w - a.w)[0]!
  if (beside.w >= 600) return beside
  const small = { y: win.h - edge - 52, w: 204, h: 52, compact: true }
  const corners = [{ x: edge, ...small }, { x: win.w - edge - small.w, ...small }]
  if (target.x + target.w / 2 < win.w / 2) corners.reverse()
  const corner = corners.find((bar) => !meets(bar, grow(target, 6)))
  return corner ?? { ...usual, y: clamp(target.y - h - 10, edge, usual.y) }
}

// ---------- The question card ----------

const SMALLEST = { w: 200, h: 96 }

/** Beside what it is about. It is never over the target or the bar, and gets smaller before it would be. */
export function cardAt(win: Win, target: Rect | undefined, size: { w: number; h: number }, keep: Rect[], bar: Rect): Rect {
  const w = Math.min(size.w, win.w - 16), h = Math.min(size.h, win.h - 16)
  if (!target) {
    const top = Math.max(0, ...keep.map((r) => r.y + r.h)) + 10
    const y = clamp(top, 8, bar.y - h - 8)
    return { x: (win.w - w) / 2, y, w, h: Math.min(h, bar.y - 8 - y) }
  }
  const own = [grow(target, 8), bar]
  const x = (at: number) => clamp(at, 8, win.w - w - 8), y = (at: number) => clamp(at, 8, win.h - h - 8)
  const downs = [target.y - 20, target.y + target.h / 2 - h / 2, target.y + target.h - h + 20, bar.y - h - 8, ...keep.map((r) => r.y + r.h + 8), 8].map(y)
  const acrosses = [target.x + target.w / 2 - w / 2, target.x, target.x + target.w - w, 8, win.w - w - 8].map(x)
  const right = downs.map((at) => ({ x: target.x + target.w + 14, y: at, w, h }))
  const left = downs.map((at) => ({ x: target.x - 14 - w, y: at, w, h }))
  const sides = win.w - target.x - target.w >= target.x ? [...right, ...left] : [...left, ...right]
  const places = [...sides, ...acrosses.map((at) => ({ x: at, y: target.y + target.h + 14, w, h })), ...acrosses.map((at) => ({ x: at, y: target.y - 14 - h, w, h }))]
  for (const avoid of [[...own, ...keep], own]) {
    const found = places.find((place) => within(place, win, 6) && !avoid.some((other) => meets(place, other)))
    if (found) return found
  }
  return roomiest(win, { w, h }, [...own, ...keep]) ?? roomiest(win, { w, h }, own) ?? { x: 8, y: 8, w, h: SMALLEST.h }
}

/** A question about something on the page stands beside it. Any other stands under the circle, unless that is over what was just used. */
export function askAt(win: Win, about: Rect | undefined, used: Rect | undefined, size: { w: number; h: number }, keep: Rect[], bar: Rect): Rect {
  if (!about) {
    const under = cardAt(win, undefined, size, keep, bar)
    if (!used || !meets(under, grow(used, 8))) return under
  }
  return cardAt(win, about ?? used, size, keep, bar)
}

// The free rectangle that shows the most of a card of this size. Its edges are the window's and the blockers'.
function roomiest(win: Win, size: { w: number; h: number }, blockers: Rect[]): Rect | undefined {
  const xs = [8, win.w - 8, ...blockers.flatMap((r) => [r.x - 2, r.x + r.w + 2])].map((v) => clamp(v, 8, win.w - 8))
  const ys = [8, win.h - 8, ...blockers.flatMap((r) => [r.y - 2, r.y + r.h + 2])].map((v) => clamp(v, 8, win.h - 8))
  let best: Rect | undefined, most = 0
  for (const x0 of xs) for (const x1 of xs) for (const y0 of ys) for (const y1 of ys) {
    const w = Math.min(x1 - x0, size.w), h = Math.min(y1 - y0, size.h)
    if (w < SMALLEST.w || h < SMALLEST.h || w * h <= most) continue
    const place = { x: x0, y: y0, w, h }
    if (!blockers.some((other) => meets(place, other))) [best, most] = [place, w * h]
  }
  return best
}

// ---------- The soft line ----------

export type Tie = { path: ReturnType<typeof curve>; to: number }

// How far a line turns altogether, in degrees.
function turning(path: Tie["path"], to: number) {
  let sum = 0, last: number | undefined
  for (let u = 6; u <= to; u += 6) {
    const a = path.at(u - 6), b = path.at(u), heading = Math.atan2(b[1]! - a[1]!, b[0]! - a[0]!)
    if (last !== undefined) sum += Math.abs(Math.atan2(Math.sin(heading - last), Math.cos(heading - last)))
    last = heading
  }
  return sum * 180 / Math.PI
}

/**
 * From the circle's edge to the avatar, in one gentle curve that keeps off the target and its row: the words
 * and price above it, and what is level with it. If no curve can, it stops before them.
 */
export function tieAt(win: Win, circle: Circle, at: Stand, target: Rect, card?: Rect): Tie {
  const { box, side } = at
  const end: Point = side === "right" ? [box.x + box.w * 0.8, at.cy + 4] : side === "left" ? [box.x + box.w * 0.2, at.cy + 4] : side === "below" ? [at.cx, box.y + box.h * 0.7] : [at.cx, box.y + box.h * 0.3]
  const out = side === "right" ? 1 : side === "left" ? -1 : at.cx >= circle.cx ? 1 : -1
  const row = { x: target.x - 6, y: target.y - 28, w: target.w + 12, h: target.h + 36 }
  const hold = (x: number, y: number): Point => [clamp(x, 8, win.w - 8), clamp(y, 8, win.h - 8)]
  const from = (...through: Point[]) => {
    const [x, y] = through[0]!, far = Math.hypot(x! - circle.cx, y! - circle.cy) || 1
    return curve([circle.cx + (x! - circle.cx) / far * circle.r, circle.cy + (y! - circle.cy) / far * circle.r], ...through, end)
  }
  const [ex, ey] = end
  const half = (k: number) => hold(circle.cx + (ex - circle.cx) * k, Math.max(circle.cy + (ey - circle.cy) * k, Math.min(ey, circle.cy + circle.r * 0.8)))
  // Nothing on the way is higher than the circle's underside, or than the avatar if that is higher still.
  const roof = Math.min(ey, circle.cy + circle.r)
  const routes: (() => ReturnType<typeof curve>)[] = []
  // A lazy S first, then wider ones, a plain bow, then down a lane to one side of the target.
  for (const bulge of [36, 90, -36, 170, -100]) for (const lift of [90, 40, 160, -20]) routes.push(() => from(half(0.4), hold(ex + out * bulge, Math.max(roof, ey - lift))))
  routes.push(() => from(half(0.5)))
  // Out of the circle's underside, for a target that is level with the circle.
  const under: Point = [circle.cx, circle.cy + circle.r + 24]
  for (const bulge of [40, 140, -60, -160]) routes.push(() => from(under, hold(ex + out * bulge, Math.max(ey - 30, under[1] + 10))))
  for (const way of [out, -out]) for (const spare of [70, 130]) {
    const lane = way > 0 ? Math.max(target.x + target.w, box.x + box.w) + spare : Math.min(target.x, box.x) - spare
    routes.push(() => from(hold(lane, Math.max(roof, target.y - 60)), hold(lane, ey)))
  }
  const bad = (x: number, y: number) => has(row, x, y) || (card !== undefined && has(card, x, y)) || x < 2 || y < 0 || x > win.w - 2 || y > win.h - 2
  const clear = (path: ReturnType<typeof curve>) => {
    for (let u = 0; u < path.length; u += 4) if (bad(...(path.at(u).slice(0, 2) as [number, number]))) return u
    return path.length
  }
  // A clear route that doubles back on itself is a zigzag, not a curve. One that stops short is better than that.
  let longest: Tie | undefined
  for (const route of routes) {
    const path = route(), to = clear(path), gentle = turning(path, to) <= 220
    if (gentle && to === path.length) return { path, to }
    if (gentle && (!longest || to / path.length > longest.to / longest.path.length)) longest = { path, to }
  }
  if (!longest) { const path = routes[0]!(); longest = { path, to: 0 } }
  return { path: longest.path, to: Math.max(0, longest.to - 6) }
}

/** What the drawing should think was there before. The window Pact works in can change, and nothing was out in the new one. */
export const before = <T extends { window?: number; at: unknown; target: unknown }>(last: T | undefined, window: number | undefined): T | undefined =>
  last && last.window !== window ? { ...last, at: null, target: null } : last
