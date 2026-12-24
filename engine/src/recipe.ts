// A recipe: what worked, without anything the person typed, chose, paid or named along the way.
import { meaningOf } from "./meaning.ts"
import type { Act, Blank, Id, Meaning, Private, Recipe, RecipeStep, Role, Where, Words } from "./types.ts"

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

/** What a recipe leaves out of a name on a page, such as the first name in "Hi Ana". The rest is what is looked for. */
export const LEFT_OUT = "{…}"

/** Words as a recipe keeps them: NFKC, one space, and braces of the page's own as brackets, or they would look like blanks. */
export const kept = (text: string) => text.normalize("NFKC").replaceAll("{", "(").replaceAll("}", ")").replace(/\s+/g, " ").trim()

// ---------- Taking things out of words ----------

/** Something that must not be kept, how to find it, and the blank for it. all: what stood there is the whole of it, not just a part. */
type Term = { pattern: string; gives?: (found: string) => Given }
type Given = { blank: Blank; all: boolean } | undefined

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

function without(terms: Term[]): (text: string, put: (given: Given, found: string) => string) => string {
  const all = terms.length ? new RegExp(terms.map(t => `(${t.pattern})`).join("|"), "giu") : undefined
  return (text, put) => {
    // braces of the page's own would look like blanks
    const clean = text.normalize("NFKC").replaceAll("{", "(").replaceAll("}", ")")
    if (!all) return clean
    // one pass, so that nothing is ever taken out of a blank
    return clean.replace(all, (found, ...groups) => put(terms[groups.findIndex(g => g !== undefined)]!.gives?.(found), found))
  }
}

const currency = "(?:(?:US|S|A|HK|NZ|CA|R)?\\$|[€£¥₹₩]|\\b(?:USD|EUR|GBP|SGD|AUD|NZD|CAD|HKD|JPY|CNY|CHF)\\b)"
const figure = "\\d+(?:[.,' ]\\d+)*"
const anAmount = `${currency}\\s?${figure}|${figure}\\s?(?:${currency}|\\bkr\\b|元|円|원)`
const anAddress = "\\b(?:[a-z0-9-]+\\.)+(?:com|net|org|io|app|shop|store|example|co|au|uk|sg|nz|de|fr|jp|cn|kr)\\b"

// What says who somebody is, whether or not they typed it. Dates, sizes and prices are none of these.
const mail = "[\\p{L}\\p{N}._%+-]+@[\\p{L}\\p{N}-]+(?:\\.[\\p{L}\\p{N}-]+)+"
/** A number with its country, which is one wherever it stands. */
const abroad = alone("\\+\\d[\\d ().-]{6,}\\d")
/** The shapes of a number without one. Product numbers in addresses look the same, so these are only read in words. */
const telephone = alone([
  "\\(\\d{2,4}\\)[ .-]?\\d{3,4}[ .-]?\\d{3,4}",
  "\\d{3}[ .-]\\d{3}[ .-]\\d{4}",
  "0\\d{1,4}[ -]\\d{3,4}[ -]?\\d{3,4}",
  "0\\d{8,10}",
  "0\\d(?:[ .]\\d\\d){4}",
  "[3689]\\d{3} \\d{4}",
  "\\d{3}-\\d{4}",
  "(?<![$€£¥₹₩₫₱฿] ?)[3689]\\d{7}(?! ?(?:[$€£₫元円원]|VND|kr\\b))", // Singapore's, unless it is a price
].join("|"))
/** The last four digits of a card, after the dots or words that stand for the rest. */
const ending = "(?<=(?:[•*·●∙⋅]{2}|\\.\\.|xxxx|\\bend(?:s|ing)(?: in| with)?|\\b(?:visa|mastercard|amex))[ .-]{0,3})\\d{4}(?![\\p{L}\\p{N}])"

/** An address at these writes to somebody, and says who. */
const messaging = new Set(["wa.me", "api.whatsapp.com", "t.me", "m.me", "signal.me"])

/** A host, and the name it goes by. */
function siteNames(site: string): string[] {
  const host = site.toLowerCase().replace(/^www\./, "")
  const labels = host.split(".")
  const name = labels.at(labels.length > 2 && labels.at(-2)!.length <= 3 ? -3 : -2)
  return name && name.length > 2 ? [host, name] : [host]
}

