// Reads a page as a screen reader gets it, and names things as mac/Sources/Hand/Naming.swift does. The page's own
// scripts can't bend it: what is asked of the elements is asked in a world of its own.
import type { CDPSession } from "playwright"
import type { Control, Role } from "../src/hand.ts"
import { Sorry } from "../src/line.ts"

export type Box = [x: number, y: number, w: number, h: number] // in the window
export type Held = { object: string; offset: [number, number] }
type Spot = { context: number; offset: [number, number]; clip?: Box; loader: string; frameId: string; around: Held[] }

/** One thing in the accessibility tree. `box` is all of it, `view` what of it shows now. */
export type Item = {
  backend: number
  loader: string
  object?: string
  offset: [number, number] // of its frame in the window
  around: Held[] // the frames it is in, from the nearest
  role: string
  name: string
  value: string
  states: Record<string, unknown>
  parent?: number
  within?: string[] // every part of the page it is in, from the top, itself last. Also the parts that are no items
  tag: string
  type: string
  href: string
  domId: string
  pressable: boolean
  box: Box
  view?: Box
  reach: boolean // shows now, or would once scrolled to
  above: boolean
  below: boolean
}

export const join = (words: string) => words.replace(/\s+/g, " ").trim().slice(0, 200)
const large = (box: Box | undefined) => !!box && box[2] >= 2 && box[3] >= 2
export const shows = (item: Item) => large(item.view)

export function cut([x, y, w, h]: Box, [a, b, c, d]: Box): Box {
  const left = Math.max(x, a), top = Math.max(y, b)
  return [left, top, Math.max(0, Math.min(x + w, a + c) - left), Math.max(0, Math.min(y + h, b + d) - top)]
}

// ---------- Asked in the page ----------

/** For each element or text: its place, what clips it and what kind it is. Runs in the page. */
function facts(...nodes: Node[]) {
  type Edges = { l: number; t: number; r: number; b: number }
  const clip = (a: Edges, to: { left: number; top: number; right: number; bottom: number }): Edges =>
    ({ l: Math.max(a.l, to.left), t: Math.max(a.t, to.top), r: Math.min(a.r, to.right), b: Math.min(a.b, to.bottom) })
  const box = (e: any): number[] => [e.l, e.t, Math.max(0, e.r - e.l), Math.max(0, e.b - e.t)]
  const parent = (e: Element) => e.parentElement ?? (e.getRootNode() as ShadowRoot).host
  return nodes.map(given => {
    const node = given.nodeType === 9 ? (given as Document).documentElement : given
    const element = (node.nodeType === 1 ? node : node.parentElement ?? (node.parentNode as ShadowRoot).host) as HTMLInputElement
    const range = document.createRange()
    range.selectNodeContents(node)
    const rects = [...(node.nodeType === 1 ? element.getClientRects() : range.getClientRects())].filter(r => r.width > 0 && r.height > 0)
    const all = rects.length
      ? { l: Math.min(...rects.map(r => r.left)), t: Math.min(...rects.map(r => r.top)), r: Math.max(...rects.map(r => r.right)), b: Math.max(...rects.map(r => r.bottom)) }
      : { l: 0, t: 0, r: 0, b: 0 }
    let view = clip(all, { left: 0, top: 0, right: innerWidth, bottom: innerHeight }), reach = all
    let above = all.b <= 0, below = all.t >= innerHeight
    for (let up = node.nodeType === 1 ? parent(element) : element; up && up !== document.body && up !== document.documentElement; up = parent(up)) {
      if (getComputedStyle(element).position === "fixed") break
      const style = getComputedStyle(up)
      if (style.overflowX === "visible" && style.overflowY === "visible") continue
      const r = up.getBoundingClientRect()
      view = clip(view, r)
      above ||= all.b <= r.top
      below ||= all.t >= r.bottom
      if (!/auto|scroll/.test(style.overflow + style.overflowY + style.overflowX)) reach = clip(reach, r)
    }
    if (reach.r + scrollX <= 0 || reach.b + scrollY <= 0) reach = { l: 0, t: 0, r: 0, b: 0 }
    const visible = (e: Element) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    // a tick box is often drawn by its label, with the box itself clear
    const clear = !visible(element) && !(/^(checkbox|radio)$/.test(element.type) && [...element.labels ?? []].some(visible))
    const own = getComputedStyle(element).cursor === "pointer" && (!parent(element) || getComputedStyle(parent(element)!).cursor !== "pointer")
    return {
      box: box(all), view: clear ? undefined : box(view), reach: !clear && reach.r - reach.l >= 2 && reach.b - reach.t >= 2, above, below,
      tag: element.tagName, type: element.tagName === "INPUT" ? element.type : "", domId: element.id,
      href: element.closest("a")?.href ?? "", pressable: node.nodeType === 1 && element.tagName !== "LABEL" && (own || element.hasAttribute("onclick")),
    }
  })
}

