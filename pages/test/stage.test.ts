import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import react from "@vitejs/plugin-react"
import { after, before, describe, test } from "node:test"
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright"
import { build, createServer, type ViteDevServer } from "vite"
import type { Question, Stage } from "../../service/src/contract.ts"
import { spots, standIn, type StandIn } from "./stand-in.ts"
import { lively, pose } from "../src/light/pose.ts"
import { clickable, lineWords, look, presence, start, type Event as Happened } from "../src/stage/presence.ts"
import { askAt, barAt, cardAt, circleAt, meets, pillAt, stand, targetAt, tieAt, yields, type Rect, before as cameFrom } from "../src/stage/geometry.ts"

// ---------- The avatar in its round window: what each mood looks like ----------

test("resting is asleep, whenever it is looked at", () => {
  for (const now of [0, 3.7, 100, 12345.6]) {
    const p = pose("resting", now)
    assert.equal(p.as, "feeling")
    assert.ok(p.as === "feeling" && p.s >= 13 && p.s <= 17, `second ${now}`)
  }
})

test("working holds the light, asking looks up, and neither dozes off", () => {
  for (const now of [0, 6.9, 100, 5000.2]) {
    const working = pose("working", now), asking = pose("asking", now)
    assert.ok(working.as === "feeling" && working.s >= 0.5 && working.s <= 7)
    assert.ok(asking.as === "feeling" && asking.s >= 8 && asking.s <= 11.8)
  }
})

test("eyes shut covers them, pleased hops once, away is not there", () => {
  assert.deepEqual(pose("eyes shut", 3), { as: "hiding" })
  assert.deepEqual(pose("pleased", 3), { as: "pleased" })
  assert.deepEqual(pose("away", 3), { as: "gone" })
})

test("only work goes on moving: the rest settles and holds still", () => {
  assert.ok(lively("working", 3600))
  assert.ok(!lively("resting", 0) && !lively("away", 0))
  assert.ok(lively("asking", 2) && !lively("asking", 7))
  assert.ok(lively("eyes shut", 1) && !lively("eyes shut", 3))
  assert.ok(lively("pleased", 0.5) && !lively("pleased", 3))
})

// ---------- Where everything stands ----------

const WINDOWS = [{ w: 1280, h: 800 }, { w: 480, h: 360 }, { w: 390, h: 844 }]
const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by })
const inside = (r: Rect, win: { w: number; h: number }) => r.x >= 0 && r.y >= 0 && r.x + r.w <= win.w && r.y + r.h <= win.h
const disc = (c: { cx: number; cy: number; r: number }): Rect => ({ x: c.cx - c.r, y: c.cy - c.r, w: 2 * c.r, h: 2 * c.r })
// Buttons of ordinary sizes, all over a window, its edges and corners included.
function* targets(win: { w: number; h: number }) {
  for (const [w, h] of [[28, 28], [140, 44], [260, 56]])
    for (let i = 0; i <= 6; i++) for (let j = 0; j <= 8; j++) yield { x: (win.w - w!) * i / 6, y: (win.h - h!) * j / 8, w: w!, h: h! }
}

test("the top of the circle is exactly on the window's top edge, in the middle, small when resting", () => {
  for (const win of WINDOWS) {
    const resting = circleAt(win, true), working = circleAt(win, false)
    for (const c of [resting, working]) {
      assert.equal(c.cy - c.r, 0)
      assert.equal(c.cx, win.w / 2)
    }
    assert.ok(resting.r < working.r)
    const pill = pillAt(win, working, 4000)
    assert.ok(pill.y >= 2 * working.r && inside(pill, win), "a very long line stays in the window, under the circle")
  }
})

test("a spot is a share of the window", () => {
  assert.deepEqual(targetAt({ w: 1280, h: 800 }, [0.25, 0.5, 0.1, 0.05]), { x: 320, y: 400, w: 128, h: 40 })
})

test("the avatar stops just beside its target, on the side with more room, inside the window", () => {
  const win = WINDOWS[0]!
  assert.equal(stand(win, { x: 24, y: 690, w: 190, h: 58 }, [])!.side, "right")
  assert.equal(stand(win, { x: 1000, y: 690, w: 190, h: 58 }, [])!.side, "left")
  for (const win of WINDOWS) for (const t of targets(win)) {
    const keep = [disc(circleAt(win, false)), pillAt(win, circleAt(win, false), 200)]
    const at = stand(win, t, keep)
    const where = `${win.w}x${win.h} ${JSON.stringify(t)}`
    assert.ok(at, `nowhere to stand: ${where}`)
    assert.ok(inside(at.box, win), `outside: ${where}`)
    assert.ok(!meets(at.box, grow(t, 5)), `covers the target or its ring: ${where}`)
    for (const k of keep) if (!yields(k, t)) assert.ok(!meets(at.box, k), `covers the circle or line: ${where}`)
    assert.ok(Math.max(at.box.x - (t.x + t.w), t.x - (at.box.x + at.box.w), at.box.y - (t.y + t.h), t.y - (at.box.y + at.box.h)) <= 24, `too far: ${where}`)
    assert.ok(at.box.w >= 36 && at.box.w <= 56, "about the size of a large pointer")
  }
})

test("a target under Pact's own circle makes the circle give way, not the avatar go far", () => {
  const win = WINDOWS[0]!, circle = disc(circleAt(win, false))
  assert.ok(yields(circle, { x: 626, y: 0, w: 28, h: 28 }))
  assert.ok(!yields(circle, { x: 100, y: 400, w: 28, h: 28 }))
})

test("with nowhere free the avatar doesn't go out at all", () => {
  assert.equal(stand({ w: 480, h: 360 }, { x: 0, y: 0, w: 480, h: 360 }, []), null)
})

test("for steps close together it stays where it is, and only the ring moves", () => {
  const win = WINDOWS[0]!, first = stand(win, { x: 300, y: 400, w: 120, h: 40 }, [])!
  const near = stand(win, { x: 300, y: 452, w: 120, h: 40 }, [], first)!
  assert.deepEqual(near.box, first.box)
  const far = stand(win, { x: 900, y: 120, w: 120, h: 40 }, [], first)!
  assert.notDeepEqual(far.box, first.box)
  const onTop = stand(win, { x: first.box.x, y: first.box.y, w: 40, h: 40 }, [], first)!
  assert.ok(!meets(onTop.box, { x: first.box.x, y: first.box.y, w: 40, h: 40 }), "it moves off the next target, however close")
})

test("it is never under the card or the bar, which don't turn see-through, but hops to another side", () => {
  const win = { w: 1180, h: 820 }, pay = { x: 95, y: 705, w: 112, h: 44 }
  const before = stand(win, pay, [])!
  const bar = barAt(win, pay), card = cardAt(win, pay, { w: 340, h: 192 }, [], bar)
  assert.ok(before.side === "right" && meets(before.box, card), "the card comes where it stood")
  assert.equal(stand(win, pay, [], before, [card, bar])!.side, "left")
  for (const win of WINDOWS) for (const t of targets(win)) {
    const circle = circleAt(win, false), keep = [disc(circle), pillAt(win, circle, 200)], bar = barAt(win, t)
    const card = cardAt(win, t, { w: 340, h: 192 }, keep, bar)
    const at = stand(win, t, keep, stand(win, t, keep), [card, bar])
    if (at) for (const piece of [card, bar]) assert.ok(!meets(at.box, piece), `${win.w}x${win.h} ${JSON.stringify({ t, at: at.box, piece })}`)
  }
})

