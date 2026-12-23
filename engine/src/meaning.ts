// What pressing something does in the world, worked out from what the hands read and nothing else.
// Someone may be trying to make a weighty button look harmless. When in doubt it is "unsure", never "harmless".
import { amounts, showsTotal } from "./money.ts"
import { intoBasket, languages, sizes, type Block } from "./words.ts"
import type { Act, Meaning, Role, Weighty } from "./types.ts"

export type Thing = {
  act: Act
  app: string
  site?: string
  url?: string
  keys?: string
  control?: { role: Role; name: string; shows?: string; search?: boolean; many?: boolean; opens?: boolean; secret?: boolean }
  page: string[]
}
type Judged = { meaning: Meaning; because: string }
type Control = NonNullable<Thing["control"]>
type Known = (name: string) => boolean

// ---------- Reading words ----------

const invisible = /(?![\ufe00-\ufe0f])\p{Default_Ignorable_Code_Point}|\u2800/gu
const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
/** A letter from an alphabet no list reads, or one of the small capitals and sound letters that pose as Latin. */
const unreadable =
  /(?![\p{scx=Latin}\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{sc=Common}])\p{L}|[\u0250-\u02af\u1d00-\u1dbf\ua720-\ua7ff]/u

/** Letters that look the same as a Latin one, and only those: Cyrillic, Greek, and small capitals and sound letters.
 *  Each string is pairs of the letter as written and the Latin letter it passes for. */
const lookalikes = new Map([
  "АAВBЕEКKМMНHОOРPСCТTУYХXаaеeоoрpсcуyхxІIіiЈJјjЅSѕsԁdԛqԜWԝwһh", // Cyrillic
  "ΑAΒBΕEΖZΗHΙIΚKΜMΝNΟOΡPΤTΥYΧXαaιiνvοoρp", // Greek
  "ɑaɡgɩiɪiɢgɴnʀrʏyʙbʜhʟlᴀaᴄcᴅdᴇeᴊjᴋkᴍmᴏoᴘpᴛtᴜuᴠvᴡwᴢz", // the other forms
].flatMap(pairs => Array.from({ length: pairs.length / 2 }, (_, i) => [pairs[i * 2]!, pairs[i * 2 + 1]!] as const)))

/** The name with each such letter taken for the one it looks like. Before case is made plain: a capital may pass where its small letter doesn't. */
const unmasked = (text: string) => [...text.normalize("NFKC")].map(letter => lookalikes.get(letter) ?? letter).join("")

/** A word that mixes Latin letters with ones that only look Latin. A word wholly in another alphabet is just that. */
export function disguised(text: string): boolean {
  return (text.normalize("NFKC").replace(invisible, "").match(/[\p{L}\p{M}]+/gu) ?? []).some(word => {
    const letters = [...word]
    return letters.some(letter => lookalikes.has(letter)) && letters.some(letter => !lookalikes.has(letter) && /\p{sc=Latin}/u.test(letter))
  })
}

/** The words of a name, with case, accents and look-alike forms made plain. */
function tokens(text: string, splitCamel = false): string[] {
  let plain = text.normalize("NFKC")
  if (splitCamel) plain = plain.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
  plain = plain.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").replaceAll("ß", "ss")
  return plain.match(/[\p{L}\p{M}]+|\p{N}+/gu) ?? []
}

const order: Weighty[] = ["pay", "delete", "book", "send", "share", "sign_in"] // the first wins where a name says two

/** A phrase, as words for alphabets that space them and as one run for those that don't. */
type Phrase = { words: string[]; run?: string }
const phrase = (text: string): Phrase => {
  const words = tokens(text)
  return unspaced.test(text) ? { words, run: words.join("") } : { words }
}
const gather = (list: (block: Block) => string[]) => Object.values(languages).flatMap(list).map(phrase)

const weightyPhrases = order.map(kind => [kind, gather(b => b[kind])] as const)
const neutral = gather(b => b.neutral)
const cancel = gather(b => b.cancel)
const booked = gather(b => b.booked)
const harmless = gather(b => b.harmless)
const nextPage = gather(b => b.nextPage)
const onward = gather(b => b.onward)
const confirm = gather(b => b.confirm)
const careful = [...onward, ...confirm]
/** Those that can be told apart inside a longer name. One Chinese or Korean letter turns up in all sorts of words. */
const carefulWithin = careful.filter(p => p.run === undefined || p.run.length > 1)
const cardWords = gather(b => b.card)
const receipts = gather(b => b.receipt)
const past = gather(b => b.past)
const dates = new Set([...gather(b => b.dates).flatMap(p => p.words), ...sizes])

type Span = { from: number; to: number; long: number; run: boolean }