/** Where a frame's content starts, and what of it shows. Runs in the page around it. */
function content(this: HTMLElement) {
  const r = this.getBoundingClientRect(), style = getComputedStyle(this)
  return [r.left + this.clientLeft + parseFloat(style.paddingLeft), r.top + this.clientTop + parseFloat(style.paddingTop), this.clientWidth, this.clientHeight]
}

export async function world(session: CDPSession, frameId: string): Promise<number> {
  return (await session.send("Page.createIsolatedWorld", { frameId, worldName: "hand" })).executionContextId
}

export async function resolve(session: CDPSession, context: number, backendNodeId: number): Promise<string | undefined> {
  try {
    return (await session.send("DOM.resolveNode", { backendNodeId, executionContextId: context })).object.objectId
  } catch { return undefined } // made by the style, or gone meanwhile
}

export async function ask<T>(session: CDPSession, on: string, what: (this: any, ...given: any[]) => T, ...given: unknown[]): Promise<Awaited<T>> {
  const { result, exceptionDetails } = await session.send("Runtime.callFunctionOn", {
    objectId: on, functionDeclaration: what.toString(), arguments: given.map(value => ({ value })), returnByValue: true, awaitPromise: true,
  })
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
  return result.value as Awaited<T>
}

// ---------- The tree ----------

const skipped = new Set(["InlineTextBox", "MenuListPopup"])

/** The page and each frame in it, with where it lies in the window. */
export async function frames(session: CDPSession): Promise<{ context: number; offset: [number, number] }[]> {
  const found: { context: number; offset: [number, number] }[] = []
  async function add(tree: any, offset: [number, number]) {
    const context = await world(session, tree.frame.id)
    found.push({ context, offset })
    for (const child of tree.childFrames ?? []) {
      try {
        const { backendNodeId } = await session.send("DOM.getFrameOwner", { frameId: child.frame.id })
        const owner = await resolve(session, context, backendNodeId)
        if (!owner) continue
        const [x, y] = await ask(session, owner, content)
        await add(child, [offset[0] + x!, offset[1] + y!])
      } catch { /* gone meanwhile */ }
    }
  }
  await add((await session.send("Page.getFrameTree")).frameTree, [0, 0])
  return found
}

