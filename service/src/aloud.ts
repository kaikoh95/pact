// What Pact says out loud about a job, and when. All of it comes from what the job's view holds: nothing is guessed,
// and nothing that was heard is read back as an amount or a site.
//
// `node service/src/aloud.ts --try` prints what Pact would say during a made-up job that buys a lamp.
import { amounts } from "../../engine/src/money.ts"
import type { Job, Question } from "./contract.ts"
import { wordsFor } from "./phrases.ts"
import { en } from "./phrases/en.ts"
import type { Language } from "./phrases/words.ts"

const STILL = 45_000 // an update that nothing calls for comes at most this often
const SENTENCES = 2 // of a longer answer, before "The rest is in the chat."

const inWords = (language: string) => wordsFor(language) ?? en
/** Writing that puts no space between words. */
const unspaced = (language: string) => /^(zh|ja)/i.test(language)
const ended = (words: string) => (/[.?!。？！…]$/.test(words) ? words : `${words}.`)

// ---------- Sums and sites ----------

/** A sum as Pact's own `written` puts it, such as "$18.00", "US$24.00" or "SEK 249.00". */
const sumWritten = /(?<![\p{L}\p{N}])((?:CN¥|JP¥|[A-Z]{0,2}\$|[€£¥₹₩₫₱฿₪]|[A-Z]{3}(?= ?\d))) ?(\d+(?:,\d+)*(?:\.\d{1,2})?)/gu
const site = /\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}\b/giu

/** A line or a title as it is said: sums in words, and a site's name spelled out. */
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

/**
 * A question as it is read, and how to answer it. Answered with a press they are looking at it: the sum and the shop, who
 * it goes to and what Pact found are said, and that there is more on the screen. Answered with a word, nobody may have
 * looked, so everything on the card is read but the AI's own words.
 */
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

// ---------- Answering at once ----------

/** What plain code can say about a job, or nothing: then the AI is asked. */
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

// ---------- Saying things by itself ----------

export type Line = { words: string; why: "asked" | "question" | "ended" | "step" | "still" }

/** The first sentences of what was written, without its marks. */
function short(text: string, words: Language): string {
  const plain = text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^[#>\s-]+|[*_`]/gm, "").replace(/\s+/g, " ").trim()
  const sentences = plain.match(/.+?(?:[.?!](?=\s|$)|[。？！]|$)/gu)?.map(one => one.trim()) ?? []
  return sentences.length > SENTENCES ? `${sentences.slice(0, SENTENCES).join(" ")} ${words.rest}` : ended(plain)
}

const over = new Set<Job["state"]>(["done", "stopped", "failed"])

/**
 * Follows a job and keeps what is worth saying, until it can be said. A question is never dropped while it is open,
 * answers come in order, and of the updates only the newest is kept.
 */
export function openAloud(o: { now(): number; language?: string; mine?: string; on?: "mac" | "phone"; read?(q: Question): string }) {
  const language = o.language ?? "en", words = inWords(language)
  const read = o.read ?? ((q: Question) => reading(q, "press", o.on ?? "mac", language, o.mine))
  const questions: Question[] = []
  const answers: Line[] = []
  let update: Line | undefined, outcome: Line | undefined
  let last: number | undefined // when something was last said
  let line: string | undefined // the job's line at that time, or when the job was first seen

  return {
    job(before: Job | undefined, now: Job): void {
      // one that was answered meanwhile isn't read at all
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

// ---------- Trying it ----------

/** The lamp job, made up: each moment's second, and what of the job's view changed then. */
function lampJob(): [number, Partial<Job>][] {
  const steps = ["Find the lamp", "Fill in delivery", "Enter your card", "Pay"]
  const plan = (doing: number) => steps.map((words, i) => ({ words, state: i < doing ? "done" as const : i === doing ? "doing" as const : "next" as const, who: i === 2 ? "you" as const : "pact" as const }))
  const did: Job["steps"] = []
  const step = (words: string, why?: string): Partial<Job> => {
    did.push({ id: `${did.length + 1}`, words, ...(why && { why }), who: "pact", at: did.length, state: "done" })
    return { line: words, steps: [...did] }
  }
  const pay: Question = { id: "q1", job: "j1", jobTitle: "Desk lamp", kind: "yes", title: "Pay $24.00?", lines: ["“Paying”", "lamps.example", "Within your $100.00 limit"], parts: { sum: "$24.00", own: 0, place: 1, found: [2] }, yes: "Pay", no: "Not now", at: 0 }
  return [
    [0, { plan: plan(0) }],
    [2, step("Comparing three lamps")],
    [6, step("Opening Lamp B", "It's $6.00 cheaper")],
    [9, step("Adding it to the basket")],
    [12, { plan: plan(1), ...step("Going to checkout") }],
    [30, { state: "yours", line: "Your turn: enter your card", plan: plan(2) }],
    [52, { state: "working", plan: plan(3), ...step("Paying") }],
    [53, { state: "asking", questions: [pay] }],
    [70, { state: "working", questions: [] }],
    [74, { state: "done", line: "Done", result: "Bought Lamp B for $24.00. It arrives on Friday. The receipt is in your mail." }],
  ]
}

function tryIt() {
  let at = 0
  const aloud = openAloud({ now: () => at * 1000, on: "phone" })
  let job: Job | undefined
  const tell = (line: Line) => {
    aloud.said(line)
    console.log(`${String(at).padStart(3)} s  ${line.words}`)
  }
  for (const [second, change] of lampJob()) {
    at = second
    const now: Job = {
      id: "j1", title: "Desk lamp", line: "Getting started", state: "working", started: 0, wish: "Buy me a desk lamp", ai: "Claude Code", control: "pact", plan: [], steps: [], chat: [],
      questions: [], recordings: [], why: [], labels: { allowed: "enforced", happened: "claimed" }, proof: { entries: 1, ok: true }, ...job, ...change,
    }
    aloud.job(job, now)
    if (!job) tell({ words: "Hi. What can I do for you?", why: "asked" })
    job = now
    for (let line = aloud.next(); line; line = aloud.next()) tell(line)
    if (second === 6 || second === 53) {
      for (const what of ["doing", "price", "why", "left"] as const) console.log(`       asked “${what}”: ${answerTo(what, now) ?? "(to the AI)"}`)
    }
  }
}

if (import.meta.main && process.argv.includes("--try")) tryIt()
