// What needs the person. Each question is kept, shown beside what it is about, and answered or taken away once.
import type { Device, Event, Id } from "../../engine/src/types.ts"
import type { Question } from "./contract.ts"
import { newId } from "./keys.ts"
import { Sorry } from "./line.ts"
import { visible } from "./private-fields.ts"
import type { Private } from "./private.ts"

export type Asking = Omit<Question, "id" | "job" | "jobTitle" | "at">
/** signed and from: a paired browser's own yes, and the device it is. guest: who says a second yes. */
export type Answer = { yes: boolean; words?: string; ahead?: boolean; signed?: Event; from?: Device; guest?: Id; spoken?: true } // spoken: the service itself heard it on a call
/** Why a question was taken away before it was answered. */
export type Withdrawn = "steered" | "taken" | "paused" | "ended" | "moot"
export type Reply = Answer | { gone: Withdrawn }

export type Questions = {
  /** heard and gone run at once, before anything else can happen. If heard throws, the question stays. */
  ask(job: Id, question: Asking, on?: { heard?(answer: Answer): void; gone?(why: Withdrawn): void }): { id: Id; reply: Promise<Reply> }
  answer(id: Id, answer: Answer): Id // the job it was in
  withdraw(job: Id, why: Withdrawn, which?: (question: Question) => boolean): void
  /** The same question under a newer title, such as how many are still to say. */
  retitle(id: Id, title: string): void
  of(job: Id): Question | undefined // the oldest still open
}

type Open = { question: Question; heard?: (answer: Answer) => void; gone?: (why: Withdrawn) => void; done(reply: Reply): void }

export function openQuestions(o: { private: Private; now: () => number; title: (job: Id) => string }): Questions {
  const open = new Map<Id, Open>()

  function close({ question }: Open, answered: { yes?: boolean; words?: string } = {}) {
    open.delete(question.id)
    o.private.anyway("question", question.id, { ...question, answered: { at: o.now(), ...answered } }, question.job)
  }

  return {
    ask(job, asking, on = {}) {
      const question: Question = {
        id: newId(), job, jobTitle: o.title(job), at: o.now(), ...asking,
        title: visible(asking.title), lines: asking.lines.map(visible), ...(asking.choices && { choices: asking.choices.map(visible) }),
      }
      let done!: (reply: Reply) => void
      const reply = new Promise<Reply>(resolve => { done = resolve })
      open.set(question.id, { question, ...on, done })
      o.private.put("question", question.id, question, job)
      return { id: question.id, reply }
    },
    answer(id, answer) {
      const one = open.get(id)
      if (!one) throw new Sorry("Pact isn't asking that any more.")
      one.heard?.(answer)
      // what heard did may have taken it away already
      if (open.has(id)) close(one, { yes: answer.yes, ...(answer.words !== undefined && { words: answer.words }) })
      one.done(answer)
      return one.question.job
    },
    retitle(id, title) {
      const one = open.get(id)
      if (!one) return
      one.question.title = visible(title)
      o.private.put("question", id, one.question, one.question.job)
    },
    withdraw(job, why, which) {
      for (const one of [...open.values()]) {
        if (one.question.job !== job || (which && !which(one.question))) continue
        open.delete(one.question.id)
        // what it has to write may not be writable. The question goes all the same
        try { one.gone?.(why) } catch (error) {
          console.error(`Pact couldn't write down that a question was taken away: ${error instanceof Error ? error.name : "unknown"}`)
        }
        close(one)
        one.done({ gone: why })
      }
    },
    of(job) {
      for (const { question } of open.values()) if (question.job === job) return question
    },
  }
}
