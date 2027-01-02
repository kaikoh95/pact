// Each picture depends on its moment only. Places are in a frame of 1280 by 800, and the canvas is larger by SCALE, so
// that a film of 1280 across lies on the Mac's screen dot for dot.
import type { VideoSample } from "mediabunny"
import type { FilmPlan } from "../../../service/src/filming.ts"
import type { ChatLine, Scene } from "../../../service/src/weave.ts"
import { HUE, light } from "../../../site/src/journey/light.ts"
import { clamp, curve, mix, pop, smooth, soft, type Curve, type Point } from "../../../site/src/journey/path.ts"
import logoFile from "../../../site/public/assets/logo.webp?url"
import fontFile from "../../../site/public/assets/figtree.woff2?url"
import { ART, address } from "../light/draw.ts"
import { stand, tieAt, type Rect, type Stand, type Tie } from "../stage/geometry.ts"
import { STATES } from "../look/words.ts"
import { plain, tookWords, wrap } from "./words.ts"
import { broad, fitted, rows as rowsOf } from "./found.ts"

const SCALE = 1.125, w = 1280, h = 800
export const W = w * SCALE, H = h * SCALE
const INK = "#f6eeec", SOFT = "#bdb0b5", GOLD = "#f7b838"
const FAST = 1 / 30, CALM = 1 / 10
const FLIGHT = 0.5, EDGE = 14
const RISE = { fire: 0.4, water: 0.29, grass: 0.42 }

type Stop = { t: number; spot: Rect; stand: Stand; tie: Tie }

