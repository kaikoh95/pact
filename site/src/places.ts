const ARRIVAL = 600 // milliseconds from the circle's arrival to the first place

// "home" is the first screen, and has no box.
export type Spot = "home" | "film" | "faqs" | "install" | "signup"
export type Boxed = Exclude<Spot, "home">
// Reads where the current place's box is, in the frame with that time.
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
/**
 * The window's height, the most it can be with the browser's bars away, where the first screen ends in it, how far the
 * page can still scroll, and each box (null: not shown).
 */
export type View = {
  h: number
  tall?: number
  bottom: number
  rest: number
  rects: Record<Boxed, Box | null>
}
export type Choice = { held: Spot | null; check: boolean }
// typed: the box whose field has the focus.
export type Now = { gliding: boolean; moved: boolean; gone: boolean; typed?: Boxed | null }

// The boxes, in the order they stand on the page.
const BOXED: readonly Boxed[] = ["film", "install", "faqs", "signup"]

// The list in the round window names a place by what it is for.
const ITEM: Record<Spot, string> = {
  home: "home",
  film: "journey",
  faqs: "faqs",
  install: "install",
  signup: "signup",
}

// Tells a screen reader which of the list's places is the current one.
function mark(current: Spot) {
  for (const item of document.querySelectorAll<HTMLElement>("#places [data-to]"))
    if (item.dataset.to === ITEM[current]) item.setAttribute("aria-current", "true")
    else item.removeAttribute("aria-current")
}

// How much of a box is in the window, and how much of it is enough: half of the film, all of a small one.
const seen = (rect: Box, h: number) => Math.min(rect.bottom, h) - Math.max(rect.top, 0)
const enough = (name: Boxed, rect: Box, h: number) =>
  Math.min((name === "film" ? 0.5 : 1) * rect.height, h / 3) - 1

/** The place that goes with what is in the window, given the one they are at. */
export function currentPlace({ h, tall = h, bottom, rest, rects }: View, current: Spot): Spot {
  if (bottom > (current === "home" ? 0.44 : 0.5) * h) return "home"
  // The page ends before the last places get near the reading line, so over its last stretch the line goes down to meet them.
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
    // The current one needs only half as much.
    if (name === current && shown >= needed / 2) stays = distance
    if (shown >= needed && distance < least) [nearest, least] = [name, distance]
    if (shown > 0 && distance < near) [any, near] = [name, distance]
  }
  if (stays !== null && stays <= least + slack) return current
  // Past the first screen, a stretch where no box is enough in view isn't home.
  if (nearest !== "home" || bottom > (current === "home" ? 0 : slack)) return nearest
  if (current !== "home" && rects[current] && seen(rects[current], h) > -slack) return current
  // With no box in the window at all, the place they had stays: the avatar doesn't go home between two places.
  if (any === "home" && current !== "home" && rects[current]) return current
  return any
}

/** What becomes of a choice from the menu, and the place that follows. The view is only read when it is needed. */
export function decide(
  choice: Choice,
  now: Now,
  current: Spot,
  view: () => View,
): { choice: Choice; place: Spot } {
  let { held, check } = choice
  // A box that has gone, as the form does once it is sent, leaves no place behind.
  if (now.gone) held = "home"
  if (held && now.gliding) return { choice: { held, check }, place: held }
  // The field being typed in is the current place while enough of it is in view, and is held as a choice from the menu
  // is, so that leaving the field changes nothing until the page moves.
  if (now.typed) {
    const { h, rects } = view()
    const rect = rects[now.typed]
    if (rect && seen(rect, h) >= enough(now.typed, rect, h))
      return { choice: { held: now.typed, check: false }, place: now.typed }
  }
  // Once the page has come to a stop, or changed size, a choice is only kept if the avatar can stand on its box and enough of it is in view.
  if (check && held && held !== "home") {
    const { h, rects } = view()
    const rect = rects[held]
    if (!rect || !(rect.top >= 0 && seen(rect, h) >= enough(held, rect, h))) held = null
  }
  check = false
  // A move of the page that isn't its own glide is the visitor's: a key, or the scroll bar.
  if (now.moved) held = null
  return { choice: { held, check }, place: held ?? currentPlace(view(), current) }
}

/** Whether the visitor moved the page, and not the browser because the page got shorter. */
export function moved(from: number, to: number, furthest: number): boolean {
  return Math.abs(to - from) >= 1 && from <= furthest + 1
}

// Finds the page's one current place, outlines its box and tells whoever asked when it changes.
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

  // Asked again in the same frame, which has the same time, it has it already.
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

  // Looking starts at once, so that a choice made early is judged as any other. Nothing shows until the circle has been seen.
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

  // The visitor's own hand ends a menu choice at once.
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
    // The circle has arrived. Its own arrival is seen first.
    open() {
      if (closed) return
      timer = setTimeout(() => {
        ready = true
        ask()
      }, ARRIVAL)
    },
    // A field of a box has the focus, or has lost it.
    typing(name: Boxed | null) {
      typed = name
      ask()
    },
    // Tells the place there is once more, for whoever has only just started to listen.
    again() {
      onPlace(current, boxOf(current))
    },
    // No place any more, now or later.
    close() {
      closed = true
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      publish("home")
    },
    choose(name: Spot) {
      choice.held = name !== "home" && !boxes[name]!.checkVisibility() ? "home" : name
      lastY = scrollY // before the page sets off
      ask() // the page may have nowhere to go, and then no scroll comes
    },
    // The page's own glide has ended. No scroll comes then.
    arrived() {
      choice.check = true
      ask()
    },
    get now() {
      return current
    },
  }
}
