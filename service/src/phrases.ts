// What plain code answers at once. The whole sentence has to be one of these, give or take polite words. Anything else goes to the AI.
import { de } from "./phrases/de.ts"
import { en } from "./phrases/en.ts"
import { ja } from "./phrases/ja.ts"
import type { Language } from "./phrases/words.ts"
import { zh } from "./phrases/zh.ts"

export type Meant = "stop" | "wait" | "mine" | "go" | "doing" | "price" | "why" | "left" | "again" | "quiet" | "yes" | "no" | "bye"

export const languages: Record<string, Language> = { en, zh, de, ja }
/** The words of a language such as "zh-CN", or nothing if there is no list for it. */
export const wordsFor = (language: string): Language | undefined => {
  const short = language.toLowerCase().split(/[-_]/)[0]!
  return Object.hasOwn(languages, short) ? languages[short] : undefined
}

const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const flat = (text: string) => {
  const plain = text.normalize("NFKC").toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{M}\p{N}' ]/gu, " ").replace(/\s+/g, " ").trim()
  return unspaced.test(plain) ? plain.replaceAll(" ", "") : plain
}
/** "Pact" at the start of a sentence, as it was heard when tried: it came out right 1 time of 15. */
const name = /^(?:(?:hey|pay|stay) )?(?:pact|pack|packed|packet|in fact|fact|tact|act) /

/** Every phrase of a list, flat, with what it means. */
const phrases = (list: Language) => new Map(Object.entries(list.meant).flatMap(([what, all]) => all.map(one => [flat(one), what as Meant])))

export function meant(words: string, language: string, asked: boolean): Meant | null {
  const list = wordsFor(language)
  if (!list) return null
  const whole = phrases(list)
  const polite = list.polite.map(flat)
  const counts = (what: Meant) => asked || what !== "yes" && what !== "no"
  const heard = flat(words)
  // the sentence as it is, then with one polite word less at either end, and so on
  const forms = [heard, heard.replace(name, "")]
  for (const form of forms) {
    const found = whole.get(form)
    if (found && counts(found)) return found
    for (const word of polite) {
      const gap = unspaced.test(word) ? "" : " "
      for (const less of [form.startsWith(word + gap) && form.slice(word.length + gap.length), form.endsWith(gap + word) && form.slice(0, -word.length - gap.length)]) {
        if (less && !forms.includes(less)) forms.push(less, less.replace(name, ""))
      }
    }
  }
  const several = madeOf(words, whole, polite)
  const strongest = (["stop", "wait"] as const).find(what => several.has(what))
  if (strongest) return strongest
  const [only, ...others] = several
  return only && !others.length && counts(only) ? only : null
}

/**
 * Someone who is alarmed says it twice, or two things at once: "No no, stop!" What a sentence made only of phrases and
 * polite words says, or nothing if any part of it is something else.
 */
function madeOf(words: string, whole: Map<string, Meant>, polite: string[]): Set<Meant> {
  const sentence = words.normalize("NFKC")
  const said = new Set<Meant>()
  // Writing without spaces is read from one mark to the next, so that 不要停, don't stop, isn't taken for a no and a stop.
  const stretches = unspaced.test(sentence) ? sentence.split(/[^\p{L}\p{M}\p{N}' ]+/u).map(flat).filter(Boolean) : [flat(sentence).replace(name, "")]
  for (const stretch of stretches) {
    const close = unspaced.test(stretch)
    const units = close ? [...stretch] : stretch.split(" ")
    const spans: { from: number; to: number; what?: Meant }[] = []
    for (let from = 0; from < units.length; from++) {
      for (let to = from + 1; to <= units.length; to++) {
        const part = units.slice(from, to).join(close ? "" : " ")
        const what = whole.get(part)
        // in such writing a no that runs on into the next word forbids it
        if (what && !(close && what === "no" && to < units.length)) spans.push({ from, to, what })
        else if (polite.includes(part)) spans.push({ from, to })
      }
    }
    const reached = new Set([0]), ends = new Set([units.length])
    for (const span of spans) if (reached.has(span.from)) reached.add(span.to)
    for (const span of spans.toReversed()) if (ends.has(span.to)) ends.add(span.from)
    if (!reached.has(units.length)) return new Set()
    for (const span of spans) if (span.what && reached.has(span.from) && ends.has(span.to)) said.add(span.what)
  }
  return said
}

/** The word of a spoken yes: exactly "yes" and one word. English only, until other words have been tried as well. */
export const wordOf = (words: string, language: string): string | null =>
  (/^en\b/i.test(language) ? /^yes (\p{L}+)$/u.exec(flat(words))?.[1] : undefined) ?? null

/** Each word, and each sign of writing that doesn't space them. */
const parts = (text: string) => flat(text).match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{M}\p{N}'])+/gu) ?? []

/**
 * Whether what was heard is Pact's own voice come back: three quarters or more of its words are in what Pact said.
 * "Stop" and "wait", in any language there is a list for, never are, whatever Pact has just said: stopping once too
 * often does no harm, and not stopping does.
 */
export function ownWords(heard: string, said: string): boolean {
  if (Object.keys(languages).some(language => ["stop", "wait"].includes(meant(heard, language, false) ?? ""))) return false
  const words = parts(heard), own = new Set(parts(said))
  return words.length > 0 && words.filter(word => own.has(word)).length >= words.length * 0.75
}
