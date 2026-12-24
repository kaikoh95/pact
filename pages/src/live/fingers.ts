// Fingers and the mouse on the live picture. One finger is the Mac: a tap presses, two taps are a double click, a stroke
// scrolls, holding and then moving drags, holding still is a right click. Two fingers zoom and move the picture, and the
// Mac never hears of them. A mouse is as on a Mac. Anything that breaks a gesture off leaves nothing pressed.
import type { Finger, Spot } from "../../../service/src/contract.ts"

const HOLD = 450 // ms down without moving, and it is a drag or a right click
const MOVED = 8 // px before a finger has moved. A mouse moves less by accident
const AGAIN = 300 // ms between the two taps of a double click
const MOST = 6 // times the picture can be made larger

type Point = { x: number; y: number }

/** `number` says which picture is showing as a gesture begins. Returns what takes it away again. */
export function fingers(box: HTMLElement, canvas: HTMLElement, number: () => number, say: (finger: Finger, picture: number) => void) {
  const down = new Map<number, Point>()
  let start = { x: 0, y: 0, at: 0, picture: 0 }, last: Point = start
  let mode: "" | "scroll" | "drag" | "two" | "off" = "", timer: ReturnType<typeof setTimeout> | undefined, tapped = 0
  let scale = 1, dx = 0, dy = 0, grip: { gap: number; x: number; y: number; scale: number; dx: number; dy: number } | undefined
  let by: Point = { x: 0, y: 0 }, frame = 0

  const within = (n: number) => Math.min(1, Math.max(0, n))
  function spot({ x, y }: Point): Spot {
    const r = canvas.getBoundingClientRect()
    return [within((x - r.left) / r.width), within((y - r.top) / r.height)]
  }
  function place() {
    const w = box.clientWidth, h = box.clientHeight
    scale = Math.min(MOST, Math.max(1, scale))
    dx = Math.min(0, Math.max(w - w * scale, dx))
    dy = Math.min(0, Math.max(h - h * scale, dy))
    canvas.style.transform = `translate(${dx}px,${dy}px) scale(${scale})`
  }
  function two() {
    const [a, b] = [...down.values()] as [Point, Point], r = box.getBoundingClientRect()
    return { gap: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top }
  }
  const scrolled = (moved: Point) => {
    const r = canvas.getBoundingClientRect()
    by.x += moved.x / r.width
    by.y += moved.y / r.height
    // Once for each picture the screen draws, not for each event.
    frame ||= requestAnimationFrame(() => {
      frame = 0
      const all: Spot = [Math.max(-1, Math.min(1, by.x)), Math.max(-1, Math.min(1, by.y))]
      by = { x: 0, y: 0 }
      say({ scroll: spot(start), by: all }, start.picture)
    })
  }
  /** What is under way is forgotten: nothing comes of it. */
  function off() {
    clearTimeout(timer)
    mode = down.size ? "off" : ""
  }

  const pressed = (e: PointerEvent) => {
    const mouse = e.pointerType === "mouse"
    if (mouse && e.button !== 0 && e.button !== 2) return
    box.setPointerCapture?.(e.pointerId)
    down.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (down.size === 1) {
      start = { x: e.clientX, y: e.clientY, at: e.timeStamp, picture: number() }
      last = start
      mode = ""
      if (!mouse) timer = setTimeout(() => { mode = "drag"; navigator.vibrate?.(10) }, HOLD)
    } else if (down.size === 2 && mode !== "off") {
      clearTimeout(timer)
      mode = "two"
      grip = { ...two(), scale, dx, dy }
    } else off()
  }
  const moved = (e: PointerEvent) => {
    if (!down.has(e.pointerId)) return
    down.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (mode === "off") return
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
    clearTimeout(timer)
    if (!down.delete(e.pointerId)) return
    if (mode === "two" || mode === "off") return void (!down.size && (mode = ""))
    const at = spot(start), far = Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVED / 2
    if (mode === "drag") say(far ? { drag: at, to: spot({ x: e.clientX, y: e.clientY }) } : { hold: at }, start.picture)
    else if (!mode && e.button === 2) say({ hold: at }, start.picture)
    else if (!mode) {
      const again = e.timeStamp - tapped < AGAIN
      tapped = again ? 0 : e.timeStamp
      // The first has pressed already: the second is only the second click.
      say(again ? { tap: at, again: true } : { tap: at }, start.picture)
    }
    mode = ""
  }
  const broken = (e: PointerEvent) => {
    off()
    down.delete(e.pointerId)
    if (!down.size) mode = ""
  }
  const wheeled = (e: WheelEvent) => {
    e.preventDefault()
    if (down.size) return
    start = { x: e.clientX, y: e.clientY, at: e.timeStamp, picture: number() }
    scrolled({ x: e.deltaX, y: e.deltaY })
  }
  const menu = (e: Event) => e.preventDefault()
  // The phone was turned, or the window changed: a finger that is down no longer points where it did.
  const turned = () => {
    off()
    scale = 1
    dx = dy = 0
    canvas.style.transform = ""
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

/** The phone's keyboard: what changed in a hidden field is sent, so that corrections, dictation and other alphabets
 *  come out right. */
export function keyboard(field: HTMLTextAreaElement, say: (keys: { back?: number; words?: string; key?: "Return" }) => void) {
  const pad = "\u200b".repeat(4) // something to delete
  let had = pad, composing = false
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
  field.addEventListener("compositionstart", starts)
  field.addEventListener("compositionend", ends)
  field.addEventListener("input", look)
  field.addEventListener("focus", reset)
  reset()
  return () => {
    field.removeEventListener("compositionstart", starts)
    field.removeEventListener("compositionend", ends)
    field.removeEventListener("input", look)
    field.removeEventListener("focus", reset)
  }
}
