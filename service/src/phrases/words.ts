// No native speaker has checked any list yet.
import type { Meant } from "../phrases.ts"

/** cents: hundredths of any currency. */
export type Sum = { symbol: string; currency: string; cents: number }

export type CallWords = {
  hi(doing?: string): string
  oneMoment: string; sorry: string; forMe: string; failed: string
  waiting: string; yoursNow: string; goingOn: string; wont: string
  pressIt(button: string, on: "mac" | "phone"): string
  bye: string; byeOn: string
  stillThere: string; moved: string
  back(doing?: string): string
  hearsItself: string; notListening: string
  recorded: string
  noRoom: string; roomGone: string
}

export type Language = {
  meant: Record<Meant, string[]> // whole sentences. Capitals and punctuation don't matter
  polite: string[] // left out at either end of a sentence
  waiting(title: string): string
  yours: string
  left(steps: string[]): string
  last: string
  at(sum: string, place: string, what: "pay" | "book"): string
  orMore(sum: string): string
  press(button: string, on: "mac" | "phone", word?: string): string
  done: string
  stopped: string
  failed: string
  rest: string; screen: string
  sum(sum: Sum): string
  call: CallWords
  dot: string
  dash: string
}
