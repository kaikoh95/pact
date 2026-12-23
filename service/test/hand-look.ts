// The stand-in's eyes besides the tree: when a window has stopped changing, its picture, and the words painted in a place.
import type { Browser, CDPSession } from "playwright"
import type { Frame } from "../src/hand.ts"
import { Sorry } from "../src/line.ts"
import { frames, inOrder, steady, type Box } from "./hand-read.ts"

export const WIDTH = 1200, HEIGHT = 800, DENSITY = 2 // the screen has two pixels to a point, as this Mac's does

// ---------- Changes ----------

const QUIET = 300, STILL = 1000

/** Follows what a window shows. Chromium sends a picture only when something is drawn anew. */
export async function watchPicture(session: CDPSession, changed: () => void) {
  const last: string[] = [] // one that goes back and forth between two, such as a caret, is not new
  let at = 0, timer: NodeJS.Timeout | undefined
  session.on("Page.screencastFrame", frame => {
    void session.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {})
    if (last.includes(frame.data)) return
    const first = !last.length
    last.push(frame.data)
    if (last.length > 8) last.shift()
    if (first) return
    at = performance.now()
    clearTimeout(timer)
    timer = setTimeout(changed, STILL)
  })
  await session.send("Page.startScreencast", { format: "jpeg", quality: 60, maxWidth: WIDTH / 2, maxHeight: HEIGHT / 2 })
  return {
    /** Until nothing new came for a moment, or the time is up. */
    async settle(limit: number) {
      const began = performance.now()
      for (;;) {
        const left = Math.min(Math.max(at, began) + QUIET, began + limit) - performance.now()
        if (left <= 0) return
        await new Promise(done => setTimeout(done, left))
      }
    },
    stop: () => clearTimeout(timer),
  }
}

// ---------- The picture ----------

type Drawing = { data: string; width: number; height: number; scale: number; black: Box[]; tags: ({ box: Box; number: string } | null)[] }

/** Runs in a page of the stand-in's own, so that nothing is ever drawn on the pages it looks at. */
async function draw({ data, width, height, scale, black, tags }: Drawing) {
  const image = new Image()
  image.src = `data:image/jpeg;base64,${data}`
  await image.decode()
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const brush = canvas.getContext("2d")!
  brush.drawImage(image, 0, 0, canvas.width, canvas.height)
  brush.fillStyle = "#000"
  for (const [x, y, w, h] of black) {
    const left = Math.floor((x - 3) * scale), top = Math.floor((y - 3) * scale)
    brush.fillRect(left, top, Math.ceil((x + w + 3) * scale) - left, Math.ceil((y + h + 3) * scale) - top)
  }
  const size = Math.round(11 * Math.max(1, scale * 0.8))
  brush.font = `bold ${size}px sans-serif`
  brush.textBaseline = "top"
  tags.forEach(tag => {
    if (!tag) return
    const [x, y, w, h] = tag.box.map(part => part * scale) as Box
    const wide = brush.measureText(tag.number).width + 6
    const left = Math.min(Math.max(0, x), canvas.width - wide), top = Math.min(Math.max(0, y), canvas.height - size - 2)
    brush.strokeStyle = brush.fillStyle = "#bf1a59"
    brush.strokeRect(x, y, w, h)
    brush.fillRect(left, top, wide, size + 2)
    brush.fillStyle = "#fff"
    brush.fillText(tag.number, left + 3, top + 1)
  })
  return canvas.toDataURL("image/jpeg", 0.7).split(",")[1]!
}

export async function openDarkroom(browser: Browser) {
  const context = await browser.newContext()
  const page = await context.newPage()
  return {
    // one begun as the page is replaced never comes back, so it is given up and taken again
    shoot: (session: CDPSession) => steady(() => new Promise<string>((done, fail) => {
      const late = setTimeout(() => fail(new Error("no picture came")), 1000)
      session.send("Page.captureScreenshot", { format: "jpeg", quality: 90 }).then(got => done(got.data), fail).finally(() => clearTimeout(late))
    })),
    draw: (drawing: Drawing) => page.evaluate(draw, drawing),
    /** A plain square stands for any app's picture. */
    icon: () => page.evaluate(() => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 64, height: 64 })
      const brush = canvas.getContext("2d")!
      brush.fillStyle = "#2a6fdb"
      brush.fillRect(0, 0, 64, 64)
      return canvas.toDataURL("image/png").split(",")[1]!
    }),
    close: () => context.close(),
  }
}

