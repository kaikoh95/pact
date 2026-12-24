// What a person's Pact says its AI is, on their card in each circle: the name of the AI in use on this Mac. The sentence
// the owner of a window reads before Control goes on names it, since what the window shows then goes to that AI.
import type { Ai } from "./contract.ts"

const MOST = 60 // a card takes no longer name

/** The name for the card: the one in use, plain and on one line. Empty while none is in use. */
export function aiName(ais: Pick<Ai, "name" | "state">[]): string {
  const name = ais.find(ai => ai.state === "in use")?.name ?? ""
  return [...name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ").trim()].slice(0, MOST).join("").trim()
}
