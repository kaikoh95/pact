import type { Views } from "../../../service/src/contract.ts"
import type { Mood } from "../look/face.tsx"
import { ended } from "../look/words.ts"

export function saying(now: Views["allNow"] | null | undefined, paused: boolean, group = 0): { line: string; needs: boolean; mood: Mood; small: boolean; idle?: true } {
  if (paused) return { line: "Paused", needs: false, mood: "resting", small: true }
  const carried = now?.jobs.filter((job) => job.carry && job.state === "waiting") ?? []
  const waiting = new Set([...(now?.asks.map((ask) => ask.job) ?? []), ...carried.map((job) => job.id)])
  if (waiting.size + group > 1) return { line: `${waiting.size + group} need you`, needs: true, mood: "asking", small: false }
  const ask = now?.asks[0]
  if (ask) return { line: ask.kind === "yes" ? "Waiting for your yes" : ask.kind === "open" ? "Has a question" : "Your turn", needs: true, mood: "asking", small: false }
  if (carried.length || group) return { line: group ? "Waiting for your yes" : "Waiting for you", needs: true, mood: "asking", small: false }
  const running = now?.jobs.filter((job) => !ended(job.state) && job.state !== "waiting") ?? []
  if (running.length === 1) return { line: running[0]!.line || "Working", needs: false, mood: running[0]!.state === "yours" ? "eyes shut" : "working", small: false }
  if (running.length) return { line: `Working on ${running.length} things`, needs: false, mood: "working", small: false }
  return { line: "Ask Pact", needs: false, mood: "resting", small: true, idle: true }
}