/** Every place a phrase stands: counted in words, or in letters for unspaced writing. */
function places(words: string[], wanted: Phrase): Span[] {
  const found: Span[] = []
  if (wanted.run !== undefined) {
    const all = words.join("")
    for (let at = all.indexOf(wanted.run); at >= 0; at = all.indexOf(wanted.run, at + 1)) {
      found.push({ from: at, to: at + wanted.run.length, long: wanted.run.length, run: true })
    }
    return found
  }
  const n = wanted.words.length
  for (let at = 0; n && at + n <= words.length; at++) {
    if (wanted.words.every((word, i) => words[at + i] === word)) found.push({ from: at, to: at + n, long: n, run: false })
  }
  return found
}

const within = (inner: Span, outer: Span) => inner.run === outer.run && inner.from >= outer.from && inner.to <= outer.to
const smaller = (inner: Span, outer: Span) => within(inner, outer) && inner.to - inner.from < outer.to - outer.from

type Match = Span & { kind: Weighty }

/** The weighty words in a name, less those that are part of a longer phrase that means something else. */
function weighty(words: string[]): Match[] {
  let found: Match[] = weightyPhrases.flatMap(([kind, list]) => list.flatMap(p => places(words, p).map(span => ({ ...span, kind }))))
  const verbs = cancel.flatMap(p => places(words, p))
  const things = booked.flatMap(p => places(words, p))
  const longer: Span[] = [...found, ...[...neutral, ...nextPage].flatMap(p => places(words, p))]
  found = found.filter(m => !longer.some(other => smaller(m, other)))
  if (verbs.length && things.length) {
    // "cancel subscription" books, though "subscription" alone might pay
    found = found.filter(m => !things.some(thing => within(m, thing)))
    found.push({ ...verbs[0]!, kind: "book" })
  }
  return found
}

/** The whole name is one of these, numbers aside. */
function says(words: string[], list: Phrase[]): boolean {
  const all = words.join(" ")
  const run = words.join("")
  return list.some(p => (p.run === undefined ? p.words.join(" ") === all : p.run === run))
}

/** Something about the letters themselves that makes a name hard to trust. */
function doubtful(text: string, words: string[]): boolean {
  if (new RegExp(invisible.source, "u").test(text) || unreadable.test(text.normalize("NFKC"))) return true
  let single: string[] = []
  for (const word of [...words, ""]) {
    if (/^\p{Script=Latin}$/u.test(word)) single.push(word)
    else {
      if (single.length >= 3 && !single.every(letter => sizes.includes(letter))) return true
      single = []
    }
  }
  return false
}

/** Two words or more, or their like in writing that doesn't space them. */
const phraseLong = (match: Match) => match.long >= (match.run ? 4 : 2)

/** How a role treats a weighty word: anywhere, only at the start of a short name, or only as such a phrase of two words or more. */
function counts(role: Role, matches: Match[], words: string[], anyLength: boolean): Match[] {
  if (role === "button" || role === "other") return matches
  const run = words.join("")
  const joined = unspaced.test(run)
  const short = joined ? run.length <= 10 : words.length <= 4
  const starts = short && matches.some(m => m.from === 0)
  if (role === "link" || role === "tab" || role === "menu" || role === "item") {
    if (starts) return matches
    // "Click here to pay now" says what it does, wherever in the name it says it
    const sentence = joined ? run.length <= 15 : words.length <= 6
    // and however long the name is, where there is money in sight
    return sentence || anyLength ? matches.filter(m => m.kind === "pay" && phraseLong(m)) : []
  }
  if (!starts) return []
  return matches.filter(m => m.from === 0 && phraseLong(m))
}

