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

export type Run = {
  tell(words: string): void // a new message, once it has stopped by itself
  stop(): Promise<void>
  pid?: number
}

export type Brain = {
  id: string
  name: string
  local: boolean
  look(): Promise<Ai>
  /** folder: where its program starts, for a part of somebody else's job: the usual one has the person's name in it. */
  run(o: { job: Id; brief: string; person?: string; wish: string; model?: string; folder?: string; use: Use; news(n: News): void }): Run
}