test("beside a dot or a tick box it stands below, since the words of one are next to it", () => {
  const win = WINDOWS[0]!, dot = { x: 640, y: 320, w: 13, h: 13 }
  assert.equal(stand(win, dot, [])!.side, "below")
  const low = { x: 640, y: win.h - 40, w: 13, h: 13 }
  assert.equal(stand(win, low, [])!.side, "above")
})

test("a question that isn't about one thing on the page stands under the circle, unless that is over what was just used", () => {
  const win = WINDOWS[0]!, circle = circleAt(win, false), pill = pillAt(win, circle, 200), keep = [disc(circle), pill], bar = barAt(win)
  const size = { w: 340, h: 210 }, usual = askAt(win, undefined, undefined, size, keep, bar)
  assert.deepEqual([usual.x + usual.w / 2, usual.y], [win.w / 2, pill.y + pill.h + 10])
  assert.deepEqual(askAt(win, undefined, { x: 505, y: 520, w: 13, h: 13 }, size, keep, bar), usual)
  const there = { x: 620, y: 200, w: 120, h: 40 }
  assert.ok(!meets(askAt(win, undefined, there, size, keep, bar), grow(there, 5)))
  const pay = { x: 95, y: 505, w: 112, h: 44 }
  assert.deepEqual(askAt(win, pay, there, size, keep, bar), cardAt(win, pay, size, keep, bar))
})

test("the bar is along the bottom, and gets out of the way of a target there", () => {
  for (const win of WINDOWS) {
    const usual = barAt(win)
    assert.ok(inside(usual, win) && usual.y + usual.h >= win.h - 16 && !usual.compact)
    for (const t of targets(win)) {
      const bar = barAt(win, t)
      assert.ok(inside(bar, win), `outside ${JSON.stringify(t)}`)
      assert.ok(!meets(bar, grow(t, 5)), `the bar covers ${JSON.stringify(t)} in ${win.w}x${win.h}`)
      if (!meets(usual, grow(t, 6))) assert.deepEqual(bar, usual)
    }
  }
})

test("a target low on one side leaves the whole bar, with its box, on the other", () => {
  const win = WINDOWS[0]!, t = { x: 451, y: 690, w: 190, h: 58 }, bar = barAt(win, t)
  assert.ok(!bar.compact && bar.w >= 600 && bar.x >= t.x + t.w && bar.y === barAt(win).y, JSON.stringify(bar))
})

test("the card stands beside what it is about, covering neither it nor the bar", () => {
  for (const win of WINDOWS) for (const t of targets(win)) {
    const circle = circleAt(win, false), bar = barAt(win, t)
    const card = cardAt(win, t, { w: 320, h: 190 }, [disc(circle), pillAt(win, circle, 200)], bar)
    const where = `${win.w}x${win.h} ${JSON.stringify(t)}`
    assert.ok(inside(card, win), `outside: ${where} ${JSON.stringify(card)}`)
    assert.ok(!meets(card, grow(t, 5)), `covers the target: ${where} ${JSON.stringify(card)}`)
    assert.ok(!meets(card, bar), `covers the bar: ${where} ${JSON.stringify(card)}`)
    assert.ok(card.w >= 200 && card.h >= 96, `too small to read or press: ${where} ${JSON.stringify(card)}`)
  }
})

test("with room to spare the card is whole and clear of the circle and its line", () => {
  const win = WINDOWS[0]!, circle = circleAt(win, false), pill = pillAt(win, circle, 220)
  for (const t of targets(win)) {
    const card = cardAt(win, t, { w: 320, h: 190 }, [disc(circle), pill], barAt(win, t))
    assert.deepEqual([card.w, card.h], [320, 190])
    assert.ok(!meets(card, disc(circle)) && !meets(card, pill), JSON.stringify(t))
  }
})

test("the card keeps off the price it asks about where there is a way, and never covers the button", () => {
  const size = { w: 320, h: 190 }
  for (const win of [...WINDOWS, { w: 480, h: 360 }]) {
    const pay = { x: win.w * 0.3, y: win.h * 0.55, w: 120, h: 40 }
    const circle = circleAt(win, false), keep = [disc(circle), pillAt(win, circle, 200)], bar = barAt(win, pay)
    for (const [where, total] of Object.entries({ right: { x: pay.x + pay.w + 20, y: pay.y + 8, w: 90, h: 22 }, under: { x: pay.x + 10, y: pay.y + pay.h + 14, w: 90, h: 22 } })) {
      const card = cardAt(win, pay, size, [...keep, total], bar)
      assert.ok(!meets(card, grow(pay, 5)), `covers the button: ${where} ${win.w}x${win.h} ${JSON.stringify(card)}`)
      // a window too small has no way: the button still comes first
      if (win.w > 480) assert.ok(!meets(card, total), `covers the total: ${where} ${win.w}x${win.h} ${JSON.stringify({ card, total })}`)
    }
  }
})

test("the soft line leaves the circle's edge, reaches the avatar, and keeps off the target and its row", () => {
  for (const win of WINDOWS) for (const t of targets(win)) {
    const circle = circleAt(win, false), at = stand(win, t, [disc(circle), pillAt(win, circle, 200)])!
    const line = tieAt(win, circle, at, t)
    const [x0, y0] = line.path.at(0)
    assert.ok(Math.abs(Math.hypot(x0 - circle.cx, y0 - circle.cy) - circle.r) < 1.5, "starts on the edge")
    // A target that lies over the whole circle leaves no line to draw.
    if (line.to === 0) assert.ok(meets(disc(circle), { x: t.x - 6, y: t.y - 28, w: t.w + 12, h: t.h + 36 }), `no line: ${win.w}x${win.h} ${JSON.stringify(t)}`)
    for (let u = 0; line.to > 0 && u <= line.to; u += 4) {
      const [x, y] = line.path.at(u)
      assert.ok(!(x > t.x && x < t.x + t.w && y > t.y && y < t.y + t.h), `crosses the target: ${win.w}x${win.h} ${JSON.stringify(t)}`)
    }
  }
})

test("in the ordinary case the line goes all the way to the avatar", () => {
  const win = WINDOWS[0]!, circle = circleAt(win, false), t = { x: 24, y: 690, w: 190, h: 58 }
  const at = stand(win, t, [disc(circle)])!, line = tieAt(win, circle, at, t)
  assert.equal(line.to, line.path.length)
  const [x, y] = line.path.at(line.to)
  assert.ok(x >= at.box.x && x <= at.box.x + at.box.w && y >= at.box.y && y <= at.box.y + at.box.h)
})