/** Whether a private field is not where it was, or one came or went. */
export const moved = (before: Box[], after: Box[]) =>
  before.length !== after.length || before.some((a, i) => a.some((part, side) => Math.abs(part - after[i]![side]!) > 1))

/** The password fields on show, also those a screen reader isn't told of. Runs in the page. */
function passwords() {
  const roots: (Document | ShadowRoot)[] = [document], found: number[][] = []
  for (const root of roots) {
    for (const element of root.querySelectorAll("*")) {
      if (element.shadowRoot) roots.push(element.shadowRoot)
      if (!element.matches("input[type=password]") || !element.checkVisibility({ visibilityProperty: true })) continue
      const r = element.getBoundingClientRect()
      found.push([r.x, r.y, r.width, r.height])
    }
  }
  return found
}

/** The words painted in a place, and whether a picture lies there that can't be read. Runs in the page. */
function painted(area: number[]) {
  const [ax, ay, aw, ah] = area as Box
  const sheet = new CSSStyleSheet()
  sheet.replaceSync("* { pointer-events: auto !important }") // or what can't be clicked couldn't be found on top
  const roots: (Document | ShadowRoot)[] = [document]
  for (const root of roots) for (const element of root.querySelectorAll("*")) if (element.shadowRoot) roots.push(element.shadowRoot)
  for (const root of roots) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet]

  const parent = (e: Element) => e.parentElement ?? (e.getRootNode() as ShadowRoot).host
  const alpha = (colour: string) => Number(/(?:rgba\([^)]*,|\/)\s*([\d.]+)\)$/.exec(colour)?.[1] ?? (colour === "transparent" ? 0 : 1))
  const solid = (style: CSSStyleDeclaration) => alpha(style.backgroundColor) > 0.5 || style.backgroundImage !== "none"
  const paints = (e: Element) => /^(IMG|CANVAS|VIDEO)$/.test(e.tagName) || solid(getComputedStyle(e))
    || ["::before", "::after"].some(pseudo => { const style = getComputedStyle(e, pseudo); return style.content !== "none" && solid(style) })
  const inside = (x: number, y: number) => x >= ax && x <= ax + aw && y >= ay && y <= ay + ah

  /** Whether nothing that paints lies between the person and this element at that place. */
  function onTop(element: Element, x: number, y: number) {
    for (const hit of (element.getRootNode() as Document).elementsFromPoint(x, y)) {
      if (hit === element) return true
      if (paints(hit)) return false
    }
    return false
  }
  function readable(element: Element, style: CSSStyleDeclaration, colour: string) {
    if (parseFloat(style.fontSize) < 4 || alpha(colour) < 0.1) return false
    let behind = "rgb(255, 255, 255)"
    for (let up: Element | undefined = element; up; up = parent(up)) {
      const own = getComputedStyle(up)
      if (own.backgroundImage !== "none") return true
      if (alpha(own.backgroundColor) > 0.5) { behind = own.backgroundColor; break }
    }
    const parts = (value: string) => value.match(/[\d.]+/g)!.slice(0, 3).map(Number)
    return !colour.startsWith("rgb") || !behind.startsWith("rgb") || parts(colour).some((part, i) => Math.abs(part - parts(behind)[i]!) > 24)
  }
  function shown(element: Element, x: number, y: number) {
    if (!inside(x, y) || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
    for (let up: Element | undefined = element; up && up !== document.body && up !== document.documentElement; up = parent(up)) {
      const style = getComputedStyle(up)
      if (style.overflowX === "visible" && style.overflowY === "visible") continue
      const r = up.getBoundingClientRect()
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) return false
    }
    return onTop(element, x, y)
  }

  const words: { text: string; box: number[] }[] = []
  let picture = false
  const add = (text: string, r: DOMRect) => { if (text.trim()) words.push({ text: text.trim(), box: [r.x, r.y, r.width, r.height] }) }
  try {
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const element = node.parentElement
        if (!element || /^(SCRIPT|STYLE|OPTION|TEXTAREA)$/.test(element.tagName)) continue
        const style = getComputedStyle(element)
        if (!readable(element, style, element instanceof SVGElement ? style.fill : style.webkitTextFillColor)) continue
        for (const word of node.textContent!.matchAll(/\S+/g)) {
          const range = document.createRange()
          range.setStart(node, word.index)
          range.setEnd(node, word.index + word[0].length)
          const r = range.getClientRects()[0]
          if (r && shown(element, r.x + r.width / 2, r.y + r.height / 2)) add(word[0], r)
        }
      }
      for (const element of root.querySelectorAll<HTMLInputElement>("*")) {
        const r = element.getBoundingClientRect()
        const x = r.x + r.width / 2, y = r.y + r.height / 2
        if (!shown(element, x, y)) continue
        for (const pseudo of ["::before", "::after"]) {
          const style = getComputedStyle(element, pseudo)
          const said = /^"(.*)"$/s.exec(style.content)?.[1]
          if (said && style.visibility === "visible" && style.opacity !== "0" && readable(element, style, style.webkitTextFillColor)) add(said, r)
        }
        const style = getComputedStyle(element)
        if (/^(submit|button|reset)$/.test(element.type) && element.tagName === "INPUT") add(element.value || (element.type === "reset" ? "Reset" : element.type === "submit" ? "Submit" : ""), r)
        else if (element.tagName === "SELECT") add((element as never as HTMLSelectElement).selectedOptions[0]?.label ?? "", r)
        else if ((element.tagName === "INPUT" && !/^(password|checkbox|radio|hidden|image|file|range|color)$/.test(element.type)) || element.tagName === "TEXTAREA") {
          if (readable(element, style, style.webkitTextFillColor)) add(element.value || element.placeholder, r)
        }
        // words can be drawn in a canvas or a film, and a button that is a picture may say anything
        const drawn = /^(CANVAS|VIDEO)$/.test(element.tagName)
          || ((element.tagName === "IMG" || element.type === "image" || style.backgroundImage.includes("url(")) && !!element.closest("button, input, [role=button]"))
        if (drawn && r.width > 40 && r.height > 16) picture = true
      }
    }
  } finally {
    for (const root of roots) root.adoptedStyleSheets = root.adoptedStyleSheets.filter(one => one !== sheet)
  }
  return { words, picture }
}