async function readFrame(session: CDPSession, tree: any, spot: Spot, items: Item[], root: number | undefined): Promise<void> {
  const { nodes } = await session.send("Accessibility.getFullAXTree", { frameId: spot.frameId })
  const byId = new Map(nodes.map(node => [node.nodeId, node]))
  const frames = new Map<number, any>()
  for (const child of tree.childFrames ?? []) {
    try { frames.set((await session.send("DOM.getFrameOwner", { frameId: child.frame.id })).backendNodeId, child) } catch { /* gone meanwhile */ }
  }
  const found: { item: Item; child?: any }[] = []
  const walk = (id: string, parent: number | undefined, groups: string[]) => {
    const node = byId.get(id)
    if (!node || skipped.has(node.role?.value)) return
    let here = parent
    const within = [...groups, `${spot.frameId} ${id}`]
    const backend = node.backendDOMNodeId
    if (!node.ignored && backend !== undefined) {
      here = items.length
      const item = {
        backend, loader: spot.loader, parent, within, offset: spot.offset, around: spot.around, role: String(node.role?.value ?? ""), name: String(node.name?.value ?? ""), value: String(node.value?.value ?? ""),
        states: Object.fromEntries((node.properties ?? []).map(one => [one.name, one.value.value])),
        tag: "", type: "", href: "", domId: "", pressable: false, box: [0, 0, 0, 0] as Box, reach: false, above: false, below: false,
      } satisfies Item
      items.push(item)
      found.push({ item, child: frames.get(backend) })
    }
    for (const child of node.childIds ?? []) walk(child, here, within)
  }
  if (nodes[0]) walk(nodes[0].nodeId, root, root === undefined ? [] : items[root]!.within!)

  await Promise.all(found.map(async ({ item }) => { item.object = await resolve(session, spot.context, item.backend) }))
  const known = found.map(one => one.item).filter(item => item.object)
  if (known.length) {
    const answer = await session.send("Runtime.callFunctionOn", {
      executionContextId: spot.context, functionDeclaration: facts.toString(), arguments: known.map(item => ({ objectId: item.object })), returnByValue: true,
    })
    if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text)
    const got = answer.result.value as ReturnType<typeof facts>
    const [dx, dy] = spot.offset
    known.forEach((item, i) => {
      const one = got[i]!
      const place = ([x, y, w, h]: number[]): Box => [x! + dx, y! + dy, w!, h!]
      Object.assign(item, one, { box: place(one.box), view: one.view && place(one.view) })
      if (spot.clip && item.view) item.view = cut(item.view, spot.clip)
    })
  }

  for (const { item, child } of found) {
    if (!child || !item.object) continue
    const [x, y, w, h] = await ask(session, item.object, content)
    const offset: [number, number] = [spot.offset[0] + x!, spot.offset[1] + y!]
    const whole: Box = [offset[0], offset[1], w!, h!]
    const clip = item.view ? cut(whole, item.view) : [0, 0, 0, 0] as Box
    const around = [{ object: item.object, offset: item.offset }, ...item.around]
    const next = { context: await world(session, child.frame.id), offset, clip, loader: child.frame.loaderId, frameId: child.frame.id, around }
    await readFrame(session, child, next, items, items.indexOf(item))
  }
}

/** A page that is replaced while it is read is read again: nothing has been done to it yet. */
export async function steady<T>(read: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await read()
    } catch (error) {
      if (tries === 40 || error instanceof Sorry || /closed/i.test(String(error))) throw error
      await new Promise(over => setTimeout(over, 10))
    }
  }
}

/** Every node of the page and the frames in it, in the page's own order. */
export const readPage = (session: CDPSession) => steady(() => readOnce(session))

async function readOnce(session: CDPSession): Promise<Item[]> {
  const { frameTree } = await session.send("Page.getFrameTree")
  const spot = { context: await world(session, frameTree.frame.id), offset: [0, 0] as [number, number], loader: frameTree.frame.loaderId, frameId: frameTree.frame.id, around: [] }
  const items: Item[] = []
  await readFrame(session, frameTree, spot, items, undefined)
  // what listens for a press without looking like it
  const { result } = await session.send("Runtime.evaluate", { expression: "document.documentElement", contextId: spot.context })
  if (result.objectId) {
    const { listeners } = await session.send("DOMDebugger.getEventListeners", { objectId: result.objectId, depth: -1 })
    const pressed = new Set(listeners.filter(one => /^(click|mousedown|pointerdown)$/.test(one.type)).map(one => one.backendNodeId))
    for (const item of items) if (pressed.has(item.backend) && !/^(HTML|BODY|LABEL)$/.test(item.tag)) item.pressable = true
  }
  return items
}