test("the line is one gentle curve: it never zigzags, wherever the target is", () => {
  // How far the line turns altogether, in degrees. A lazy S is under 200. A zigzag is far more.
  const turning = ({ path, to }: ReturnType<typeof tieAt>) => {
    let sum = 0, last: number | undefined
    for (let u = 6; u <= to; u += 6) {
      const a = path.at(u - 6), b = path.at(u), heading = Math.atan2(b[1]! - a[1]!, b[0]! - a[0]!)
      if (last !== undefined) sum += Math.abs(Math.atan2(Math.sin(heading - last), Math.cos(heading - last)))
      last = heading
    }
    return sum * 180 / Math.PI
  }
  const wild: string[] = []
  let lines = 0
  for (const [w, h] of [[1280, 800], [480, 360], [390, 844]] as const) {
    const win = { w, h }, circle = circleAt(win, false)
    for (let x = 10; x < w - 130; x += 37) for (let y = 40; y < h - 140; y += 29) {
      const t = { x, y, w: 120, h: 45 }, at = stand(win, t, [disc(circle), pillAt(win, circle, 150)])
      if (!at) continue
      const line = tieAt(win, circle, at, t)
      lines++
      if (turning(line) > 220) wild.push(`${w}: ${x},${y} turns ${Math.round(turning(line))}`)
    }
  }
  assert.ok(lines > 800)
  assert.deepEqual(wild.slice(0, 5), [], `${wild.length} of ${lines}`)
})

test("the line to something high up goes across and down, with no hook above it", () => {
  for (const win of WINDOWS) for (const x of [24, win.w / 2 - 200]) for (const y of [70, 100, 130]) {
    const circle = circleAt(win, false), t = { x, y, w: 130, h: 40 }, at = stand(win, t, [disc(circle)])!
    const line = tieAt(win, circle, at, t)
    let low = 0
    for (let u = 0; u <= line.to; u += 4) {
      const [, py] = line.path.at(u)
      low = Math.max(low, py)
      assert.ok(py >= low - 14, `${win.w}x${win.h} ${JSON.stringify(t)} climbs from ${low.toFixed()} to ${py.toFixed()}`)
    }
  }
})

// ---------- In front, or behind the page ----------

const after_ = (...events: Happened[]) => events.reduce(presence, start)
const CIRCLE = { x: 608, y: 0, w: 64, h: 64 }, BAR = { x: 200, y: 730, w: 880, h: 60 }

test("the circle is solid to begin with, when pointed at, and when the keyboard reaches it", () => {
  assert.equal(look(start, [CIRCLE, BAR]), "solid")
  assert.equal(look(after_({ pointer: [640, 30] }), [CIRCLE, BAR]), "solid")
  assert.equal(look(after_({ pointer: [100, 400] }, { keyboard: true }), [CIRCLE, BAR]), "solid")
})

test("it is see-through only while they point at the page", () => {
  assert.equal(look(after_({ pointer: [100, 400] }), [CIRCLE, BAR]), "see")
  assert.equal(look(after_({ pointer: [400, 750] }), [CIRCLE, BAR]), "solid", "Pact's own bar is not the page")
  assert.equal(look(after_({ pointer: [100, 400] }, { pointer: null }), [CIRCLE, BAR]), "solid")
})

test("the page comes to the front when they click into it, steer or take over, and the circle stays faint behind", () => {
  for (const event of [{ clicked: "page" }, { steered: true }, { tookOver: true }] as Happened[]) {
    const state = after_({ line: true }, event)
    assert.equal(state.front, false, JSON.stringify(event))
    assert.equal(state.list, false, "the list folds away")
    assert.equal(look(state, [CIRCLE, BAR]), "behind")
    assert.equal(look(presence(state, { pointer: [640, 30] }), [CIRCLE, BAR]), "behind", "only the line brings it back")
  }
})

test("the short line brings the layer back, and so does a click outside the window", () => {
  const behind = after_({ clicked: "page" })
  assert.equal(presence(behind, { line: true }).front, true)
  assert.equal(presence(behind, { line: true }).list, false, "coming back is not opening the list")
  assert.equal(presence(behind, { clicked: "outside" }).front, true)
})

test("handing back brings the layer to the front again, with what it asks then", () => {
  const theirs = after_({ asked: "q1" }, { tookOver: true }, { asked: null })
  assert.equal(presence(theirs, { handedBack: true }).front, true)
  assert.equal(presence(presence(theirs, { handedBack: true }), { asked: "q2" }).card, "q2")
  assert.equal(presence(presence(theirs, { asked: "q2" }), { handedBack: true }).card, "q2", "whichever comes first")
  assert.equal(presence(start, { handedBack: true }).list, false, "coming back is not opening the list")
})

test("its line and its circle open the list, and another click, a click elsewhere or Escape fold it", () => {
  assert.equal(after_({ line: true }).list, true)
  assert.equal(after_({ circle: true }).list, true)
  assert.equal(after_({ line: true }, { line: true }).list, false)
  assert.equal(after_({ line: true }, { escape: true }).list, false)
  assert.equal(after_({ line: true }, { clicked: "outside" }).list, false)
  assert.equal(start.list, false, "it never opens by itself")
  assert.equal(presence(after_({ line: true }), { asked: "q2" }).list, true)
  assert.equal(presence(start, { asked: "q1" }).list, false)
})

test("a card that was open goes behind too, and one that comes later waits for them", () => {
  const behind = after_({ asked: "q1" }, { clicked: "page" })
  assert.equal(behind.card, "q1", "q1 was on the screen, so it stays there, faint")
  assert.equal(presence(behind, { asked: "q2" }).card, null)
  assert.equal(presence(behind, { asked: "q2" }).front, false, "needing them brings nothing forward")
  assert.equal(presence(presence(behind, { asked: "q2" }), { line: true }).card, "q2")
})

test("when behind it takes no clicks except on its line, and the bar keeps its own", () => {
  const pieces = { circle: CIRCLE, line: { x: 560, y: 70, w: 160, h: 32 }, card: { x: 20, y: 20, w: 320, h: 190 }, list: { x: 500, y: 108, w: 280, h: 140 }, bar: BAR }
  assert.equal(clickable(start, pieces).length, 4, "no list until it is open")
  assert.equal(clickable(after_({ line: true }), pieces).length, 5)
  assert.deepEqual(clickable(after_({ clicked: "page" }), pieces), [pieces.line, pieces.bar].map((r) => [r.x, r.y, r.w, r.h]))
})

test("the short line says what Pact is doing, or that it needs them", () => {
  const stage = { line: "Comparing prices", mood: "working" as const, control: "pact" as const }
  assert.deepEqual(lineWords(stage, [], null), { words: "Comparing prices", needs: false })
  assert.equal(lineWords({ ...stage, mood: "resting" }, [], null).words, "Ask Pact")
  assert.equal(lineWords({ ...stage, control: "you" }, [], null).words, "You’re in control")
  assert.deepEqual(lineWords(stage, [{ job: "lamp", kind: "yes" }], "yes"), { words: "Waiting for your yes", needs: true })
  assert.equal(lineWords(stage, [{ job: "lamp", kind: "open" }], "open").words, "Waiting for your answer")
  assert.equal(lineWords(stage, [{ job: "lamp", kind: "yes" }], null).words, "1 needs you", "behind, with no card, it shows the count")
  assert.equal(lineWords(stage, [{ job: "lamp", kind: "yes" }, { job: "lamp", kind: "open" }], "yes").words, "Waiting for your yes", "one task, however often it asks")
  assert.equal(lineWords(stage, [{ job: "lamp", kind: "yes" }, { job: "replies", kind: "yes" }], "yes").words, "2 need you")
})

