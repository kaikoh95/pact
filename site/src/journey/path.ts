// Curves and easing, shared by the story and the scene.
export type Point = [number, number]
// Where a curve is at some distance along it, and which way it is heading there.
export type Sample = [x: number, y: number, dx: number, dy: number]
export interface Curve {
  length: number
  at: (u: number) => Sample
}

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const mix = (a: number, b: number, k: number) => a + (b - a) * k
export const smooth = (x: number) => {
  x = clamp(x)
  return x * x * x * (x * (x * 6 - 15) + 10)
}
// 0 before a, 1 after b, and smooth in between.
export const soft = (t: number, a: number, b: number) => smooth((t - a) / (b - a))
// 0 to 1 and back to 0: up between a and b, down between c and d.
export const swell = (t: number, a: number, b: number, c: number, d: number) =>
  soft(t, a, b) * (1 - soft(t, c, d))
// Arrives with a small overshoot.
export const pop = (s: number) => (s <= 0 ? 0 : 1 - Math.exp(-9 * s) * Math.cos(6.2832 * 1.9 * s))
export const random = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

// A smooth curve through the points. at(u) gives x, y and the direction at distance u along it.
// Each piece allows for the distance between its points, so uneven spacing never leaves a kink.
export function curve(...points: Point[]): Curve {
  const beyond = (a: Point, b: Point): Point => [2 * a[0] - b[0], 2 * a[1] - b[1]],
    gap = (a: Point, b: Point) => Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])) || 1
  const p = [beyond(points[0]!, points[1]!), ...points, beyond(points.at(-1)!, points.at(-2)!)]
  let dots: Point[] = []
  for (let i = 1; i < p.length - 2; i++) {
    const [a, b, c, d] = [p[i - 1]!, p[i]!, p[i + 1]!, p[i + 2]!],
      before = gap(a, b),
      here = gap(b, c),
      after = gap(c, d)
    const leave = [0, 1].map(
      j => here * ((b[j]! - a[j]!) / before - (c[j]! - a[j]!) / (before + here)) + c[j]! - b[j]!,
    )
    const reach = [0, 1].map(
      j => here * ((d[j]! - c[j]!) / after - (d[j]! - b[j]!) / (here + after)) + c[j]! - b[j]!,
    )
    for (let k = 0; k < 40; k++) {
      const t = k / 40,
        u = t * t * (3 - 2 * t)
      dots.push(
        [0, 1].map(
          j =>
            b[j]! +
            (c[j]! - b[j]!) * u +
            leave[j]! * t * (1 - t) * (1 - t) -
            reach[j]! * t * t * (1 - t),
        ) as Point,
      )
    }
  }
  dots.push(points.at(-1)!)
  // Averaged with its neighbours a few times, so a stream can bend tightly but never turns a corner. The ends stay put.
  for (let pass = 0; pass < 3; pass++)
    dots = dots.map((_, i) => {
      const n = Math.min(9, i, dots.length - 1 - i)
      let x = 0,
        y = 0
      for (let k = i - n; k <= i + n; k++) {
        x += dots[k]![0]
        y += dots[k]![1]
      }
      return [x / (2 * n + 1), y / (2 * n + 1)]
    })
  const far = [0]
  for (let i = 1; i < dots.length; i++)
    far.push(far[i - 1]! + Math.hypot(dots[i]![0] - dots[i - 1]![0], dots[i]![1] - dots[i - 1]![1]))
  const length = far.at(-1)!
  const spot = (u: number): Point => {
    const v = clamp(u, 0, length)
    let lo = 0,
      hi = far.length - 1
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1
      if (far[m]! <= v) lo = m
      else hi = m
    }
    const k = (v - far[lo]!) / (far[hi]! - far[lo]! || 1)
    return [mix(dots[lo]![0], dots[hi]![0], k), mix(dots[lo]![1], dots[hi]![1], k)]
  }
  const at = (u: number): Sample => {
    const [x, y] = spot(u),
      a = spot(clamp(u, 0, length) - 7),
      b = spot(clamp(u, 0, length) + 7),
      n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const dx = (b[0] - a[0]) / n,
      dy = (b[1] - a[1]) / n,
      extra = u < 0 ? u : u > length ? u - length : 0
    return [x + dx * extra, y + dy * extra, dx, dy]
  }
  return { length, at }
}

export interface Strand {
  from?: number
  to?: number
  swing: number
  turns: number
  phase: number
  every?: number
}

// Points that swing from side to side along a path, so several streams can braid. Both ends stay on it.
export function strand(
  path: Curve,
  { from = 0, to = path.length, swing, turns, phase, every = 60 }: Strand,
) {
  const n = Math.max(4, Math.round((to - from) / every)),
    points: Point[] = []
  for (let i = 0; i <= n; i++) {
    const k = i / n,
      [x, y, dx, dy] = path.at(mix(from, to, k)),
      off = swing * soft(k, 0, 0.22) * soft(k, 1, 0.86) * Math.sin(6.2832 * turns * k + phase)
    points.push([x - dy * off, y + dx * off])
  }
  return points
}