// ---------- Naming ----------

const roles: Record<string, Role> = {
  button: "button", link: "link", textbox: "field", searchbox: "field", spinbutton: "field", combobox: "field", Date: "field",
  DateTime: "field", InputTime: "field", checkbox: "box", switch: "box", radio: "choice", PopUpButton: "menu", tab: "tab", slider: "slider",
  menuitem: "item", menuitemcheckbox: "item", menuitemradio: "item", option: "item", treeitem: "item",
}
const popping = (item: Item) => !!item.states.hasPopup && item.states.hasPopup !== "false"

function roleOf(item: Item): Role | undefined {
  if (item.role === "combobox" && item.tag === "SELECT") return "menu"
  if (item.role === "button" && popping(item)) return "menu"
  return roles[item.role] ?? (item.pressable ? "other" : undefined) // dropped below if it has no words
}

export type Named = { control: Omit<Control, "mark" | "after">; item: number; beside: string; was: string; secret: boolean }
type Text = { item: number; words: string; heading: boolean }

export function readNames(items: Item[]) {
  const children: number[][] = items.map(() => [])
  items.forEach((item, i) => { if (item.parent !== undefined) children[item.parent]!.push(i) })
  const role = items.map(roleOf)
  // a box that only holds other controls is no control
  const holds = (i: number): boolean => children[i]!.some(child => (role[child] !== undefined && role[child] !== "other") || holds(child))
  role.forEach((one, i) => { if (one === "other" && holds(i)) role[i] = undefined })

  function inside(index: number): string {
    const texts: string[] = [], names: string[] = [], queue = [...children[index]!]
    while (queue.length && texts.length < 100) {
      const next = queue.shift()!
      if (items[next]!.role === "StaticText") texts.push(items[next]!.name)
      else names.push(items[next]!.name)
      queue.unshift(...children[next]!)
    }
    return join(texts.join(" ")) || join(names.join(" "))
  }
  role.forEach((one, i) => { if (one === "other" && !join(items[i]!.name) && !inside(i)) role[i] = undefined })

  const texts: Text[] = [], under = new Map<number, number[]>(), taken: boolean[] = []
  items.forEach((item, i) => {
    const up = item.parent
    taken[i] = up !== undefined && (taken[up]! || role[up] !== undefined || items[up]!.role === "heading")
    if (taken[i] || role[i] !== undefined || !item.reach) return
    const heading = item.role === "heading"
    const words = item.role === "StaticText" ? join(item.name) : heading ? join(item.name) || inside(i) : ""
    if (!words) return
    texts.push({ item: i, words, heading })
    for (let above = up; above !== undefined; above = items[above]!.parent) {
      if (!under.has(above)) under.set(above, [])
      under.get(above)!.push(texts.length - 1)
    }
  })

  /** In the closest thing around it that has words: the nearest heading above it, else the nearest words above, else the first after. */
  function beside(index: number): string {
    for (let up = items[index]!.parent; up !== undefined; up = items[up]!.parent) {
      const here = under.get(up)
      if (!here) continue
      const before = here.filter(t => texts[t]!.item < index)
      const text = before.findLast(t => texts[t]!.heading) ?? before.at(-1) ?? here.find(t => texts[t]!.heading) ?? here[0]!
      return texts[text]!.words.slice(0, 80)
    }
    return ""
  }

  const found: Named[] = []
  items.forEach((item, i) => {
    const kind = role[i]
    if (!kind || !item.reach) return
    let name = join(item.name)
    if (!name && kind !== "field" && kind !== "slider") name = inside(i)
    const [x, y, w, h] = item.box.map(Math.round) as Box
    const control: Named["control"] = { role: kind, name, at: [x, y, w, h] }
    const secret = kind === "field" && item.type === "password"
    if (secret) control.secret = true
    if ((kind === "field" || kind === "slider" || kind === "menu") && !secret && item.value && item.tag !== "BUTTON") control.value = item.value
    if (kind === "box" || kind === "choice" || kind === "tab") control.on = [item.states.checked, item.states.selected, item.states.pressed].some(state => state === true || state === "true")
    if (item.states.disabled === true) control.off = true
    if (item.states.focused === true) control.focused = true
    if (kind === "field" && (item.tag === "TEXTAREA" || item.states.multiline === true)) control.many = true
    if (kind === "menu" || item.role === "combobox") control.opens = true
    if (item.role === "searchbox" || item.type === "search") control.search = true
    const near = beside(i)
    found.push({ control, item: i, beside: near, secret, was: JSON.stringify([item.role, item.type, name, item.href, item.domId, near]) })
  })
  const count = new Map<string, number>()
  for (const one of found) count.set(one.control.name, (count.get(one.control.name) ?? 0) + 1)
  for (const one of found) if ((!one.control.name || count.get(one.control.name)! > 1) && one.beside) one.control.near = one.beside

  return { controls: inOrder(found, one => items[one.item]!.box), texts: inOrder(texts, one => items[one.item]!.box) }
}

