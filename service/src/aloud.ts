import { amounts } from "../../engine/src/money.ts"
import type { Job, Question } from "./contract.ts"
import { wordsFor } from "./phrases.ts"
import { en } from "./phrases/en.ts"
import type { Language } from "./phrases/words.ts"

const STILL = 45_000
const SENTENCES = 2

const inWords = (language: string) => wordsFor(language) ?? en
const unspaced = (language: string) => /^(zh|ja)/i.test(language)
const ended = (words: string) => (/[.?!。？！…]$/.test(words) ? words : `${words}.`)

// "$18.00", "US$24.00", "SEK 249.00"
const sumWritten = /(?<![\p{L}\p{N}])((?:CN¥|JP¥|[A-Z]{0,2}\$|[€£¥₹₩₫₱฿₪]|[A-Z]{3}(?= ?\d))) ?(\d+(?:,\d+)*(?:\.\d{1,2})?)/gu
const site = /\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}\b/giu

function spoken(text: string, words: Language, language: string, mine: string): string {
  const gap = unspaced(language) ? "" : " "
  return text.normalize("NFKC")
    .replace(sumWritten, (whole, symbol: string) => {
      const [money] = amounts([whole], mine)
      return money ? words.sum({ symbol, ...money }) : whole
    })
    // "your thirty dollar limit"
    .replace(/\b(dollar|euro|pound|franc)s (?=limit\b)/g, "$1 ")
    .replace(site, host => host.replaceAll("-", gap + words.dash + gap).replaceAll(".", gap + words.dot + gap))
}

export function reading(q: Question, how: "press" | { word: string }, on: "mac" | "phone", language = "en", mine = "USD"): string {
  const words = inWords(language)
  const said = (text: string) => spoken(text, words, language, mine)
  const { sum, orMore, own, place, to = [], found = [] } = q.parts ?? {}
  const shop = sum !== undefined && place !== undefined ? q.lines[place] : undefined
  let title = said(q.title)
  if (shop !== undefined) {
    const amount = said(sum!)
    title = words.at(orMore ? words.orMore(amount) : amount, said(shop), q.yes === "Book" ? "book" : "pay")
  }
  const pressed = how === "press" && q.parts !== undefined
  const told = q.lines.map((_, i) => i).filter(i => {
    if (i === place && shop !== undefined) return false
    if (how !== "press") return i !== own
    return !pressed || i === place || to.includes(i) || found.includes(i)
  })
  const parts = [title, ...told.map(i => ended(said(q.lines[i]!)))]
  if (q.choices?.length) parts.push(ended(q.choices.join(", ")))
  if (pressed && q.lines.some((_, i) => i !== own && !told.includes(i) && !(i === place && shop !== undefined))) parts.push(words.screen)
  if (q.kind !== "open") parts.push(words.press(q.yes, on, how === "press" ? undefined : how.word))
  return parts.join(unspaced(language) ? "" : " ")
}

export function answerTo(what: "doing" | "price" | "why" | "left", job: Job, language = "en"): string | null {
  const words = inWords(language)
  const [question] = job.questions
  if (what === "doing") {
    if (question) return words.waiting(question.title)
    if (job.state === "yours") return words.yours
    const last = job.state === "working" ? job.steps.at(-1)?.words ?? job.plan.find(step => step.state === "doing")?.words : undefined
    return ended(last ?? job.line)
  }
  if (what === "price") {
    const price = job.questions.length === 1 ? question!.parts : undefined
    return price?.sum ? ended(price.orMore ? words.orMore(price.sum) : price.sum) : null
  }
  if (what === "why") {
    const why = job.steps.findLast(step => step.why)?.why
    return why ? ended(why) : null
  }
  if (!job.plan.length) return null
  const next = job.plan.filter(step => step.state === "next")
  return next.length ? words.left(next.map(step => step.words.charAt(0).toLowerCase() + step.words.slice(1))) : words.last
}

export type Line = { words: string; why: "asked" | "question" | "ended" | "step" | "still" }

function short(text: string, words: Language): string {
  const plain = text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^[#>\s-]+|[*_`]/gm, "").replace(/\s+/g, " ").trim()
  const sentences = plain.match(/.+?(?:[.?!](?=\s|$)|[。？！]|$)/gu)?.map(one => one.trim()) ?? []
  return sentences.length > SENTENCES ? `${sentences.slice(0, SENTENCES).join(" ")} ${words.rest}` : ended(plain)
}

const over = new Set<Job["state"]>(["done", "stopped", "failed"])

export function openAloud(o: { now(): number; language?: string; mine?: string; on?: "mac" | "phone"; read?(q: Question): string }) {
  const language = o.language ?? "en", words = inWords(language)
  const read = o.read ?? ((q: Question) => reading(q, "press", o.on ?? "mac", language, o.mine))
  const questions: Question[] = []
  const answers: Line[] = []
  let update: Line | undefined, outcome: Line | undefined
  let last: number | undefined
  let line: string | undefined

  return {
    job(before: Job | undefined, now: Job): void {
      for (let i = questions.length - 1; i >= 0; i--) if (!now.questions.some(q => q.id === questions[i]!.id)) questions.splice(i, 1)
      const seen = new Set(before?.questions.map(q => q.id))
      questions.push(...now.questions.filter(q => !seen.has(q.id)))
      if (!before) return void (line = now.line)

      const heard = new Set(before.chat.map(message => message.id))
      for (const message of now.chat) {
        if (message.from === "pact" && message.about !== "result" && !heard.has(message.id)) answers.push({ words: short(message.words, words), why: "asked" })
      }
      if (over.has(now.state)) {
        update = undefined
        if (!over.has(before.state)) {
          const result = now.state === "done" ? now.result : now.state === "failed" ? now.line : undefined
          const said = now.state === "done" ? words.done : now.state === "stopped" ? words.stopped : words.failed
          outcome = { words: result ? `${said} ${short(result, words)}` : said, why: "ended" }
        }
        return
      }
      outcome = undefined
      const step = now.plan.find(one => one.state === "doing")?.words
      if (step !== undefined && step !== before.plan.find(one => one.state === "doing")?.words) update = { words: ended(step), why: "step" }
      else if (now.line !== before.line && update?.why !== "step") update = { words: ended(now.line), why: "still" }
    },

    said(said: Line): void {
      last = o.now()
      if (update && said.words === update.words) update = undefined
    },

    next(): Line | null {
      const question = questions.shift()
      if (question) return { words: read(question), why: "question" }
      const answer = answers.shift() ?? outcome
      if (answer) {
        if (answer === outcome) outcome = undefined
        return answer
      }
      if (!update) return null
      if (update.why === "still") {
        if (update.words === line) return (update = undefined, null)
        if (last !== undefined && o.now() - last < STILL) return null
      }
      const next = update
      update = undefined
      line = next.words
      return next
    },
  }
}
