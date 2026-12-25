// One way to talk to any AI. It gets Pact's tools and nothing else.
import type { Ai } from "../contract.ts"
import type { Id } from "../../../engine/src/types.ts"

/** What Pact answers a tool call. words: Pact's own. window: what it shows, as text. picture: JPEG in base64. */
export type Got = { words: string; window?: string; picture?: string; ended?: boolean }
/** How an AI calls a tool. It never rejects: what went wrong is in the words. */
export type Use = (tool: string, details: unknown, signal: AbortSignal) => Promise<Got>

/** quiet: it stopped by itself, with these last words. until: when it has room again, if it says. */
export type News = { is: "limit"; until?: number } | { is: "signed out" } | { is: "quiet"; words?: string } | { is: "broken"; words: string }
  // Counts, which change nothing about the job. used: since it last said so, and can come after the job has ended.
  // in: all it was sent, of which cached had been sent before and cost less.
  | { is: "used"; in: number; out: number; cached: number }
  // how full the plan is, from 0 to 1, and when it starts again
  | { is: "plan"; used: number; until?: number }
  // a sign of life and nothing else: its program said something, whatever it was. One on this Mac says it for every
  // piece of an answer its server sends as it comes. One that answers all at once has none
  | { is: "alive" }

export type Run = {
  tell(words: string): void // a new message, once it has stopped by itself
  stop(): Promise<void>
  pid?: number
}

/** One short question with one short answer: no tools, no job, and nothing kept from one question to the next. It is
 *  asked of the smallest model the AI has, at its lowest effort, and one on this Mac stays on this Mac.
 *  heard: the answer's next words, as they come, from an AI that says them as it goes. One that can't never calls it,
 *  and the whole answer is what ask gives either way. */
export type Quick = {
  uses: string // the model and the effort, as its maker names them
  warm(): void // gets it ready, so that the first answer comes sooner. It costs nothing until something is asked
  ask(words: string, signal: AbortSignal, heard?: (more: string) => void): Promise<string> // rejects if it is cut off, or couldn't answer
  rest(): Promise<void> // nothing of it stays running
}

export type Brain = {
  id: string
  name: string
  local: boolean
  look(): Promise<Ai>
  /** folder: where its program starts, for a part of somebody else's job: the usual one has the person's name in it. */
  /** system: what it is told before every question, the same each time. model: the person's own choice, for one on this Mac. */
  quick?(o: { system: string; model?: string }): Quick
  run(o: { job: Id; brief: string; person?: string; wish: string; model?: string; folder?: string; use: Use; news(n: News): void }): Run
}
