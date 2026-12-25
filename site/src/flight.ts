import { curve, mix } from "./journey/path.ts"
import type { Point } from "./journey/path.ts"
import type { Avatar } from "./journey/light.ts"
import type { Boxed, BoxRead, Spot } from "./places.ts"
const TIME = 0.6,
  OFF = 5
const FEET: Record<Avatar, number> = { fire: 0.95, water: 0.81, grass: 0.95 }
const MOST: Record<Boxed, number> = { film: 72, faqs: 72, install: 64, signup: 64 }
const DEEP: Record<Boxed, number> = { film: 5, faqs: 16, install: 16, signup: 13 }
// Where the avatar's middle is, how big it is and how solid.
export type Seat = [x: number, y: number, size: number, solid: number]
type Edges = { left: number; right: number; top: number; bottom: number }
// The window: its height, and the round window in it, by where it ends and where its sides are.
type Room = { h: number; top: number; left: number; right: number }
// Where the free part of the window starts for an avatar that wide with its middle at x: below the circle where it would
// pass under it, and at the window's top beside it.
const freeTop = (x: number, size: number, { top, left, right }: Room) =>
  x - size / 2 < right && x + size / 2 > left ? top : 0
// Whether the seat stands still in the window while the page moves: it has slid to where the free part starts.
export const slides = ([x, y, size]: Seat, room: Room) =>
  Math.abs(y - freeTop(x, size, room) - size / 2) < 0.01
// The seat on a box, kept clear of the words above it. width is what the avatar's canvas measures.
// With room given it stays in the window: once the box's top has gone up past what is free, it slides down the box's side.
export function seatAt(
  name: Boxed,
  kind: Avatar,
  box: Edges,
  text: Edges,
  width: number,
  room?: Room,
): Seat {
  const left = (a: number) => Math.max(2, box.left - a * 0.3)
  let a = Math.min(width, MOST[name])
  if (name === "film" && text.right > left(a) && text.left < left(a) + a)
    a = Math.min(a, box.top + DEEP.film - text.bottom - 1)
  const x = left(a)
  let y = Math.min(box.top - OFF - a * FEET[kind], box.top + DEEP[name] - a)
  if (text.right > x && text.left < x + a)
    y = Math.max(y, Math.min(text.bottom + 1, box.top + DEEP[name] - a))
  let middle = y + a / 2
  // Whole in the free part, but never past the box's bottom.
  if (room) {
    const free = freeTop(x + a / 2, a, room)
    middle = Math.max(middle, Math.min(free + a / 2, box.bottom, room.h - a / 2))
  }
  return [x + a / 2, middle, a, 1]
}
// Whether the avatar sits on its box. With the box wholly out of the free part of the window it is in the circle instead,
// which never stands empty while nobody can see the avatar. was: it has been on the box. It comes out again once half the
// avatar's size of the box is back, so it can't flap at the edge. A glide flies ahead of the page, to the seat.
export function onBox(
  box: { top: number; bottom: number },
  room: Room,
  [x, , size]: Seat,
  was: boolean,
  gliding: boolean,
): boolean {
  if (gliding) return true
  const shows = Math.min(box.bottom, room.h) - Math.max(box.top, freeTop(x, size, room))
  return shows >= size / 2 || (was && shows > 0)
}
// The part of the speed it has that goes its new way, measured by the length of that way: none when it is turned back.
// Above 3 it would overshoot and come back.
export function paceOf([vx, vy]: Point, [dx, dy]: Point) {
  const distance = Math.hypot(dx, dy)
  // With no way to go there is no direction to take a part along.
  if (!distance) return Math.min(3, Math.hypot(vx, vy))
  return Math.min(3, Math.max(0, (vx * dx + vy * dy) / distance) / distance)
}
// How far along the way it is at k, from 0 to 1, and how fast.
export const eased = (k: number, pace: number) => ({
  along: pace * (k ** 3 - 2 * k * k + k) + 3 * k * k - 2 * k ** 3,
  speed: pace * (3 * k * k - 4 * k + 1) + 6 * k - 6 * k * k,
})
// The middle point of the way, off to one side of the straight line.
export const via = (a: readonly number[], b: readonly number[], side: number): Point => {
  const [dx, dy] = [b[0]! - a[0]!, b[1]! - a[1]!],
    bow = 0.12 * side
  return [(a[0]! + b[0]!) / 2 + dy * bow, (a[1]! + b[1]!) / 2 - dx * bow]
}
export type Turn = "settle" | "stay" | "fly"
// What a new place asks of the avatar. away: it has left the circle.
export const turn = (name: Spot, away: boolean, still: boolean): Turn =>
  still ? "settle" : !away && name === "home" ? "stay" : "fly"