// ---------- In a browser ----------

const GRAPHICS = ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--force-color-profile=srgb"]
const here = new URL("..", import.meta.url).pathname
let browser: Browser, server: ViteDevServer, origin: string

// A page that only shows avatars, as the app's pages do. It is served by the tests and is no part of the app.
const FACES = `<!doctype html><html><head><link rel="stylesheet" href="/src/look/look.css"></head><body><div id="root"></div><script type="module">
  import { createElement as h } from "react"
  import { createRoot } from "react-dom/client"
  import { Face } from "/src/look/face.tsx"
  const root = createRoot(document.getElementById("root"))
  window.show = (faces) => root.render(h("div", { style: { display: "flex", flexWrap: "wrap", gap: 48, padding: 48 } }, faces.map((face, i) => h(Face, { key: i, ...face }))))
  window.show(JSON.parse(new URLSearchParams(location.search).get("faces")))
</script></body></html>`

// What a test can see of the drawing without the page's help: contexts made, and copies onto each 2D canvas.
const COUNT = `
  window.seen = { contexts: 0, draws: new Map(), frames: 0 }
  const get = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (kind, o) { const c = get.call(this, kind, o); if (kind === "webgl2" && c && !this.__counted) { this.__counted = true; window.seen.contexts++ } return c }
  const draw = CanvasRenderingContext2D.prototype.drawImage
  CanvasRenderingContext2D.prototype.drawImage = function (...a) { window.seen.draws.set(this.canvas, (window.seen.draws.get(this.canvas) ?? 0) + 1); return draw.apply(this, a) }
  const next = window.requestAnimationFrame
  window.requestAnimationFrame = (f) => next.call(window, (t) => { window.seen.frames++; f(t) })
`
const counts = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".face")].map((face) => (window as any).seen.draws.get(face.querySelector("canvas")) ?? 0) as number[])
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

async function open(t: { after(f: () => unknown): void }, path: string, options: BrowserContextOptions = {}, first = "") {
  const context = await browser.newContext({ viewport: { width: 900, height: 600 }, ...options })
  t.after(() => context.close())
  context.setDefaultTimeout(8000)
  await context.addInitScript(COUNT + first)
  const page = await context.newPage()
  const wrong: string[] = []
  page.on("pageerror", (error) => wrong.push(error.message))
  page.on("console", (message) => message.type() === "error" && wrong.push(message.text()))
  await page.goto(origin + path)
  return Object.assign(page, { wrong })
}
const faces = (t: Parameters<typeof open>[0], list: object[], options?: BrowserContextOptions, first?: string) =>
  open(t, `/__faces?faces=${encodeURIComponent(JSON.stringify(list))}`, options, first)

test("in another window the avatar sets off from home, not from where it stood in the last one", () => {
  const last = { window: 1, at: { side: "right" }, target: { x: 1 } }
  assert.equal(cameFrom(last, 1), last)
  assert.deepEqual(cameFrom(last, 2), { window: 1, at: null, target: null })
  assert.equal(cameFrom(undefined, 2), undefined)
})

