import type { Finger, Spot } from "../../../service/src/contract.ts"
import { counting, padStep, type Steer } from "./steer.ts"
import { shortcut, withHeld } from "./typed.ts"

const HOLD = 450 // ms
const MOVED = 8 // px
const AGAIN = 300 // ms
const MOST = 6
/** Every other key goes to the Mac, Tab too, so this one gives the keyboard back to the page. */
const LEAVES = "ctrl+alt+escape"
const MAC = /^Mac/.test(navigator.platform)
const PASTES = 150 // ms: how long a paste may take to follow its keys
const EDGE = 40 // px: how near the edge the pointer comes before a picture that is zoomed in goes along with it
const PINCH = 26 // px

type Point = { x: number; y: number }

/** A mouse goes to the Mac as it moves. pad: a finger moves the pointer, as on a touchpad, instead of tapping what is under it. */
export type Mouse = { steer: Steer; hovers(): boolean; pressed(): void; pad: boolean; at: Spot; drawn(x: number, y: number): void }

export function fingers(box: HTMLElement, canvas: HTMLElement, number: () => number, say: (finger: Finger, picture: number) => void, live?: Mouse) {
  const down = new Map<number, Point>()
  let start = { x: 0, y: 0, at: 0, picture: 0 }, last: Point = start
  let mode: "" | "scroll" | "drag" | "two" | "off" | "point" | "held" | "asks" = "", timer: ReturnType<typeof setTimeout> | undefined, tapped = -Infinity
  let scale = 1, dx = 0, dy = 0, grip: { gap: number; x: number; y: number; scale: number; dx: number; dy: number } | undefined
  let by: Point = { x: 0, y: 0 }, frame = 0
  const count = counting()
  let mousing = false, timed = 0, twice = false

  const within = (n: number) => Math.min(1, Math.max(0, n))
  function spot({ x, y }: Point): Spot {
    const r = canvas.getBoundingClientRect()
    return [within((x - r.left) / r.width), within((y - r.top) / r.height)]
  }
  function place() {
    const w = box.clientWidth, h = box.clientHeight
    scale = Math.min(MOST, Math.max(1, scale))
    if (live?.pad) {
      const x = live.at[0] * w * scale, y = live.at[1] * h * scale
      dx = Math.max(EDGE - x, Math.min(w - EDGE - x, dx))
      dy = Math.max(EDGE - y, Math.min(h - EDGE - y, dy))
    }
    dx = Math.min(0, Math.max(w - w * scale, dx))
    dy = Math.min(0, Math.max(h - h * scale, dy))
    canvas.style.transform = `translate(${dx}px,${dy}px) scale(${scale})`
    pointer()
  }
  const pointer = () => live?.pad && live.drawn(dx + live.at[0] * box.clientWidth * scale, dy + live.at[1] * box.clientHeight * scale)
  function pointTo(x: number, y: number) {
    const w = box.clientWidth * scale, h = box.clientHeight * scale
    live!.at = [within(live!.at[0] + x / w), within(live!.at[1] + y / h)]
    place()
    live!.steer.move(live!.at)
  }
  function hold(times: 1 | 2 = 1) {
    mode = "held"
    live!.steer.press(live!.at, { times })
  }
  function two() {
    const [a, b] = [...down.values()] as [Point, Point], r = box.getBoundingClientRect()
    return { gap: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top }
  }
  const scrolled = (moved: Point) => {
    const r = canvas.getBoundingClientRect()
    by.x += moved.x / r.width
    by.y += moved.y / r.height
    frame ||= requestAnimationFrame(() => {
      frame = 0
      const all: Spot = [Math.max(-1, Math.min(1, by.x)), Math.max(-1, Math.min(1, by.y))]
      by = { x: 0, y: 0 }
      say({ scroll: live?.pad && !mousing ? live.at : spot(start), by: all }, start.picture)
    })
  }
  function off() {
    clearTimeout(timer)
    mode = down.size ? "off" : ""
  }

  const pressed = (e: PointerEvent) => {
    const mouse = e.pointerType === "mouse"
    if (mouse && e.button !== 0 && e.button !== 2) return
    mousing = mouse
    if (mouse && live) {
      live.pressed()
      if (live.steer.held) return
      box.setPointerCapture?.(e.pointerId)
      const right = e.button === 2
      return live.steer.press(spot({ x: e.clientX, y: e.clientY }), { right, times: count({ at: e.timeStamp, x: e.clientX, y: e.clientY, right }), with: withHeld(e) })
    }
    box.setPointerCapture?.(e.pointerId)
    down.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (down.size === 1) {
      start = { x: e.clientX, y: e.clientY, at: e.timeStamp, picture: number() }
      last = start
      mode = ""
      if (live?.pad) {
        timed = e.timeStamp
        twice = e.timeStamp - tapped < AGAIN
        timer = setTimeout(() => { hold(twice ? 2 : 1); navigator.vibrate?.(10) }, HOLD)
      } else if (!mouse) timer = setTimeout(() => { mode = "drag"; navigator.vibrate?.(10) }, HOLD)
    } else if (down.size === 2 && mode !== "off") {
      clearTimeout(timer)
      if (mode === "held") live!.steer.lift(live!.at)
      mode = live?.pad ? "asks" : "two"
      grip = { ...two(), scale, dx, dy }
    } else off()
  }
  const moved = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && live) {
      if (live.steer.held || live.hovers()) live.steer.move(spot({ x: e.clientX, y: e.clientY }))
      return
    }
    if (!down.has(e.pointerId)) return
    down.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (mode === "off") return
    if (mode === "asks" && down.size === 2) {
      const now = two(), was = grip!, far = Math.hypot(now.x - was.x, now.y - was.y)
      if (Math.abs(now.gap - was.gap) > PINCH) mode = "two"
      else if (far > MOVED) (mode = "scroll"), (last = { x: now.x, y: now.y })
      return
    }
    if (live?.pad && mode === "scroll") {
      if (down.size !== 2) return
      const now = two()
      scrolled({ x: last.x - now.x, y: last.y - now.y })
      return void (last = { x: now.x, y: now.y })
    }
    if (live?.pad && mode !== "two") {
      if (!mode && Math.hypot(e.clientX - start.x, e.clientY - start.y) <= MOVED) return
      clearTimeout(timer)
      if (!mode && twice) hold()
      mode ||= "point"
      const ms = e.timeStamp - timed
      pointTo(padStep(e.clientX - last.x, ms), padStep(e.clientY - last.y, ms))
      timed = e.timeStamp
      return void (last = { x: e.clientX, y: e.clientY })
    }
    if (mode === "two") {
      if (down.size !== 2) return
      const now = two(), was = grip!
      scale = Math.min(MOST, Math.max(1, (was.scale * now.gap) / was.gap))
      dx = now.x - ((was.x - was.dx) * scale) / was.scale
      dy = now.y - ((was.y - was.dy) * scale) / was.scale
      return place()
    }
    const mouse = e.pointerType === "mouse"
    if (!mode && Math.hypot(e.clientX - start.x, e.clientY - start.y) > (mouse ? MOVED / 2 : MOVED)) {
      clearTimeout(timer)
      mode = mouse ? "drag" : "scroll"
    }
    if (mode === "scroll") scrolled({ x: last.x - e.clientX, y: last.y - e.clientY })
    last = { x: e.clientX, y: e.clientY }
  }
  const lifted = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && live) return live.steer.lift(spot({ x: e.clientX, y: e.clientY }))
    clearTimeout(timer)
    if (!down.delete(e.pointerId)) return
    if (live?.pad) {
      const tap = !mode || mode === "asks"
      if (mode === "held") live.steer.lift(live.at)
      if (tap) {
        live.steer.press(live.at, { right: mode === "asks", times: !mode && twice ? 2 : 1 })
        live.steer.lift(live.at)
      }
      tapped = !mode && !twice ? e.timeStamp : 0
      return void (mode = down.size ? "off" : "")
    }
    if (mode === "two" || mode === "off") return void (!down.size && (mode = ""))
    const at = spot(start), far = Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVED / 2
    if (mode === "drag") say(far ? { drag: at, to: spot({ x: e.clientX, y: e.clientY }) } : { hold: at }, start.picture)
    else if (!mode && e.button === 2) say({ hold: at }, start.picture)
    else if (!mode) {
      const again = e.timeStamp - tapped < AGAIN
      tapped = again ? 0 : e.timeStamp
      say(again ? { tap: at, again: true } : { tap: at }, start.picture)
    }
    mode = ""
  }
  const broken = (e: PointerEvent) => {
    if (live?.steer.held) live.steer.leave()
    off()
    down.delete(e.pointerId)
    if (!down.size) mode = ""
  }
  const wheeled = (e: WheelEvent) => {
    e.preventDefault()
    mousing = true
    if (down.size) return
    start = { x: e.clientX, y: e.clientY, at: e.timeStamp, picture: number() }
    scrolled({ x: e.deltaX, y: e.deltaY })
  }
  const menu = (e: Event) => e.preventDefault()
  const left = (e: PointerEvent) => e.pointerType === "mouse" && live && !live.steer.held && live.steer.leave()
  // The typing would leave its field with the press.
  const keeps = (e: MouseEvent) => mousing && e.preventDefault()
  const turned = () => {
    off()
    scale = 1
    dx = dy = 0
    canvas.style.transform = ""
    pointer()
  }

  pointer()
  if (live) {
    box.addEventListener("pointerleave", left)
    box.addEventListener("mousedown", keeps)
  }
  box.addEventListener("pointerdown", pressed)
  box.addEventListener("pointermove", moved)
  box.addEventListener("pointerup", lifted)
  box.addEventListener("pointercancel", broken)
  box.addEventListener("wheel", wheeled, { passive: false })
  box.addEventListener("contextmenu", menu)
  window.addEventListener("resize", turned)
  return () => {
    off()
    cancelAnimationFrame(frame)
    live?.steer.leave()
    box.removeEventListener("pointerleave", left)
    box.removeEventListener("mousedown", keeps)
    canvas.style.transform = ""
    box.removeEventListener("pointerdown", pressed)
    box.removeEventListener("pointermove", moved)
    box.removeEventListener("pointerup", lifted)
    box.removeEventListener("pointercancel", broken)
    box.removeEventListener("wheel", wheeled)
    box.removeEventListener("contextmenu", menu)
    window.removeEventListener("resize", turned)
  }
}

