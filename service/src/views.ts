// What windows see: each view is worked out when something changes, and only the difference is sent.
import { limits } from "../../engine/src/limits.ts"
import { randomInt } from "node:crypto"
import { existsSync } from "node:fs"
import { why } from "../../engine/src/why.ts"
import type { Job, JobLine, Patch, RecipeLine, Tell, Views as Views_ } from "./contract.ts"
import type { openFiles } from "./files.ts"
import { asRead } from "./recordings.ts"
import { PRACTICE } from "./practice.ts"
import { howOf, NO_RUNS, runsOf, type RecipeRuns } from "./recipe-runs.ts"
import type { JobKept, Private, RecipeKept } from "./private.ts"
import type { Ledger } from "./record.ts"

const KEPT = 200 // how many changes a window may have missed before it gets the whole view again

type Path = (string | number)[]
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const idOf = (value: unknown) => isObject(value) && typeof value.id === "string" ? value.id : undefined

/** What turns `before` into `after`. A window applies it in order: a set at a list's end appends, a removal splices. */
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
  // Things with an id that are gone are spliced out, from the end so that the places before them still hold.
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
type Live = (changed: () => void) => () => void // starts when the first window looks, and returns how to stop
type Send = (tell: Tell, value: unknown) => void // value: the whole view as it is now
type View = { v: number; text?: string; value?: unknown; past: { v: number; set: Patch }[]; watchers: Set<Send>; stop?: () => void }

