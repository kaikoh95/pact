// Names things as mac/Sources/Hand/Naming.swift does.
import type { Control, Role } from "../src/hand.ts"

export type Box = [x: number, y: number, w: number, h: number] // in the window
export type Held = { object: string; offset: [number, number] }

/** `box` is all of it, `view` what of it shows now. */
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

const roles: Record<string, Role> = {
  button: "button", link: "link", textbox: "field", searchbox: "field", spinbutton: "field", combobox: "field", Date: "field",
  DateTime: "field", InputTime: "field", checkbox: "box", switch: "box", radio: "choice", PopUpButton: "menu", tab: "tab", slider: "slider",
  menuitem: "item", menuitemcheckbox: "item", menuitemradio: "item", option: "item", treeitem: "item",
}
const popping = (item: Item) => !!item.states.hasPopup && item.states.hasPopup !== "false"

function roleOf(item: Item): Role | undefined {
  if (item.role === "combobox" && item.tag === "SELECT") return "menu"
  if (item.role === "button" && popping(item)) return "menu"
  return roles[item.role] ?? (item.pressable ? "other" : undefined)
}

export type Named = { control: Omit<Control, "mark" | "after">; item: number; beside: string; was: string; secret: boolean }
type Text = { item: number; words: string; heading: boolean }

export function readNames(items: Item[]) {
  const children: number[][] = items.map(() => [])
  items.forEach((item, i) => { if (item.parent !== undefined) children[item.parent]!.push(i) })
  const role = items.map(roleOf)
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

function union(boxes: Box[]): Box {
  const left = Math.min(...boxes.map(box => box[0])), top = Math.min(...boxes.map(box => box[1]))
  return [left, top, Math.max(...boxes.map(box => box[0] + box[2])) - left, Math.max(...boxes.map(box => box[1] + box[3])) - top]
}

type Part<T> = { own?: T; boxes: Box[]; parts: Map<string, Part<T>> }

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

export function listed(items: Item[], look: ReturnType<typeof readNames>, is: (item: Item) => boolean) {
  const all = [...look.controls.map(named => ({ item: named.item, named })), ...look.texts.map(text => ({ item: text.item, text }))]
  const controls: (Named & { after: number })[] = [], words: string[] = [], places: number[] = []
  for (const one of together(items, all.filter(one => is(items[one.item]!)))) {
    if ("named" in one) controls.push({ ...one.named, after: words.length })
    else words.push(one.text.words), places.push(one.text.item)
  }
  return { controls, words, places }
}