const everyday = new Set(("i ok pact mac monday tuesday wednesday thursday friday saturday sunday january february march april may june july " +
  "august september october november december").split(" "))

const proper = /^\p{Lu}[\p{Ll}\p{M}]/u

/** A capital that doesn't begin a sentence is taken to begin a name of somebody or something: Priya, Ana Tan, Lamp A. Each is one. */
function namesIn(text: string): string[] {
  const names: string[] = []
  for (const sentence of text.split(/[.!?:\n]+\s*/)) {
    let first = true, goesOn = false
    // every other one is what lies between two words
    for (const [i, word] of sentence.split(/([^\p{L}\p{M}\p{N}'’-]+)/u).entries()) {
      if (i % 2) goesOn &&= word === " "
      if (i % 2 || !word) continue
      const name = word.replace(/['’]s$/, "")
      const capital = /^\p{Lu}/u.test(name) && !everyday.has(name.toLowerCase())
      const more = goesOn && capital
      if (more) names.push(`${names.pop()} ${name}`)
      else if (!first && capital && proper.test(name)) names.push(name)
      goesOn = name === word && (more || !first && capital && proper.test(name))
      first = false
    }
  }
  return names
}

// ---------- Making one ----------

type Making = {
  id: string; name: string; about: string; kind: Recipe["kind"]; person: string; job: string; at: number; plan: (string | { yours: Private })[]; did: Did[]; wish?: string
  theirs?: string[] // words that are the person's own, such as their name
}

export const recipeFrom = (o: Making): Recipe => recipeWith(o).recipe

/** The recipe, and what stood in each of its blanks this time. That is the person's, and no part of the recipe. */
export function recipeWith(o: Making): { recipe: Recipe; stood: Record<string, string> } {
  const exact = o.kind === "exact"
  const blanks: Blank[] = []
  const known = new Map<string, Blank>()
  const used = new Set<Blank>()
  const values: Record<string, string> = {}
  const blank = (key: string, ask: string, value: string): Blank => {
    let found = known.get(key)
    if (!found) {
      found = { id: `b${blanks.length + 1}`, ask }
      blanks.push(found)
      known.set(key, found)
      values[found.id] = value
    }
    return found
  }
  const place = (b: Blank) => (used.add(b), `{${b.id}}`)

  const sites = [...new Set(o.did.flatMap(d => (d.where.site ? siteNames(d.where.site) : [])))]
  const names = [...new Set([...namesIn(o.wish ?? ""), ...(exact ? [] : [o.about, ...o.plan.filter(step => typeof step === "string")].flatMap(namesIn))])]
    .filter(name => !sites.includes(name.toLowerCase()))

  // what was typed or chosen, and at which step
  const valueOf = (d: Did) => d.typed ?? (d.act === "choose" && d.control?.role === "item" ? d.control.name : undefined)
  const key = (value: string) => `typed ${chunks(value).join(" ").toLowerCase() || value}`
  const typed = o.did.flatMap((d, at) => {
    const value = valueOf(d)
    return value?.trim() ? [{ value, at, private: d.yours !== undefined }] : []
  })
  // the last digits of a card show up again on their own
  for (const v of [...typed]) {
    if (!v.private) continue
    for (const part of chunks(v.value).filter(c => /^\d{4,}$/.test(c))) typed.push({ ...v, value: part.slice(-4) })
  }
  const secret = new Set(typed.filter(v => v.private).map(v => key(v.value)))
  const typedBlank = (value: string) => blank(key(value), "What to fill in", value.trim())
  const nameBlank = (name: string) => blank(`name ${name.toLowerCase()}`, "Who or what", name)

  // each telling word of them on its own, such as a first name or a flat number
  const sitesOwn = new Set(sites.flatMap(site => site.split(/[.-]/)))
  /** The page itself had used the word before it was typed, or their wish writes it small: Lamp in Lamp Street says nothing of anyone. */
  const ordinary = (word: string, typedAt: number) => {
    const same = new RegExp(alone(escape(word)), "iu"), small = word.toLowerCase()
    return o.did.slice(0, typedAt).some(d => same.test(`${d.control?.name ?? ""} ${d.control?.near ?? ""}`))
      || small !== word && new RegExp(alone(escape(small)), "u").test(o.wish ?? "")
  }
  const parts = typed.flatMap(v =>
    chunks(v.value)
      .filter(word => word.length >= 3 && (/^\p{Lu}/u.test(word) || /\p{N}/u.test(word)) && !sitesOwn.has(word.toLowerCase()) && !ordinary(word, v.at))
      .map(word => ({ word, of: v.value })),
  )
  // a name of a person has parts of its own too. One such as Lamp A hasn't
  const nameParts = names.filter(name => name.includes(" ") && name.split(" ").every(word => proper.test(word)))
    .flatMap(name => name.split(" ").filter(word => !sites.includes(word.toLowerCase())).map(word => ({ word, of: name })))

  const whole: (Term & { long: number })[] = [
    ...typed.map(v => ({ long: v.value.length, pattern: written(v.value), ...(!secret.has(key(v.value)) && { gives: () => ({ blank: typedBlank(v.value), all: true }) }) })),
    ...names.map(name => ({ long: name.length, pattern: alone(escape(name)), gives: () => ({ blank: nameBlank(name), all: true }) })),
  ].sort((a, b) => b.long - a.long)
  // their own name, and each part of it
  const theirs = (o.theirs ?? []).flatMap(words => [words, ...chunks(words)]).filter(word => word.trim().length > 1)
  const whoever = [abroad, ...[...new Set(theirs)].sort((a, b) => b.length - a.length).map(written)]
  const holds = (patterns: string[], text: string) => new RegExp(patterns.join("|"), "iu").test(text.normalize("NFKC"))
  const holdsPersonal = (text: string) => holds([mail, telephone, ending, ...whoever], text)
  /** A mail address or a number that they typed is still their blank. */
  const typedToo = (found: string) => {
    const same = typed.find(v => key(v.value) === key(found))
    return same && !secret.has(key(found)) ? { blank: typedBlank(same.value), all: true } : undefined
  }
  const terms: (Term & { words?: true })[] = [ // words: not looked for in an address
    // before any name, which may be a part of it
    { pattern: mail, gives: typedToo },
    ...whole,
    ...whoever.map(pattern => ({ pattern })),
    ...[telephone, ending].map(pattern => ({ pattern, words: true as const })),
    ...parts.map(p => ({ pattern: alone(escape(p.word)), ...(!secret.has(key(p.of)) && { gives: () => ({ blank: typedBlank(p.of), all: false }) }) })),
    ...nameParts.map(p => ({ pattern: alone(escape(p.word)), gives: () => ({ blank: nameBlank(p.of), all: false }) })),
  ]
  if (!exact) {
    const site = (found: string) => ({ blank: blank(`site ${found}`, "Which site or shop", found), all: true })
    terms.push({ pattern: anAmount, gives: found => ({ blank: blank(`amount ${found}`, "How much", found), all: true }) })
    for (const name of sites) terms.push({ pattern: alone(escape(name)), gives: () => site(sites[0]!) })
    terms.push({ pattern: anAddress, gives: found => site(found.toLowerCase()) })
  }

  const take = without(terms)
  const takeFromAddress = without(terms.filter(term => !term.words))
  const scrub = (text: string) => take(text, given => (given ? place(given.blank) : "…"))
  /** Of a name on a page only what is known as a whole comes back. A part is left out, and the rest is enough to find it. */
  const toFind = (text: string) => take(text, given => (given?.all ? place(given.blank) : LEFT_OUT))
  const asLabel = (text: string) => take(text, () => "…").trim()

  const byHand = new Set(o.did.flatMap(d => (d.act !== "choose" && d.typed?.trim() ? [d.typed] : [])))
  const typedPatterns = [...[...byHand].map(written), ...parts.filter(p => byHand.has(p.of)).map(p => alone(escape(p.word)))]
  const holdsTyped = (text: string) => typedPatterns.some(pattern => new RegExp(pattern, "iu").test(text))

  // each thing typed or chosen has its blank before anything mentions it, so that it says what to do with it
  for (const d of o.did) {
    const value = valueOf(d)
    if (!value?.trim() || d.yours !== undefined || secret.has(key(value))) continue
    const field = d.control && d.control.role !== "item" ? asLabel(d.control.name) : ""
    const b = blank(key(value), /[\p{L}\p{N}]/u.test(field) ? field : d.act === "choose" ? "What to choose" : "What to type", value.trim())
    if (exact) used.add(b)
    // a choice from the page's own list can be shown as an example. What was typed never is
    const named = names.some(name => new RegExp(alone(escape(name)), "iu").test(value))
    if (d.act === "choose" && !named && !holdsTyped(value) && !holdsPersonal(value)) b.like = value
  }

  const name = scrub(o.name)
  const about = scrub(o.about)
  const steps: RecipeStep[] = exact ? o.did.flatMap(d => exactStep(d)) : o.plan.map(step => typeof step === "string" ? { words: scrub(step) } : { words: own[step.yours], yours: step.yours })

  function exactStep(d: Did): RecipeStep[] {
    if (d.yours !== undefined) return [{ words: own[d.yours], yours: d.yours }]
    if (d.act === "look" || (d.act === "point" && !d.control)) return []
    const value = valueOf(d)
    const url = d.url === undefined ? undefined : address(d.url)
    const typedWords = value?.trim() && !secret.has(key(value)) ? place(typedBlank(value)) : undefined
    const step: RecipeStep = {
      words: scrub(d.words),
      act: d.act === "point" ? "press" : d.act,
      where: { ...d.where },
      ...(url && { url }),
      ...(d.control && !(d.act === "choose" && d.control.role === "item") && { find: find(d.control) }),
      ...(typedWords && { type: typedWords }),
      ...(d.keys && d.keys.length > 1 && { keys: d.keys }),
      meaning: d.meaning,
    }
    return [step]
  }

  function find(control: NonNullable<Did["control"]>): NonNullable<RecipeStep["find"]> {
    const near = control.near === undefined ? undefined : toFind(control.near)
    const tells = near !== undefined && (!near.includes(LEFT_OUT) || /[\p{L}\p{N}]/u.test(near.replaceAll(LEFT_OUT, "")))
    return { role: control.role, name: toFind(control.name), ...(tells && { near }), ...(control.nth !== undefined && { nth: control.nth }) }
  }

  /** A web address without its query, its fragment, anyone's name and password. It stops before the first code,
   *  and before a part of which something was taken that filling it in wouldn't bring back as it was. */
  function address(url: string): Words | undefined {
    if (!URL.canParse(url)) return
    const { protocol, host, pathname } = new URL(url)
    if (protocol !== "https:" && protocol !== "http:") return
    let path = pathname
    try {
      path = decodeURIComponent(pathname)
    } catch {
      // left as written
    }
    // what says who they are takes the whole path with it, and the step is found again another way
    if (messaging.has(host.replace(/^www\./, "")) || holds([mail, ...whoever], path)) return `${protocol}//${host}`
    const kept: string[] = []
    for (const segment of path.split("/")) {
      let same = !looksLikeCode(segment)
      const blanks: Blank[] = []
      const words = takeFromAddress(segment, (given, found) => {
        if (given?.all && values[given.blank.id] === found) return blanks.push(given.blank), `{${given.blank.id}}`
        same = false
        return ""
      })
      if (!same) break
      for (const b of blanks) used.add(b)
      kept.push(words)
    }
    return `${protocol}//${host}${kept.join("/")}`
  }

  const signedIn = o.did.filter(d => d.where.site && (d.meaning === "sign_in" || d.yours === "password")).map(d => d.where.site!)
  const kept = blanks.filter(b => used.has(b))
  return {
    recipe: {
      id: o.id,
      version: 1,
      name,
      about,
      kind: o.kind,
      needs: { macs: 1, apps: [...new Set(o.did.map(d => d.where.app))], signedIn: [...new Set(signedIn)] },
      blanks: kept,
      steps,
      made: { by: o.person, at: o.at, from: o.job },
    },
    stood: Object.fromEntries(kept.map(b => [b.id, values[b.id]!])),
  }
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

// ---------- Sharing one in a circle ----------

/** A recipe as it goes to a circle: only the flow. by: its maker's id in that circle. worked, failed: for them. */
export type Shared = Omit<Recipe, "made"> & { by: Id; worked: number; failed: number }
export type Misfit = { step: number; says: string; does: string }

const street = "\\d{1,5}[a-z]?,? (?:[\\p{L}'’-]+ ){1,3}(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|way|close|place|pl|court|ct|boulevard|blvd|crescent|terrace|square|walk)(?![\\p{L}\\p{N}])\\.?"

/**
 * What goes when a recipe is shared: a new id, the maker's id in that circle, and nothing that says who anybody is.
 * names: every name Pact knows. Gone are the maker's own id, the job, the day, the example of a choice, and each name,
 * mail address, phone number and street address. In what a control is found by, a name is left out and the rest finds it.
 */
export function forSharing(recipe: Recipe, o: { id: Id; by: Id; names: string[]; worked?: number; failed?: number }): Shared {
  const names = [...new Set(o.names.map(name => name.normalize("NFKC").trim()).filter(name => chunks(name).join("").length > 1))].sort((a, b) => b.length - a.length)
  const parts = [...new Set(names.flatMap(name => chunks(name)).filter(part => part.length >= 3 && !everyday.has(part.toLowerCase())))].sort((a, b) => b.length - a.length)
  const inAddress = [mail, abroad, ...names.map(written), ...parts.map(part => alone(escape(part)))]
  const inWords = [mail, street, abroad, telephone, ...inAddress.slice(2)]
  const taker = (patterns: string[]) => {
    const all = new RegExp(patterns.join("|"), "giu")
    // a blank is never looked into: it holds nothing of anyone
    return (text: string, gap: string) => text.normalize("NFKC").split(/(\{[^{}]*\})/).map((piece, i) => (i % 2 ? piece : piece.replace(all, gap))).join("")
  }
  const words = taker(inWords), path = taker(inAddress)
  const scrub = (text: string) => words(text, "…").replace(/…(?:[ ,]*…)+/g, "…")
  const toFind = (text: string) => words(text, LEFT_OUT)
  /** An address stops before the first part that says something of somebody. */
  const address = (url: Words): Words => {
    const at = url.indexOf("/", url.indexOf("//") + 2)
    const host = at < 0 ? url : url.slice(0, at)
    if (path(host, "") !== host.normalize("NFKC")) return host.slice(0, host.indexOf("//") + 2) // nothing of it can be kept
    const kept: string[] = []
    for (const segment of at < 0 ? [] : url.slice(at + 1).split("/")) {
      let plain = segment
      try { plain = decodeURIComponent(segment) } catch { /* as written */ }
      if (path(plain, "") !== plain.normalize("NFKC")) break
      kept.push(segment)
    }
    return [host, ...kept].join("/")
  }
  return {
    id: o.id, version: recipe.version, name: scrub(recipe.name), about: scrub(recipe.about), kind: recipe.kind,
    needs: { macs: recipe.needs.macs, apps: [...recipe.needs.apps], signedIn: [...recipe.needs.signedIn] },
    blanks: recipe.blanks.map(blank => ({ id: blank.id, ask: scrub(blank.ask), ...(blank.private && { private: blank.private }) })),
    steps: recipe.steps.map(step => ({
      words: scrub(step.words),
      ...(step.act && { act: step.act }),
      ...(step.where && { where: { app: step.where.app, ...(step.where.site !== undefined && { site: step.where.site }) } }),
      ...(step.url !== undefined && { url: address(step.url) }),
      ...(step.find && { find: { role: step.find.role, name: toFind(step.find.name), ...(step.find.near !== undefined && { near: toFind(step.find.near) }), ...(step.find.nth !== undefined && { nth: step.find.nth }) } }),
      ...(step.type !== undefined && { type: scrub(step.type) }),
      ...(step.keys !== undefined && { keys: step.keys }),
      ...(step.meaning && { meaning: step.meaning }),
      ...(step.yours && { yours: step.yours }),
    })),
    by: o.by, worked: o.worked ?? 0, failed: o.failed ?? 0,
  }
}

const weightyMeaning = new Set<Meaning>(["pay", "book", "send", "delete", "share", "sign_in"])

/** Steps whose words don't fit what they press: the control does something weighty that the words don't say. */
export function misfits(steps: RecipeStep[]): Misfit[] {
  const out: Misfit[] = []
  for (const [step, { words, act, find, where }] of steps.entries()) {
    if (!find || (act !== "press" && act !== "choose")) continue
    const place = { app: where?.app ?? "", ...(where?.site !== undefined && { site: where.site }), page: [] }
    const does = meaningOf({ act, ...place, control: { role: find.role, name: find.name.replaceAll(LEFT_OUT, "…") } }).meaning
    if (!weightyMeaning.has(does)) continue
    const says = meaningOf({ act: "press", ...place, control: { role: "button", name: words.replace(/\{[^{}]*\}/g, "…") } }).meaning
    const named = words.normalize("NFKC").toLowerCase().includes(find.name.normalize("NFKC").toLowerCase())
    if (says !== does && !named) out.push({ step, says: words, does: find.name })
  }
  return out
}
