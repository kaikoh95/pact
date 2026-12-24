// Pact's own words in other languages. The English sentence is the key: the code reads like the page, and a sentence
// that a language is missing shows in English. A language is one flat list from the English sentence, with {0}, {1}
// for its blanks, to its own. Dates, amounts and lists come from Intl, never from here.
//
//   say`Pay ${price}?`              "Pay {0}?"   → "{0} bezahlen?"
//   many(3, "step", "steps")        "{0} steps"  → "{0} Schritte"
//   speak("de", words)              from here on, everything is said in German
//
// What an AI reads and what the person wrote themselves are never put through this.

export type Words = Record<string, string>

let language = "en"
let words: Words = {}

/** The language everything is said in from here on, and its list. English needs none. */
export function speak(to: string, list: Words = {}): void {
  language = to
  words = list
}

/** The language that is spoken now, as a page's `lang` wants it. */
export const spoken = (): string => language

/** The key of a sentence: its English, with {0}, {1} where the blanks are. */
export const keyOf = (strings: readonly string[]): string => strings.reduce((all, part, i) => `${all}{${i - 1}}${part}`)

const fill = (sentence: string, blanks: readonly unknown[]): string => sentence.replace(/\{(\d+)\}/g, (whole, n: string) => (Number(n) < blanks.length ? String(blanks[Number(n)]) : whole))

/** One sentence, in the language that is spoken. A blank is put in as it is: it is the person's, a name or an amount. */
export function say(strings: TemplateStringsArray, ...blanks: unknown[]): string {
  const key = keyOf(strings)
  return fill(Object.hasOwn(words, key) ? words[key]! : key, blanks)
}

/** A count with its thing, "1 step" or "3 steps". Which of a language's forms it takes is that language's own rule. */
export function many(count: number, one: string, other: string): string {
  const form = new Intl.PluralRules(language).select(count)
  const key = `{0} ${count === 1 ? one : other}`
  // a language with more forms than two names them after its own rule: "{0} steps|few"
  const theirs = Object.hasOwn(words, `${key}|${form}`) ? words[`${key}|${form}`]! : Object.hasOwn(words, key) ? words[key]! : key
  return fill(theirs, [new Intl.NumberFormat(language).format(count)])
}

/** What is wrong with a language's list, held against the sentences the code says: missing, too many, or other blanks. */
export function check(list: Words, sentences: readonly string[]): string[] {
  const blanks = (sentence: string) => [...sentence.matchAll(/\{\d+\}/g)].map(found => found[0]).sort().join()
  const plain = (key: string) => key.replace(/\|[a-z]+$/, "")
  const wrong: string[] = []
  for (const sentence of sentences) {
    if (!Object.keys(list).some(key => plain(key) === sentence)) wrong.push(`missing: ${sentence}`)
  }
  for (const [key, theirs] of Object.entries(list)) {
    if (!sentences.includes(plain(key))) wrong.push(`not said anywhere: ${key}`)
    else if (blanks(plain(key)) !== blanks(theirs)) wrong.push(`other blanks: ${key}`)
  }
  return wrong
}
