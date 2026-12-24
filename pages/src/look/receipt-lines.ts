// The words of a receipt for one part of a job for several. Pure, so that it reads the same on every screen.
import type { PartLine } from "../../../service/src/contract.ts"
import { time } from "./words.ts"

const AI: Record<string, string> = { claude: "Claude", codex: "Codex", local: "an AI on the Mac", other: "another AI" }
const HOW = { form: "Its form was checked", looked: "Its pages were opened again", read: "It was read again", person: "Looked at" } as const

/** The lines of a receipt, as words. Pure, so that it reads the same on every screen. */
export function receiptLines(part: PartLine, asker: string, name: (id: string) => string, mac: (part: PartLine) => string, at: (when: number) => string = time): string[] {
  const done = part.times.done !== undefined
  return [
    `Asked by ${asker}`,
    ...(part.who === undefined ? ["Nobody has taken it yet"]
      : [`${done ? "Done" : "Taken"} by ${name(part.who)}, on ${mac(part)}${part.times.done !== undefined ? `, ${at(part.times.done)}` : part.times.taken !== undefined ? `, ${at(part.times.taken)}` : ""}`]),
    ...(done && part.ai !== undefined ? [`With ${AI[part.ai] ?? "another AI"}, as their Pact says`] : []),
    ...part.checks.map((check) => `${HOW[check.how]} by ${name(check.by)}${check.ai !== undefined ? `, with ${AI[check.ai] ?? "another AI"}` : ""}: ${check.right ? "right" : "wrong"}${check.at !== undefined ? `, ${at(check.at)}` : ""}`),
    ...(done && !part.checks.some((check) => check.by !== part.who) ? ["Nobody else has checked this"] : []),
    ...(part.state === "used" ? [`Used by ${asker}${part.times.used !== undefined ? `, ${at(part.times.used)}` : ""}`] : []),
  ]
}
