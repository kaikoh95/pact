import type { Job, JobLine, Question } from "../../../service/src/contract.ts"
import { ended } from "../look/words.ts"

export const NEW = "new"

/** What is under way, with what needs the person first. A promise that waits for its time is no card: it has its own page. */
export function cardsOf(jobs: JobLine[], asks: Pick<Question, "job">[]): { cards: JobLine[]; asleep: JobLine[]; needs: Set<string> } {
  const going = jobs.filter((job) => !ended(job.state)), awake = going.filter((job) => !job.promise?.asleep)
  const asked = new Set(asks.map((ask) => ask.job))
  const needs = new Set(awake.filter((job) => asked.has(job.id) || job.state === "asking" || job.state === "yours" || (job.carry && job.state === "waiting")).map((job) => job.id))
  return { cards: [...awake.filter((job) => needs.has(job.id)), ...awake.filter((job) => !needs.has(job.id))], asleep: going.filter((job) => job.promise?.asleep), needs }
}

/** here: the job that has the screen, or whose page is open. */
export function opensOn({ cards, needs }: Pick<ReturnType<typeof cardsOf>, "cards" | "needs">, here?: string): string {
  if (here !== undefined && needs.has(here)) return here
  const first = cards.find((job) => needs.has(job.id)) ?? cards.find((job) => job.id === here) ?? (cards.length === 1 ? cards[0] : undefined)
  return first?.id ?? NEW
}

export const lastSaid = (job: Pick<Job, "questions" | "result" | "chat">): string | undefined => job.questions[0]?.title ?? job.result ?? job.chat.findLast((message) => message.from === "pact")?.words
