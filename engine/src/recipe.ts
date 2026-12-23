// A recipe: what worked, without anything the person typed, chose, paid or named along the way.
import type { Act, Blank, Meaning, Private, Recipe, RecipeStep, Role, Where, Words } from "./types.ts"

type Did = {
  words: string
  act: Act
  where: Where
  url?: string
  control?: { role: Role; name: string; near?: string; nth?: number }
  typed?: string // or what was chosen
  keys?: string
  meaning: Meaning
  yours?: Private
}

const own: Record<Private, string> = {
  password: "You type your password", card: "You type your card details", code: "You type the code", check: "You show that you are a person",
}

/** Words as a recipe keeps them: NFKC, one space, and braces of the page's own as brackets, or they would look like blanks. */
export const kept = (text: string) => text.normalize("NFKC").replaceAll("{", "(").replaceAll("}", ")").replace(/\s+/g, " ").trim()

// ---------- Taking things out of words ----------

/** Something that must not be kept, how to find it and what to put there. */
type Term = { pattern: string; put: (found: string) => string }

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const alone = (pattern: string) => `(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`
const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const chunks = (value: string) => value.normalize("NFKC").match(/[\p{L}\p{M}\p{N}]+/gu) ?? []

/** The value however it was joined up, such as in an address. A short one only where it stands alone. */
function written(value: string): string {
  const parts = chunks(value)
  if (!parts.length) return escape(value)
  const pattern = parts.map(escape).join("(?:[^\\p{L}\\p{N}{}])*")
  return parts.join("").length < 5 && !unspaced.test(value) ? alone(pattern) : pattern
}

function without(terms: Term[]): (text: string) => string {
  const all = terms.length ? new RegExp(terms.map(t => `(${t.pattern})`).join("|"), "giu") : undefined
  return text => {
    // braces of the page's own would look like blanks
    const clean = text.normalize("NFKC").replaceAll("{", "(").replaceAll("}", ")")
    if (!all) return clean
    // one pass, so that nothing is ever taken out of a blank
    return clean.replace(all, (found, ...groups) => terms[groups.findIndex(g => g !== undefined)]!.put(found))
  }
}

const currency = "(?:(?:US|S|A|HK|NZ|CA|R)?\\$|[€£¥₹₩]|\\b(?:USD|EUR|GBP|SGD|AUD|NZD|CAD|HKD|JPY|CNY|CHF)\\b)"
const figure = "\\d+(?:[.,' ]\\d+)*"
const anAmount = `${currency}\\s?${figure}|${figure}\\s?(?:${currency}|\\bkr\\b|元|円|원)`
const anAddress = "\\b(?:[a-z0-9-]+\\.)+(?:com|net|org|io|app|shop|store|example|co|au|uk|sg|nz|de|fr|jp|cn|kr)\\b"

/** A host, and the name it goes by. */
function siteNames(site: string): string[] {
  const host = site.toLowerCase().replace(/^www\./, "")
  const labels = host.split(".")
  const name = labels.at(labels.length > 2 && labels.at(-2)!.length <= 3 ? -3 : -2)
  return name && name.length > 2 ? [host, name] : [host]
}

const everyday = new Set(("i ok pact mac monday tuesday wednesday thursday friday saturday sunday january february march april may june july " +
  "august september october november december").split(" "))

