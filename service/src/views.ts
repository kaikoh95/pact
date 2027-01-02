import { randomInt } from "node:crypto"
import { existsSync } from "node:fs"
import { why } from "../../engine/src/why.ts"
import type { Why } from "../../engine/src/types.ts"
import type { Job, JobLine, Patch, RecipeLine, Step, Tell, Views as Views_ } from "./contract.ts"
import type { openFiles } from "./files.ts"
import { titleOf } from "./likes.ts"
import { asRead, smaller } from "./recordings.ts"
import { PRACTICE } from "./reach.ts"
import { howOf, NO_RUNS, runsOf, type RecipeRuns } from "./recipe-runs.ts"
import type { JobKept, Private, RecipeKept } from "./private.ts"
import type { Ledger } from "./record.ts"

const KEPT = 200

type Path = (string | number)[]
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const idOf = (value: unknown) => isObject(value) && typeof value.id === "string" ? value.id : undefined

export function diff(before: unknown, after: unknown, path: Path = []): Patch {
  if (before === after) return []
  if (Array.isArray(before) && Array.isArray(after)) return diffList(before, after, path)
  if (!isObject(before) || !isObject(after)) return [[path, after]]
  const set: Patch = []
  for (const key of Object.keys(before)) if (!Object.hasOwn(after, key)) set.push([[...path, key]])
  for (const key of Object.keys(after)) {
    if (Object.hasOwn(before, key)) set.push(...diff(before[key], after[key], [...path, key]))
    else set.push([[...path, key], after[key]])
  }
  return set
}

function diffList(before: unknown[], after: unknown[], path: Path): Patch {
  const set: Patch = []
  let left = before
  // spliced out from the end, so that the places before them still hold
  if (before.every(idOf) && after.every(idOf)) {
    const stay = new Set(after.map(idOf))
    for (let i = before.length - 1; i >= 0; i--) if (!stay.has(idOf(before[i]))) set.push([[...path, i]])
    left = before.filter(item => stay.has(idOf(item)))
    // A patch can't insert, so anything new anywhere but the end sends the whole list.
    if (left.some((item, i) => idOf(item) !== idOf(after[i]))) return [[path, after]]
  }
  for (let i = left.length - 1; i >= after.length; i--) set.push([[...path, i]])
  for (let i = 0; i < after.length; i++) {
    if (i < left.length) set.push(...diff(left[i], after[i], [...path, i]))
    else set.push([[...path, i], after[i]])
  }
  return set
}

type Work = (name: string) => unknown // undefined: not ready yet. null: there is no such thing
type Live = (changed: () => void, name: string) => () => void
type Send = (tell: Tell, value: unknown) => void
type View = { v: number; text?: string; value?: unknown; past: { v: number; set: Patch }[]; watchers: Set<Send>; stop?: () => void }

export type Views = {
  provide(name: string, work: Work, live?: Live): void
  /** What works a view out now, for one that is put over it. */
  source(name: string): { work: Work; live: Live | undefined } | undefined
  watch(name: string, have: number, send: Send): () => void
  value(name: string): unknown
  changed(name?: string): void
  watched(name: string): boolean
  close(): void
}