async function inFrames<T>(session: CDPSession, what: (given: number[]) => T, given: (offset: [number, number]) => number[] = () => []) {
  return Promise.all((await frames(session)).map(async ({ context, offset }) => {
    const { result, exceptionDetails } = await session.send("Runtime.evaluate", { contextId: context, expression: `(${what})(${JSON.stringify(given(offset))})`, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return { offset, got: result.value as T }
  }))
}

export async function passwordBoxes(session: CDPSession): Promise<Box[]> {
  const found = await steady(() => inFrames(session, passwords))
  return found.flatMap(({ offset: [dx, dy], got }) => got.map(([x, y, w, h]) => [x! + dx, y! + dy, w!, h!] as Box))
}

/** What the picture would say there, read from the page itself. Nothing for a place that touches a password field. */
export async function glance(session: CDPSession, [x, y, w, h]: Frame): Promise<string> {
  const touches = ([a, b, c, d]: Box) => x - 4 < a + c && a < x + w + 4 && y - 4 < b + d && b < y + h + 4
  if ((await passwordBoxes(session)).some(touches)) return ""
  const found = await steady(() => inFrames(session, painted, ([dx, dy]) => [x - dx, y - dy, w, h]))
  const words = found.flatMap(({ offset: [dx, dy], got }) => got.words.map(word => ({ text: word.text, box: [word.box[0]! + dx, word.box[1]! + dy, word.box[2]!, word.box[3]!] as Box })))
  if (!words.length && found.some(one => one.got.picture)) throw new Sorry("What is drawn there can't be read.")
  return inOrder(words, word => word.box).map(word => word.text).join(" ")
}
