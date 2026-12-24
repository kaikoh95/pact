// Acting in a window, with the checks of mac/Sources/Hand/{Target,Pressing,Typing,Moving}.swift in the same order.
import type { CDPSession, Page } from "playwright"
import type { Did } from "../src/hand.ts"
import { Sorry } from "../src/line.ts"
import { HEIGHT, WIDTH } from "./hand-look.ts"
import type { Marks } from "./hand-marks.ts"
import { ask, readNames, readPage, shows, type Box, type Item, type Named } from "./hand-read.ts"

export type Window = { id: number; page: Page; session: CDPSession; front(): boolean }
type Why = Extract<Did, { did: false }>["why"]
type Target = Named & { it: Item; object: string; middle: [number, number] }

class Refused extends Error {
  did: Did
  constructor(why: Why, options?: string[]) {
    super(why)
    this.did = { did: false, why, ...(options && { options }) }
  }
}
const done = (how: Extract<Did, { did: true }>["how"]): Did => ({ did: true, how })

// ---------- Asked in the page ----------

/** Whether what is on top at a place is this element, something in it, or its label. Runs in the page. */
function reaches(this: Node, x: number, y: number) {
  let hit: any = document.elementFromPoint(x, y)
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(x, y)
    if (!inner || inner === hit) break
    hit = inner
  }
  for (; hit; hit = hit.parentNode ?? hit.host) if (hit === this || hit.control === this) return true
  return false
}

/** What a field or a list holds now, and whether it can be written in. Runs in the page. */
function holds(this: HTMLInputElement) {
  const plain = this.tagName === "INPUT" && !/^(button|submit|reset|checkbox|radio|file|image|range|color|hidden)$/.test(this.type)
  const rich = this.tagName === "TEXTAREA" || this.isContentEditable
  const value = this.tagName === "SELECT" ? (this as never as HTMLSelectElement).selectedOptions[0]?.label ?? "" : plain || this.tagName === "TEXTAREA" ? this.value : rich ? this.innerText : ""
  return { plain, rich, value, secret: this.type === "password" }
}

/** The focus, with everything in it selected, or the caret at its end. Runs in the page. */
function focus(this: HTMLInputElement, all: boolean) {
  this.focus()
  if ((this.getRootNode() as Document).activeElement !== this) return false
  if (this.isContentEditable) {
    const range = document.createRange()
    range.selectNodeContents(this)
    if (!all) range.collapse(false)
    getSelection()!.removeAllRanges()
    getSelection()!.addRange(range)
  } else if (all) this.select?.()
  else if (this.tagName === "TEXTAREA") this.setSelectionRange(this.value.length, this.value.length)
  return true
}

/** Takes the option as typing its first letter would find it, or says what that went by. Runs in the page. */
function pick(this: HTMLSelectElement, option: string) {
  const all = [...this.options ?? []], now = this.selectedOptions?.[0]?.label ?? (this as never as HTMLInputElement).value ?? ""
  if (now === option) return null
  const after = [...all.slice(this.selectedIndex + 1), ...all.slice(0, this.selectedIndex + 1)]
  const cycle = after.filter(one => !one.disabled && one.label.toLowerCase().startsWith(option.charAt(0).toLowerCase()))
  const found = cycle.find(one => one.label === option)
  if (!found) return [now, ...cycle.map(one => one.label).filter(label => label !== now)]
  this.focus()
  found.selected = true
  this.dispatchEvent(new Event("input", { bubbles: true }))
  this.dispatchEvent(new Event("change", { bubbles: true }))
  return null
}

// ---------- Finding it ----------

const middle = ([x, y, w, h]: Box): [number, number] => [x + w / 2, y + h / 2]

async function onTop(window: Window, item: Item, object: string, [x, y]: [number, number]) {
  for (const held of [{ object, offset: item.offset }, ...item.around]) {
    if (!await ask(window.session, held.object, reaches, x - held.offset[0], y - held.offset[1])) return false
  }
  return true
}