export function openViews(): Views {
  const sources = new Map<string, { work: Work; live: Live | undefined }>()
  const open = new Map<string, View>()
  const dirty = new Set<string>()
  let due = false, closed = false

  const source = (name: string) => sources.get(name) ?? sources.get(name.slice(0, name.indexOf("/") + 1))

  function update(name: string, view: View) {
    dirty.delete(name)
    let text: string | undefined
    try {
      const value = source(name) ? source(name)!.work(name) : null
      if (value === undefined) return
      text = JSON.stringify(value)
    } catch (error) {
      // Only the kind of failure is logged: a message could hold something the person wrote.
      console.error(`Pact couldn't work out ${name.split("/")[0]}: ${error instanceof Error ? error.name : "unknown"}`)
      text = view.text ?? "null"
    }
    if (text === view.text) return
    const value: unknown = JSON.parse(text)
    const first = view.text === undefined
    const set = first ? [] : diff(view.value, value)
    view.text = text
    view.value = value
    view.v++
    if (!first) view.past.push({ v: view.v, set })
    if (view.past.length > KEPT) view.past.shift()
    for (const send of view.watchers) send(first ? { view: name, v: view.v, all: value } : { view: name, v: view.v, set }, value)
  }

  function flush() {
    due = false
    for (const name of [...dirty]) {
      const view = open.get(name)
      if (view?.watchers.size) update(name, view)
      else dirty.delete(name)
    }
  }

  function mark(name: string) {
    dirty.add(name)
    if (!due && !closed) { due = true; setImmediate(flush) }
  }

  return {
    provide(name, work, live) { sources.set(name, { work, live }) },
    source,
    watch(name, have, send) {
      let view = open.get(name)
      // A random start, so that what a window has from before a restart is never mistaken for something recent.
      if (!view) {
        view = { v: randomInt(1, 2 ** 40), past: [], watchers: new Set() }
        if (source(name)) open.set(name, view)
      }
      const looking = view
      if (!looking.watchers.size) looking.stop = source(name)?.live?.(() => mark(name), name)
      update(name, looking)
      looking.watchers.add(send)
      if (looking.text !== undefined && have !== looking.v) {
        const from = looking.past.findIndex(change => change.v === have + 1)
        const missed = from < 0 ? undefined : looking.past.slice(from).flatMap(change => change.set)
        // Many small changes can weigh more than the view itself.
        if (missed && JSON.stringify(missed).length < looking.text.length) send({ view: name, v: looking.v, set: missed }, looking.value)
        else send({ view: name, v: looking.v, all: looking.value }, looking.value)
      }
      return () => {
        if (!looking.watchers.delete(send) || looking.watchers.size) return
        looking.stop?.()
        looking.stop = undefined
      }
    },
    value: name => open.get(name)?.value,
    changed(name) {
      for (const [at, view] of open) {
        if (view.watchers.size && (name === undefined || at === name || (name.endsWith("/") && at.startsWith(name)))) mark(at)
      }
    },
    watched: name => !!open.get(name)?.watchers.size,
    close() {
      closed = true
      for (const view of open.values()) view.stop?.()
      open.clear()
    },
  }
}

export function followStore(views: Views, store: Private, record: Ledger): void {
  const touched: Record<string, string> = { me: "me", settings: "settings", limits: "limits", ai: "ais" }
  store.onChange((kind, id, job) => {
    if (Object.hasOwn(touched, kind)) return views.changed(touched[kind])
    if (kind === "like") { views.changed("likes"); return views.changed(`like/${id}`) }
    if (kind === "known") return
    if (kind === "recipe") { views.changed("recipes"); views.changed(`recipe/${id}`); views.changed("history/"); views.changed("now"); return views.changed("job/") }
    const of = kind === "job" ? id : job
    views.changed(of === undefined ? "job/" : `job/${of}`)
    if (kind === "job" || kind === "question") { views.changed("now"); views.changed("history/") }
    if (kind === "job") {
      views.changed("recipes")
      views.changed("recipe/")
      views.changed("likes")
      views.changed("like/")
      const room = store.get("job", id)?.room
      if (room !== undefined) views.changed(`room/${room}`)
    }
    if (kind === "job" || kind === "step") views.changed("limits")
  })
  record.onWrite(log => { views.changed(`job/${log}`); views.changed("limits") })
}

const usingOf = (store: Private, job: JobKept): NonNullable<Job["using"]> => [
  ...(job.using?.notes ?? []).flatMap(id => { const like = store.get("like", id); return like ? [{ id, kind: "note" as const, title: titleOf(like) }] : [] }),
  ...(job.using?.recipes ?? []).flatMap(id => { const recipe = store.get("recipe", id); return recipe ? [{ id, kind: "recipe" as const, title: recipe.name }] : [] }),
]

const over = (job: JobKept) => job.state === "done" || job.state === "stopped" || job.state === "failed"
const newest = (a: JobKept, b: JobKept) => b.started - a.started

/** The record signs what people and the gate decide. That the covers went up is Pact's own step, put in where it happened. */
function withCovers(lines: Why[], steps: Step[]): Why[] {
  for (const { words, at } of steps.filter(step => step.covers)) {
    const after = lines.findLastIndex(line => line.at <= at)
    lines.splice(after + 1, 0, { words, who: "pact", at })
  }
  return lines
}

