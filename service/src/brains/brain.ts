// One way to talk to any AI. It gets Pact's tools and nothing else.
import type { Ai } from "../contract.ts"
import type { Id } from "../../../engine/src/types.ts"

/** What Pact answers a tool call. words: Pact's own. window: what it shows, as text. picture: JPEG in base64. */
export type Got = { words: string; window?: string; picture?: string; ended?: boolean }
/** How an AI calls a tool. It never rejects: what went wrong is in the words. */
export type Use = (tool: string, details: unknown, signal: AbortSignal) => Promise<Got>

/** quiet: it stopped by itself, with these last words. until: when it has room again, if it says. */
export type News = { is: "limit"; until?: number } | { is: "signed out" } | { is: "quiet"; words?: string } | { is: "broken"; words: string }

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
  run(o: { job: Id; brief: string; wish: string; model?: string; use: Use; news(n: News): void }): Run
}