describe("in a browser", () => {
  before(async () => {
    server = await createServer({
      configFile: `${here}vite.config.ts`, logLevel: "error", server: { port: 4300 + (process.pid % 400), strictPort: false, hmr: false },
      plugins: [{ name: "faces", configureServer(vite) {
        vite.middlewares.use(async (request, response, next) => {
          if (!request.url?.startsWith("/__faces")) return next()
          response.setHeader("content-type", "text/html")
          response.end(await vite.transformIndexHtml(request.url, FACES))
        })
      } }],
    })
    await server.listen()
    origin = server.resolvedUrls!.local[0]!.replace(/\/$/, "")
    browser = await chromium.launch({ args: GRAPHICS })
  })
  after(async () => { await browser?.close(); await server?.close() })

  test("ten avatars on one page are drawn with one drawing context", async (t) => {
    const ten = Array.from({ length: 10 }, (_, i) => ({ kind: ["fire", "water", "grass"][i % 3], mood: "working", size: 64, label: `Avatar ${i}` }))
    const page = await faces(t, ten)
    await page.waitForFunction(() => (window as any).seen.draws.size === 10, undefined, { polling: 100 })
    assert.equal(await page.evaluate(() => (window as any).seen.contexts), 1)
    assert.equal(await page.getByRole("img", { name: "Avatar 3" }).count(), 1)
    assert.deepEqual(page.wrong, [])
  })

  test("the avatar fills its round window, whatever its size", async (t) => {
    const page = await faces(t, [{ kind: "fire", size: 72 }, { kind: "water", size: 200 }, { kind: "grass", size: 36 }])
    await page.waitForFunction(() => (window as any).seen.draws.size === 3, undefined, { polling: 100 })
    await wait(800)
    assert.deepEqual(page.wrong, [])
    // Each picture's own colour is in the lower middle of its circle, and nothing is in the corners.
    const found = await page.evaluate(() => [...document.querySelectorAll(".face canvas")].map((canvas) => {
      const c = canvas as HTMLCanvasElement, g = c.getContext("2d")!, side = c.width
      const at = (x: number, y: number) => [...g.getImageData(Math.round(side * x), Math.round(side * y), 1, 1).data]
      return { middle: at(0.5, 0.62), corner: at(0.03, 0.97)[3]!, square: c.width === c.height }
    }))
    const [fire, water, grass] = found.map((f) => f.middle)
    assert.ok(found.every((f) => f.square && f.corner < 8), JSON.stringify(found))
    assert.ok(fire![0]! > 200 && fire![2]! < 160, `Ember is red: ${fire}`)
    assert.ok(water![2]! > 180 && water![0]! < 160, `Dew is blue: ${water}`)
    assert.ok(grass![1]! > 130 && grass![2]! < 160, `Fern is green: ${grass}`)
  })

  test("the still picture stays until the art is there and a whole frame has been drawn", async (t) => {
    const context = await browser.newContext()
    t.after(() => context.close())
    context.setDefaultTimeout(8000)
    // Looks at the canvas at the very moment the still picture is taken away.
    await context.addInitScript(`new MutationObserver((changes) => {
      for (const change of changes) for (const gone of change.removedNodes) if (gone.nodeName === "IMG") {
        const c = change.target.querySelector("canvas")
        window.atSwap = c.getContext("2d").getImageData(c.width / 2, c.height * 0.62, 1, 1).data[3]
      }
    }).observe(document, { childList: true, subtree: true })`)
    const page = await context.newPage()
    const held: (() => void)[] = []
    // Only the drawing asks for this one, so the still picture itself can load.
    await page.route(/fire-working\.webp/, (route) => {
      if (route.request().resourceType() === "image") held.push(() => void route.continue())
      else void route.continue()
    })
    await page.goto(`${origin}/__faces?faces=${encodeURIComponent(JSON.stringify([{ kind: "fire", size: 72 }]))}`, { waitUntil: "commit" })
    await page.locator(".face img").waitFor()
    await wait(700)

    assert.equal(await page.locator(".face img").count(), 1, "still picture while the art is on its way")
    assert.equal(await page.evaluate(() => {
      const c = document.querySelector(".face canvas") as HTMLCanvasElement
      return c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data.some((v) => v > 0)
    }), false, "nothing drawn over it")
    assert.ok(held.length > 0)
    for (const release of held) release()
    await page.locator(".face img").waitFor({ state: "detached" })
    assert.ok(await page.evaluate(() => (window as any).atSwap) > 200, "the avatar was already there when the picture went")
  })

  test("the glow and shadow fade out before the canvas ends, at every size and in both themes", async (t) => {
    for (const colorScheme of ["light", "dark"] as const) {
      const page = await faces(t, [{ kind: "fire", size: 28 }, { kind: "water", size: 72 }, { kind: "grass", size: 200 }], { colorScheme, deviceScaleFactor: 2 })
      await page.waitForFunction(() => (window as any).seen.draws.size === 3, undefined, { polling: 100 })
      await wait(500)
      const found = await page.evaluate(() => [...document.querySelectorAll(".face canvas")].map((canvas) => {
        const c = canvas as HTMLCanvasElement, side = c.width, data = c.getContext("2d")!.getImageData(0, 0, side, side).data
        let edge = 0, near = 0
        const alpha = (x: number, y: number) => data[(y * side + x) * 4 + 3]!
        for (let i = 0; i < side; i++) edge = Math.max(edge, alpha(i, 0), alpha(i, side - 1), alpha(0, i), alpha(side - 1, i))
        // Just outside the circle, below it, the shadow is still there.
        near = alpha(side / 2, Math.round(side / 2 + side / 3 * 1.1))
        return { edge, near }
      }))
      assert.ok(found.every((f) => f.edge === 0 && f.near > 0), `${colorScheme} ${JSON.stringify(found)}`)
    }
  })

  test("a working avatar is drawn at a calm rate, and only while it can be seen", async (t) => {
    const page = await faces(t, [{ kind: "fire", mood: "working", size: 64 }])
    await page.waitForFunction(() => (window as any).seen.draws.size === 1, undefined, { polling: 100 })
    const [from] = await counts(page)
    await wait(2000)
    const [to] = await counts(page)
    const each = (to! - from!) / 2
    assert.ok(each >= 9 && each <= 16, `${each} draws a second`)
    // Every frame asked of the browser is one it draws: a loop that only looks at the time costs as much as one that draws.
    const asked = await page.evaluate(() => (window as any).seen.frames as number)
    await wait(1000)
    assert.ok((await page.evaluate(() => (window as any).seen.frames as number)) - asked <= 16)
    await page.evaluate(() => { document.body.style.paddingTop = "3000px" })
    await wait(300)
    const gone = await page.evaluate(() => (window as any).seen.frames as number)
    await wait(600)
    assert.equal(await page.evaluate(() => (window as any).seen.frames), gone, "no frames at all while it is out of sight")
  })

  test("as it opens its eyes again it looks to each side at the full rate", async (t) => {
    const page = await faces(t, [{ kind: "water", mood: "eyes shut", size: 64 }])
    await page.waitForFunction(() => (window as any).seen.draws.size === 1, undefined, { polling: 100 })
    await page.evaluate(() => (window as any).show([{ kind: "water", mood: "working", size: 64 }]))
    await wait(100)
    const [from] = await counts(page)
    await wait(600)
    const [to] = await counts(page)
    assert.ok(to! - from! >= 14, `${to! - from!} draws in 0.6 s`)
  })

  test("with reduced motion it is drawn once", async (t) => {
    const page = await faces(t, [{ kind: "water", mood: "working", size: 64 }], { reducedMotion: "reduce" })
    await page.waitForFunction(() => (window as any).seen.draws.size === 1, undefined, { polling: 100 })
    await wait(700)
    assert.deepEqual(await counts(page), [1])
    assert.equal(await page.evaluate(() => (window as any).seen.frames), 0)
  })

  test("where there is no WebGL2 a still picture shows, and eyes shut has its own", async (t) => {
    const none = `HTMLCanvasElement.prototype.getContext = function () { return null }`
    const page = await faces(t, [{ kind: "grass", size: 64, label: "Fern" }, { kind: "fire", mood: "eyes shut", size: 64 }, { kind: "water", mood: "away", size: 64 }], {}, none)
    await wait(600)
    const shown = await page.evaluate(() => [...document.querySelectorAll(".face")].map((face) => (face.querySelector("img") as HTMLImageElement | null)?.src.split("/").at(-1)?.split("?")[0] ?? null))
    assert.deepEqual(shown, ["grass.webp", "fire-hide.webp", null])
    assert.deepEqual(page.wrong, [])
  })

  test("only the avatars' pictures are loaded, not the landing page's", async (t) => {
    const context = await browser.newContext()
    t.after(() => context.close())
    const page = await context.newPage(), asked: string[] = []
    page.on("request", (request) => request.resourceType() === "image" && asked.push(new URL(request.url()).pathname.split("/").at(-1)!))
    await page.goto(`${origin}/__faces?faces=${encodeURIComponent(JSON.stringify([{ kind: "fire", size: 64 }]))}`)
    await page.waitForLoadState("networkidle")
    await wait(300)
    assert.ok(asked.includes("fire-working.webp"))
    for (const other of ["person.webp", "mac.webp", "lamp.webp", "checkout.webp"]) assert.ok(!asked.includes(other), other)
  })
})

// ---------- The layer over another app ----------

// The Mac app around the page, as far as the page can tell.
const APP = `
  window.told = []
  window.webkit = { messageHandlers: { pact: { postMessage: (message) => window.told.push(message) } } }
  window.hear = (detail) => dispatchEvent(new CustomEvent("pact", { detail }))
`
const stageNow = (more: Partial<NonNullable<Stage>> = {}): NonNullable<Stage> => ({ job: "lamp", window: 1, avatar: { at: "home", mood: "working" }, line: "Comparing prices", bar: { words: "Comparing prices", why: "Three lamps fit" }, control: "pact", recording: true, ...more })
const out = (i = 1, line = "Adding Lamp B") => stageNow({ avatar: { at: "out", spot: spots[i]!, mood: "working" }, line, bar: { words: line, why: "It’s $6.00 cheaper" } })
const PAY: Question = { id: "q1", job: "lamp", jobTitle: "Desk lamp", kind: "yes", title: "Pay $24.00?", lines: ["Lamp A, arrives Friday", "Within your $30.00 limit"], yes: "Pay", no: "Not now", spot: [0.62, 0.55, 0.15, 0.08], at: 0 }