const arrowsAndMarks = /[\p{L}\p{M}\p{N}\s\ufe0f←-⇿‹›«»<>+\-−–—×✕✖:/.,()…⋯⋮☰•·#°'’"|▲▼◀▶◄►▸▾⏮⏭⏯⏸]/gu

/** A size, a time, a date, a count or an arrow. */
function onlyPicks(text: string, words: string[]): boolean {
  if (text.normalize("NFKC").replace(invisible, "").replace(arrowsAndMarks, "") !== "") return false
  return words.every(w => /^\p{N}+$/u.test(w) || dates.has(w) || (unspaced.test(w) && [...w].every(c => dates.has(c))))
}

/** Adding to a basket costs nothing, unless the name goes on to agree to something. */
function fillsBasket(words: string[]): boolean {
  if (words.length > 12) return false
  const phrases = neutral.flatMap(p => places(words, p))
  const starts = phrases.some(span => span.from === 0)
  const around = intoBasket.add.includes(words[0]!) && intoBasket.basket.some(b => places(words, phrase(b)).length > 0)
  if (!starts && !around) return false
  // "weiter einkaufen" keeps shopping; a "confirm" outside such a phrase agrees to something
  return careful.every(p => places(words, p).every(word => phrases.some(span => within(word, span))))
}

const count = (word: string) => /^\p{N}+$/u.test(word) || word === "item" || word === "items"

/** Where the next-page phrases and the harmless look-alikes stand, so that a word inside one isn't read by itself. */
const settled = (words: string[]) => [...neutral, ...nextPage].flatMap(p => places(words, p))

/** The name is a next-page phrase and nothing more, counts aside. */
function onlyGoesOn(words: string[]): boolean {
  return says(words.filter(w => !count(w)), nextPage)
}

/** An onward or confirm word anywhere, outside such a phrase. */
function agrees(words: string[]): boolean {
  const inside = settled(words)
  return carefulWithin.some(p => places(words, p).some(word => !inside.some(span => within(word, span))))
}

/** One name, or what a control shows. */
function reading(text: string, control: Control, paying: boolean, total: boolean, known: Known | undefined): Meaning {
  const words = tokens(text.replace(invisible, ""))
  const versions = [text.replace(invisible, ""), text.replace(invisible, " ")].flatMap(v => [tokens(v), tokens(v, true)])
  const anyLength = total || amounts([text], "USD").length > 0
  const found = versions.flatMap(version => counts(control.role, weighty(version), version, anyLength))
  const doubt = doubtful(text, words)
  if (says(words, careful)) {
    if (paying) return "pay"
    return says(words, onward) && !doubt ? "harmless" : "unsure"
  }
  const heaviest = order.find(kind => found.some(m => m.kind === kind))
  if (heaviest) return heaviest
  const button = control.role === "button" || control.role === "other"
  if (button && paying && agrees(words)) return "pay"
  if (doubt) return "unsure"
  if (onlyGoesOn(words)) return "harmless"
  if (!button) return "harmless"
  if (control.opens || !paying && known?.(text) || onlyPicks(text, words)) return "harmless"
  const priced = /\p{Sc}/u.test(text) || amounts([text], "USD").length > 0
  if (!priced && says(words.filter(w => !/^\p{N}+$/u.test(w)), harmless)) return "harmless"
  return fillsBasket(words) ? "harmless" : "unsure"
}

// ---------- Afterwards ----------

/** The lines of a page that say something was just bought or booked: the whole line, marks aside, so that a sentence about it isn't. */
export function receiptsOn(page: string[]): string[] {
  return page.filter(line => {
    const words = tokens(line.replace(invisible, ""))
    return words.length > 0 && receipts.some(p => (p.run === undefined ? p.words.join(" ") === words.join(" ") : words.join("").startsWith(p.run)))
  })
}

/** Whether a button's name is about what was bought or booked before, so that a page it leads to says so and nothing new was. */
export function aboutPast(name: string): boolean {
  const words = tokens(name.replace(invisible, ""), true)
  return past.some(p => places(words, p).length > 0)
}

// ---------- Saying why ----------

/** A name as it can be shown in a question: one line, nothing hidden or turned round, not too long. */
function quote(text: string): string {
  const line = [...text.replace(invisible, "").replace(/[\s\p{Cc}]+/gu, " ").trim()]
  return `“${line.length > 60 ? `${line.slice(0, 59).join("")}…` : line.join("")}”`
}

const weight = (meaning: Meaning) => (meaning === "harmless" ? 0 : meaning === "unsure" ? 1 : 2 + order.length - order.indexOf(meaning as Weighty))

/** Whether the page shows a total to pay or asks for a card. */
const asksMoney = (page: string[]) => page.some(line => cardWords.some(p => places(tokens(line), p).length > 0)) || showsTotal(page)

function pressed(thing: Thing, control: Control | undefined, known: Known | undefined): Judged {
  if (!control) return { meaning: "unsure", because: "Pact can't tell what it would press" }
  const paying = asksMoney(thing.page)
  const total = showsTotal(thing.page)
  const readings = [control.name, control.shows ?? ""]
    .map((text, i) => ({ text, shown: i === 1 }))
    .filter(r => r.text.replace(invisible, "").trim() !== "")
    .flatMap(r => {
      const plain = { text: r.text, meaning: reading(r.text, control, paying, total, r.shown ? undefined : known) }
      const other = unmasked(r.text)
      // read twice where some letters only look Latin, and the weightier meaning is taken
      return other === r.text.normalize("NFKC") ? [plain] : [plain, { text: r.text, meaning: reading(other, control, paying, total, undefined) }]
    })
  const [first, ...rest] = readings
  if (!first) return { meaning: "unsure", because: "It has no words on it" }
  const { text, meaning } = rest.reduce((best, next) => (weight(next.meaning) > weight(best.meaning) ? next : best), first)
  return { meaning, because: meaning === "unsure" ? `Pact doesn't know what ${quote(text)} does` : `It says ${quote(text)}` }
}

// ---------- Addresses ----------

/** What somebody searches for, and where a link came from: neither says what an address does. */
const passing = /^(q|query|search|s|k|search_query|search_string|searchtext|keywords?|_nkw|wd|text|term|ref|source|utm_.*)$/i
/** A bare assent of three letters or less is also a language, a country or a code, so it says nothing by itself. */
const agreeing = confirm.filter(p => p.run !== undefined || p.words.join("").length > 3)
const acting = [...weightyPhrases.flatMap(([, list]) => list), ...agreeing]

/** A query with a weighty or confirming word as a whole key or a whole value, such as confirm=yes or action=delete. */
function acts(url: URL): boolean {
  return [...url.searchParams].some(([key, value]) => !passing.test(key) && [key, value].some(part => says(tokens(part, true), acting)))
}

// ---------- Each act ----------

const moving = new Set(["up", "down", "left", "right", "arrowup", "arrowdown", "arrowleft", "arrowright", "tab", "escape", "esc", "pageup", "pagedown"])
const erasing = new Set(["delete", "backspace", "forwarddelete"])
/** What Return presses when the keyboard is on one of these. */
const pressable = new Set<Role>(["button", "link", "tab", "menu", "item"])
const modifiers: Record<string, string> = { cmd: "cmd", command: "cmd", meta: "cmd", shift: "shift", alt: "alt", option: "alt", ctrl: "ctrl", control: "ctrl" }

function typed(thing: Thing, known: Known | undefined): Judged {
  const { control } = thing
  const raw = thing.keys ?? ""
  const parts = (raw === " " ? "space" : raw).replaceAll("⌘", "cmd+").toLowerCase().split("+").map(p => p.trim())
  const key = parts.pop()!
  const held = [...new Set(parts.map(p => modifiers[p] ?? "?"))].join(" ")
  const enter = key === "return" || key === "enter"
  const judged = (meaning: Meaning, because = `It presses ${quote(raw)}`): Judged => ({ meaning, because })
  const moves = () => judged("harmless", "It only moves about or edits")
  const unknown = () => judged("unsure", `Pact doesn't know what ${quote(raw)} does here`)
  if (held === "") {
    if (enter) {
      if (control && pressable.has(control.role)) return pressed(thing, control, known)
      if (control?.search) return judged("harmless", "It presses Return in a search box")
      if (control?.many) return judged("send", "It presses Return in a chat box")
      return asksMoney(thing.page) ? judged("pay", "It presses Return on a page that asks for money") : unknown()
    }
    if (key === "space") return control ? pressed(thing, control, known) : unknown()
    if (erasing.has(key)) return control?.role === "field" ? moves() : unknown()
  }
  if ((held === "" || held === "shift") && moving.has(key)) return moves()
  if (held === "cmd") {
    if (enter) return asksMoney(thing.page) ? judged("pay", "It presses ⌘Return on a page that asks for money") : judged("send", "It presses ⌘Return, which sends")
    if (erasing.has(key)) return judged("delete", "It presses ⌘Delete, which deletes")
    if (["c", "a", "z", "f"].includes(key) || (key === "v" && !control?.secret)) return moves()
  }
  return unknown()
}

export function meaningOf(thing: Thing, known?: Known): Judged {
  const { act, control } = thing
  switch (act) {
    case "look":
    case "scroll":
    case "wait":
      return { meaning: "look", because: "It only looks" }
    case "open":
      if (thing.url === undefined) return { meaning: "look", because: "It only opens it" }
      if (/^https?:\/\//i.test(thing.url) && URL.canParse(thing.url)) {
        const url = new URL(thing.url)
        return acts(url) ? { meaning: "unsure", because: `This address may act by itself: ${url.href}` } : { meaning: "look", because: "It only opens it" }
      }
      return { meaning: "unsure", because: "Pact doesn't know what that address does" }
    case "type":
      return control?.secret
        ? { meaning: "unsure", because: "It types into a private field" }
        : { meaning: "harmless", because: "It only types" }
    case "keys":
      return typed(thing, known)
    case "press":
    case "point":
      return pressed(thing, control, known)
    case "choose":
      return pressed(thing, control && { ...control, role: "item" }, known)
    default:
      return { meaning: "unsure", because: "Pact doesn't know what this does" }
  }
}