export type Views = {
  /** A name ending in "/" answers for every view that starts with it. A later one takes the place of an earlier one. */
  provide(name: string, work: Work, live?: Live): void
  watch(name: string, have: number, send: Send): () => void
  value(name: string): unknown // as it was last worked out
  /** Without a name, everything. */
  changed(name?: string): void
  watched(name: string): boolean // whether a window is looking at it now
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
    watch(name, have, send) {
      let view = open.get(name)
      // A random start, so that what a window has from before a restart is never mistaken for something recent.
      if (!view) {
        view = { v: randomInt(1, 2 ** 40), past: [], watchers: new Set() }
        if (source(name)) open.set(name, view)
      }
      const looking = view
      if (!looking.watchers.size) looking.stop = source(name)?.live?.(() => mark(name))
      update(name, looking) // the others hear first, then this one joins up to date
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

// ---------- The views of what is kept ----------

/** Marks what has to be worked out again when something is stored or written. */
export function followStore(views: Views, store: Private, record: Ledger): void {
  const touched: Record<string, string> = { me: "me", settings: "settings", limits: "limits", like: "likes", ai: "ais" }
  store.onChange((kind, id, job) => {
    if (Object.hasOwn(touched, kind)) return views.changed(touched[kind])
    if (kind === "known") return
    if (kind === "recipe") { views.changed("recipes"); views.changed(`recipe/${id}`); views.changed("history/"); views.changed("now"); return views.changed("job/") } // a job says which recipe it used
    const of = kind === "job" ? id : job
    views.changed(of === undefined ? "job/" : `job/${of}`)
    if (kind === "job" || kind === "question") { views.changed("now"); views.changed("history/") }
    if (kind === "job") {
      views.changed("recipes") // how each one's runs went
      views.changed("recipe/")
      views.changed("likes")
      const room = store.get("job", id)?.room
      if (room !== undefined) views.changed(`room/${room}`)
    }
    if (kind === "job" || kind === "step") views.changed("limits")
  })
  record.onWrite(log => { views.changed(`job/${log}`); views.changed("limits") })
}

const over = (job: JobKept) => job.state === "done" || job.state === "stopped" || job.state === "failed"
const newest = (a: JobKept, b: JobKept) => b.started - a.started

/** now, history, job/, recipes, recipe/, ais and stage. Running jobs provides its own stage in place of this one. */
export function storeViews(views: Views, o: {
  record: Ledger; private: Private; files: ReturnType<typeof openFiles>
  device?: (id: string) => string | undefined // what a device is really called, which a job's record doesn't say
  guest?: (id: string) => string | undefined // what the owner calls them
}): { jobsIn(room: string): JobLine[]; job(id: string): Job | null; now(): Views_["now"] } {
  const { record, private: store, files } = o

  function line(job: JobKept): JobLine {
    const { id, title, line, state, carry, app, picture, cents, currency, started, ended, room, follows, promise } = job
    return {
      id, title, line, state, carry, cents, currency, started, ended, room, promise,
      ...(follows && { from: { name: follows.name, how: howOf(follows), ...(store.get("recipe", follows.recipe) && { recipe: follows.recipe }) } }),
      app: app && { name: app.name, icon: app.icon && files.address(app.icon) },
      picture: picture && files.address(picture),
    }
  }
  const open = (job?: string) => store.list("question", job).filter(question => !question.answered).map(({ answered: _, ...question }) => question)

  function one(id: string): Job | null {
    const job = store.get("job", id)
    if (!job) return null
    const entries = record.entries(id)
    const steps = store.list("step", id)
    const deeds = new Map(steps.map(step => [step.id, step]))
    // only those that have ended, and whose file is there: one put back from the Trash is there again
    const recordings = (job.recordings ?? []).flatMap(({ file, from, started, seconds, bytes, ended }) =>
      seconds === undefined || !existsSync(file) ? [] : [{ url: files.address(file), from, started, seconds, bytes: bytes!, file: asRead(file), ...(ended && { ended }) }])
    return {
      ...line(job),
      wish: job.wish, ai: job.ai, control: job.control, ...(job.covered && { covered: true as const }), ...(job.unlocking && { unlocking: true as const }), ...(job.whole && { whole: true as const }), ...(job.shown && { shown: true as const }), plan: job.plan, steps, chat: store.list("message", id), questions: open(id),
      result: job.result, recordings, recipe: job.recipe && store.get("recipe", job.recipe) ? job.recipe : undefined, offer: job.offer, used: job.used, look: job.look, again: job.again,
      why: why(entries, {
        wish: job.wish,
        deed: deed => { const step = deeds.get(deed); return step && { does: step.words, because: step.why } },
        said: print => store.get("print", print)?.text,
        ...(o.device && { device: o.device }),
        ...(o.guest && { guest: o.guest }),
      }),
      labels: job.labels ?? { allowed: "enforced", happened: "claimed" },
      proof: record.checked(id),
    }
  }

  const recipeLine = ({ id, name, about, kind, worked, failed, needs, avatar, unfinished }: RecipeKept, runs: RecipeRuns = NO_RUNS): RecipeLine =>
    ({ id, name, about, kind, worked, failed, needs, avatar, runs, ...(unfinished && { unfinished }) })
  const rest = (name: string) => name.slice(name.indexOf("/") + 1)

  const nowView = () => {
    const going = store.list("job").filter(job => !over(job)).sort(newest)
    return { jobs: going.map(line), asks: open().filter(one => !one.waiting).sort((a, b) => a.at - b.at) } // only what needs them
  }
  views.provide("now", nowView)
  // history/<how many>/<what the title has to hold>: the newest of them, and how many there are in all, so that a
  // phone is sent a few and asks for more. What was tried in Practice was never real work, so it isn't in it.
  views.provide("history/", name => {
    const [count = "", search = ""] = rest(name).split("/")
    const many = Number(count)
    if (!Number.isSafeInteger(many) || many < 1 || many > limits.promise.every) return null
    let wanted: string
    try { wanted = decodeURIComponent(search).toLocaleLowerCase() } catch { return null }
    const found = store.list("job").filter(job => over(job) && job.circle !== PRACTICE && job.title.toLocaleLowerCase().includes(wanted)).sort(newest)
    return { jobs: found.slice(0, many).map(line), total: found.length }
  })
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
  return { jobsIn, job: one, now: nowView }
}