export function keyboard(field: HTMLTextAreaElement, say: (keys: { back?: number; words?: string; key?: string }) => void, own?: { paste(text: string): void; copied(): void; read(): void; all(): boolean }) {
  const pad = "\u200b".repeat(4) // something to delete
  let had = pad, composing = false, pasting: ReturnType<typeof setTimeout> | undefined
  // By whole signs: the Mac deletes a family or a flag with one backspace.
  const signs = new Intl.Segmenter()
  const parts = (text: string) => Array.from(signs.segment(text), (one) => one.segment)
  const reset = () => {
    field.value = had = pad
    field.setSelectionRange(pad.length, pad.length)
  }
  const look = () => {
    if (composing) return
    const now = parts(field.value), was = parts(had)
    let same = 0
    while (same < was.length && same < now.length && was[same] === now[same]) same++
    const back = was.length - same, words = now.slice(same).join("")
    had = field.value
    if (words.endsWith("\n")) {
      if (back || words.length > 1) say({ back, words: words.slice(0, -1) })
      say({ key: "Return" })
      return reset()
    }
    if (back || words) say({ ...(back && { back }), ...(words && { words }) })
    if (now.length < 2) reset()
  }
  const starts = () => (composing = true)
  const ends = () => ((composing = false), look())
  const down = (event: KeyboardEvent) => {
    const key = shortcut(event, MAC)
    if (!key || !own) return
    if (key === "cmd+v" || key === "ctrl+v") { // comes as a paste, with this browser's own clipboard
      clearTimeout(pasting)
      // With the keyboard given to the page, a browser may leave the paste out.
      if (own.all()) pasting = setTimeout(() => ((pasting = undefined), own.read()), PASTES)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (key === LEAVES && !own.all()) return field.blur()
    say({ key })
    if (key === "cmd+c" || key === "cmd+x") own.copied()
  }
  const pasted = (event: ClipboardEvent) => {
    if (!own) return
    event.preventDefault()
    if (own.all() && !pasting) return // read already
    clearTimeout(pasting)
    pasting = undefined
    const text = event.clipboardData?.getData("text/plain")
    if (text) own.paste(text)
    else say({ key: "cmd+v" })
  }
  field.addEventListener("keydown", down)
  field.addEventListener("paste", pasted)
  field.addEventListener("compositionstart", starts)
  field.addEventListener("compositionend", ends)
  field.addEventListener("input", look)
  field.addEventListener("focus", reset)
  reset()
  return () => {
    clearTimeout(pasting)
    field.removeEventListener("keydown", down)
    field.removeEventListener("paste", pasted)
    field.removeEventListener("compositionstart", starts)
    field.removeEventListener("compositionend", ends)
    field.removeEventListener("input", look)
    field.removeEventListener("focus", reset)
  }
}