export function storeViews(views: Views, o: {
  record: Ledger; private: Private; files: ReturnType<typeof openFiles>
  device?: (id: string) => string | undefined
  guest?: (id: string) => string | undefined
  making?: (job: string) => Job["making"]
}): { jobsIn(room: string): JobLine[]; job(id: string): Job | null; now(): Views_["now"]; history(name: string): Views_[`history/${string}`] | null } {
  const { record, private: store, files } = o

  function line(job: JobKept): JobLine {
    const { id, title, line, state, carry, app, picture, cents, currency, started, ended, room, follows, promise } = job
    return {
      id, title, line, state, carry, cents, currency, started, ended, room, promise,
      ...(follows && { from: { name: follows.name, how: howOf(follows), ...(store.get("recipe", follows.recipe) && { recipe: follows.recipe }) } }),
      app: app && { name: app.name, icon: app.icon && files.address(app.icon) },
      picture: picture && files.address(picture),
      ...(job.opened?.length && { closes: true as const }),
    }
  }
  const open = (job?: string) => store.list("question", job).filter(question => !question.answered).map(({ answered: _, ...question }) => question)

  function one(id: string): Job | null {
    const job = store.get("job", id)
    if (!job) return null
    const entries = record.entries(id)
    const steps = store.list("step", id)
    const using = usingOf(store, job)
    const deeds = new Map(steps.map(step => [step.id, step]))
    const recordings = (job.recordings ?? []).flatMap(({ file, from, started, seconds, bytes, ended, whole }) =>
      seconds === undefined || !existsSync(file) ? [] : [{ url: files.address(file), from, started, seconds, bytes: bytes!, ...smaller(file), file: asRead(file), ...(ended && { ended }), ...(whole && { whole }) }])
    const making = o.making?.(id)
    return {
      ...line(job),
      wish: job.wish, ai: job.ai, control: job.control, ...(job.resumes !== undefined && { resumes: job.resumes }), ...(job.unlocking && { unlocking: true as const }), ...(job.desktop && { desktop: true as const }), ...(job.queued && { queued: true as const }), plan: job.plan, ...(job.goal && { goal: job.goal }), ...(using.length && { using }), steps, chat: store.list("message", id), questions: open(id),
      result: job.result, recordings, ...(making && { making }), recipe: job.recipe && store.get("recipe", job.recipe) ? job.recipe : undefined, offer: job.offer, used: job.used, look: job.look, again: job.again,
      why: withCovers(why(entries, {
        wish: job.wish,
        deed: deed => { const step = deeds.get(deed); return step && { does: step.words, because: step.why } },
        said: print => store.get("print", print)?.text,
        ...(o.device && { device: o.device }),
        ...(o.guest && { guest: o.guest }),
      }), steps),
      labels: job.labels ?? { allowed: "enforced", happened: "claimed" },
      proof: record.checked(id),
    }
  }

  const recipeLine = ({ id, name, about, kind, worked, failed, needs, avatar, unfinished }: RecipeKept, runs: RecipeRuns = NO_RUNS): RecipeLine =>
    ({ id, name, about, kind, worked, failed, needs, avatar, runs, ...(unfinished && { unfinished }) })
  const rest = (name: string) => name.slice(name.indexOf("/") + 1)

  const nowView = () => {
    const going = store.list("job").filter(job => !over(job)).sort(newest)
    return { jobs: going.map(line), asks: open().filter(one => !one.waiting).sort((a, b) => a.at - b.at) }
  }
  views.provide("now", nowView)
  const history = (name: string) => {
    const [count = "", search = ""] = rest(name).split("/")
    const many = Number(count)
    if (!Number.isSafeInteger(many) || many < 1) return null
    let wanted: string
    try { wanted = decodeURIComponent(search).toLocaleLowerCase() } catch { return null }
    const found = store.list("job").filter(job => over(job) && job.circle !== PRACTICE && job.title.toLocaleLowerCase().includes(wanted)).sort(newest)
    return { jobs: found.slice(0, many).map(line), total: found.length }
  }
  views.provide("history/", history)
  const jobsIn = (room: string) => store.list("job").filter(job => job.room === room).sort(newest).map(line)
  views.provide("job/", name => one(rest(name)))
  views.provide("recipes", () => {
    const runs = runsOf(store.list("job"))
    return store.list("recipe").map(recipe => recipeLine(recipe, runs.get(recipe.id)))
  })
  views.provide("recipe/", name => {
    const recipe = store.get("recipe", rest(name))
    if (!recipe) return null
    const jobs = store.list("job")
    const last = jobs.filter(job => job.stood?.[recipe.id]).sort(newest)[0]?.stood![recipe.id]
    const ran = jobs.filter(job => job.follows?.recipe === recipe.id && over(job))
    return { ...recipe, runs: runsOf(ran).get(recipe.id) ?? NO_RUNS, ran: ran.sort((a, b) => (b.ended ?? b.started) - (a.ended ?? a.started)).map(line), ...(last && { last }) }
  })
  views.provide("ais", () => store.list("ai"))
  views.provide("stage", () => null)
  return { jobsIn, job: one, now: nowView, history }
}