export async function openStage(plan: FilmPlan, level: (t: number) => number) {
  const canvas = new OffscreenCanvas(W, H), g = canvas.getContext("2d", { alpha: false })!
  const glass = document.createElement("canvas"), L = await light(glass, { art: ART[plan.kind], address })
  const font = new FontFace("Figtree", `url(${fontFile})`, { weight: "300 900" })
  document.fonts.add(await font.load())
  const logo = new Image()
  logo.src = logoFile
  await logo.decode()
  L.resize(w, h, SCALE)
  const hue = HUE[plan.kind], tint = (a: number) => `rgba(${hue.map((one) => Math.round(one * 255)).join()}, ${a})`
  const { kind } = plan

  const write = (words: string, x: number, y: number, size: number, o: { weight?: number; color?: string; align?: CanvasTextAlign; alpha?: number } = {}) => {
    if ((o.alpha ?? 1) < 0.004) return 0
    g.save()
    g.globalAlpha *= o.alpha ?? 1
    g.font = `${o.weight ?? 600} ${size}px Figtree`
    g.letterSpacing = size > 30 ? `${-size * 0.02}px` : "0px"
    g.fillStyle = o.color ?? INK
    g.textAlign = o.align ?? "center"
    g.fillText(words, x, y)
    const wide = g.measureText(words).width
    g.restore()
    return wide
  }
  const measure = (size: number, weight: number) => (words: string) => { g.font = `${weight} ${size}px Figtree`; g.letterSpacing = size > 30 ? `${-size * 0.02}px` : "0px"; return g.measureText(words).width }
  const pane = (x: number, y: number, wide: number, high: number, r: number, from: string, to: string, shadow = 40) => {
    const fill = g.createLinearGradient(0, y, 0, y + high)
    fill.addColorStop(0, from)
    fill.addColorStop(1, to)
    g.save()
    g.beginPath()
    g.roundRect(x, y, wide, high, r)
    g.shadowColor = "rgba(0, 0, 0, .55)"
    g.shadowBlur = shadow * SCALE
    g.shadowOffsetY = shadow * 0.4 * SCALE
    g.fillStyle = fill
    g.fill()
    g.shadowColor = "transparent"
    g.strokeStyle = "rgba(255, 255, 255, .14)"
    g.lineWidth = 1.5
    g.stroke()
    g.restore()
  }
  const faded = (alpha: number, draw: () => void) => {
    if (alpha < 0.004) return
    g.save()
    g.globalAlpha *= alpha
    draw()
    g.restore()
  }
  const glow = (x: number, y: number, r: number, strength: number) => {
    if (strength < 0.004) return
    const fill = g.createRadialGradient(x, y, 0, x, y, r)
    fill.addColorStop(0, tint(0.5 * strength))
    fill.addColorStop(1, tint(0))
    g.fillStyle = fill
    g.fillRect(x - r, y - r, 2 * r, 2 * r)
  }
  const disc = (x: number, y: number, r: number, alpha = 1) => faded(alpha, () => {
    if (r < 1) return
    const fill = g.createRadialGradient(x, y, 0, x, y, r)
    fill.addColorStop(0, "#fff")
    fill.addColorStop(1, "#fff1ea")
    g.beginPath()
    g.arc(x, y, r, 0, 7)
    g.fillStyle = fill
    g.fill()
    g.strokeStyle = tint(0.55)
    g.lineWidth = Math.max(1.5, r * 0.035)
    g.stroke()
  })
  const ripples = (x: number, y: number, r: number, strength: number) => {
    for (const k of [0, 1, 2]) faded(strength * (0.75 - k * 0.2), () => {
      g.beginPath()
      g.arc(x, y, r + 14 + k * 20 + strength * 30, 0, 7)
      g.strokeStyle = tint(1)
      g.lineWidth = 3
      g.stroke()
    })
  }
  const tick = (x: number, y: number, r: number) => {
    g.beginPath()
    g.arc(x, y, r, 0, 7)
    g.fillStyle = "#24502f"
    g.fill()
    g.beginPath()
    g.moveTo(x - r * 0.4, y + r * 0.04)
    g.lineTo(x - r * 0.08, y + r * 0.34)
    g.lineTo(x + r * 0.44, y - r * 0.28)
    g.strokeStyle = "#a5e8ad"
    g.lineWidth = r * 0.2
    g.lineCap = g.lineJoin = "round"
    g.stroke()
  }

  const blink = (t: number) => Math.max(0, 1 - Math.abs((t % 3.7) - 0.4) / 0.08) ** 0.6
  const pact = (t: number, x: number, y: number, size: number, since = -9, o: { alpha?: number; hide?: boolean; reach?: boolean } = {}) => {
    const g1 = t - since
    if (g1 <= 0) return
    const wobble = 0.1 * Math.exp(-9 * g1) * Math.sin(24 * g1)
    L.avatar(kind, x, y + size * RISE[kind] + Math.sin(t * 3) * size * 0.012, size * Math.max(pop(g1 * 1.2), 0.02), { sx: 1 + wobble, sy: 1 - wobble, sway: 0.7, blink: blink(t), alpha: o.alpha ?? 1, pose: o.hide ? "hide" : o.reach ? "reach" : undefined })
  }
  const fly = (path: Curve, t: number, t0: number, size: number) => {
    const p = (t - t0) / FLIGHT, head = smooth(p) * path.length, tail = smooth((p - 0.3) / 0.9) * path.length
    if (p <= 0 || p > 1.4) return
    if (head - tail > 2) L.ribbon(path, tail, head, kind, 9, { alpha: 1 - soft(p, 1, 1.35), drop: p < 0.5 })
    if (p < 0.4) {
      const k = smooth(p / 0.4), [x, y, dx, dy] = path.at(path.length * 0.1 * k), s = size * (1 - 0.8 * k)
      L.avatar(kind, x, y + s * RISE[kind], s, { along: Math.atan2(dy, dx), pull: 1 + 1.3 * k, heat: 0.8 * k, alpha: 1 - soft(k, 0.6, 1) })
    }
  }

  // The Mac's screen, as large as its shape allows, in each of its three places.
  const fit = (shape: number, cx: number, cy: number, wide: number, high: number): Rect => {
    const across = Math.min(wide, high * shape)
    return { x: cx - across / 2, y: cy - across / shape / 2, w: across, h: across / shape }
  }
  const small = (shape: number) => fit(shape, 640, 400, 450, 281)
  const talk = plan.chat, large = (shape: number) => talk ? fit(shape, 824, 376, 832, 640) : fit(shape, 640, 382, w / SCALE, h / SCALE)
  const aside = (shape: number) => fit(shape, 367, 436, 563, 352)
  const between = (a: Rect, b: Rect, k: number): Rect => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), w: mix(a.w, b.w, k), h: mix(a.h, b.h, k) })
  const mac = (at: Rect, picture: VideoSample | undefined, lit: number, alpha = 1) => faded(alpha, () => {
    const k = at.w / (w / SCALE), edge = EDGE * k
    g.save()
    g.beginPath()
    g.roundRect(at.x - edge, at.y - edge, at.w + 2 * edge, at.h + 2 * edge, 30 * k)
    g.shadowColor = "rgba(0, 0, 0, .8)"
    g.shadowBlur = 90
    g.shadowOffsetY = 36
    g.fillStyle = "#0c090a"
    g.fill()
    g.shadowColor = "transparent"
    g.strokeStyle = "#5b4c52"
    g.lineWidth = 1.5
    g.stroke()
    g.beginPath()
    g.roundRect(at.x, at.y, at.w, at.h, 16 * k)
    g.clip()
    g.fillStyle = "#151012"
    g.fillRect(at.x, at.y, at.w, at.h)
    if (picture && lit > 0) {
      g.globalAlpha *= lit
      picture.draw(g, at.x, at.y, at.w, at.h)
    }
    g.restore()
  })

  const films = plan.scenes.filter((scene) => scene.what === "film")
  const homeOf = (at: Rect) => ({ cx: at.x + at.w / 2, cy: at.y + 30, r: 27 })
  const routes = new Map<string, Stop[]>()
  function stopsOf(film: Scene, shape: number): Stop[] {
    const key = String(film.at), known = routes.get(key)
    if (known) return known
    const at = large(shape), home = homeOf(at), win = { w: at.w, h: at.h }, circle = { ...home, cx: home.cx - at.x, cy: home.cy - at.y }
    const solid = [{ x: circle.cx - circle.r, y: 2, w: 2 * circle.r, h: 2 * circle.r + 2 }]
    const stops: Stop[] = []
    for (const step of plan.steps) {
      if (!step.spot || step.at < film.at - 0.01 || step.at >= film.at + film.seconds) continue
      const [x, y, wide, high] = step.spot, spot = { x: x * win.w, y: y * win.h, w: wide * win.w, h: high * win.h }
      const beside = stand(win, spot, [], stops.at(-1)?.stand, solid)
      if (beside) stops.push({ t: step.at, spot, stand: beside, tie: tieAt(win, circle, beside, spot) })
    }
    routes.set(key, stops)
    return stops
  }

  const CHAT = { x: 24, y: 28, w: 344, h: 744 }, LINE = 25, FIELD = 62, MOST = 12
  const SENT = 0.3
  type Bubble = { one: ChatLine; rows: string[]; wide: number; high: number; shown: number }
  let bubbles: Bubble[] | undefined
  const bubblesOf = () => bubbles ??= (talk ?? []).map((one) => {
    let rows = wrap((one.who === "pact" ? plain(one.words) : [one.words]).join(" "), 236, measure(19, 550))
    if (rows.length > MOST) rows = [...rows.slice(0, MOST - 1), `${rows[MOST - 1]}…`]
    return { one, rows, wide: Math.max(0, ...rows.map(measure(19, 550))) + 34, high: rows.length * LINE + 24, shown: one.at + (one.typed && one.who === "you" ? one.long : 0) }
  }).filter((bubble) => bubble.rows.length)
  const isTalking = (one: ChatLine, t: number) => !one.typed && one.long > 0 && t >= one.at && t < one.at + one.long + 0.2
  const chatMoves = (t: number) => bubblesOf().some(({ one, shown }) => one.at > 0 && t >= one.at - 0.05 && t < Math.max(shown + SENT, one.at + one.long) + 0.3)

  function chat(t: number, alpha: number) {
    if (!talk || alpha < 0.004) return
    const { x, y, w: wide, h: high } = CHAT, field = y + high - FIELD - 14, left = x + 16, right = x + wide - 16
    const writing = bubblesOf().find(({ one, shown }) => one.typed && one.who === "you" && t >= one.at && t < shown && one.at > 0), talking = talk.findLast((one) => isTalking(one, t))
    faded(alpha, () => {
      pane(x, y, wide, high, 30, "#2a2029", "#221a22", 30)
      g.save()
      g.beginPath()
      g.roundRect(x + 1, y + 1, wide - 2, field - y - 11, [29, 29, 0, 0])
      g.clip()
      let bottom = field - 14
      for (const { one, rows, wide: across, high: tall, shown } of bubblesOf().toReversed()) {
        if (t < shown) continue
        const k = one.at ? smooth((t - shown) / SENT) : 1, top = bottom - tall * k, mine = one.who === "you", from = mine ? right - across : left
        if (bottom < y) break
        faded(k, () => {
          g.beginPath()
          g.roundRect(from, top, across, tall, mine ? [20, 20, 6, 20] : [20, 20, 20, 6])
          g.fillStyle = mine ? "#4a361c" : "#3a2f39"
          g.fill()
          const all = rows.join(" ").split(" ").length
          let word = 0
          rows.forEach((row, i) => {
            let at = from + 17
            for (const part of row.split(" ")) {
              const comes = one.at + (one.long * 0.88 * word++) / all
              write(part, at, top + 32 + i * LINE, 19, { weight: 550, align: "left", color: mine ? "#ffe0a3" : INK, alpha: one.typed || !one.long ? 1 : soft(t, comes - 0.05, comes + 0.2) })
              at += measure(19, 550)(`${part} `)
            }
          })
        })
        bottom = top - 10 * k
      }
      const fade = g.createLinearGradient(0, y, 0, y + 44)
      fade.addColorStop(0, "#2a2029")
      fade.addColorStop(1, "rgba(42, 32, 41, 0)")
      g.fillStyle = fade
      g.fillRect(x + 2, y + 2, wide - 4, 44)
      g.restore()

      g.beginPath()
      g.roundRect(x + 12, field, wide - 24, FIELD, FIELD / 2)
      g.fillStyle = "#352a33"
      g.fill()
      g.strokeStyle = writing || talking ? tint(0.7) : "rgba(255, 255, 255, .12)"
      g.lineWidth = 1.5
      g.stroke()
      const middle = field + FIELD / 2
      if (writing) {
        const letters = Array.from(writing.one.words.replace(/\s+/g, " ")), n = Math.ceil(letters.length * clamp((t - writing.one.at) / (writing.one.long * 0.88)))
        const words = letters.slice(0, n).join(""), long = measure(19, 550)(words), room = wide - 68
        g.save()
        g.beginPath()
        g.rect(x + 32, field, room + 6, FIELD)
        g.clip()
        write(words, x + 34 - Math.max(0, long - room), middle + 7, 19, { weight: 550, align: "left" })
        g.fillStyle = GOLD
        g.fillRect(x + 36 + Math.min(long, room), middle - 12, 2.5, 24)
        g.restore()
      } else if (talking) {
        for (let i = 0; i < 27; i++) {
          const d = Math.abs(i - 13) / 13, loud = 6 + 34 * level(t - d * 0.1) * (1 - d * 0.8) * (0.55 + 0.45 * Math.abs(Math.sin(t * 9 + i * 1.7)))
          g.beginPath()
          g.roundRect(x + wide / 2 - 133 + i * 10, middle - loud / 2, 6, loud, 3)
          g.fillStyle = talking.who === "you" ? GOLD : tint(1)
          g.fill()
        }
      } else write(`Tell ${plan.pact} more`, x + 34, middle + 7, 19, { weight: 550, align: "left", color: SOFT })
    })
  }

  /** What is said or typed while nothing of the screen was filmed: the Mac stays, with its last picture. */
  function betweenFilms(t: number, picture: VideoSample | undefined, shape: number) {
    const at = large(shape), home = homeOf(at), v = level(t) * (talk?.some((one) => isTalking(one, t)) ? 1 : 0)
    mac(at, picture, 1)
    glow(home.cx, home.cy, home.r * 2.4, v * 0.8)
    disc(home.cx, home.cy, home.r)
    pact(t, home.cx, home.cy, home.r * 1.8 * (1 + v * 0.05))
  }

  function opening(t: number, alpha: number, y: number, r: number, since: number) {
    const v = plan.scenes.some((scene) => scene.what === "said" && t >= scene.at && t < scene.at + scene.seconds) ? level(t) : 0
    faded(alpha, () => {
      glow(640, y, r * (2.1 + v * 0.8), 0.45 + v * 0.5)
      ripples(640, y, r, v)
    })
    disc(640, y, r * pop((t - since) * 1.1) * (1 + v * 0.035), alpha)
    pact(t, 640, y, r * 1.81 * (1 + v * 0.05), since + 0.1, { alpha })
  }

  function said(scene: Extract<Scene, { what: "said" }>, t: number, alpha: number) {
    const into = t - scene.at, n = Math.max(0, scene.lines.findLastIndex((line) => line.at <= into + 0.05)), line = scene.lines[n]
    if (!line) return
    const until = scene.lines[n + 1]?.at ?? scene.seconds, long = Math.min(until - line.at, 0.5 + line.words.length * 0.065)
    write(line.who === "You" ? "You, on a call" : line.who, 640, 500, 21, { weight: 550, color: SOFT, alpha })
    let size = 50, rows = wrap(line.words, 980, measure(size, 700))
    while (rows.length * size * 1.2 > 150 && size > 24) rows = wrap(line.words, 980, measure((size -= 2), 700))
    const most = Math.floor(160 / (size * 1.2))
    if (rows.length > most) rows = [...rows.slice(0, most - 1), `${rows[most - 1]}…`]
    const all = rows.join(" ").split(" ").length
    let word = 0
    rows.forEach((row, i) => {
      const wide = measure(size, 700)
      let x = 640 - wide(row) / 2
      for (const one of row.split(" ")) {
        const k = soft(into, line.at + (long * 0.88 * word) / all - 0.05, line.at + (long * 0.88 * word) / all + 0.2)
        write(one, x, 556 + i * size * 1.2 + (1 - k) * 12, size, { weight: 700, align: "left", alpha: alpha * k })
        x += wide(`${one} `)
        word++
      }
    })
    faded(alpha, () => {
      const fill = g.createLinearGradient(0, 690, 0, 760)
      fill.addColorStop(0, "#ffc95c")
      fill.addColorStop(1, tint(1))
      g.fillStyle = fill
      for (let i = 0; i < 31; i++) {
        const d = Math.abs(i - 15) / 15, high = 7 + 58 * level(t - d * 0.1) * (1 - d * 0.8) * (0.55 + 0.45 * Math.abs(Math.sin(t * 9 + i * 1.7)))
        g.beginPath()
        g.roundRect(426 + i * 14, 728 - high / 2, 7, high, 3.5)
        g.fill()
      }
    })
  }

  function typed(scene: Extract<Scene, { what: "typed" }>, t: number, alpha: number) {
    const into = t - scene.at, begins = 0.65, ends = scene.seconds - 1, come = soft(into, 0.2, 0.6)
    const letters = Array.from(scene.words.replace(/\s+/g, " ")), n = Math.round(letters.length * clamp((into - begins) / (ends - begins)))
    let size = 29, rows = wrap(letters.join(""), 560, measure(size, 550))
    while (rows.length * size * 1.3 > 150 && size > 18) rows = wrap(letters.join(""), 560, measure((size -= 1), 550))
    const most = Math.floor(160 / (size * 1.3)), shown = rows.slice(0, most), high = Math.max(84, shown.length * size * 1.3 + 44), y = 470 + (1 - come) * 26
    faded(alpha * come, () => {
      pane(290, y, 700, high, 42, "#352a33", "#271f28")
      let left = n, caret: [number, number] = [326, y + high / 2]
      shown.forEach((row, i) => {
        const part = Array.from(row).slice(0, Math.max(0, left)).join(""), line = y + high / 2 + (i - (shown.length - 1) / 2) * size * 1.3
        const wide = write(part, 326, line + size * 0.34, size, { weight: 550, align: "left" })
        if (left >= 0) caret = [326 + wide + 4, line]
        left -= Array.from(row).length + 1
      })
      if (t % 1 < 0.55 || (into > begins && into < ends)) {
        g.fillStyle = GOLD
        g.fillRect(caret[0], caret[1] - size * 0.55, 3, size * 1.1)
      }
      const press = 31 * (1 - 0.14 * soft(into, ends + 0.25, ends + 0.35) * (1 - soft(into, ends + 0.4, ends + 0.55))), fill = g.createLinearGradient(0, y + high / 2 - 31, 0, y + high / 2 + 31)
      fill.addColorStop(0, "#ffe2a6")
      fill.addColorStop(1, "#ffc95c")
      g.beginPath()
      g.arc(948, y + high / 2, press, 0, 7)
      g.fillStyle = fill
      g.fill()
      g.save()
      g.translate(948, y + high / 2)
      g.beginPath()
      for (const [a, b] of [[[0, 9], [0, -9]], [[-7, -2], [0, -9]], [[7, -2], [0, -9]]] as [Point, Point][]) { g.moveTo(...a); g.lineTo(...b) }
      g.strokeStyle = "#2b2524"
      g.lineWidth = 2.8
      g.lineCap = "round"
      g.stroke()
      g.restore()
    })
  }

  const jump = 0.95
  function reach(scene: Scene, t: number, picture: VideoSample | undefined, shape: number) {
    const into = t - scene.at, rise = smooth(into / 0.8), grow = smooth((into - scene.seconds + 0.75) / 0.75), at = between(small(shape), large(shape), grow)
    at.y += (1 - rise) * 90
    mac(at, picture, soft(into, 1.5, 1.9), rise)
    const words = rise * (1 - soft(into, scene.seconds - 0.8, scene.seconds - 0.45))
    write(into > 1.75 ? "Connected to" : "Connecting to", 640, 606 + (1 - rise) * 40, 21, { weight: 550, color: SOFT, alpha: words })
    write(plan.mac, 640, 648 + (1 - rise) * 40, 38, { weight: 700, alpha: words })
    const middle: Point = [at.x + at.w / 2, at.y + at.h / 2], hit = into - jump - FLIGHT * 0.9
    if (into < jump + 0.25) {
      const lift = soft(into, -0.1, 0.6), y = mix(280, 118, lift), r = mix(138, 82, lift)
      glow(640, y, r * 2.1, 0.45 * (1 - soft(into, jump, jump + 0.25)))
      disc(640, y, r, 1 - soft(into, jump, jump + 0.25))
      if (into < jump) pact(t, 640, y, r * 1.81)
    }
    fly(curve([640, 118], [760, 190], [700, 300], [640, 384]), t, scene.at + jump, 150)
    if (hit > 0 && hit < 1) {
      glow(...middle, 190, (1 - hit) * 0.9)
      faded((1 - hit) * 0.9, () => { g.beginPath(); g.arc(...middle, 20 + hit * 190, 0, 7); g.strokeStyle = tint(1); g.lineWidth = 5; g.stroke() })
    }
    if (into > jump + FLIGHT * 0.7) {
      const k = soft(into, scene.seconds - 0.5, scene.seconds), home = homeOf(at)
      disc(home.cx, home.cy, home.r, soft(k, 0.7, 1))
      pact(t, mix(middle[0], home.cx, k), mix(middle[1], home.cy, k), mix(104, home.r * 1.8, k), scene.at + jump + FLIGHT * 0.7)
    }
  }

  /** True while something but the film itself moves. */
  function working(scene: Scene, t: number, picture: VideoSample | undefined, shape: number): boolean {
    const at = large(shape), stops = stopsOf(scene, shape), home = homeOf(at), ends = scene.at + scene.seconds
    mac(at, picture, 1)
    const n = plan.steps.findLastIndex((step) => step.at <= t + 0.01 && step.at >= scene.at - 0.01), step = plan.steps[n]
    const i = stops.findLastIndex((stop) => stop.t <= t), stop = stops[i], last = stops[i - 1]
    // It goes home once a step that is nowhere on the screen begins, and before the film ends.
    const left = stop && Math.min(...plan.steps.filter((one) => one.at > stop.t + 0.01 && !one.spot).map((one) => one.at), ends - 0.75)
    const gone = left !== undefined && t >= left, settled = gone ? t > left + FLIGHT * 1.4 : !stop || t > stop.t + FLIGHT * 1.4
    const isHome = !stop || gone, near = !stop ? 1 : gone ? soft(t, left + FLIGHT * 0.5, left + FLIGHT) : last && last.t > stop.t - 9 ? 0 : 1 - soft(t, stop.t, stop.t + 0.3)
    disc(home.cx, home.cy, home.r, mix(0.5, 1, near))
    const from: Point = [home.cx, home.cy], point = (one: Stop): Point => [at.x + one.stand.cx, at.y + one.stand.cy]
    const cameHome = last && plan.steps.some((one) => one.at > last.t + 0.01 && one.at < stop!.t - 0.01 && !one.spot), before = last && !cameHome ? last : undefined
    if (isHome && (!stop || t > left! + FLIGHT * 0.7)) pact(t, home.cx, home.cy, home.r * 1.8, stop ? left! + FLIGHT * 0.7 : -9, { hide: step?.who === "you" })
    if (stop) {
      const to = point(stop), was = before ? point(before) : from, k = smooth((t - stop.t) / (FLIGHT * 1.35)), back = gone ? smooth((t - left!) / (FLIGHT * 1.35)) : 0
      const dots = Array.from({ length: 15 }, (_, j): Point => {
        const b = stop.tie.path.at((stop.tie.to * j) / 14), a = before ? before.tie.path.at((before.tie.to * j) / 14) : b
        return [at.x + mix(a[0], b[0], k), at.y + mix(a[1], b[1], k)]
      })
      if (stop.tie.to > 8 && back < 1) {
        const tie = settled && !gone ? tied(stop, dots) : curve(...dots), shown = tie.length * (before ? 1 : k) * (1 - back)
        if (shown > 4) L.ribbon(tie, 0, shown, `${kind}-line`, 2.2, { even: 1 })
      }
      const old = (before ?? stop).spot, box = [mix(old.x, stop.spot.x, k), mix(old.y, stop.spot.y, k), mix(old.w, stop.spot.w, k), mix(old.h, stop.spot.h, k)] as const
      L.ring(at.x + box[0], at.y + box[1], box[2], box[3], Math.min(box[3] / 2, 14), before ? 1.08 : Math.max(0.02, k * 1.08), 1 - back, hue)
      const size = 66
      if (!gone) {
        fly(curve(was, [(was[0] + to[0]) / 2 + 40, Math.max(at.y + 8, Math.min(was[1], to[1]) + Math.abs(to[1] - was[1]) * 0.3 - 16)], to), t, stop.t, before ? size : home.r * 1.8)
        pact(t, ...to, size, stop.t + FLIGHT * 0.7, { reach: kind === "fire" && (stop.stand.side === "right" || stop.stand.side === "below") })
      } else fly(curve(to, [to[0] + 40, mix(to[1], from[1], 0.6)], from), t, left!, size)
    }
    if (step) {
      const next = plan.steps[n + 1]?.at ?? ends, finished = t > Math.min(next, ends) - 0.45 && next - step.at > 0.9, who = step.who === "pact" ? "" : step.who === "you" ? "You: " : "Someone you let in: "
      const rows = wrap(`${who}${step.words}`, Math.min(820, at.w - 78), measure(21, 600)), words = rows.length > 1 ? `${rows[0]}…` : rows[0]!, wide = measure(21, 600)(words) + 78, side = at.x + at.w / 2 - wide / 2, low = talk ? at.y + at.h + 34 : 742
      faded(soft(t, scene.at, scene.at + 0.3) * (1 - soft(t, ends - 0.3, ends)), () => {
        pane(side, low, wide, 48, 24, "#3a2e38", "#2a212b", 20)
        if (finished) tick(side + 32, low + 24, 14)
        else { g.beginPath(); g.arc(side + 32, low + 24, 7 + 1.5 * Math.sin(t * 6), 0, 7); g.fillStyle = GOLD; g.fill() }
        write(words, side + 56, low + 31, 21, { align: "left" })
      })
    }
    return !settled || t > ends - 0.9 || t < scene.at + 0.4
  }
  const ties = new WeakMap<Stop, Curve>()
  const tied = (stop: Stop, dots: Point[]) => { const known = ties.get(stop) ?? curve(...dots); ties.set(stop, known); return known }

  const texts = plan.result ? plain(plan.result) : []
  const WIDE = 860
  const laid = plan.found && rowsOf(plan.found, plan.went, (broad(plan.found) ? WIDE : 640) - 76, { g, write, measure, tick })
  const blocks = laid?.rows.length ? laid : undefined
  const wider = !!blocks && broad(plan.found!)
  function result(scene: Scene, t: number, picture: VideoSample | undefined, shape: number, alpha: number) {
    const into = t - scene.at, k = smooth(into / 0.9), come = smooth((into - 0.25) / 0.8), v = level(t)
    // A wide result takes the Mac's room: its picture steps further aside and fades.
    const to = wider ? fit(shape, 190, 500, 330, 220) : aside(shape), px = wider ? 190 : 330, py = wider ? 200 : 130
    mac(between(large(shape), to, k), picture, 1, alpha * (wider ? 1 - 0.45 * k : 1))
    glow(px, py, 150 + v * 40, alpha * come * (0.3 + v * 0.5))
    disc(px, py, 66 * pop((into - 0.2) * 1.2) * (1 + v * 0.04), alpha)
    if (v > 0.05) faded(alpha * v * 0.7, () => { g.beginPath(); g.arc(px, py, 78 + v * 26, 0, 7); g.strokeStyle = tint(1); g.lineWidth = 3; g.stroke() })
    pact(t, px, py, 122 * (1 + v * 0.05), scene.at + 0.3, { alpha })
    faded(come * alpha, () => {
      const across = wider ? WIDE : 640, x = (wider ? 380 : 560) + (1 - come) * 90, inside = across - 76
      const heading = wrap(plan.title, inside - 4, measure(33, 700)).slice(0, 2)
      const card = (high: number) => {
        const y = Math.max(28, 400 - high / 2)
        pane(x, y, across, high, 34, "#3a2d37", "#271e29", 60)
        write(plan.pact, x + 38, y + 48, 20, { weight: 550, color: SOFT, align: "left" })
        heading.forEach((words, i) => write(words, x + 38, y + 88 + i * 40, 33, { weight: 700, align: "left" }))
        return y + 88 + (heading.length - 1) * 40
      }
      if (blocks) {
        const head = 100 + (heading.length - 1) * 40, most = 744 - head - 34
        const all = fitted(blocks, most)
        const { shown, high, cut } = all.cut ? fitted(blocks, most - 34) : all
        let line = card(head + high + (cut ? 34 : 0) + 30) + 12
        const between = Math.min(0.22, 2 / Math.max(1, shown.length))
        shown.forEach((row, i) => {
          const from = 0.9 + i * between, q = soft(into, from, from + 0.4)
          line += row.gap
          faded(q, () => row.draw(x + 38, line + (1 - q) * 12, soft(into, from + 0.2, from + 1.5)))
          line += row.high
        })
        if (cut) write(`The rest is in ${plan.pact}`, x + 38, line + 28, 18, { weight: 550, color: SOFT, align: "left" })
        return
      }
      const rows: { words: string; first: boolean }[] = []
      const room = Math.floor((470 - heading.length * 40) / 31)
      for (const one of texts) for (const [i, words] of wrap(one, 556, measure(22, 550)).entries()) rows.push({ words, first: i === 0 })
      const cut = rows.length > room, shown = cut ? rows.slice(0, room - 1) : rows
      let line = card(92 + heading.length * 40 + (shown.length ? 22 + shown.length * 31 + shown.filter((row) => row.first).length * 5 : 0) + (cut ? 34 : 0)) + 52, group = -1
      for (const row of shown) {
        if (row.first) { group++; line += 5 }
        const q = soft(into, 0.9 + group * 0.22, 1.3 + group * 0.22)
        write(row.words, x + 38, line + (1 - q) * 12, 22, { weight: 550, align: "left", alpha: q })
        line += 31
      }
      if (cut) write(`The rest is in ${plan.pact}`, x + 38, line + 8, 18, { weight: 550, color: SOFT, align: "left" })
    })
  }

  function ending(scene: Scene, t: number) {
    const z = t - scene.at - 0.25, out = soft(t, plan.seconds - 0.45, plan.seconds - 0.05), come = smooth(z / 0.6) * (1 - out), y = (1 - smooth(z / 0.7)) * 30
    glow(640, 350, 420, come * 0.5)
    const high = 150, across = (high * logo.width) / logo.height, word = measure(124, 800)("act"), x = 640 - (across + word - 4) / 2
    faded(come, () => {
      g.drawImage(logo, x, 262 + y, across, high)
      write("act", x + across - 4, 386 + y, 124, { weight: 800, align: "left" })
      const state = STATES[plan.state], took = tookWords(plan.took), wide = measure(21, 600)(`${state} ${took}`) + (plan.state === "done" ? 78 : 48), left = 640 - wide / 2
      faded(soft(z, 0.5, 0.95), () => {
        pane(left, 446, wide, 50, 25, "#3a2e38", "#2a212b", 20)
        if (plan.state === "done") tick(left + 32, 471, 14)
        const from = left + (plan.state === "done" ? 56 : 24), used = write(state, from, 478, 21, { align: "left" })
        write(took, from + used + measure(21, 600)(" "), 478, 21, { weight: 500, color: SOFT, align: "left" })
      })
    })
  }

  const back = g.createRadialGradient(640, 336, 0, 640, 336, 900)
  back.addColorStop(0, "#3a2630")
  back.addColorStop(0.62, "#1d1619")
  back.addColorStop(1, "#151012")

  return {
    canvas,
    /** Draws a moment and says how long it may stand. */
    draw(t: number, picture: VideoSample | undefined, shape: number): number {
      g.setTransform(SCALE, 0, 0, SCALE, 0, 0)
      g.imageSmoothingQuality = "high"
      g.fillStyle = back
      g.fillRect(0, 0, w, h)
      L.begin(t, { x: w / 2, y: h / 2, zoom: 1 }, true)
      const n = Math.max(0, plan.scenes.findLastIndex((scene) => scene.at <= t + 0.001)), scene = plan.scenes[n]!, next = plan.scenes[n + 1], before = plan.scenes[n - 1]
      const ends = scene.at + scene.seconds, leaving = 1 - soft(t, ends - 0.35, ends)
      let moving = true
      const connected = plan.scenes.slice(0, n).some((one) => one.what === "reach")
      if (scene.what === "said" && connected) moving = (betweenFilms(t, picture, shape), true)
      else if (scene.what === "typed" || scene.what === "said") {
        // On the way to the Mac the avatar stays, and only the words go.
        const stays = next?.what === "reach" || next?.what === "said"
        opening(t, stays ? 1 : leaving, 280, 138, before?.what === "said" ? -9 : scene.at)
        if (scene.what === "typed") typed(scene, t, leaving)
        else said(scene, t, leaving * soft(t, scene.at, scene.at + 0.3))
      } else if (scene.what === "reach") reach(scene, t, picture, shape)
      else if (scene.what === "film") moving = working(scene, t, picture, shape)
      else if (scene.what === "result") result(scene, t, picture, shape, leaving)
      else ending(scene, t)
      if (scene.what === "reach") chat(t, soft(t, ends - 0.5, ends))
      else if (scene.what === "film" || (scene.what === "said" && connected)) chat(t, 1)
      else if (scene.what === "result") chat(t, 1 - soft(t, scene.at, scene.at + 0.35))
      moving ||= chatMoves(t)
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.drawImage(glass, 0, 0)
      const film = films.find((one) => one.at > t + 0.001)
      const stop = Math.min(ends, film?.at ?? Infinity, ...plan.steps.filter((one) => one.at > t + 0.001).slice(0, 1).map((one) => one.at), ...(talk ?? []).filter((one) => one.at > t + 0.001).slice(0, 1).map((one) => one.at))
      return Math.max(0.01, Math.min(moving ? FAST : CALM, stop - t > 0.01 ? stop - t : FAST))
    },
  }
}
