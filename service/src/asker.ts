// The asker's side before anything leaves: the list an AI suggests, checked by plain code, and what in a part's words
// looks like something of the person's own. The person sees every part whole and sends it with one press.
import { limits, shown } from "../../engine/src/limits.ts"
import { canon } from "../../engine/src/canon.ts"
import { print } from "../../engine/src/crypto.ts"
import { fill } from "../../engine/src/recipe.ts"
import type { Id, Part, RecipePart } from "../../engine/src/types.ts"
import { newId } from "./keys.ts"
import type { PartAsk } from "./parts.ts"

export const MOST_PARTS = limits.list.parts
export const MOST_WORDS = limits.list.partLetters
const LONGEST = limits.list.partMinutes

/** One part as an AI suggests it, or as the page sends it back. after: places in the list, from 1. for: a person. */
export type Suggested = PartAsk & { after?: number[]; from?: number; minutes?: number; for?: string; own?: string[] }
/** What only the asker's Mac has of a part: its words, and the salts of both fingerprints. */
export type Asked = { ask: PartAsk; salt: string; titleSalt: string }
export type Drafted = { parts: Part[]; asks: Record<Id, Asked> }

const strings = (value: unknown, most: number): string[] | undefined =>
  Array.isArray(value) && value.length <= most && value.every(one => typeof one === "string") ? value.map(one => (one as string).trim()) : undefined

/** One part with its fingerprints, under a new id. */
export function asPart(one: Suggested, after: Id[], people?: (name: string) => Id | undefined): { part: Part; asked: Asked } | { no: string } {
  const title = typeof one.title === "string" ? one.title.replace(/\s+/g, " ").trim().slice(0, 200) : ""
  const words = typeof one.words === "string" ? one.words.trim() : ""
  if (!title || !words) return { no: "Each part needs a title and its words." }
  if ([...words].length > MOST_WORDS) return { no: `A part's words can be ${shown(MOST_WORDS)} signs at most.` }
  const columns = one.columns === undefined ? undefined : strings(one.columns, 20)
  const rows = one.rows === undefined ? undefined : strings(one.rows, 2000)
  if ((one.columns !== undefined && !columns?.length) || (one.rows !== undefined && !rows)) return { no: "A table needs its columns, 20 at most, and 2,000 rows at most." }
  if (rows && !columns) return { no: "A table needs its columns." }
  const minutes = one.minutes ?? 30
  if (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > LONGEST) return { no: `A part has 1 to ${shown(LONGEST)} minutes.` }
  if (one.from !== undefined && !(Number.isSafeInteger(one.from) && one.from >= 0)) return { no: "That time can't be read." }
  let whom: Id | undefined
  if (one.for !== undefined) {
    whom = people ? people(String(one.for)) : String(one.for)
    if (whom === undefined) return { no: `${String(one.for).slice(0, 60)} isn't in it.` }
  }
  const own = one.own === undefined ? undefined : strings(one.own, 12)
  if (one.own !== undefined && (!own?.length || own.some(place => !/^[\w.-]{1,255}$/.test(place) || !/[^.]\.[^.]/.test(place)))) return { no: "An own part names its places, each a whole name such as mail.example." }
  if (own && whom === undefined) return { no: "An own part is for exactly one person." }
  const ask: PartAsk = { title, words, ...(columns && { columns }), ...(rows && { rows }), ...(one.files?.length && { files: one.files }) }
  const salt = newId(), titleSalt = newId()
  return {
    part: { id: newId(), title: print(title, titleSalt), ask: print(canon(ask), salt), after, ...(one.from !== undefined && { from: one.from }), minutes, ...(whom !== undefined && { for: [whom] }), ...(own && { own }) },
    asked: { ask, salt, titleSalt },
  }
}

/** A list from what an AI suggests, or why it can't be one. people: finds someone in the room by name or id. */
export function draft(suggested: unknown, people: (name: string) => Id | undefined): Drafted | { no: string } {
  if (!Array.isArray(suggested) || suggested.length < 1 || suggested.length > MOST_PARTS) return { no: `A list has 1 to ${shown(MOST_PARTS)} parts.` }
  const parts: Part[] = [], asks: Record<Id, Asked> = {}
  for (const [i, one] of (suggested as Suggested[]).entries()) {
    if (typeof one !== "object" || one === null) return { no: "A part couldn't be read." }
    const after = one.after ?? []
    if (!Array.isArray(after) || after.some(n => !Number.isSafeInteger(n) || n < 1)) return { no: "A part comes after others by their number in the list." }
    if (after.includes(i + 1)) return { no: "A part can't come after itself." }
    if (after.some(n => n > i)) return { no: "A part can only come after earlier ones." }
    const made = asPart(one, [...new Set(after)].map(n => parts[n - 1]!.id), people)
    if ("no" in made) return { no: `Part ${i + 1}: ${made.no}` }
    parts.push(made.part)
    asks[made.part.id] = made.asked
  }
  return { parts, asks }
}