interface Leg {
  from: Seat
  k: number
  velocity: Point // what it had when this leg began
  now: number
  length: number
  heading: Point
  pace?: number
  side?: number
}
export interface FlightOptions {
  circle: HTMLElement
  flyer: HTMLCanvasElement
  line: HTMLCanvasElement
  after: HTMLElement
  above: Record<Boxed, HTMLElement>
  still: () => boolean
  kind: () => Avatar
  out: (yes: boolean) => void
}
export type Flight = ReturnType<typeof createFlight>
export function createFlight({
  circle,
  flyer,
  line,
  after,
  above,
  still,
  kind,
  out,
}: FlightOptions) {
  const round = circle.parentElement!,
    pen = line.getContext("2d")!
  // named is the page's current place. place is where the avatar is going: there, or home while that box is out of sight.
  let named: Spot = "home",
    place: Spot = "home",
    flight: Leg | null = null,
    frame = 0,
    last = 0,
    at: Seat | null = null,
    away = false,
    drawing = 0,
    seatAgain = false,
    read: BoxRead | null = null
  const middle = (r: DOMRect): Point => [r.left + r.width / 2, r.top + r.height / 2]
  const home = (): Seat => {
    const r = circle.getBoundingClientRect()
    return [...middle(r), r.width, Number(getComputedStyle(circle).opacity)]
  }
  // Where the circle is, whatever its arrival does to its size.
  const room = () => {
    const left = round.offsetLeft + circle.offsetLeft
    const top = round.offsetTop + circle.offsetHeight
    return { h: innerHeight, top, left, right: left + circle.offsetWidth }
  }
  function seat(name: Boxed, time?: number): Seat {
    const box = read!(time)!,
      text = above[name].getBoundingClientRect()
    // Hidden, the canvas measures nothing, but its style still says how wide it will be.
    const width = flyer.offsetWidth || parseFloat(getComputedStyle(flyer).width)
    return seatAt(name, kind(), box, text, width, room())
  }
  function where(time?: number): Spot {
    if (named === "home") return "home"
    const box = read!(time)
    // A box that has gone: the page is about to name another place.
    if (!box) return place === "home" ? "home" : named
    const there = seat(named, time),
      gliding = round.classList.contains("gliding")
    return onBox(box, room(), there, place !== "home", gliding) ? named : "home"
  }
  let goal: Seat | null = null
  const end = (time?: number) =>
    (goal = place === "home" ? home() : read!(time) ? seat(place, time) : (goal ?? at))
  function put([x, y, size, solid]: Seat) {
    at = [x, y, size, solid]
    // The style takes a number and writes it as text. Its type only names the text.
    ;(flyer.style as { opacity: string | number }).opacity = solid
    // A seat that slides is fixed in the window, so that no scroll moves it before the script has its say.
    const sliding = !flight && slides(at, room())
    const a = flyer.offsetWidth,
      base = flight || sliding ? { left: 0, top: 0 } : after.getBoundingClientRect()
    flyer.classList.toggle("flying", !!flight)
    flyer.classList.toggle("sliding", sliding)
    flyer.style.transform = `translate(${x - size / 2 - base.left}px, ${y - size / 2 - base.top}px) scale(${size / a})`
  }
  function step(time: number) {
    frame = 0
    const dt = Math.min(last ? (time - last) / 1000 : 1 / 60, 0.05)
    last = time
    const f = flight!,
      to = end(time)!
    if (!f.side) {
      f.pace = paceOf(f.velocity, [to[0] - at![0], to[1] - at![1]])
      f.side = to[0] < at![0] ? 1 : -1
    }
    f.k = Math.min(1, f.k + dt / TIME)
    const k = f.k,
      { along: e, speed } = eased(k, f.pace!)
    f.now = speed
    if (k === 1) {
      flight = null
      last = 0
      if (place === "home") return settle()
      put(to)
    } else {
      const path = curve(
          f.from.slice(0, 2) as Point,
          via(f.from, to, f.side),
          to.slice(0, 2) as Point,
        ),
        [x, y, dx, dy] = path.at(path.length * e)
      f.length = path.length
      f.heading = [dx, dy]
      put([x, y, mix(f.from[2], to[2], e), mix(f.from[3], to[3], e)])
      frame = requestAnimationFrame(step)
    }
    draw()
  }
  function settle() {
    cancelAnimationFrame(frame)
    frame = last = 0
    flight = null
    if (!away) return
    away = false
    out(false)
    flyer.hidden = line.hidden = true
    flyer.classList.remove("flying", "sliding")
    round.classList.remove("out")
  }
  function draw() {
    if (!away) return
    const w = document.documentElement.clientWidth,
      h = line.clientHeight,
      sharp = Math.min(devicePixelRatio, 2),
      top = Math.min(scrollY, document.body.offsetHeight - h)
    if (line.width !== Math.round(w * sharp) || line.height !== Math.round(h * sharp)) {
      line.width = Math.round(w * sharp)
      line.height = Math.round(h * sharp)
    }
    line.style.transform = `translateY(${top}px)`
    const shift = scrollY - top,
      a = home(),
      b = middle(flyer.getBoundingClientRect()),
      path = curve(a.slice(0, 2) as Point, via(a, b, 0.8), b)
    pen.setTransform(sharp, 0, 0, sharp, 0, shift * sharp)
    pen.clearRect(0, -shift, w, h)
    const hue = getComputedStyle(document.documentElement).getPropertyValue("--pact"),
      ink = pen.createLinearGradient(a[0], a[1], b[0], b[1])
    ink.addColorStop(0, `rgb(${hue} / .12)`)
    ink.addColorStop(1, `rgb(${hue} / .95)`)
    pen.strokeStyle = ink
    pen.lineCap = "round"
    pen.beginPath()
    for (let u = 0; u <= 40; u++) {
      const [x, y] = path.at((path.length * u) / 40)
      // oxlint-disable-next-line eslint/no-unused-expressions -- the ternary picks which of the two calls to make
      u ? pen.lineTo(x, y) : pen.moveTo(x, y)
    }
    for (const [wide, strong] of [
      [9, 0.2],
      [5, 0.3],
      [2.2, 1],
    ] as Point[]) {
      pen.lineWidth = wide
      pen.globalAlpha = strong
      pen.stroke()
    }
  }
  // Looks again at where it should be, and keeps the line and the seat with the page.
  const redraw = () => {
    if ((away || named !== "home") && !drawing)
      drawing = requestAnimationFrame(time => {
        drawing = 0
        const next = where(time)
        if (next !== place) return go(next)
        if (!away || flight) return
        if (seatAgain) {
          seatAgain = false
          if (!read!(time)) return
          const want = seat(place as Boxed, time),
            t = flyer.getBoundingClientRect()
          const moved = Math.hypot(t.left + t.width / 2 - want[0], t.top + t.height / 2 - want[1])
          if (moved > 0.5 || flyer.classList.contains("sliding") !== slides(want, room())) put(want)
        }
        draw()
      })
  }
  // A scroll as well as a new size: the seat slides while its box goes up behind the circle.
  const reseat = () => {
    seatAgain = true
    redraw()
  }
  addEventListener("scroll", reseat, { passive: true })
  addEventListener("resize", reseat)
  new ResizeObserver(reseat).observe(after)
  // A glide that ends where no scroll follows is noticed by the class it takes off the round window.
  new MutationObserver(reseat).observe(round, { attributeFilter: ["class"] })
  function go(spot: Spot) {
    if (away && !flight) {
      const r = flyer.getBoundingClientRect()
      at = [...middle(r), r.width, 1]
    }
    place = spot
    const next = turn(spot, away, still())
    if (next === "settle") return settle()
    if (next === "stay") return
    if (!away) {
      flyer.hidden = line.hidden = false
      at = home()
      away = true
      out(true)
      round.classList.add("out")
    }
    const speed = flight ? flight.now * flight.length : 0,
      heading: Point = flight ? flight.heading : [0, 0]
    const velocity: Point = [heading[0] * speed, heading[1] * speed]
    flight = { from: at!, k: 0, velocity, now: 0, length: 0, heading }
    put(at!)
    if (!frame) frame = requestAnimationFrame(step)
  }
  function to(name: Spot, box: BoxRead | null) {
    named = name
    read = box
    const spot = where()
    // Already on its way home, it goes on as it is.
    if (spot === "home" && place === "home" && flight && !still()) return
    go(spot)
  }
  return { to, again: () => to(named, read), stop: settle }
}