async function read(window: Window) {
  const items = await readPage(window.session)
  return { items, named: readNames(items).controls }
}

/** The control that is this mark's, checked as every act checks it, and scrolled to if need be. */
async function target(window: Window, marks: Marks, mark: string, typing = false): Promise<Target> {
  for (const scrolled of [false, true]) {
    const { items, named } = await read(window)
    const found = marks.find(window.id, mark, named, items)
    if (!found) throw new Refused("gone")
    const it = items[found.item]!
    if (found.control.off) throw new Refused("off")
    if (typing && found.secret) throw new Refused("secret")
    if (shows(it) && it.object) {
      const at = middle(it.view!)
      if (!await onTop(window, it, it.object, at)) throw new Refused("covered")
      return { ...found, it, object: it.object, middle: at }
    }
    if (!scrolled) await window.session.send("DOM.scrollIntoViewIfNeeded", { backendNodeId: it.backend })
  }
  throw new Refused("covered")
}

// ---------- Pressing ----------

const isList = (found: Named) => found.control.role === "menu" && !!found.control.value

/** As the Mac's own press does it: the element is told it was pressed, and no pointer comes anywhere near it. */
async function tap(window: Window, object: string) {
  await window.session.send("Runtime.callFunctionOn", {
    objectId: object, userGesture: true, returnByValue: true,
    functionDeclaration: "function () { const it = this.nodeType === 1 ? this : this.parentElement; it.click ? it.click() : it.dispatchEvent(new MouseEvent('click', { bubbles: true })) }",
  })
}

/** The pointer arrives, what is there is compared once more with what was read, and only then is it pressed. */
async function click(window: Window, [x, y]: [number, number], unchanged: () => Promise<boolean>, o: { clickCount?: number; button?: "left" | "right"; only?: boolean } = {}): Promise<Did> {
  await window.page.mouse.move(x, y)
  if (!await unchanged()) return { did: false, why: "gone" }
  // A click of its own sends the ones before it too.
  if (o.only) {
    await window.page.mouse.down(o)
    await window.page.mouse.up(o)
  } else await window.page.mouse.click(x, y, o)
  return done("pointer")
}

/** Whether a press that should have opened a menu did. */
async function opened(window: Window, object: string, before: number) {
  for (let i = 0; i < 6; i++) {
    await pause(50)
    if (await ask(window.session, object, expanded) || (await read(window)).named.length > before) return true
  }
  return false
}
function expanded(this: Element) { return this.getAttribute?.("aria-expanded") === "true" }

export async function press(window: Window, marks: Marks, mark: string): Promise<Did> {
  const found = await target(window, marks, mark)
  if (isList(found)) return { did: false, why: "off" }
  if (found.control.role === "field") return await ask(window.session, found.object, focus, false) ? done("press") : { did: false, why: "covered" }
  const opens = found.control.opens && !await ask(window.session, found.object, expanded)
  const before = opens ? (await read(window)).named.length : 0
  await tap(window, found.object)
  // a menu that opens on the pointer going down gets no such thing from a press
  if (!opens || found.control.role === "link" || await opened(window, found.object, before)) return done("press")
  return click(window, found.middle, () => target(window, marks, mark).then(now => now.middle.join() === found.middle.join(), () => false))
}

/** The control that is on top at a place, if any. */
async function under(window: Window, [x, y]: [number, number]) {
  const { items, named } = await read(window)
  const there = named.filter(one => {
    const view = items[one.item]!.view
    return view && x >= view[0] && x <= view[0] + view[2] && y >= view[1] && y <= view[1] + view[3]
  }).sort((a, b) => a.control.at[2] * a.control.at[3] - b.control.at[2] * b.control.at[3])
  for (const one of there) {
    const it = items[one.item]!
    if (it.object && await onTop(window, it, it.object, [x, y])) return { ...one, object: it.object }
  }
}

