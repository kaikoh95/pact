const ARRIVAL = 600 // milliseconds from the circle's arrival to the first place

export type Spot = "home" | "film" | "faqs" | "install" | "signup"
export type Boxed = Exclude<Spot, "home">
export type BoxRead = (time?: number) => DOMRect | null | undefined
interface Measured {
  time: number | undefined
  bottom: number
  rects: Record<Boxed, DOMRect | null>
}
export interface PlacesOptions {
  stage: HTMLElement
  after: HTMLElement
  boxes: Partial<Record<Spot, HTMLElement>>
  gliding: () => boolean
  onPlace: (name: Spot, box: BoxRead) => void
}

export type Box = { top: number; bottom: number; height: number }
export type View = {
  h: number
  tall?: number
  bottom: number
  rest: number
  rects: Record<Boxed, Box | null>
}
export type Choice = { held: Spot | null; check: boolean }
export type Now = { gliding: boolean; moved: boolean; gone: boolean; typed?: Boxed | null }

const BOXED: readonly Boxed[] = ["film", "install", "faqs", "signup"]

const ITEM: Record<Spot, string> = {
  home: "home",
  film: "journey",
  faqs: "faqs",
  install: "install",
  signup: "signup",
}

function mark(current: Spot) {
  for (const item of document.querySelectorAll<HTMLElement>("#places [data-to]"))
    if (item.dataset.to === ITEM[current]) item.setAttribute("aria-current", "true")
    else item.removeAttribute("aria-current")
}

const seen = (rect: Box, h: number) => Math.min(rect.bottom, h) - Math.max(rect.top, 0)
const enough = (name: Boxed, rect: Box, h: number) =>
  Math.min((name === "film" ? 0.5 : 1) * rect.height, h / 3) - 1

export function currentPlace({ h, tall = h, bottom, rest, rects }: View, current: Spot): Spot {
  if (bottom > (current === "home" ? 0.44 : 0.5) * h) return "home"
  // The line goes by the largest window: bars that come and go with the direction would move it further than the slack.
  const left = Math.max(0, rest + h - tall)
  const line = tall * (1 - 0.6 * Math.min(left / (0.4 * tall), 1))
  const slack = 0.06 * tall
  let nearest: Spot = "home",
    least = Infinity,
    stays: number | null = null,
    any: Spot = "home",
    near = Infinity
  for (const name of BOXED) {
    const rect = rects[name]
    if (!rect) continue
    const shown = seen(rect, h),
      needed = enough(name, rect, h)
    const distance = Math.max(rect.top - line, line - rect.bottom, 0)
    if (name === current && shown >= needed / 2) stays = distance
    if (shown >= needed && distance < least) [nearest, least] = [name, distance]
    if (shown > 0 && distance < near) [any, near] = [name, distance]
  }
  if (stays !== null && stays <= least + slack) return current
  if (nearest !== "home" || bottom > (current === "home" ? 0 : slack)) return nearest
  if (current !== "home" && rects[current] && seen(rects[current], h) > -slack) return current
  if (any === "home" && current !== "home" && rects[current]) return current
  return any
}

export function decide(
  choice: Choice,
  now: Now,
  current: Spot,
  view: () => View,
): { choice: Choice; place: Spot } {
  let { held, check } = choice
  if (now.gone) held = "home"
  if (held && now.gliding) return { choice: { held, check }, place: held }
  if (now.typed) {
    const { h, rects } = view()
    const rect = rects[now.typed]
    if (rect && seen(rect, h) >= enough(now.typed, rect, h))
      return { choice: { held: now.typed, check: false }, place: now.typed }
  }
  if (check && held && held !== "home") {
    const { h, rects } = view()
    const rect = rects[held]
    if (!rect || !(rect.top >= 0 && seen(rect, h) >= enough(held, rect, h))) held = null
  }
  check = false
  if (now.moved) held = null
  return { choice: { held, check }, place: held ?? currentPlace(view(), current) }
}

export function moved(from: number, to: number, furthest: number): boolean {
  return Math.abs(to - from) >= 1 && from <= furthest + 1
}

export function createPlaces({ stage, after, boxes, gliding, onPlace }: PlacesOptions) {
  let choice: Choice = { held: null, check: false },
    current: Spot = "home",
    frame = 0,
    ready = false,
    timer: ReturnType<typeof setTimeout> | number = 0,
    lastY = scrollY,
    closed = false,
    typed: Boxed | null = null
  let measured: Measured | null = null

  function measure(time?: number): Measured {
    if (time !== undefined && measured?.time === time) return measured
    const read = (name: Boxed) => {
      const el = boxes[name]
      return el?.checkVisibility() ? el.getBoundingClientRect() : null
    }
    const rects = {
      film: read("film"),
      faqs: read("faqs"),
      install: read("install"),
      signup: read("signup"),
    }
    return (measured = { time, bottom: stage.getBoundingClientRect().bottom, rects })
  }

  function view(time: number): View {
    const { bottom, rects } = measure(time)
    const rest = Math.max(0, document.body.offsetHeight - innerHeight - scrollY)
    // The first screen is at least the largest window high, and its min-height says how high that is.
    const tall = Math.max(innerHeight, parseFloat(getComputedStyle(stage).minHeight) || 0)
    return { h: innerHeight, tall, bottom, rest, rects }
  }

  const boxOf =
    (name: Spot): BoxRead =>
    time =>
      name === "home" ? null : measure(time).rects[name]

  function publish(name: Spot) {
    if (name === current) return
    boxes[current]?.classList.remove("lit")
    current = name
    boxes[name]?.classList.add("lit")
    mark(name)
    onPlace(name, boxOf(name))
  }

  const show = (name: Spot) => ready && publish(name)

  function look(time: number) {
    frame = 0
    // A page that just got shorter makes the browser scroll by itself: that isn't the visitor.
    const byHand = moved(lastY, scrollY, document.body.offsetHeight - innerHeight)
    lastY = scrollY
    const gone = current !== "home" && !boxes[current]!.checkVisibility()
    const now = { gliding: gliding(), moved: byHand, gone, typed }
    const next = decide(choice, now, current, () => view(time))
    choice = next.choice
    show(next.place)
  }

  function ask() {
    if (!closed && !frame) frame = requestAnimationFrame(look)
  }

  const letGo = () => {
    choice.held = null
  }
  mark(current)
  addEventListener("wheel", letGo, { passive: true })
  addEventListener("touchmove", letGo, { passive: true })
  addEventListener("scroll", ask, { passive: true })
  addEventListener("resize", () => {
    choice.check = true
    ask()
  })
  new ResizeObserver(ask).observe(after)

  return {
    open() {
      if (closed) return
      timer = setTimeout(() => {
        ready = true
        ask()
      }, ARRIVAL)
    },
    typing(name: Boxed | null) {
      typed = name
      ask()
    },
    again() {
      onPlace(current, boxOf(current))
    },
    close() {
      closed = true
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      publish("home")
    },
    choose(name: Spot) {
      choice.held = name !== "home" && !boxes[name]!.checkVisibility() ? "home" : name
      lastY = scrollY
      ask() // the page may have nowhere to go, and then no scroll comes
    },
    arrived() {
      choice.check = true
      ask()
    },
    get now() {
      return current
    },
  }
}
