const ARRIVAL = 600 // milliseconds from the circle's arrival to the first place

// "home" is the first screen, and has no box.
export type Spot = "home" | "film" | "faqs" | "signup"
export type Boxed = Exclude<Spot, "home">
// Reads where the current place's box is, in the frame with that time.
export type BoxRead = (time?: number) => DOMRect | null | undefined
interface Measured {
  time: number | undefined
  bottom: number
  rects: Partial<Record<Spot, DOMRect | null>>
}
export interface PlacesOptions {
  stage: HTMLElement
  after: HTMLElement
  boxes: Partial<Record<Spot, HTMLElement>>
  gliding: () => boolean
  onPlace: (name: Spot, box: BoxRead) => void
}

// Finds the page's one current place, outlines its box and tells whoever asked when it changes.
export function createPlaces({ stage, after, boxes, gliding, onPlace }: PlacesOptions) {
  let held: Spot | null = null,
    current: Spot = "home",
    frame = 0,
    ready = false,
    timer: ReturnType<typeof setTimeout> | number = 0,
    lastY = scrollY,
    check = false,
    closed = false
  let measured: Measured | null = null

  // Asked again in the same frame, which has the same time, it has it already.
  function measure(time?: number): Measured {
    if (time !== undefined && measured?.time === time) return measured
    const rects: Measured["rects"] = {}
    for (const [name, el] of Object.entries(boxes) as [Spot, HTMLElement][])
      rects[name] = el.checkVisibility() ? el.getBoundingClientRect() : null
    return (measured = { time, bottom: stage.getBoundingClientRect().bottom, rects })
  }

  // How much of a box is in the window, and how much of it is enough: half of the film, all of a small one.
  const seen = (rect: DOMRect) => Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0)
  const enough = (name: Spot, rect: DOMRect) =>
    Math.min((name === "film" ? 0.5 : 1) * rect.height, innerHeight / 3) - 1

  const boxOf =
    (name: Spot): BoxRead =>
    time =>
      name === "home" ? null : measure(time).rects[name]

  function publish(name: Spot) {
    if (name === current) return
    boxes[current]?.classList.remove("lit")
    current = name
    boxes[name]?.classList.add("lit")
    onPlace(name, boxOf(name))
  }

  function find(time: number): Spot {
    const h = innerHeight
    const { bottom, rects } = measure(time)
    if (bottom > (current === "home" ? 0.44 : 0.5) * h) return "home"
    // The page ends before the last places get near the reading line, so over its last stretch the line goes down to meet them.
    const rest = Math.max(0, document.body.offsetHeight - h - scrollY)
    const line = h * (1 - 0.6 * Math.min(rest / (0.4 * h), 1))
    const slack = 0.06 * h
    let nearest: Spot = "home",
      least = Infinity,
      stays: number | null = null,
      any: Spot = "home",
      near = Infinity
    for (const [name, rect] of Object.entries(rects) as [Spot, DOMRect | null][]) {
      if (!rect) continue
      const shown = seen(rect),
        needed = enough(name, rect)
      const distance = Math.max(rect.top - line, line - rect.bottom, 0)
      // The current one needs only half as much.
      if (name === current && shown >= needed / 2) stays = distance
      if (shown >= needed && distance < least) [nearest, least] = [name, distance]
      if (shown > 0 && distance < near) [any, near] = [name, distance]
    }
    if (stays !== null && stays <= least + slack) return current
    // Past the first screen, a stretch where no box is enough in view isn't home.
    if (nearest !== "home" || bottom > 0) return nearest
    return rects[current] && seen(rects[current]!) > 0 ? current : any
  }

  // Looking starts at once, so that a choice made early is judged as any other. Nothing shows until the circle has been seen.
  const show = (name: Spot) => ready && publish(name)

  function look(time: number) {
    frame = 0
    // A page that just got shorter makes the browser scroll by itself: that isn't the visitor.
    const moved =
      Math.abs(scrollY - lastY) >= 1 && lastY <= document.body.offsetHeight - innerHeight + 1
    lastY = scrollY
    // A box that has gone, as the form does once it is sent, leaves no place behind.
    if (current !== "home" && !boxes[current]!.checkVisibility()) held = "home"
    if (held && gliding()) return show(held)
    // Once the page has come to a stop, or changed size, a choice is only kept if the avatar can stand on its box and enough of it is in view.
    if (check && held && held !== "home") {
      const rect = measure(time).rects[held]
      if (!rect || !(rect.top >= 0 && seen(rect) >= enough(held, rect))) held = null
    }
    check = false
    // A move of the page that isn't its own glide is the visitor's: a key, or the scroll bar.
    if (moved) held = null
    show(held ?? find(time))
  }

  function ask() {
    if (!closed && !frame) frame = requestAnimationFrame(look)
  }

  // The visitor's own hand ends a menu choice at once.
  const letGo = () => {
    held = null
  }
  addEventListener("wheel", letGo, { passive: true })
  addEventListener("touchmove", letGo, { passive: true })
  addEventListener("scroll", ask, { passive: true })
  addEventListener("resize", () => {
    check = true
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
    // No place any more, now or later.
    close() {
      closed = true
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      publish("home")
    },
    choose(name: Spot) {
      held = name !== "home" && !boxes[name]!.checkVisibility() ? "home" : name
      lastY = scrollY // before the page sets off
      ask() // the page may have nowhere to go, and then no scroll comes
    },
    // The page's own glide has ended. No scroll comes then.
    arrived() {
      check = true
      ask()
    },
    get now() {
      return current
    },
  }
}
