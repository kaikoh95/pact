// What Pact notices about how its person asks: counted from their own jobs, their recipes and what they pick in the task
// box. No AI works it out. It is never kept: it is counted again from what is there, so a job that is forgotten takes
// with it whatever was noticed from that job alone.
import type { Id } from "../../engine/src/types.ts"
import type { Learning, TaskPart } from "./contract.ts"
import type { JobKept, LearnKept, PickKept, RecipeKept } from "./private.ts"

/** jobs: the ones it was noticed from. quiet: this part is no longer asked. lead: for this part, this answer goes first. */
export type Habit = Learning & { jobs: Id[]; quiet?: TaskPart; lead?: { part: TaskPart; say: string } }

export const MOST_LINES = 12
export const MOST_LETTERS = 1200 // of the whole summary that goes with a request

const TWICE = 2 // seen this often, it is a habit
const MOSTLY = 0.6 // and in this share of the times
const SKIPS = 3 // a part skipped this often, and never answered, is no longer asked
const DAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"]
const LABELS: Record<TaskPart, string> = { when: "When", often: "How often", how: "How", budget: "Budget" }

const short = (words: string, most = 60) => { const flat = words.replace(/\s+/g, " ").trim(); return flat.length > most ? `${flat.slice(0, most - 1).trimEnd()}…` : flat }
const named = (jobs: JobKept[]) => {
  const titles = [...new Set(jobs.map(job => short(job.title || "Untitled", 40)))]
  return titles.length <= 2 ? titles.join(" and ") : `${titles.slice(0, 2).join(", ")} and ${titles.length - 2} more`
}
/** The one that comes up most, if often enough. Those that tie keep the order they were first seen in. */
function usual<T>(all: T[], key: (one: T) => string | undefined): { key: string; of: T[] } | undefined {
  const groups = new Map<string, T[]>()
  let counted = 0
  for (const one of all) {
    const at = key(one)
    if (at === undefined) continue
    counted++
    groups.set(at, [...(groups.get(at) ?? []), one])
  }
  const [top] = [...groups].sort((a, b) => b[1].length - a[1].length)
  return top && top[1].length >= TWICE && top[1].length >= counted * MOSTLY ? { key: top[0], of: top[1] } : undefined
}

/** "under $150" out of what was asked for, or nothing. */
export function budgetIn(words: string): string | undefined {
  const found = /\b(?:under|below|up to|at most|less than|no more than|max(?:imum)?(?: of)?|budget(?: of| is)?)\s+((?:[A-Z]{2})?[$€£¥]\s?\d[\d,]*(?:\.\d\d)?)/i.exec(words)
  return found ? `under ${found[1]!.replace(/\s/g, "")}` : undefined
}

const partOfDay = (at: number) => { const hour = new Date(at).getHours(); return hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 17 ? "afternoon" : hour >= 17 && hour < 23 ? "evening" : undefined }

