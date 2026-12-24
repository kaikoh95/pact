// The drawing on the layer over another app: the circle, the avatar's trips, the soft line and the ring.
// Where things stand is decided in stage/geometry.ts. This only draws it, on a canvas no bigger than what
// there is to draw, and only while something moves.
import { HUE, light, type Light } from "../../../site/src/journey/light.ts"
import { curve, mix, pop, smooth, soft, type Curve } from "../../../site/src/journey/path.ts"
import type { Kind } from "../../../engine/src/types.ts"
import { before as cameFrom, type Circle, type Rect, type Stand, type Tie, type Win } from "../stage/geometry.ts"
import { ART, address, dark, nextFrame, onLook, still } from "./draw.ts"
import type { Mood } from "../look/face.tsx"

export type Scene = {
  window?: number // which of their windows this is over
  win: Win
  circle: Circle
  behind: boolean
  mood: Mood
  at: Stand | null // the avatar is out, and stands here
  tie: Tie | null
  target: Rect | null
}

const FLIGHT = 0.34
/** A trip is over, gathered and still, this long after it began. */
const TRIP = 0.46
const RING = 0.28
const DROP = 0.6
const RISE: Record<Kind, number> = { fire: 0.4, water: 0.29, grass: 0.42 }

type Point = [number, number]
type Trip = { t0: number; path: Curve; out: boolean; tie: Tie | null }

export type Layer = { set(scene: Scene): void; steer(from: Point): void; wake(): void; end(): void }

/** When the light on its way home reaches the circle, which may then show the face again. */
export const HOME_MS = FLIGHT * 0.8 * 1000