/** Rows from the top, then left to right. A row is what overlaps its first by half its height. */
export function inOrder<T>(list: T[], box: (one: T) => Box): T[] {
  const sorted = [...list].sort((a, b) => box(a)[1] - box(b)[1] || box(a)[0] - box(b)[0])
  const rows: T[][] = []
  for (const one of sorted) {
    const [, y, , h] = box(one)
    const top = rows.at(-1) && box(rows.at(-1)![0]!)
    if (top && Math.min(top[1] + top[3], y + h) - y >= h / 2) rows.at(-1)!.push(one)
    else rows.push([one])
  }
  return rows.flatMap(row => row.sort((a, b) => box(a)[0] - box(b)[0]))
}

// ---------- What is read, in order ----------

function union(boxes: Box[]): Box {
  const left = Math.min(...boxes.map(box => box[0])), top = Math.min(...boxes.map(box => box[1]))
  return [left, top, Math.max(...boxes.map(box => box[0] + box[2])) - left, Math.max(...boxes.map(box => box[1] + box[3])) - top]
}

type Part<T> = { own?: T; boxes: Box[]; parts: Map<string, Part<T>> }

/** What belongs together stays together: at each level of the tree, what is in it is put into reading order by the
 *  boxes around what is listed of it. So a card is read whole, then the next one. */
function together<T extends { item: number }>(items: Item[], list: T[]): T[] {
  const top: Part<T> = { boxes: [], parts: new Map() }
  for (const one of [...list].sort((a, b) => a.item - b.item)) {
    const item = items[one.item]!
    let at = top
    for (const id of item.within!) {
      let next = at.parts.get(id)
      if (!next) at.parts.set(id, next = { boxes: [], parts: new Map() })
      next.boxes.push(item.box)
      at = next
    }
    at.own = one
  }
  const read = (part: Part<T>): T[] => [
    ...(part.own ? [part.own] : []),
    ...inOrder([...part.parts.values()].map(inner => ({ inner, box: union(inner.boxes) })), one => one.box).flatMap(one => read(one.inner)),
  ]
  return read(top)
}

/** The controls and words that are listed, as one is read after the other: each control says how many words come before it. */
export function listed(items: Item[], look: ReturnType<typeof readNames>, is: (item: Item) => boolean) {
  const all = [...look.controls.map(named => ({ item: named.item, named })), ...look.texts.map(text => ({ item: text.item, text }))]
  const controls: (Named & { after: number })[] = [], words: string[] = [], places: number[] = [] // places: the item each line is of
  for (const one of together(items, all.filter(one => is(items[one.item]!)))) {
    if ("named" in one) controls.push({ ...one.named, after: words.length })
    else words.push(one.text.words), places.push(one.text.item)
  }
  return { controls, words, places }
}
