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

export function meant(words: string, language: string, asked: boolean): Meant | null {
  const list = wordsFor(language)
  if (!list) return null
  const whole = new Map(Object.entries(list.meant).flatMap(([what, all]) => all.map(one => [flat(one), what as Meant])))
  const polite = list.polite.map(flat)
  const heard = flat(words)
  // the sentence as it is, then with one polite word less at either end, and so on
  const forms = [heard, heard.replace(name, "")]
  for (const form of forms) {
    const found = whole.get(form)
    if (found) return asked || found !== "yes" && found !== "no" ? found : null
    for (const word of polite) {
      const gap = unspaced.test(word) ? "" : " "
      for (const less of [form.startsWith(word + gap) && form.slice(word.length + gap.length), form.endsWith(gap + word) && form.slice(0, -word.length - gap.length)]) {
        if (less && !forms.includes(less)) forms.push(less, less.replace(name, ""))
      }
    }
  }
  return null
}

/** The word of a spoken yes: exactly "yes" and one word. English only, until other words have been tried as well. */
export const wordOf = (words: string, language: string): string | null =>
  (/^en\b/i.test(language) ? /^yes (\p{L}+)$/u.exec(flat(words))?.[1] : undefined) ?? null

/** Each word, and each sign of writing that doesn't space them. */
const parts = (text: string) => flat(text).match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{M}\p{N}'])+/gu) ?? []

/** Whether what was heard is Pact's own voice come back: three quarters or more of its words are in what Pact said. */
export function ownWords(heard: string, said: string): boolean {
  const words = parts(heard), own = new Set(parts(said))
  return words.length > 0 && words.filter(word => own.has(word)).length >= words.length * 0.75
}