export async function layer(canvas: HTMLCanvasElement, kind: Kind, lost: () => void): Promise<Layer> {
  const L = await light(canvas, { art: ART[kind], address })
  canvas.addEventListener("webglcontextlost", lost, { once: true })
  const hue = HUE[kind]

  let scene: Scene | undefined
  let trip: Trip | null = null
  let ring: { from: Rect; to: Rect; t0: number; fresh: boolean } | null = null
  let gone: { rect: Rect; t0: number } | null = null
  let drop: { path: Curve; t0: number } | null = null
  let next: (() => void) | undefined, calm = false
  const seconds = () => performance.now() / 1000

  const size = (at: Stand) => at.box.w * 1.16
  const chest = (at: Stand): Point => [at.cx, at.cy]
  const nest = (circle: Circle): Point => [circle.cx, circle.cy]

  // Where the travelling light is now, so a new step can set off from the middle of an old one.
  const whereabouts = (now: number): Point | null => {
    if (!trip || now - trip.t0 >= FLIGHT) return null
    const [x, y] = trip.path.at(smooth((now - trip.t0) / FLIGHT) * trip.path.length)
    return [x, y]
  }

  // The way between two places. To and from home it follows the soft line.
  function way(from: Point, to: Point, along: Tie | null): Curve {
    if (along && along.to > 20) {
      const spot = (k: number) => along.path.at(along.to * k).slice(0, 2) as Point
      const first = Math.hypot(from[0] - spot(0)[0]!, from[1] - spot(0)[1]!) < Math.hypot(to[0] - spot(0)[0]!, to[1] - spot(0)[1]!)
      return curve(from, ...(first ? [spot(0.35), spot(0.7)] : [spot(0.7), spot(0.35)]), to)
    }
    const lift = Math.min(70, Math.hypot(to[0] - from[0], to[1] - from[1]) / 4)
    return curve(from, [(from[0] + to[0]) / 2, Math.max(8, Math.min(from[1], to[1]) - lift)], to)
  }

  function set(next: Scene) {
    const now = seconds(), before = cameFrom(scene, next.window), held = still()
    scene = next
    const moved = next.at?.box.x !== before?.at?.box.x || next.at?.box.y !== before?.at?.box.y
    if (moved && before && !held) {
      const from = whereabouts(now) ?? (before.at ? chest(before.at) : nest(before.circle))
      const to = next.at ? chest(next.at) : nest(next.circle)
      const along = !before.at ? next.tie : !next.at ? before.tie : null
      trip = { t0: now, path: way(from, to, along), out: !!next.at, tie: before.tie }
    } else if (moved) trip = null
    const t = next.target, old = before?.target
    if (t && (!old || t.x !== old.x || t.y !== old.y || t.w !== old.w || t.h !== old.h)) {
      ring = { from: old ?? t, to: t, t0: held ? -9 : now, fresh: !old }
      gone = null
    } else if (!t) {
      if (old && !held) gone = { rect: old, t0: now }
      ring = null
    }
    paint(now)
    wake()
  }

  // Until when something is changing place or shape.
  const movingUntil = () => Math.max(trip ? trip.t0 + TRIP : 0, ring ? ring.t0 + RING : 0, gone ? gone.t0 + RING : 0, drop ? drop.t0 + DROP : 0)
  // Out on the screen it breathes while Pact is at work. Waiting, or with the page in front, it holds still.
  const alive = () => !!scene?.at && !scene.behind && scene.mood === "working"
  // At full rate while it changes place or shape, calmly while it only breathes, and not at all otherwise.
  const pace = (now: number) => (still() ? null : now < movingUntil() + 0.05 ? "full" : alive() ? "calm" : null)

  function tick() {
    next = undefined
    paint(seconds())
    wake()
  }
  function wake() {
    const wanted = pace(seconds())
    if (next && !(calm && wanted === "full")) return
    next?.()
    next = wanted ? nextFrame(tick, (calm = wanted === "calm")) : undefined
  }

  // The part of the window that has anything on it. It is rounded outwards, so it rarely changes. Null when the
  // circle, which is drawn by the page, is all there is.
  function region(now: number): Rect | null {
    const { win, circle, at, tie, target } = scene!
    let left = circle.cx - circle.r * 2, right = circle.cx + circle.r * 2, top = 0, bottom = circle.cy + circle.r * 2
    const take = (x: number, y: number, spare: number) => {
      left = Math.min(left, x - spare); right = Math.max(right, x + spare); top = Math.min(top, y - spare); bottom = Math.max(bottom, y + spare)
    }
    const rect = (r: Rect) => { take(r.x, r.y, 30); take(r.x + r.w, r.y + r.h, 30) }
    const path = (p: Curve, spare: number) => { for (let u = 0; u <= p.length; u += p.length / 16 || 1) take(...(p.at(u).slice(0, 2) as Point), spare) }
    const busy = (trip && now < trip.t0 + TRIP) || (drop && now < drop.t0 + DROP) || (gone && now < gone.t0 + RING)
    if (!at && !target && !busy) return null
    if (at) { rect(at.box); if (tie) path(tie.path, 16) }
    if (target) rect(target)
    if (gone && now < gone.t0 + RING) rect(gone.rect)
    if (ring && now < ring.t0 + RING) rect(ring.from)
    if (trip && now < trip.t0 + TRIP) { path(trip.path, 50); if (trip.tie) path(trip.tie.path, 16) }
    if (drop && now < drop.t0 + DROP) path(drop.path, 40)
    const x = Math.max(0, Math.floor(left / 64) * 64), y = Math.max(0, Math.floor(top / 64) * 64)
    return { x, y, w: Math.min(win.w, Math.ceil(right / 64) * 64) - x, h: Math.min(win.h, Math.ceil(bottom / 64) * 64) - y }
  }

  function line(now: number) {
    const { at, tie } = scene!, going = trip && now - trip.t0 < TRIP ? trip : null
    const k = going ? smooth((now - going.t0) / TRIP) : 1
    const stroke = (path: Curve, to: number) => { if (to > 4) L.ribbon(path, 0, to, `${kind}-line`, 1.6, { even: 1, alpha: scene!.behind ? 0.5 : 1 }) }
    if (at && tie) {
      // Between two places it swings across. From home it follows the avatar out.
      if (going?.tie && k < 1) {
        const dots = Array.from({ length: 15 }, (_, i) => {
          const a = going.tie!.path.at(going.tie!.to * i / 14), b = tie.path.at(tie.to * i / 14)
          return [mix(a[0], b[0], k), mix(a[1], b[1], k)] as Point
        })
        const swung = curve(...dots)
        stroke(swung, swung.length)
      } else stroke(tie.path, tie.to * k)
    } else if (!at && going?.tie) stroke(going.tie.path, going.tie.to * (1 - k))
  }

  function rings(now: number, held: boolean) {
    const one = (r: Rect, drawnSoFar: number, strength: number) => L.ring(r.x, r.y, r.w, r.h, Math.min(r.h / 2, 16), drawnSoFar, strength, hue)
    if (ring && scene!.target) {
      const k = held ? 1 : soft(now, ring.t0, ring.t0 + RING)
      const r = { x: mix(ring.from.x, ring.to.x, k), y: mix(ring.from.y, ring.to.y, k), w: mix(ring.from.w, ring.to.w, k), h: mix(ring.from.h, ring.to.h, k) }
      one(r, ring.fresh ? Math.max(k * 1.08, 0.02) : 1.08, 1)
    } else if (gone && now < gone.t0 + RING) one(gone.rect, 1.08, 1 - (now - gone.t0) / RING)
  }

  function travel(now: number, held: boolean) {
    const { at, mood } = scene!
    const going = trip && now - trip.t0 < TRIP ? trip : null
    const big = at ? size(at) : 0
    if (going) {
      const p = (now - going.t0) / FLIGHT, len = going.path.length, head = smooth(p) * len, tail = smooth((p - 0.3) / 0.85) * len
      if (head - tail > 2) L.ribbon(going.path, tail, head, kind, 8, { alpha: 1 - soft(now - going.t0, FLIGHT, TRIP), drop: p < 0.5 })
      if (p < 0.4) {
        // It pours into the stream it has just started.
        const k = smooth(p / 0.4), [x, y, dx, dy] = going.path.at(len * 0.1 * k), s = (at ? size(at) : scene!.circle.r * 1.7) * (1 - 0.8 * k)
        L.avatar(kind, x, y + s * RISE[kind], s, { along: Math.atan2(dy, dx), pull: 1 + 1.3 * k, heat: 0.8 * k, alpha: 1 - soft(k, 0.6, 1) })
      }
    }
    if (!at) return
    let grow = 1, wobble = 0
    if (going) {
      const g = now - going.t0 - FLIGHT * 0.7
      if (g <= 0) return
      grow = now - going.t0 >= TRIP - 0.01 ? 1 : pop(g * 1.3)
      wobble = 0.1 * Math.exp(-9 * g) * Math.sin(24 * g)
    }
    const s = big * Math.max(grow, 0.02), bob = held || mood !== "working" ? 0 : Math.sin(now * 3) * 0.6
    const [fx, fy] = [at.cx, at.cy + big * RISE[kind] + bob]
    L.pool(at.cx, fy, big * 0.34, big * 0.1, 0.28, hue)
    const reach = kind === "fire" && (at.side === "right" || at.side === "below")
    L.avatar(kind, fx, fy, s, { sx: 1 + wobble, sy: 1 - wobble, sway: held ? 0 : 0.7, pose: reach ? "reach" : mood === "eyes shut" ? "hide" : undefined, blink: held ? 0 : Math.max(0, 1 - Math.abs((now % 4.3) - 0.1) / 0.09) ** 0.6 })
  }

  function paint(now: number) {
    if (!scene) return
    const held = still()
    const r = region(now)
    canvas.hidden = !r
    // Pouring out or back it passes over the circle. At rest the soft line lies under the words.
    canvas.style.zIndex = trip && now - trip.t0 < TRIP ? "11" : ""
    if (!r) return
    canvas.style.left = `${r.x}px`; canvas.style.top = `${r.y}px`; canvas.style.width = `${r.w}px`; canvas.style.height = `${r.h}px`
    L.resize(r.w, r.h, Math.min(devicePixelRatio || 1, 2))
    L.begin(held ? 2.4 : now, { x: r.x + r.w / 2, y: r.y + r.h / 2, zoom: 1 }, dark())
    line(now)
    rings(now, held)
    travel(now, held)
    if (drop && now < drop.t0 + DROP) {
      const p = (now - drop.t0) / (DROP * 0.75), head = smooth(p) * drop.path.length, tail = smooth((p - 0.22) / 0.98) * drop.path.length
      if (head - tail > 2) L.ribbon(drop.path, tail, head, "gold", 6 * (1 - soft(p, 1, 1.3)), { alpha: soft(p, 0, 0.1), drop: p < 0.5 })
    }
  }

  const unwatch = onLook(() => { paint(seconds()); wake() })
  return {
    set,
    // Their words rise as a gold drop towards whoever is doing the work.
    steer(from) {
      if (!scene || still()) return
      const to = scene.at ? chest(scene.at) : nest(scene.circle)
      drop = { path: curve(from, [mix(from[0], to[0], 0.3), mix(from[1], to[1], 0.7)], to), t0: seconds() }
      wake()
    },
    wake,
    end() {
      next?.()
      unwatch()
    },
  }
}
