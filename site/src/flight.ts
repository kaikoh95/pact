import { curve, mix } from "./journey/path.ts"
const TIME = .6, OFF = 5
const FEET = { fire: .95, water: .81, grass: .95 }
const MOST = { film: 72, faqs: 72, signup: 64 }
const DEEP = { film: 5, faqs: 16, signup: 13 }
export function createFlight({ circle, flyer, line, after, above, still, kind, out }) {
  const round = circle.parentElement, pen = line.getContext("2d")
  let place = "home", flight = null, frame = 0, last = 0, at = null, away = false, drawing = 0, seatAgain = false, read = null
  const middle = r => [r.left + r.width / 2, r.top + r.height / 2]
  const home = () => { const r = circle.getBoundingClientRect(); return [...middle(r), r.width, Number(getComputedStyle(circle).opacity)] }
  function seat(name, time) {
    const box = read(time), text = above[name].getBoundingClientRect(), left = a => Math.max(2, box.left - a * .3)
    let a = Math.min(flyer.offsetWidth, MOST[name])
    if (name === "film" && text.right > left(a) && text.left < left(a) + a) a = Math.min(a, box.top + DEEP.film - text.bottom - 1)
    const x = left(a)
    let y = Math.min(box.top - OFF - a * FEET[kind()], box.top + DEEP[name] - a)
    if (text.right > x && text.left < x + a) y = Math.max(y, Math.min(text.bottom + 1, box.top + DEEP[name] - a))
    return [x + a / 2, y + a / 2, a, 1]
  }
  let goal = null
  const end = time => goal = place === "home" ? home() : read(time) ? seat(place, time) : goal ?? at
  function put([x, y, size, solid]) {
    at = [x, y, size, solid]
    flyer.style.opacity = solid
    const a = flyer.offsetWidth, base = flight ? { left: 0, top: 0 } : after.getBoundingClientRect()
    flyer.classList.toggle("flying", !!flight)
    flyer.style.transform = `translate(${x - size / 2 - base.left}px, ${y - size / 2 - base.top}px) scale(${size / a})`
  }
  const via = (a, b, side) => { const [dx, dy] = [b[0] - a[0], b[1] - a[1]], bow = .12 * side; return [(a[0] + b[0]) / 2 + dy * bow, (a[1] + b[1]) / 2 - dx * bow] }
  function step(time) {
    frame = 0
    const dt = Math.min(last ? (time - last) / 1000 : 1 / 60, .05); last = time
    const f = flight, to = end(time)
    if (!f.side) { const L = Math.hypot(to[0] - at[0], to[1] - at[1]) || 1; f.pace = Math.min(3, f.speed / L); f.side = to[0] < at[0] ? 1 : -1 }
    f.k = Math.min(1, f.k + dt / TIME)
    const k = f.k, e = f.pace * (k ** 3 - 2 * k * k + k) + 3 * k * k - 2 * k ** 3
    f.now = f.pace * (3 * k * k - 4 * k + 1) + 6 * k - 6 * k * k
    if (k === 1) {
      flight = null; last = 0
      if (place === "home") return settle()
      put(to)
    } else { const path = curve(f.from.slice(0, 2), via(f.from, to, f.side), to.slice(0, 2)), [x, y] = path.at(path.length * e); f.length = path.length; put([x, y, mix(f.from[2], to[2], e), mix(f.from[3], to[3], e)]); frame = requestAnimationFrame(step) }
    draw()
  }
  function settle() {
    cancelAnimationFrame(frame); frame = last = 0; flight = null
    if (!away) return
    away = false; out(false); flyer.hidden = line.hidden = true; flyer.classList.remove("flying"); round.classList.remove("out")
  }
  function draw() {
    if (!away) return
    const w = document.documentElement.clientWidth, h = line.clientHeight, sharp = Math.min(devicePixelRatio, 2), top = Math.min(scrollY, document.body.offsetHeight - h)
    if (line.width !== Math.round(w * sharp) || line.height !== Math.round(h * sharp)) { line.width = Math.round(w * sharp); line.height = Math.round(h * sharp) }
    line.style.transform = `translateY(${top}px)`
    const shift = scrollY - top, a = home(), b = middle(flyer.getBoundingClientRect()), path = curve(a.slice(0, 2), via(a, b, .8), b)
    pen.setTransform(sharp, 0, 0, sharp, 0, shift * sharp); pen.clearRect(0, -shift, w, h)
    const hue = getComputedStyle(document.documentElement).getPropertyValue("--pact"), ink = pen.createLinearGradient(a[0], a[1], b[0], b[1])
    ink.addColorStop(0, `rgb(${hue} / .12)`); ink.addColorStop(1, `rgb(${hue} / .95)`)
    pen.strokeStyle = ink; pen.lineCap = "round"; pen.beginPath()
    for (let u = 0; u <= 40; u++) { const [x, y] = path.at(path.length * u / 40); u ? pen.lineTo(x, y) : pen.moveTo(x, y) }
    for (const [wide, strong] of [[9, .2], [5, .3], [2.2, 1]]) { pen.lineWidth = wide; pen.globalAlpha = strong; pen.stroke() }
  }
  const redraw = () => { if (away && !flight && !drawing) drawing = requestAnimationFrame(time => { drawing = 0; if (!away || flight) return; if (seatAgain) { seatAgain = false; if (!read(time)) return; const want = seat(place, time), t = flyer.getBoundingClientRect(); if (Math.hypot(t.left + t.width / 2 - want[0], t.top + t.height / 2 - want[1]) > .5) put(want) } draw() }) }
  const reseat = () => { seatAgain = true; redraw() }
  addEventListener("scroll", redraw, { passive: true }); addEventListener("resize", reseat)
  new ResizeObserver(reseat).observe(after)
  function to(name, box) {
    if (away && !flight) { const r = flyer.getBoundingClientRect(); at = [...middle(r), r.width, 1] }
    place = name; read = box
    if (still()) return settle()
    if (!away) { if (name === "home") return; flyer.hidden = line.hidden = false; at = home(); away = true; out(true); round.classList.add("out") }
    flight = { from: at, k: 0, speed: flight ? flight.now * flight.length : 0, now: 0, length: 0 }
    put(at)
    if (!frame) frame = requestAnimationFrame(step)
  }
  return { to, again: () => to(place, read), stop: settle }
}