export async function point(window: Window, marks: Marks, [x, y]: [number, number], times = 1, right = false, mark?: string, again = false): Promise<Did> {
  if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT) return { did: false, why: "covered" }
  const found = await under(window, [x, y])
  if (mark !== undefined) {
    const { items, named } = await read(window)
    const meant = marks.find(window.id, mark, named, items)
    if (!found || !meant || found.was !== meant.was) return { did: false, why: "gone" }
  }
  if (found?.control.off || (found && isList(found))) return { did: false, why: "off" }
  if (found?.control.role === "link" && (times > 1 || right || again)) return { did: false, why: "off" }
  // the nearest control is pressed like any other. Only a drawing, or more than one press, needs the pointer
  if (found && times === 1 && !right && !again) {
    if (found.control.role === "field") return await ask(window.session, found.object, focus, false) ? done("press") : { did: false, why: "covered" }
    await tap(window, found.object)
    return done("press")
  }
  return click(window, [x, y], async () => (await under(window, [x, y]))?.was === found?.was, { clickCount: again ? 2 : times, button: right ? "right" : "left", only: again })
}

// ---------- Choosing and typing ----------

const plain = (text: string) => text.replace(/\r\n?/g, "\n").replaceAll("\u00a0", " ").replace(/^\n+|\n+$/g, "")
const arrived = (words: string, now: string, before: string) =>
  before ? plain(now) !== plain(before) && plain(now).includes(plain(words)) : plain(now) === plain(words)

export async function choose(window: Window, marks: Marks, mark: string, option: string): Promise<Did> {
  const found = await target(window, marks, mark, true)
  const went = await ask(window.session, found.object, pick, option)
  return went ? { did: false, why: "gone", options: went } : done("keys")
}

export async function type(window: Window, marks: Marks, mark: string | undefined, words: string, clear = false): Promise<Did> {
  if (mark === undefined) return typeAtCaret(window, words, clear)
  const found = await target(window, marks, mark, true)
  const old = await ask(window.session, found.object, holds)
  if (!old.plain && !old.rich) return { did: false, why: "unsure" }
  const replace = clear || old.plain
  if (!await ask(window.session, found.object, focus, replace)) return { did: false, why: "covered" }
  const typed = !replace || clear ? words : old.value + words
  if (typed) await window.page.keyboard.insertText(typed)
  else if (replace) await window.page.keyboard.press("Backspace")
  const now = await ask(window.session, found.object, holds)
  if (!arrived(typed, now.value, replace ? "" : old.value)) return { did: false, why: "unsure" }
  return done(old.plain ? "value" : "keys")
}

const writes = /^(INPUT|TEXTAREA)$/

/** The field the caret is in. */
async function focused(window: Window) {
  const items = await readPage(window.session)
  return items.find(item => item.states.focused === true && item.object && (writes.test(item.tag) || item.role === "textbox"))
}

async function typeAtCaret(window: Window, words: string, clear: boolean): Promise<Did> {
  if (!window.front()) return { did: false, why: "covered" }
  const field = await focused(window)
  if (!field) return { did: false, why: "unsure" } // nowhere to read it back from
  if (field.type === "password") return { did: false, why: "secret" }
  const old = await ask(window.session, field.object!, holds)
  if (clear) await window.page.keyboard.press("Meta+a")
  await window.page.keyboard.insertText(words)
  const now = await ask(window.session, field.object!, holds)
  return arrived(words, now.value, clear ? "" : old.value) ? done("keys") : { did: false, why: "unsure" }
}

// ---------- Keys, scrolling and coming forward ----------

const modifiers: Record<string, string> = { cmd: "Meta", shift: "Shift", alt: "Alt", option: "Alt", ctrl: "Control" }
const keyNames: Record<string, string> = {
  return: "Enter", enter: "Enter", tab: "Tab", space: "Space", escape: "Escape", esc: "Escape", backspace: "Backspace", delete: "Backspace",
  forwarddelete: "Delete", arrowup: "ArrowUp", up: "ArrowUp", arrowdown: "ArrowDown", down: "ArrowDown", arrowleft: "ArrowLeft",
  left: "ArrowLeft", arrowright: "ArrowRight", right: "ArrowRight", pageup: "PageUp", pagedown: "PageDown", home: "Home", end: "End",
}