// ---------- What looks like the person's own ----------

/** The Luhn check, which nearly every card number passes and few other numbers of that length do. */
function card(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - 1 - i])
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9 }
    sum += n
  }
  return sum % 10 === 0
}

const STREET = /\b\d{1,5}[a-z]?\s+(?:[\p{Lu}][\p{L}'.-]*\s+){1,4}(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|way|place|pl|court|ct|square|sq|boulevard|blvd|terrace|crescent|close)\b\.?/iu
const PHONE = /(?<![\d.,$€£])\+?\d[\d\s().-]{7,17}\d(?!\d)/g

/** What a part's words hold that the person may not mean to send: "address", "phone", "card", and names they know. */
export function mentions(ask: Pick<PartAsk, "title" | "words">, names: string[]): string[] {
  const text = `${ask.title}\n${ask.words}`
  const found: string[] = []
  if (STREET.test(text)) found.push("address")
  const numbers = (text.match(PHONE) ?? []).map(run => run.replace(/\D/g, ""))
  if (numbers.some(card)) found.push("card")
  if (numbers.some(digits => !card(digits) && digits.length >= 8 && digits.length <= 15)) found.push("phone")
  for (const name of new Set(names.map(one => one.trim()).filter(one => one.length >= 2))) {
    if (new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(text)) found.push(name)
  }
  return found
}

/** Which pages of a document a part is about, from 1: "pages 1 to 40" in its words, or else all of them. */
export function pagesFor(words: string, count: number): [from: number, to: number] {
  const said = /\bpages?\s+(\d{1,5})(?:\s*(?:to|-|–|—|through)\s*(\d{1,5}))?/i.exec(words)
  if (!said) return [1, count]
  const from = Math.max(1, Math.min(count, Number(said[1]))), to = Math.max(from, Math.min(count, Number(said[2] ?? said[1])))
  return [from, to]
}

// ---------- A recipe for several ----------

/** A list as a recipe keeps it: the parts, their words, columns, times and what waits for what. Never who did them, their
 *  Macs or what came back. A part that was for a certain person is for "person 1", "person 2". people: how many it needs, with the asker. */
export function asRecipeParts(parts: Part[], asks: Record<Id, Asked>): { parts: RecipePart[]; people: number } {
  const certain: Id[] = []
  const out = parts.map((part): RecipePart => {
    const { ask } = asks[part.id]!, whom = part.for?.[0]
    if (whom !== undefined && !certain.includes(whom)) certain.push(whom)
    return {
      title: ask.title, words: ask.words, ...(ask.columns && { columns: ask.columns }), ...(ask.rows && { rows: ask.rows }),
      after: part.after.map(a => parts.findIndex(one => one.id === a) + 1), minutes: part.minutes,
      ...(whom !== undefined && { person: certain.indexOf(whom) + 1 }), ...(part.own && { own: part.own }),
    }
  })
  return { parts: out, people: certain.length ? certain.length + 1 : 1 }
}

/** The list again, with other blanks and other people, and no AI to split it. people: who is person 1, person 2, in that order. */
export function fromRecipeParts(parts: RecipePart[], blanks: Record<string, string>, people: Id[]): Suggested[] | { no: string } {
  const needs = Math.max(0, ...parts.map(part => part.person ?? 0))
  if (people.length < needs) {
    const more = needs - people.length
    return { no: `This needs ${needs + 1} people. Invite ${more === 1 ? "one more" : `${more} more`}.` }
  }
  try {
    return parts.map(part => ({
      title: fill(part.title, blanks), words: fill(part.words, blanks), ...(part.columns && { columns: part.columns }), ...(part.rows && { rows: part.rows.map(row => fill(row, blanks)) }),
      after: part.after, minutes: part.minutes, ...(part.person !== undefined && { for: people[part.person - 1]! }), ...(part.own && { own: part.own }),
    }))
  } catch {
    return { no: "Fill in its blanks first." }
  }
}
