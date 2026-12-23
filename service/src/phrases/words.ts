// The shape of one language's words, for hearing and for saying. No native speaker has checked any list yet.
import type { Meant } from "../phrases.ts"

/** A sum as it is said. symbol: what was written, such as "$" or "US$". cents: hundredths of any currency. */
export type Sum = { symbol: string; currency: string; cents: number }

export type Language = {
  meant: Record<Meant, string[]> // whole sentences. Capitals and punctuation don't matter
  polite: string[] // left out at either end of a sentence
  waiting(title: string): string
  yours: string
  left(steps: string[]): string
  last: string
  at(sum: string, place: string, what: "pay" | "book"): string // the question, with the sum and the site
  orMore(sum: string): string
  press(button: string, on: "mac" | "phone", word?: string): string
  done: string
  stopped: string
  failed: string
  rest: string; screen: string // after the two sentences of a long answer that are read
  sum(sum: Sum): string
  dot: string // in the name of a site
  dash: string
}