export async function keys(window: Window, words: string): Promise<Did> {
  const parts = words.toLowerCase().split("+")
  const last = parts.pop()!
  const held = parts.map(part => modifiers[part])
  const key = keyNames[last] ?? (/^[a-z0-9]$/.test(last) ? (words.length === 1 ? words : last) : undefined)
  if (!key || held.includes(undefined)) throw new Sorry("Pact doesn't know that key.")
  if (!window.front()) return { did: false, why: "covered" }
  if (!["Enter", "Tab", "Escape"].includes(key) && (await focused(window))?.type === "password") return { did: false, why: "secret" }
  // a letter with ⌘ is the app's own menu command, and the stand-in's browser has no menu but Select All
  if (/^[a-z0-9]$/i.test(key) && held.includes("Meta") && held.every(one => one === "Meta" || one === "Shift") && !(key === "a" && held.length === 1)) return { did: false, why: "off" }
  await window.page.keyboard.press([...held, key].join("+"))
  return done("keys")
}

/** How far each thing that scrolls has been scrolled. */
async function places(page: Page) {
  const found = await Promise.all(page.frames().map(frame => frame.evaluate(() =>
    [scrollX, scrollY, ...[...document.querySelectorAll("*")].flatMap(one => one.scrollTop || one.scrollLeft ? [one.scrollLeft, one.scrollTop] : [])]).catch(() => [])))
  return JSON.stringify(found)
}
const pause = (ms: number) => new Promise(over => setTimeout(over, ms))

export async function drag(window: Window, from: [number, number], to: [number, number]): Promise<Did> {
  await window.page.mouse.move(...from)
  await window.page.mouse.down()
  await window.page.mouse.move(...to, { steps: 8 })
  await window.page.mouse.up()
  return { did: true, how: "pointer" }
}

/** Only into the field the caret is in, and only if that one is private. */
export async function typeSecret(window: Window, words: string, blank: string[]): Promise<Did> {
  const named = await window.page.evaluate(() => {
    const field = document.activeElement
    if (!(field instanceof HTMLInputElement)) return null
    return { secret: field.type === "password", name: `${field.labels?.[0]?.textContent ?? ""} ${field.getAttribute("aria-label") ?? ""} ${field.placeholder} ${field.name}` }
  })
  if (!named || !(named.secret || blank.some((pattern) => new RegExp(pattern, "iu").test(named.name)))) return { did: false, why: "secret" }
  await window.page.keyboard.insertText(words)
  return { did: true, how: "keys" }
}

export async function scroll(window: Window, marks: Marks, mark: string | undefined, by: [number, number], spot?: [number, number]): Promise<Did> {
  const at = spot ?? (mark === undefined ? [WIDTH / 2, HEIGHT / 2] as const : (await target(window, marks, mark)).middle)
  const before = await places(window.page)
  await window.page.mouse.move(...at)
  let [x, y] = [by[0] * HEIGHT, by[1] * HEIGHT]
  while (x || y) {
    const step = [Math.max(-400, Math.min(400, x)), Math.max(-400, Math.min(400, y))] as const
    await window.page.mouse.wheel(...step)
    x -= step[0]
    y -= step[1]
  }
  // the page scrolls on its own time: it has moved once it differs, and is there once it stays
  let now = before
  for (let i = 0; i < 6 && now === before; i++) { await pause(50); now = await places(window.page) }
  if (now === before) return { did: false, why: "off" }
  for (let i = 0, last = ""; i < 20 && last !== now; i++) { last = now; await pause(100); now = await places(window.page) }
  return done("scroll")
}

/** What an act answers, whatever happens while it is under way. */
export async function answered(window: Window, act: () => Promise<Did>): Promise<Did> {
  try {
    return await act()
  } catch (error) {
    if (error instanceof Refused) return error.did
    if (error instanceof Sorry) throw error
    if (window.page.isClosed()) return { did: false, why: "gone" }
    return { did: false, why: "unsure" } // it may have happened
  }
}