/** Words with a capital that don't begin a sentence are taken to be names of people or companies. */
function namesIn(text: string): string[] {
  const names: string[] = []
  for (const sentence of text.split(/[.!?:\n]+\s*/)) {
    const words = sentence.split(/[^\p{L}\p{M}'’-]+/u).filter(Boolean)
    words.forEach((word, i) => {
      const name = word.replace(/['’]s$/, "")
      if (i > 0 && /^\p{Lu}[\p{Ll}\p{M}]/u.test(name) && !everyday.has(name.toLowerCase())) names.push(name)
    })
  }
  return names
}

// ---------- Making one ----------

export function recipeFrom(o: {
  id: string; name: string; about: string; kind: Recipe["kind"]; person: string; job: string; at: number; plan: string[]; did: Did[]; wish?: string
}): Recipe {
  const exact = o.kind === "exact"
  const blanks: Blank[] = []
  const known = new Map<string, Blank>()
  const used = new Set<Blank>()
  const blank = (key: string, ask: string): Blank => {
    let found = known.get(key)
    if (!found) {
      found = { id: `b${blanks.length + 1}`, ask }
      blanks.push(found)
      known.set(key, found)
    }
    return found
  }
  const place = (b: Blank) => (used.add(b), `{${b.id}}`)

  const sites = [...new Set(o.did.flatMap(d => (d.where.site ? siteNames(d.where.site) : [])))]
  const names = [...new Set([...namesIn(o.wish ?? ""), ...(exact ? [] : [...o.plan, o.about].flatMap(namesIn))])]
    .filter(name => !sites.includes(name.toLowerCase()))

  // what was typed or chosen
  const valueOf = (d: Did) => d.typed ?? (d.act === "choose" && d.control?.role === "item" ? d.control.name : undefined)
  const key = (value: string) => `typed ${chunks(value).join(" ").toLowerCase() || value}`
  const values: { value: string; private: boolean }[] = o.did.flatMap(d => {
    const value = valueOf(d)
    return value?.trim() ? [{ value, private: d.yours !== undefined }] : []
  })
  // the last digits of a card show up again on their own
  for (const v of [...values]) {
    if (!v.private) continue
    for (const part of chunks(v.value).filter(c => /^\d{4,}$/.test(c))) values.push({ value: part.slice(-4), private: true })
  }
  const secret = new Set(values.filter(v => v.private).map(v => key(v.value)))

  const gives = (value: string) => () => (secret.has(key(value)) ? "…" : place(blank(key(value), "What to fill in")))
  values.sort((a, b) => b.value.length - a.value.length)
  const terms: Term[] = values.map(v => ({ pattern: written(v.value), put: gives(v.value) }))
  // then each telling word of them on its own, such as a first name or a flat number
  const sitesOwn = new Set(sites.flatMap(site => site.split(/[.-]/)))
  const parts = values.flatMap(v =>
    chunks(v.value)
      .filter(word => word.length >= 3 && (/^\p{Lu}/u.test(word) || /\p{N}/u.test(word)) && !sitesOwn.has(word.toLowerCase()))
      .map(word => ({ word, of: v.value })),
  )
  terms.push(...parts.map(p => ({ pattern: alone(escape(p.word)), put: gives(p.of) })))
  if (!exact) {
    terms.push({ pattern: anAmount, put: found => place(blank(`amount ${found}`, "How much")) })
    for (const site of sites) terms.push({ pattern: alone(escape(site)), put: () => place(blank(`site ${sites[0]}`, "Which site or shop")) })
    terms.push({ pattern: anAddress, put: found => place(blank(`site ${found.toLowerCase()}`, "Which site or shop")) })
  }
  for (const name of names) terms.push({ pattern: alone(escape(name)), put: () => place(blank(`name ${name.toLowerCase()}`, "Who or which company")) })
  const scrub = without(terms)
  const byHand = new Set(o.did.flatMap(d => (d.act !== "choose" && d.typed?.trim() ? [d.typed] : [])))
  const typedPatterns = [...[...byHand].map(written), ...parts.filter(p => byHand.has(p.of)).map(p => alone(escape(p.word)))]
  const holdsTyped = (text: string) => typedPatterns.some(pattern => new RegExp(pattern, "iu").test(text))

  // each thing typed or chosen has its blank before anything mentions it, so that it says what to do with it
  for (const d of o.did) {
    const value = valueOf(d)
    if (!value?.trim() || d.yours !== undefined || secret.has(key(value))) continue
    const verb = d.act === "choose" ? "choose" : "type"
    const field = d.control && d.control.role !== "item" && d.control.name ? ` in ${scrub(d.control.name)}` : ""
    const b = blank(key(value), `What to ${verb}${field}`)
    if (exact) used.add(b)
    // a choice from the page's own list can be shown as an example. What was typed never is
    const named = names.some(name => new RegExp(alone(escape(name)), "iu").test(value))
    if (verb === "choose" && !named && !holdsTyped(value)) b.like = value
  }

  const name = scrub(o.name)
  const about = scrub(o.about)
  const steps: RecipeStep[] = exact ? o.did.flatMap(d => exactStep(d)) : o.plan.map(words => ({ words: scrub(words) }))

  function exactStep(d: Did): RecipeStep[] {
    if (d.yours !== undefined) return [{ words: own[d.yours], yours: d.yours }]
    if (d.act === "look" || (d.act === "point" && !d.control)) return []
    const value = valueOf(d)
    const url = d.url === undefined ? undefined : address(d.url, scrub)
    const typedWords = value?.trim() && !secret.has(key(value)) ? place(blank(key(value), "What to fill in")) : undefined
    const step: RecipeStep = {
      words: scrub(d.words),
      act: d.act === "point" ? "press" : d.act,
      where: { ...d.where },
      ...(url && { url }),
      ...(d.control && !(d.act === "choose" && d.control.role === "item") && { find: find(d.control, scrub) }),
      ...(typedWords && { type: typedWords }),
      ...(d.keys && d.keys.length > 1 && { keys: d.keys }),
      meaning: d.meaning,
    }
    return [step]
  }

  const signedIn = o.did.filter(d => d.where.site && (d.meaning === "sign_in" || d.yours === "password")).map(d => d.where.site!)
  return {
    id: o.id,
    version: 1,
    name,
    about,
    kind: o.kind,
    needs: { macs: 1, apps: [...new Set(o.did.map(d => d.where.app))], signedIn: [...new Set(signedIn)] },
    blanks: blanks.filter(b => used.has(b)),
    steps,
    made: { by: o.person, at: o.at, from: o.job },
  }
}

function find(control: NonNullable<Did["control"]>, scrub: (text: string) => string): NonNullable<RecipeStep["find"]> {
  return {
    role: control.role,
    name: scrub(control.name),
    ...(control.near !== undefined && { near: scrub(control.near) }),
    ...(control.nth !== undefined && { nth: control.nth }),
  }
}

/** A web address without its query, its fragment, anyone's name and password, or anything from the first code on. */
function address(url: string, scrub: (text: string) => string): Words | undefined {
  if (!URL.canParse(url)) return
  const { protocol, host, pathname } = new URL(url)
  if (protocol !== "https:" && protocol !== "http:") return
  let path = pathname
  try {
    path = decodeURIComponent(pathname)
  } catch {
    // left as written
  }
  const segments = path.split("/")
  const code = segments.findIndex(looksLikeCode)
  if (code >= 0) segments.length = code
  return `${protocol}//${host}${scrub(segments.join("/"))}`
}

/** A part of a path that is likely to be someone's own: an order, a session or a key to something. */
function looksLikeCode(segment: string): boolean {
  if (/\p{N}{5}/u.test(segment)) return true
  if (segment.split(/[-_.\s]/).some(part => /\p{L}/u.test(part) && /\p{N}/u.test(part))) return true
  return segment.split("-").some(part => (part.match(/\p{L}/gu)?.length ?? 0) > 24)
}

export function fill(words: Words, values: Record<string, string>): string {
  return words.replace(/\{(\w+)\}/g, (_, id: string) => {
    if (!Object.hasOwn(values, id)) throw new Error(`nothing was filled in for ${id}`)
    return values[id]!
  })
}

/** How much two runs pressed the same controls on the same sites, from 0 to 1. */
export function alike(a: Did[], b: Did[]): number {
  const pressed = (did: Did[]) =>
    did.filter(d => d.control && (d.act === "press" || d.act === "choose" || d.act === "point"))
      .map(d => JSON.stringify([d.where.site ?? d.where.app, d.control!.role, d.control!.name]))
  const one = pressed(a)
  const left = pressed(b)
  let both = 0
  for (const control of one) {
    const at = left.indexOf(control)
    if (at >= 0) {
      left.splice(at, 1)
      both++
    }
  }
  const either = one.length + left.length
  return either ? both / either : 0
}