/** Every habit there is now, the plainest first. With learning off there are none. */
export function habits(o: { jobs: JobKept[]; recipes: RecipeKept[]; picks: PickKept[]; learn: LearnKept | undefined }): Habit[] {
  if (o.learn?.on === false) return []
  const since = o.learn?.since ?? 0
  // the person's own asking: not a share, and not a part of somebody else's list
  const jobs = o.jobs.filter(job => !job.apart && !job.part && job.started >= since)
  const picks = o.picks.filter(pick => pick.at >= since)
  const all: Habit[] = []

  // a recipe and its usual day
  for (const recipe of o.recipes) {
    const runs = jobs.filter(job => job.follows?.recipe === recipe.id)
    if (runs.length < TWICE) continue
    const day = usual(runs, run => String(new Date(run.started).getDay()))
    all.push({
      id: `recipe:${recipe.id}`, jobs: runs.map(run => run.id), from: `From ${runs.length} runs of that recipe`,
      words: day ? `You run ${short(recipe.name, 50)} on ${DAYS[Number(day.key)]}` : `You often run ${short(recipe.name, 50)}`,
    })
  }

  // a budget they give again and again, in what they ask or in the box
  const budgeted = usual(jobs.filter(job => budgetIn(job.wish) !== undefined), job => budgetIn(job.wish))
  if (budgeted) all.push({ id: "budget", jobs: budgeted.of.map(job => job.id), words: `You usually set a budget ${budgeted.key}`, from: `From ${named(budgeted.of)}`, lead: { part: "budget", say: budgeted.key } })

  // where their money goes
  const paid = jobs.flatMap(job => [...new Set((job.went ?? []).filter(went => went.money && went.result === "done" && went.place).map(went => went.place))].map(place => ({ place, job })))
  const shops = new Map<string, JobKept[]>()
  for (const { place, job } of paid) shops.set(place, [...(shops.get(place) ?? []), job])
  for (const [place, of] of [...shops].filter(([, of]) => of.length >= TWICE).sort((a, b) => b[1].length - a[1].length).slice(0, 2)) {
    all.push({ id: `shop:${place}`, jobs: of.map(job => job.id), words: `You usually buy from ${short(place, 50)}`, from: `From ${named(of)}` })
  }

  // the same thing asked again
  const asked = new Map<string, JobKept[]>()
  for (const job of jobs) {
    if (job.follows) continue // its recipe says it
    const key = job.wish.toLowerCase().replace(/\s+/g, " ").trim()
    if (key) asked.set(key, [...(asked.get(key) ?? []), job])
  }
  for (const [, of] of [...asked].filter(([, of]) => of.length >= TWICE).sort((a, b) => b[1].length - a[1].length).slice(0, 3)) {
    const day = usual(of, job => String(new Date(job.started).getDay()))
    all.push({ id: `asked:${of[0]!.id}`, jobs: of.map(job => job.id), words: `You often ask “${short(of[0]!.wish)}”${day ? `, mostly on ${DAYS[Number(day.key)]}` : ""}`, from: `From ${of.length} jobs` })
  }

  // when they run things
  const time = jobs.length >= 5 ? usual(jobs, job => partOfDay(job.started)) : undefined
  if (time) all.push({ id: "time", jobs: time.of.map(job => job.id), words: `You usually start jobs in the ${time.key}`, from: `From ${time.of.length} jobs` })

  // what they pick in the box
  for (const part of Object.keys(LABELS) as TaskPart[]) {
    const mine = picks.filter(pick => pick.part === part)
    const took = mine.filter(pick => pick.took !== undefined)
    const most = usual(took, pick => pick.took!.toLowerCase())
    if (most) {
      // what was offered first when they chose something else
      const over = usual(most.of.filter(pick => pick.shown[0] !== undefined && pick.shown[0].toLowerCase() !== most.key), pick => pick.shown[0])
      all.push({
        id: `pick:${part}`, jobs: [], lead: { part, say: most.of[0]!.took! },
        words: `For ${LABELS[part]} you usually pick “${short(most.of[0]!.took!, 40)}”${over ? ` over “${short(over.key, 40)}”` : ""}`, from: `From ${most.of.length} of your choices in the task box`,
      })
    } else if (took.length === 0 && mine.filter(pick => pick.skipped).length >= SKIPS) {
      all.push({ id: `skip:${part}`, jobs: [], quiet: part, words: `You skip ${LABELS[part]}, so Pact stopped asking it`, from: `From ${mine.length} times you skipped it in the task box` })
    }
  }

  // their recipes by name, so that "my usual" finds one
  const names = o.recipes.map(recipe => short(recipe.name, 40))
  if (names.length) all.push({ id: "recipes", jobs: [], words: `Your recipes: ${names.slice(0, 8).join(", ")}${names.length > 8 ? ` and ${names.length - 8} more` : ""}`, from: "From your recipes" })

  const removed = new Set(o.learn?.removed ?? [])
  return all.filter(one => !removed.has(one.id))
}

/** What goes with a request for suggestions: the first lines that fit. Empty when there is nothing, or learning is off. */
export function summary(all: Habit[]): string {
  let text = ""
  for (const one of all.slice(0, MOST_LINES)) {
    const next = text ? `${text}\n${one.words}` : one.words
    if (next.length > MOST_LETTERS) break
    text = next
  }
  return text
}
