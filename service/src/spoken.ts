// A yes out loud. It is off until the person switches it on, at the Mac, and then counts only with a word that nobody
// could know before: Pact ends the question with "or say: yes, river", and the word is new each time. That keeps out a
// page, a television, a recording and an old call. It doesn't prove who said it.
import { randomInt } from "node:crypto"
import type { Action, Reason } from "../../engine/src/types.ts"
import { wordOf } from "./phrases.ts"

/** Each was heard right every time in the trial, by both of the listeners tried. English only. */
export const WORDS = ["river", "mountain", "orange", "blanket", "pencil", "yellow", "castle", "lemon", "tiger", "winter", "dragon", "diamond", "sandwich", "umbrella", "banana", "cactus", "dolphin", "elephant"]

export const KINDS = ["book", "send", "delete", "share", "sign_in"] as const
/** What the person lets a spoken yes cover: payments up to an amount, and each other kind by a tick. */
export type Spoken = { cents: number; also: (typeof KINDS)[number][] }

export const spokenShape = (value: unknown): value is Spoken => {
  const { cents, also } = Object(value) as Partial<Spoken>
  return typeof value === "object" && value !== null && Object.keys(value).every(key => key === "cents" || key === "also") &&
    Number.isSafeInteger(cents) && cents! >= 0 && Array.isArray(also) && also.length <= KINDS.length && also.every(kind => KINDS.includes(kind))
}

/**
 * Whether a spoken yes may answer this. Only a plain question does: a price over a limit, an unclear price, a month
 * that isn't known, a second yes, a room's step and anything Pact is unsure about are each a question about something
 * unusual or about someone else, and need a press.
 */
export function covers(spoken: Spoken | undefined, deed: { action: Action; reason?: Reason; also?: string; second?: true } | undefined, currency: string): boolean {
  if (!spoken || !deed || deed.reason !== "needs_yes" || deed.also !== undefined || deed.second || deed.action.step !== undefined || deed.action.owes !== undefined) return false
  const { meaning, money } = deed.action
  if (meaning === "pay" || money !== undefined) return money !== undefined && money.currency === currency && Number.isSafeInteger(money.cents) && money.cents <= spoken.cents
  return (KINDS as readonly string[]).includes(meaning) && spoken.also.includes(meaning as Spoken["also"][number])
}

const LASTS = 30_000 // after the question's end
const WRONG = 2 // after this many, it is a press

/** The word of one call's open question, and whether what was heard is a yes to it. */
export function openSpokenYes(o: { now(): number; pick?(below: number): number }) {
  const pick = o.pick ?? randomInt
  let last: string | undefined
  let open: { question: string; word: string; read?: number; wrong: number } | undefined
  const pressed = new Set<string>() // questions that had their word, or two wrong ones

  return {
    /** The word for this question: the same while it is asked, and never the one before. Nothing once it is a press. */
    ask(question: string): string | undefined {
      if (open?.question === question) return open.word
      if (pressed.has(question)) return
      const others = WORDS.filter(word => word !== last)
      last = others[pick(others.length)]!
      open = { question, word: last, wrong: 0 }
      return last
    },
    /** Pact has read that question to its end. Only what begins after this counts. */
    read(question: string, at: number): void {
      if (open?.question === question) open.read = at
    },
    current: () => open && { question: open.question, word: open.word },
    /** It was answered or taken away. */
    gone(question: string): void {
      if (open?.question === question) { pressed.add(question); open = undefined }
    },
    /**
     * Final words, never a draft. A question: that yes counts, and its word is used up. "press": it was a yes with a
     * word, and doesn't count. Nothing: these words aren't a spoken yes at all.
     */
    hear(heard: { words: string; language: string; began: number; muted?: boolean; room?: boolean }): { question: string } | "press" | null {
      const word = wordOf(heard.words, heard.language)
      if (word === null || !open) return null
      const { question } = open
      const right = word === open.word && !heard.muted && !heard.room && open.read !== undefined && heard.began > open.read && heard.began <= open.read + LASTS && o.now() <= open.read + LASTS + 10_000
      if (right || ++open.wrong >= WRONG) { pressed.add(question); open = undefined }
      return right ? { question } : "press"
    },
  }
}
export type SpokenYes = ReturnType<typeof openSpokenYes>
