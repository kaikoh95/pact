import type { Ai } from "../contract.ts"
import type { Id } from "../../../engine/src/types.ts"

// picture: JPEG in base64.
export type Got = { words: string; window?: string; picture?: string; ended?: boolean }
// It never rejects: what went wrong is in the words.
export type Use = (tool: string, details: unknown, signal: AbortSignal) => Promise<Got>

export type News = { is: "limit"; until?: number } | { is: "signed out" } | { is: "quiet"; words?: string } | { is: "broken"; words: string }
  // in: all it was sent, of which cached had been sent before and cost less.
  | { is: "used"; in: number; out: number; cached: number }
  // used: from 0 to 1
  | { is: "plan"; used: number; until?: number }
  | { is: "alive" }

export type Run = {
  tell(words: string): void
  stop(): Promise<void>
  pid?: number
}

export type Quick = {
  uses: string
  warm(): void
  ask(words: string, signal: AbortSignal, heard?: (more: string) => void): Promise<string>
  rest(): Promise<void>
}

export type Brain = {
  id: string
  name: string
  local: boolean
  look(): Promise<Ai>
  quick?(o: { system: string; model?: string }): Quick
  run(o: { job: Id; brief: string; person?: string; wish: string; model?: string; folder?: string; use: Use; news(n: News): void }): Run
}
