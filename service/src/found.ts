import { limits } from "../../engine/src/limits.ts"
import type { Block, Found } from "./contract.ts"
import { hideText, visible } from "./private-fields.ts"

const most = limits.found

type Said = Record<string, unknown>
const record = (value: unknown): Said => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Said : {})
const some = <T>(value: unknown, many: number, read: (one: unknown) => T | undefined): T[] =>
  (Array.isArray(value) ? value : []).flatMap(one => { const got = read(one); return got === undefined ? [] : [got] }).slice(0, many)
const filled = <T>(list: T[]) => (list.length ? list : undefined)
/** Only what is there: a key with nothing in it is left out. */
const given = <T extends object>(from: T): T => Object.fromEntries(Object.entries(from).filter(([, value]) => value !== undefined)) as T

// A press sends what is shown, so nothing that takes no room on the screen may stay in it. The joiners and the emoji
// selector stay, as in visible().
const unshown = /(?!\u200c|\u200d|\ufe0f)[\p{Default_Ignorable_Code_Point}\u2800]|(?![\t\n\r])\p{Cc}/gu

function text(value: unknown, letters: number, lines = false): string | undefined {
  if (typeof value !== "string" && !(typeof value === "number" && Number.isFinite(value))) return undefined
  const plain = visible(hideText(String(value))).replace(unshown, "")
  const all = Array.from((lines ? plain.replace(/\r\n?/g, "\n") : plain.replace(/\s+/g, " ")).trim())
  if (!all.length) return undefined
  return all.length > letters ? `${all.slice(0, letters - 1).join("").trimEnd()}…` : all.join("")
}
const short = (value: unknown) => text(value, most.letters)
const button = (value: unknown) => text(value, most.buttonLetters)

function address(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > most.addressLetters) return undefined
  try {
    const url = new URL(value.trim())
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return undefined
    return url.href.length <= most.addressLetters && hideText(url.href) === url.href ? url.href : undefined
  } catch {
    return undefined
  }
}

function block(value: unknown): Block | undefined {
  const said = record(value), title = short(said.title)
  switch (said.is) {
    case "choices": {
      const options = filled(some(said.options, most.options, one => {
        const o = record(one), name = short(o.name)
        return name === undefined ? undefined : given({ name, about: short(o.about), price: short(o.price), more: filled(some(o.more, most.lines, short)), url: address(o.url), best: short(o.best), button: button(o.button) })
      }))
      return options && given({ is: said.is, title, options })
    }
    case "answer": {
      const answer = short(said.value)
      return answer === undefined ? undefined : given({ is: said.is, of: short(said.of), value: answer, more: text(said.more, most.wordLetters, true) })
    }
    case "compare": {
      // A column without a name keeps its place, so that the cells after it stay under their own.
      const columns = (Array.isArray(said.columns) ? said.columns : []).slice(0, most.columns).map(one => given({ name: short(record(one).name) ?? "", number: record(one).number === true ? true as const : undefined }))
      const rows = filled(some(said.rows, most.rows, one => {
        const r = record(one), cells = columns.map((_, i) => short((Array.isArray(r.cells) ? r.cells : [])[i]) ?? "")
        return cells.some(Boolean) ? given({ cells, best: short(r.best) }) : undefined
      }))
      return columns.some(column => column.name) && rows ? given({ is: said.is, title, columns, rows }) : undefined
    }
    case "chart": {
      const points = some(said.points, most.points, one => {
        const p = record(one), at = short(p.at)
        return at !== undefined && typeof p.value === "number" && Number.isFinite(p.value) ? { at, value: p.value } : undefined
      })
      if (points.length < 2) return undefined
      return given({ is: said.is, title, as: said.as === "bars" ? "bars" as const : "line" as const, before: button(said.before), after: button(said.after), points, more: text(said.more, most.wordLetters, true) })
    }
    case "receipt": {
      const state = button(said.state)
      return state === undefined ? undefined : { is: said.is, state, rows: some(said.rows, most.rows, one => {
        const r = record(one), name = short(r.name), value = short(r.value)
        return name === undefined || value === undefined ? undefined : { name, value }
      }) }
    }
    case "list": {
      const items = filled(some(said.items, most.items, one => {
        const o = record(one), name = short(o.title)
        return name === undefined ? undefined : given({ title: name, about: short(o.about), from: short(o.from), url: address(o.url), button: button(o.button) })
      }))
      return items && given({ is: said.is, title, items })
    }
    case "words": {
      const words = text(said.words, most.wordLetters, true)
      return words === undefined ? undefined : { is: said.is, words }
    }
    case "buttons": {
      const buttons = filled(some(said.buttons, most.buttons, button))
      return buttons && { is: said.is, buttons }
    }
    default: return undefined
  }
}

/** What the AI gave to show, as far as it can be shown. Nothing of it left means the words are shown, as ever. */
export function readFound(said: { show?: unknown; from?: unknown }, now: number): Found | undefined {
  const blocks = some(said.show, most.blocks, block)
  if (!blocks.length) return undefined
  const from = filled(some(said.from, most.sources, one => {
    const s = record(one), name = short(s.name)
    return name === undefined ? undefined : given({ name, url: address(s.url) })
  }))
  return given({ at: now, from, blocks })
}