describe("the layer", () => {
  let dist: string
  before(async () => {
    dist = await mkdtemp(join(tmpdir(), "pact-stage-"))
    await build({ configFile: false, root: `${here}.`, logLevel: "error", plugins: [react()], build: { outDir: dist, emptyOutDir: true, assetsInlineLimit: 0, rollupOptions: { input: `${here}stage.html` } } })
    browser = await chromium.launch({ args: GRAPHICS })
  })
  after(async () => {
    await browser?.close()
    await rm(dist, { recursive: true, force: true })
  })

  type Opening = { stage?: Stage; width?: number; height?: number; path?: string; app?: boolean } & BrowserContextOptions
  async function layer(t: Parameters<typeof open>[0], { stage = stageNow(), width = 1280, height = 800, path = "/stage", app = true, ...options }: Opening = {}) {
    const stand: StandIn = await standIn({ dist })
    stand.set("stage", stage)
    stand.change("now", (now: any) => { now.asks = stage?.question ? [stage.question] : [] })
    const context = await browser.newContext({ viewport: { width, height }, ...options })
    t.after(async () => { await context.close(); await stand.close() })
    context.setDefaultTimeout(8000)
    await context.addInitScript(COUNT + (app ? APP : ""))
    const page = await context.newPage(), wrong: string[] = []
    page.on("pageerror", (error) => wrong.push(error.message))
    page.on("console", (message) => message.type() === "error" && wrong.push(message.text()))
    await page.goto(stand.url(path))
    const hear = (detail: object) => page.evaluate((detail) => (window as any).hear(detail), detail)
    // The newest thing the app was told under this name.
    const told = <T>(name: string) => page.evaluate((name) => (window as any).told.findLast((m: any) => name in m)?.[name], name) as Promise<T>
    return Object.assign(page, { stand, wrong, hear, told })
  }
  const box = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!

  test("the circle's top is exactly on the window's top edge, with its short line under it", async (t) => {
    const page = await layer(t)
    await page.getByRole("button", { name: "Comparing prices" }).waitFor()
    const circle = await box(page, ".circle")
    assert.equal(circle.y, 0)
    assert.ok(Math.abs(circle.x + circle.width / 2 - 640) < 0.6)
    assert.ok((await box(page, ".circle-line")).y >= circle.height)
    await page.waitForFunction(() => (window as any).seen.contexts >= 1, undefined, { polling: 100 })
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), "rgba(0, 0, 0, 0)")
    assert.deepEqual(page.wrong, [])
  })

  test("counts a job that waits for Carry on as needing them", async (t) => {
    const page = await layer(t)
    page.stand.change("now", (now: any) => (now.jobs = [{ id: "support", title: "Support", line: "Claude Code is signed out", state: "waiting", carry: true, started: 1 }]))
    await page.getByRole("button", { name: "1 needs you" }).waitFor()
  })

  test("on the way home the light passes over the circle, and at rest the soft line lies under the words", async (t) => {
    const page = await layer(t, { stage: out() })
    await page.waitForFunction(() => document.querySelector(".layer > canvas") !== null, undefined, { polling: 100 })
    await wait(900)
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".layer > canvas")!).zIndex), "9")
    await page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>(".layer > canvas")!
      ;(window as any).zs = []
      new MutationObserver(() => (window as any).zs.push(c.style.zIndex)).observe(c, { attributes: true, attributeFilter: ["style"] })
    })
    page.stand.set("stage", stageNow())
    await wait(900)
    const zs: string[] = await page.evaluate(() => (window as any).zs)
    assert.ok(zs.includes("11"), "over the circle while it pours back")
    assert.equal(zs.at(-1) ?? "", "", "and under the words again after")
  })

  test("while the avatar's pictures are on their way, the drawing shows nothing at all", async (t) => {
    const stand = await standIn({ dist })
    stand.set("stage", out())
    const context = await browser.newContext({ viewport: { width: 640, height: 480 } })
    t.after(async () => { await context.close(); await stand.close() })
    context.setDefaultTimeout(8000)
    await context.addInitScript(APP)
    const page = await context.newPage()
    const held: (() => void)[] = []
    await page.route(/fire-working[^/]*\.webp/, (route) => { held.push(() => void route.continue()) })
    await page.goto(stand.url("/stage"), { waitUntil: "commit" })
    await page.locator(".circle").waitFor()
    await wait(700)
    assert.ok(held.length > 0)
    const shown = await page.screenshot({ omitBackground: true })
    await page.evaluate(() => { document.querySelector<HTMLCanvasElement>(".layer > canvas")!.style.visibility = "hidden" })
    const without = await page.screenshot({ omitBackground: true })
    assert.ok(shown.equals(without), "nothing of the drawing is on screen")
    for (const release of held) release()
  })

  test("beside its target it waits at a calm rate, and travels at the full one", async (t) => {
    const page = await layer(t, { stage: out() })
    const frames = () => page.evaluate(() => (window as any).seen.frames as number)
    await page.waitForFunction(() => document.querySelector(".layer > canvas") !== null, undefined, { polling: 100 })
    await wait(1500)
    const from = await frames()
    await wait(2000)
    const each = (await frames() - from) / 2
    assert.ok(each >= 9 && each <= 16, `${each} frames a second while it waits`)
    page.stand.set("stage", out(2))
    await wait(60)
    const set = await frames()
    await wait(350)
    assert.ok(await frames() - set >= 14, `${await frames() - set} frames in 0.35 s on its way`)
    assert.deepEqual(page.wrong, [])
  })

  test("it tells the app which areas take clicks, and again when they change", async (t) => {
    const page = await layer(t)
    await page.getByRole("button", { name: "Comparing prices" }).waitFor()
    await page.waitForFunction(() => (window as any).told.findLast((m: any) => m.areas)?.areas.length === 3, undefined, { polling: 100 })
    const areas = await page.told<number[][]>("areas")
    assert.deepEqual(areas[0], [604, 0, 72, 72])
    const bar = await box(page, ".bar")
    assert.ok(areas.some(([x, y, w, h]) => x! <= bar.x && y! <= bar.y && x! + w! >= bar.x + bar.width && y! + h! >= bar.y + bar.height), "the bar takes clicks")
    page.stand.set("stage", null)
    await page.waitForFunction(() => (window as any).told.findLast((m: any) => m.areas)?.areas.length === 0, undefined, { polling: 100 })
    assert.equal(await page.locator(".bar, .home").count(), 0)
  })

  test("see-through while they point at the page, behind it once they click there, and back by its line", async (t) => {
    const page = await layer(t)
    const line = page.locator(".circle-line"), circle = page.locator(".home")
    await line.waitFor()
    assert.equal(await circle.getAttribute("data-presence"), "solid")
    await page.hear({ pointer: [100, 500] })
    await page.waitForSelector(".home[data-presence=see]")
    await page.hear({ pointer: [640, 20] })
    await page.waitForSelector(".home[data-presence=solid]")
    await page.hear({ clicked: "page" })
    await page.waitForSelector(".home[data-presence=behind]")
    await page.waitForFunction(() => (window as any).told.findLast((m: any) => m.areas)?.areas.length === 2, undefined, { polling: 100 })
    await line.click()
    await page.waitForSelector(".home[data-presence=solid]")
    assert.equal(await page.getByRole("dialog", { name: "Tasks" }).count(), 0, "bringing it back doesn't open the list")
    await page.hear({ clicked: "page" })
    await page.hear({ clicked: "outside" })
    await page.waitForSelector(".home[data-presence=solid]")
  })

  test("a card is whole from the start, however much it holds, and so is the next one", async (t) => {
    const page = await layer(t)
    const ask = async (question: Question) => {
      await page.evaluate((title) => {
        (window as any).hides = new Promise((done) => {
          const look = () => {
            const card = document.querySelector(".asked .ask")
            if (!card?.textContent!.includes(title)) return void requestAnimationFrame(look)
            requestAnimationFrame(() => requestAnimationFrame(() => done(card.scrollHeight - card.clientHeight)))
          }
          look()
        })
      }, question.title)
      page.stand.set("stage", stageNow({ question }))
      assert.equal(await page.evaluate(() => (window as any).hides), 0, question.title)
    }
    const long: Question = { id: "q3", job: "lamp", jobTitle: "Reply to Mo", kind: "open", title: "Mo suggests Saturday lunch at one, not 7. What should I send?", lines: [], choices: ["Send “I’ll be there at 7” as it is", "I’ll be there at one", "Don’t send anything"], yes: "Answer", no: "Not now", at: 1 }
    await ask(long)
    await ask(PAY)
    await ask({ ...long, id: "q4", title: "And who should come along?", lines: ["Ana, Ben and Chi are free then", "Dee can only come later"] })
  })

  test("asking for a name doesn't hide the time that was just chosen", async (t) => {
    const dot: [number, number, number, number] = [505 / 1280, 379 / 800, 13 / 1280, 13 / 800]
    const page = await layer(t, { stage: stageNow({ avatar: { at: "out", spot: dot, used: true, mood: "asking" }, question: { id: "q5", job: "lamp", jobTitle: "Dentist", kind: "open", title: "What name should I book the check-up under?", lines: [], yes: "Answer", no: "Not now", at: 1 } }) })
    const card = (await page.locator(".asked .ask").boundingBox())!, line = (await page.locator(".circle-line").boundingBox())!
    assert.ok(card.y > line.y + line.height && card.y < line.y + line.height + 20, JSON.stringify({ card, line }))
    assert.ok(Math.abs(card.x + card.width / 2 - 640) < 2)
  })

  test("a button beside a field keeps its word whole", async (t) => {
    const question: Question = { id: "q2", job: "lamp", jobTitle: "Desk lamp", kind: "open", title: "Which colour do you want?", lines: [], choices: ["Cream", "Clay", "Ink"], yes: "Answer", no: "Not now", at: 1 }
    const page = await layer(t, { stage: stageNow({ question }) })
    const lines = await page.getByRole("button", { name: "Answer", exact: true }).evaluate((button) => {
      const range = document.createRange()
      range.selectNodeContents(button)
      return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size
    })
    assert.equal(lines, 1)
  })

  test("the line opens the list of tasks and steps, and Escape folds it", async (t) => {
    const page = await layer(t)
    const line = page.locator(".circle-line")
    await line.click()
    const list = page.getByRole("dialog", { name: "Tasks" })
    await list.getByText("Desk lamp").waitFor()
    assert.ok(await list.locator(".list-job").count() > 1, "every task")
    await list.locator(".list-steps li").first().waitFor() // and the steps of the one at hand
    assert.equal(await line.getAttribute("aria-expanded"), "true")
    assert.equal(await list.getByRole("textbox", { name: "Ask Pact" }).count(), 1)
    await page.keyboard.press("Escape")
    await list.waitFor({ state: "detached" })
    await line.click()
    await page.locator(".circle").click()
    await list.waitFor({ state: "detached" })
  })

  test("a question stands beside what it is about, is announced, and never takes the focus", async (t) => {
    const page = await layer(t)
    await page.locator(".circle-line").waitFor()
    await page.getByRole("textbox", { name: "Tell Pact something" }).focus()
    page.stand.set("stage", stageNow({ question: PAY, line: "Waiting for your yes", avatar: { at: "home", mood: "asking" } }))
    const card = page.getByRole("group", { name: "Pay $24.00?" })
    await card.waitFor()
    await wait(200)
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Tell Pact something")
    assert.match((await page.locator("[aria-live=polite]").textContent())!, /Pay \$24\.00\?/)
    await page.getByRole("button", { name: "Waiting for your yes" }).waitFor()
    const at = (await card.boundingBox())!, t_ = { x: 0.62 * 1280, y: 0.55 * 800, width: 0.15 * 1280, height: 0.08 * 800 }
    assert.ok(at.x + at.width <= t_.x || at.x >= t_.x + t_.width || at.y + at.height <= t_.y || at.y >= t_.y + t_.height, "beside it, not over it")
    const release = page.stand.hold("answer")
    const pay = card.getByRole("button", { name: "Pay", exact: true })
    await pay.click()
    await pay.click({ force: true })
    release()
    await wait(200)
    assert.deepEqual(page.stand.commands.filter((c) => c.do === "answer"), [{ do: "answer", with: { question: "q1", yes: true } }])
  })

  test("after an answer or Take over on a card, the keyboard goes to what comes next, never to nothing", async (t) => {
    const page = await layer(t, { stage: stageNow({ question: PAY }) })
    const focused = () => page.evaluate(() => `${document.activeElement!.tagName} ${document.activeElement!.className}`)
    await page.getByRole("button", { name: "Pay" }).press("Enter")
    page.stand.set("stage", stageNow())
    await page.locator(".asked").waitFor({ state: "detached" })
    assert.match(await focused(), /^BUTTON circle-line/)
    page.stand.set("stage", stageNow({ question: { ...PAY, id: "q9", kind: "yours", title: "Type your card", yes: "Take over", private: "card" } }))
    await page.locator(".asked").getByRole("button", { name: "Take over" }).press("Enter")
    page.stand.set("stage", stageNow({ control: "you", avatar: { at: "home", mood: "eyes shut" } }))
    await page.locator(".asked").waitFor({ state: "detached" })
    assert.equal(await page.evaluate(() => document.activeElement!.textContent), "Hand back")
  })

  test("in a small window the open list lies over the bar, not under it", async (t) => {
    const page = await layer(t, { width: 480, height: 360 })
    await page.getByRole("button", { name: "Comparing prices" }).click()
    await page.locator(".circle-list").waitFor()
    await wait(500)
    const list = await box(page, ".circle-list"), bar = await box(page, ".bar")
    assert.ok(list.y + list.height > bar.y, "they do meet here")
    assert.ok(await page.evaluate(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest(".circle-list"), [list.x + list.width / 2, bar.y + 14]))
  })

  test("in a small window the card is small enough to leave the circle and its line clear", async (t) => {
    const page = await layer(t, { width: 480, height: 360, stage: stageNow({ question: { ...PAY, spot: [0.05, 0.63, 0.14, 0.08] } }) })
    await page.locator(".asked").waitFor()
    await wait(300)
    const card = await box(page, ".asked .ask"), line = await box(page, ".circle-line"), bar = await box(page, ".bar")
    assert.ok(card.y >= line.y + line.height || card.x >= line.x + line.width, JSON.stringify({ card, line }))
    assert.ok(card.y + card.height <= bar.y + 0.5)
    assert.equal(await page.locator(".asked .ask").evaluate((ask) => ask.scrollHeight <= ask.clientHeight + 1), true, "nothing is scrolled away")
  })

  test("the bar says what it is doing and why, and steers, takes over, hands back and stops", async (t) => {
    const page = await layer(t, { stage: out() })
    const bar = page.locator(".bar")
    await bar.getByText("It’s $6.00 cheaper").waitFor()
    await bar.getByText("Adding Lamp B").waitFor()
    await page.getByText("Recording", { exact: true }).waitFor()
    const input = bar.getByRole("textbox", { name: "Tell Pact something" })
    await input.focus()
    assert.equal(await page.told("typing"), true)
    await input.fill("the cheaper one")
    await input.press("Enter")
    await page.waitForSelector(".home[data-presence=behind]")
    assert.deepEqual(page.stand.commands.at(-1), { do: "say", with: { job: "lamp", words: "the cheaper one" } })
    await input.blur()
    assert.equal(await page.told("typing"), false)
    await page.locator(".circle-line").click()
    await bar.getByRole("button", { name: "Take over" }).click()
    await page.waitForSelector(".home[data-presence=behind]")
    assert.deepEqual(page.stand.commands.at(-1), { do: "take", with: { job: "lamp" } })
    page.stand.set("stage", stageNow({ control: "you", avatar: { at: "home", mood: "eyes shut" }, line: "You’re in control", bar: { words: "You’re in control", why: "Pact can’t see your screen" } }))
    await bar.getByRole("button", { name: "Hand back" }).click()
    await wait(100)
    assert.deepEqual(page.stand.commands.at(-1), { do: "back", with: { job: "lamp" } })
    await bar.getByRole("button", { name: "Stop" }).click()
    await wait(100)
    assert.deepEqual(page.stand.commands.at(-1), { do: "stop", with: { job: "lamp" } })
    page.stand.fail("stop", "That job has already ended.")
    await bar.getByRole("button", { name: "Stop" }).click()
    await bar.getByRole("alert").getByText("That job has already ended.").waitFor()
  })

  test("what it asks after they handed back is there at once, with nothing to press first", async (t) => {
    const yours = stageNow({ control: "you", avatar: { at: "home", mood: "eyes shut" } })
    const page = await layer(t, { stage: yours })
    await page.waitForSelector(".home[data-presence=behind]")
    page.stand.set("stage", stageNow({ question: PAY }))
    await page.locator(".asked:not([data-behind])").getByRole("button", { name: "Pay" }).waitFor()
    // Also when its window was away for a moment in between.
    page.stand.set("stage", yours)
    await page.waitForSelector(".home[data-presence=behind]")
    page.stand.set("stage", null)
    await page.locator(".home").waitFor({ state: "detached" })
    page.stand.set("stage", stageNow({ question: PAY }))
    await page.locator(".asked:not([data-behind])").getByRole("button", { name: "Pay" }).waitFor()
  })

  test("resting, it says Ask Pact and opens a box", async (t) => {
    const page = await layer(t, { stage: stageNow({ avatar: { at: "home", mood: "resting" }, line: "", bar: null, recording: false }) })
    await page.getByRole("button", { name: "Ask Pact" }).click()
    const input = page.getByRole("textbox", { name: "Ask Pact" })
    await input.fill("Find a desk lamp")
    await input.press("Enter")
    await wait(150)
    assert.deepEqual(page.stand.commands.at(-1), { do: "ask", with: { words: "Find a desk lamp" } })
  })

  test("the keyboard goes one short round: the line, the card, the box and its buttons", async (t) => {
    const page = await layer(t, { stage: stageNow({ question: PAY }) })
    await page.locator(".asked").waitFor()
    await wait(200)
    const round: string[] = []
    for (let i = 0; i < 7; i++) {
      await page.keyboard.press("Tab")
      round.push(await page.evaluate(() => { const at = document.activeElement as HTMLElement; return at.getAttribute("aria-label") ?? at.textContent!.trim() }))
    }
    assert.deepEqual(round, ["Ember, open the list", "Waiting for your yes", "Not now", "Pay", "Tell Pact something", "Take over", "Stop"])
  })

  test("words on its cards keep a contrast of 4.5 to 1 over any page, in both themes", async (t) => {
    for (const scheme of ["light", "dark"] as const) {
      const page = await layer(t, { stage: stageNow({ question: PAY }), colorScheme: scheme })
      await page.locator(".asked").waitFor()
      const worst = await page.evaluate(() => {
        const rgba = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number)
        const light = ([r, g, b]: number[]) => [r!, g!, b!].map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0)
        let worst = 99
        for (const frosted of document.querySelectorAll(".frost, .ask, .circle-line, .circle-list")) {
          const stops = [...getComputedStyle(frosted).backgroundImage.matchAll(/rgba?\([^)]*\)/g)].map((m) => rgba(m[0]))
          for (const words of frosted.querySelectorAll("h2, p, span, button, strong, li")) {
            if (words.closest("button") && !words.closest(".circle-line, .circle-list") || !words.textContent?.trim()) continue
            const ink = light(rgba(getComputedStyle(words).color))
            // Whatever is behind it, from black to white, shows through by the rest.
            for (const [r, g, b, a = 1] of stops) for (const behind of [0, 255]) {
              const under = light([r!, g!, b!].map((c) => c * a + behind * (1 - a)))
              worst = Math.min(worst, (Math.max(ink, under) + 0.05) / (Math.min(ink, under) + 0.05))
            }
          }
        }
        return worst
      })
      assert.ok(worst >= 4.5, `${scheme}: ${worst.toFixed(2)}`)
    }
  })

  test("resting it uses no frames at all, and at work only the calm rate", async (t) => {
    const frames = (page: Page) => page.evaluate(() => (window as any).seen.frames as number)
    const page = await layer(t, { stage: out() })
    await page.locator(".bar").waitFor()
    await wait(900)
    let from = await frames(page)
    await wait(1000)
    const painted = (await frames(page)) - from
    assert.ok(painted >= 9 && painted <= 16, `${painted} frames asked for in a second at work`)
    for (const stage of [stageNow({ avatar: { at: "home", mood: "resting" }, line: "", bar: null }), stageNow({ question: PAY, avatar: { at: "home", mood: "asking" } })]) {
      page.stand.set("stage", stage)
      await wait(stage.avatar.mood === "asking" ? 6500 : 900)
      from = await frames(page)
      await wait(700)
      assert.equal(await frames(page), from, `no frames while ${stage.avatar.mood}`)
    }
    page.stand.set("stage", out())
    await page.hear({ clicked: "page" })
    await wait(900)
    from = await frames(page)
    await wait(700)
    assert.equal(await frames(page), from, "none behind the page")
  })

  test("with reduced motion nothing moves at all", async (t) => {
    const page = await layer(t, { stage: out(), reducedMotion: "reduce" })
    await page.locator(".bar").waitFor()
    page.stand.set("stage", out(2, "Looking at Lamp C"))
    await page.getByText("Looking at Lamp C").first().waitFor()
    await wait(500)
    assert.equal(await page.evaluate(() => (window as any).seen.frames), 0)
  })

  test("in a browser it can be shown over a picture, and a click on the picture is a click on the page", async (t) => {
    const page = await layer(t, { app: false, path: "/stage?over=/file/shop", stage: out() })
    await page.locator(".circle-line").waitFor()
    assert.equal(await page.locator("img.over").getAttribute("src"), "/file/shop")
    await page.mouse.click(300, 300)
    await page.waitForSelector(".home[data-presence=behind]")
    assert.deepEqual(page.wrong, [])
  })
})
