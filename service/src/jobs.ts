// The jobs: each one's state, changed here and nowhere else, what the person does to them, the windows they use,
// and the AI that works on each.
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { print } from "../../engine/src/crypto.ts"
import { written } from "../../engine/src/money.ts"
import type { Id, Limits, Money, Private as Theirs, Result } from "../../engine/src/types.ts"
import { openAct, type Wanted } from "./act.ts"
import type { Ais } from "./ais.ts"
import type { Brain, News, Run, Use } from "./brains/brain.ts"
import { answers, brief, type Stuck } from "./brief.ts"
import type { Box, Commands, Message, Question } from "./contract.ts"
import type { Sight, Told, Window } from "./hand.ts"
import type { Hands } from "./hands.ts"
import { newId, type Keyring } from "./keys.ts"
import { fits, Sorry, type Handlers } from "./line.ts"
import type { JobKept, Private, Went } from "./private.ts"
import { hideText, visible } from "./private-fields.ts"
import { openQuestions, type Questions } from "./questions.ts"
import { follow, type Following, type Recipes } from "./recipes.ts"
import type { Ledger } from "./record.ts"
import { openStage, type OnStage } from "./stage.ts"
import { title as shortTitle } from "./title.ts"
import { openTools } from "./tools.ts"
import type { Views } from "./views.ts"

export type Outcome = "done" | "stopped" | "failed"
/** Why the AI isn't working on it. carry: it won't go on by itself. */
type Hold = { line: string; carry: boolean; brain?: string }

/** A job that hasn't ended. */
export type Going = {
  id: Id
  grant: Id
  most?: Money
  kept: JobKept
  end?: Outcome
  you: boolean // the person has the window
  /** Counts take-overs and pauses: what was begun before one is never finished after it. */
  taken: { n: number; why: "taken" | "paused" }
  seenTaken: number // that count when the AI was last given a window
  said: string[] // steering the AI hasn't had yet
  heard: string[] // everything the person said in this job, to hold `remember` against
  filled: string[] // and what they filled into a recipe's blanks
  notices: string[] // Pact's own words for the next answer
  declined: Set<string>
  did: Map<string, { at: number; result: Result }>
  handing?: Theirs | "other" // the step the person is asked to do
  typed?: string // the mark of the field typed into last
  windows: number[] // the ones it uses, the current one last
  shownWindow?: number // the current one that was last told of
  bundles: Map<number, string>
  browser?: number
  sight?: Sight // as the AI was last given it
  text?: string
  knows?: { window: number; page?: string; text: string; all: boolean } // what the AI was last given of a window, as text
  pictured?: { window: number; scale: number }
  changed: number // what its window shows changed
  usable: number // how often a window it waited for has become usable again
  picturing?: Promise<void> // a picture for the lists is being taken
  stale?: boolean // the window has been used since that one was asked for
  endedAt?: number // the take-overs there had been when it ended
  borrow?: boolean // they said Pact may take the keyboard for a moment, for the rest of this job
  spot?: Box
  used?: boolean // what is there has been pressed
  say?: string
  because?: string
  moved: number
  held?: string // waiting for a window another job has
  waiting?: string // waiting for something in the window
  ai?: Hold
  offer?: Id // the question that offers another AI
  skip: string[] // AIs not to go on with
  nudged: boolean // told once to go on or finish
  run?: Run
  generation: number // of its AI's run: an older one is no longer heard
  starting: boolean
  cut: AbortController // cuts short what only reads or waits, never an act
  queue: Promise<unknown>
  wake: Set<() => void>
}

type World = { awake: boolean; locked: boolean; see: boolean; click: boolean }

export type Floor = ReturnType<typeof openFloor>["floor"]

type Deps = {
  home: string; record: Ledger; private: Private; hands: Hands; views: Views; keys: Keyring; now: () => number
  later: (ms: number, done: () => void) => () => void
  ais: Ais
  recipes?: Pick<Recipes, "ready">
  looked: Promise<unknown> // the first look for AIs
  allow(free: Limits["free"][number]): void // signs one more thing allowed ahead
  onPause(listen: (on: boolean) => void): () => void
  limitsPutBack?: () => boolean // whether what is used had been changed outside Pact, and was put back
  recording?: (job: Id) => boolean // whether a film of it is running
  own?: (address: string) => boolean // whether it is Pact's own
}

const LASTS = 7 * 24 * 60 * 60 * 1000 // how long a job's permission holds
const over = (state: string) => state === "done" || state === "stopped" || state === "failed"

const DONE: Partial<Record<Went["meaning"], (at: string) => string>> = {
  pay: at => `A payment was already made at ${at}.`, book: at => `The booking was already made at ${at}.`, send: () => "The message was already sent.",
  delete: () => "It was already deleted.", share: () => "It was already shared.", sign_in: at => `You were already signed in at ${at}.`,
}
const MAYBE: Partial<Record<Went["meaning"], (at: string) => string>> = {
  pay: at => `It may or may not have paid at ${at}.`, book: at => `It may or may not have booked at ${at}.`, send: () => "It may or may not have sent the message.",
  delete: () => "It may or may not have deleted it.", share: () => "It may or may not have shared it.", sign_in: at => `It may or may not have signed you in at ${at}.`,
}

/** What a stopped job says had gone out all the same. Nothing, if nothing that matters had. */
function stoppedWords(went: Went[] = [], mine: string): string | undefined {
  const paid = new Map<string, Money & { place: string; result: Went["result"] }>()
  const said: string[] = []
  for (const { meaning, money, place, result } of went) {
    if (!money) {
      const words = (result === "done" ? DONE : MAYBE)[meaning]
      if (words) said.push(words(place))
      continue
    }
    const key = JSON.stringify([place, money.currency, result])
    paid.set(key, { cents: (paid.get(key)?.cents ?? 0) + money.cents, currency: money.currency, place, result })
  }
  const money = [...paid.values()].map(({ place, result, ...sum }) =>
    result === "done" ? `${written(sum, mine)} was already paid at ${place}.` : `It may or may not have paid ${written(sum, mine)} at ${place}.`)
  const all = [...new Set([...money, ...said])]
  return all.length ? `Stopped. ${all.join(" ")}` : undefined
}

const STILL_KEPT = 10_000

/** How the files of a job's pictures begin. */
export const stillsOf = (job: Id) => `job-${print(job, "still").slice(0, 16)}-`

function openFloor(o: Deps) {
  const { record, private: store, hands, views, keys, now } = o
  const jobs = new Map<Id, Going>()
  const owners = new Map<number, Id>() // a window belongs to one job at a time
  const finishing = new Map<Id, Promise<unknown>>() // what ended jobs still have under way
  // a window that hasn't heard of the newest picture may still ask for one it replaced
  const replaced: { file: string; at: number }[] = [] // oldest first
  const clearStills = (before: number) => {
    while (replaced[0] && replaced[0].at <= before) rmSync(replaced.shift()!.file, { force: true })
  }
  const world: World = { awake: true, locked: false, see: true, click: true }
  const windowed = new Set<(job: Id, window: number) => void>()
  const ended = new Set<(job: Id, outcome: Outcome) => void>()
  let paused = store.get("me", "me")?.paused ?? false
  let closing = false
  let ticks = 0, changes = 0, watched = ""

  const questions: Questions = openQuestions({ private: store, now, title: job => store.get("job", job)?.title ?? "" })
  const stage = openStage({ views, hands, later: o.later, jobs: () => [...jobs.values()].flatMap(onStage) })

  // ---------- A job's state ----------

  const free = (job: Going) => !job.end && !job.you && !paused && !closing && hands.here && world.awake && !world.locked && world.see && world.click

  function stuck(job: Going): { line: string; carry?: boolean } | undefined {
    if (paused) return { line: "Paused" }
    if (!hands.here) return { line: "Waiting for the Pact app to open" }
    if (!world.awake) return { line: "Waiting while your Mac is asleep" }
    if (world.locked) return { line: "Waiting for your Mac to be unlocked" }
    if (!world.see) return { line: "Pact can't see your screen. Turn that on in your Mac's settings" }
    if (!world.click) return { line: "Pact can't click for you. Turn that on in your Mac's settings" }
    if (job.ai) return job.ai
    const line = job.held ?? job.waiting
    if (line !== undefined) return { line }
  }

  /** The one place a job's state is worked out, kept and told. */
  function save(job: Going) {
    // one that has ended is only changed where it is kept, by keep(): what this holds of it is old
    if (job.end ? !jobs.has(job.id) : closing) return wake(job)
    const hold = job.end ? undefined : stuck(job)
    job.kept.state = job.end ?? (job.you ? "yours" : questions.of(job.id) ? "asking" : hold ? "waiting" : "working")
    job.kept.control = job.you ? "you" : "pact"
    job.kept.line = job.end ? { done: "Done", stopped: stoppedWords(job.kept.went, mine()) ?? "Stopped", failed: "It didn't work" }[job.end]
      : job.you ? "You have the window" : hold?.line ?? job.say ?? "Getting started"
    if (hold?.carry && !job.you) job.kept.carry = true
    else delete job.kept.carry
    store.put("job", job.id, job.kept, job.id)
    wake(job)
    stage.change()
  }
  const wake = (job: Going) => { for (const look of [...job.wake]) look() }
  const mine = () => store.get("limits", "limits")!.currency
  const all = () => { for (const job of jobs.values()) save(job) }

  /** Waits for the news that it is ready, looking again only when something changes. False if it was cut short. */
  function until(job: Going, ready: () => boolean, signal: AbortSignal): Promise<boolean> {
    return new Promise(done => {
      const end = (got: boolean) => { job.wake.delete(look); signal.removeEventListener("abort", look); done(got) }
      const look = () => { if (signal.aborted) end(false); else if (ready()) end(true) }
      job.wake.add(look)
      signal.addEventListener("abort", look)
      look()
    })
  }

  function say(job: Going, words: string, from: Message["from"], about?: Message["about"]) {
    const id = newId()
    store.put("message", id, { id, from, words: from === "you" ? words : visible(words), at: now(), ...(about && { about }) }, job.id)
  }

  function onStage(job: Going): OnStage[] {
    const window = job.windows.at(-1)
    if (window === undefined || job.end) return []
    const out = job.spot && !job.you
    const question = questions.of(job.id)
    return [{
      job: job.id, window, moved: job.moved, line: job.kept.line, control: job.kept.control, recording: o.recording?.(job.id) ?? false, ...(question && { question }),
      avatar: { at: out ? "out" : "home", ...(out && { spot: job.spot }), ...(out && job.used && { used: true as const }), mood: job.you ? "eyes shut" : question ? "asking" : stuck(job) ? "resting" : "working" },
      bar: job.you ? { words: "You're in control", why: "Pact can't see your screen" }
        : question?.kind === "yours" ? { words: "Waiting for you" }
        : job.say === undefined ? null : { words: job.say, ...(job.because !== undefined && { why: job.because }) },
    }]
  }

  // ---------- Windows ----------

  function watch() {
    const windows = [...owners.keys()]
    const list = JSON.stringify(windows)
    if (list === watched || !hands.here) return
    watched = list
    hands.ask("watch", { windows }).catch(() => { watched = "" })
  }

  /** Who has which window changed: whoever waits for one looks again. */
  function windows() {
    changes++
    watch()
    for (const job of jobs.values()) wake(job)
  }

  const icons = new Map<string, Promise<string | undefined>>() // by app: asked for once

  /** The app's icon on the job, from the file kept for it or as soon as the hands have sent it. No job waits for it. */
  function giveIcon(job: Going, bundle: string) {
    const app = job.kept.app!
    const file = join(o.home, "files", `icon-${print(bundle, "icon").slice(0, 16)}`)
    const kept = [`${file}.png`, `${file}.jpg`].find(path => existsSync(path))
    if (kept) return void (app.icon = kept)
    let coming = icons.get(bundle)
    if (!coming) {
      coming = hands.ask("icon", { bundle }).then(({ picture }) => {
        const bytes = Buffer.from(picture, "base64")
        const path = `${file}.${bytes[0] === 0x89 ? "png" : "jpg"}`
        writeFileSync(path, bytes, { mode: 0o600 })
        return path
      }).catch(() => { icons.delete(bundle); return undefined }) // asked again the next time
      icons.set(bundle, coming)
    }
    void coming.then(path => {
      if (!path || closing || job.kept.app !== app) return
      const now = store.get("job", job.id)
      if (!now) return
      app.icon = path
      if (job.end) store.put("job", job.id, { ...now, app }, job.id)
      else save(job)
    })
  }

  function claim(job: Going, window: Window): boolean {
    const has = owners.get(window.id)
    if ((has !== undefined && has !== job.id) || job.end) return false
    owners.set(window.id, job.id)
    job.bundles.set(window.id, window.bundle)
    job.windows = [...job.windows.filter(id => id !== window.id), window.id]
    job.kept.app = { name: window.app }
    giveIcon(job, window.bundle)
    windows()
    save(job)
    movedOn(job)
    return true
  }

  function movedOn(job: Going) {
    const window = job.windows.at(-1)
    if (window === undefined || window === job.shownWindow) return
    job.shownWindow = window
    for (const listen of windowed) listen(job.id, window)
  }

  function gone(window: number) {
    const job = jobs.get(owners.get(window) ?? "")
    if (!job) return
    const current = job.windows.at(-1) === window
    owners.delete(window)
    job.windows = job.windows.filter(id => id !== window)
    if (job.browser === window) delete job.browser
    if (current && job.windows.length) job.notices.push(answers.windowClosed)
    windows()
    save(job)
    movedOn(job)
  }

  /** The app being used opened another window, such as a sign-in: the job goes on there. */
  function opened(window: Window) {
    if (owners.has(window.id)) return
    const job = [...jobs.values()].filter(one => one.bundles.get(one.windows.at(-1) ?? -1) === window.bundle).sort((a, b) => b.moved - a.moved)[0]
    if (job && claim(job, window)) job.notices.push(answers.otherWindow)
  }

  // ---------- The person ----------

  /** They have the window from here on, whatever else can be written. */
  function take(job: Going, why: "chose" | "touched" | "private") {
    if (job.you || job.end) return
    job.you = true
    job.kept.theirs = job.handing === "other" ? undefined : job.handing
    job.taken = { n: job.taken.n + 1, why: "taken" }
    delete job.spot
    try {
      record.write(job.id, "person", { kind: "control.taken", why })
    } finally {
      questions.withdraw(job.id, "taken", question => question.id !== job.offer)
      save(job)
    }
  }

  /** Everything asked and not yet allowed: it won't happen. */
  function refuseWhatWaits(job: Going) {
    try {
      for (const [id, deed] of Object.entries(record.state(job.id).deeds)) {
        if (deed.outcome === "allow" || deed.outcome === "refuse") continue
        record.write(job.id, "gate", { kind: "action.decided", action: id, outcome: "refuse", reason: "closed" })
        const step = store.get("step", id)
        if (step) store.put("step", id, { ...step, state: "refused", reason: "The job had ended" }, job.id)
      }
    } catch (error) {
      console.error(`Pact couldn't write down a refusal: ${error instanceof Error ? error.name : "unknown"}`)
    }
  }

  function end(job: Going, outcome: Outcome, by: "person" | "gate", result = "") {
    if (job.end) return
    job.end = outcome // first: nothing more starts
    job.endedAt = job.taken.n
    job.taken = { n: job.taken.n + 1, why: "taken" }
    questions.withdraw(job.id, "ended")
    refuseWhatWaits(job) // while the record still takes it
    job.cut.abort()
    stopRun(job)
    const rest = Promise.all([job.queue, job.picturing])
    finishing.set(job.id, rest)
    void rest.finally(() => finishing.delete(job.id))
    const went = outcome === "stopped" ? stoppedWords(job.kept.went, mine()) : undefined
    const words = [went, hideText(result.trim())].filter(Boolean).join("\n\n").slice(0, 20_000)
    try {
      record.write(job.id, by, { kind: "pact.closed", outcome, result: store.keep(words, job.id) })
      record.seal(job.id)
    } catch (error) {
      console.error(`Pact couldn't write down that a job ended: ${error instanceof Error ? error.name : "unknown"}`)
    }
    if (words) {
      job.kept.result = words
      say(job, words, "pact", "result")
    }
    job.kept.ended = now()
    if (outcome === "done") job.kept.plan = job.kept.plan.map(step => ({ ...step, state: "done" }))
    for (const window of job.windows) owners.delete(window)
    job.windows = []
    save(job)
    jobs.delete(job.id)
    windows()
    stage.change()
    for (const listen of ended) listen(job.id, outcome)
  }

  // ---------- The AI ----------

  function stopRun(job: Going) {
    job.generation++
    const run = job.run
    delete job.run
    run?.stop().catch(() => {})
  }

  async function start(job: Going) {
    if (job.end || job.run || job.starting || closing) return
    job.starting = true
    try {
      await o.looked
      const chosen = o.ais.pick(job.skip)
      if (!chosen) {
        job.ai = { line: "No AI is ready. Choose one in Settings", carry: false }
        return save(job)
      }
      delete job.ai
      job.kept.ai = chosen.brain.name
      save(job)
      await until(job, () => !!job.end || free(job), job.cut.signal)
      if (!free(job)) return
      let browser = "Safari"
      try {
        const found = await hands.ask("apps", {}, { signal: job.cut.signal })
        browser = found.apps.find(app => app.bundle === found.browser)?.name ?? found.browser
      } catch { /* the brief names the usual one */ }
      if (job.end || closing) return
      const generation = ++job.generation
      const current = () => job.generation === generation && !job.end
      const tools = use(job.id)
      // it has seen nothing yet
      delete job.sight
      delete job.knows
      job.seenTaken = job.taken.n
      const told = brief(briefing(job, browser))
      job.said = [] // it is all in the brief
      job.run = chosen.brain.run({
        job: job.id, wish: job.kept.wish, ...(chosen.model !== undefined && { model: chosen.model }),
        brief: told,
        person: store.get("me", "me")!.name,
        use: (tool, details, signal) => current() ? tools(tool, details, signal) : Promise.resolve({ words: answers.ended, ended: true }),
        news: news => {
          // counts are taken whenever they come
          if (news.is === "used") return count(job.id, news)
          if (news.is === "plan") return o.ais.heard(chosen.brain.id, news)
          if (current()) heard(job, chosen.brain, news)
        },
      })
    } catch (error) {
      console.error(`Pact couldn't start an AI: ${error instanceof Error ? error.name : "unknown"}`)
      job.ai = { line: "Pact couldn't start the AI. Carry on to try again", carry: true }
      save(job)
    } finally {
      job.starting = false
    }
  }

  function briefing(job: Going, browser: string) {
    const me = store.get("me", "me")!
    const { currency } = store.get("limits", "limits")!
    const before = job.kept.after ? store.get("job", job.kept.after) : undefined
    const done = store.list("step", job.id).filter(step => step.state === "done").map(step => step.words)
    return {
      name: me.name, pact: me.pact, at: now(), zone: Intl.DateTimeFormat().resolvedOptions().timeZone, currency, browser,
      likes: store.list("like").map(like => like.words),
      ...(job.most && { most: written(job.most, currency) }),
      ...(before && { before: { wish: before.wish, result: before.result ?? "Nothing was written down." } }),
      ...(done.length && { soFar: done }),
      ...(job.kept.follows && { recipe: { name: job.kept.follows.name, steps: job.kept.follows.steps, ...(job.kept.follows.stuck && { stuck: job.kept.follows.stuck }) } }),
      ...(job.heard.length > 1 && { said: job.heard.slice(1) }), // the first is the wish
    }
  }

  // ---------- A recipe without an AI ----------

  /** Where an exact recipe can't go on, an AI takes over, with what was done and where and why Pact stopped. */
  function giveOver(job: Going, at: number, why: Stuck) {
    const follows = job.kept.follows!
    follows.alone = false
    follows.stuck = { step: follows.steps[at]!, why }
    save(job)
    void start(job)
  }

  const inQuotes = (words: string) => `“${words.replace(/\s+/g, " ").replace(/[“”„‟«»"]/g, "'").slice(0, 200)}”`

  async function replay(job: Going, following: Following) {
    const signal = job.cut.signal
    let seen = job.changed
    const from = () => { seen = job.changed }
    const result = await follow({
      steps: following.steps, signal,
      act: wanted => { from(); return actor.act(job.id, wanted, signal) },
      hand: async (what, words) => await actor.ready(job, signal) ?? actor.handOver(job, what, words, signal),
      look: () => { from(); return actor.look(job, signal) },
      async changed(ms) {
        let late = false
        const taken = job.taken.n
        const cancel = o.later(ms, () => { late = true; wake(job) })
        await until(job, () => late || !!job.end || job.changed !== seen || job.said.length > 0 || job.taken.n !== taken, signal)
        cancel()
        return !late
      },
    })
    if (job.end || closing || result.is === "ended") return
    if (result.is === "stuck") return giveOver(job, result.at, result.why)
    if (result.is === "stopped") {
      const question = store.list("question", job.id).at(-1)?.title.replace(/\?$/, "") ?? following.steps[result.at]!.words
      return end(job, "stopped", "gate", `You said no to ${inQuotes(question)}, so Pact stopped there.`)
    }
    if (job.said.length) return giveOver(job, following.steps.length - 1, "said")
    const { cents, currency } = job.kept
    // what a window says stays in quotation marks, so that no AI takes it for Pact's own words
    const quoted = result.shows.map(inQuotes)
    await job.picturing // its last picture
    end(job, "done", "gate", [
      `Done, as “${following.name}” says.`,
      cents !== undefined && `Paid ${written({ cents, currency: currency! }, store.get("limits", "limits")!.currency)}.`,
      quoted.length > 0 && `The window now shows: ${quoted.join(", ")}.`,
    ].filter(Boolean).join("\n\n"))
  }

  /** Adds what an AI used to what is kept of a job, which may have ended. It is no part of what is signed. */
  function count(id: Id, news: Extract<News, { is: "used" }>) {
    if (closing) return
    keep(id, kept => {
      kept.used = { in: (kept.used?.in ?? 0) + news.in, out: (kept.used?.out ?? 0) + news.out, cached: (kept.used?.cached ?? 0) + news.cached }
    })
  }

  /** Changes what is kept of a job, also while it is going, and shows it. */
  function keep(id: Id, change: (kept: JobKept) => void) {
    const job = jobs.get(id)
    const kept = job?.kept ?? store.get("job", id)
    if (!kept) return
    change(kept)
    if (job && !closing) save(job)
    else store.put("job", id, kept, id)
  }

  /** Something that matters went out, or may have. It can be heard of after the job was stopped, which then says so. */
  function wentOut(id: Id, one: Went) {
    keep(id, kept => {
      const before = stoppedWords(kept.went, mine())
      kept.went = [...(kept.went ?? []), one]
      const now = stoppedWords(kept.went, mine())
      if (kept.state !== "stopped" || !now) return
      const rest = before && kept.result?.startsWith(before) ? kept.result.slice(before.length).trim() : kept.result
      kept.line = now
      kept.result = [now, rest].filter(Boolean).join("\n\n")
      const old = store.list("message", id).find(message => message.about === "result")
      const message: Message = { id: old?.id ?? newId(), from: "pact", at: old?.at ?? o.now(), about: "result", words: kept.result }
      store.put("message", message.id, message, id)
    })
  }

  function heard(job: Going, brain: Brain, news: News) {
    if (news.is === "quiet") {
      if (!job.nudged) {
        job.nudged = true
        return job.run?.tell(answers.goOn)
      }
      return end(job, news.words?.trim() ? "done" : "failed", "gate", news.words)
    }
    o.ais.heard(brain.id, news)
    stopRun(job)
    job.ai = news.is === "limit" ? { line: `${brain.name} is at its limit`, carry: news.until === undefined, brain: brain.id }
      : news.is === "signed out" ? { line: `Sign in to ${brain.name}, then carry on`, carry: true, brain: brain.id }
        : { line: `${brain.name} stopped working`, carry: true, brain: brain.id }
    if (news.is === "broken") say(job, hideText(news.words).slice(0, 500), "pact")
    offer(job, brain)
    save(job)
  }

  function offer(job: Going, brain: Brain) {
    const other = o.ais.pick([brain.id])
    if (!other) return
    const asked = questions.ask(job.id, { kind: "yes", title: `Go on with ${other.brain.name}?`, lines: [job.ai!.line], yes: "Go on", no: "Wait" })
    job.offer = asked.id
    void asked.reply.then(reply => {
      if (job.offer === asked.id) delete job.offer
      if ("yes" in reply && reply.yes) {
        job.skip = [brain.id]
        delete job.ai
        void start(job)
      }
      if (!job.end) save(job)
    })
  }

  /** An AI can be used again: whoever waits for it, and can go on by itself, does. */
  const offRoom = o.ais.onRoom(id => {
    for (const job of jobs.values()) {
      if (!job.ai || job.ai.carry || (job.ai.brain !== undefined && job.ai.brain !== id)) continue
      delete job.ai
      job.skip = []
      if (job.offer) questions.withdraw(job.id, "moot", question => question.id === job.offer)
      void start(job)
    }
  })

  // ---------- What the hands say ----------

  function told(news: Told) {
    if (news.told === "touched") {
      const job = jobs.get(owners.get(news.window) ?? "")
      // scrolling to see is not taking over
      if (job && news.how !== "scroll") {
        try { take(job, job.handing && job.handing !== "other" ? "private" : "touched") } catch (error) {
          console.error(`Pact couldn't write down that they took over: ${error instanceof Error ? error.name : "unknown"}`)
        }
      }
    } else if (news.told === "awake") {
      Object.assign(world, { awake: news.awake, locked: news.locked })
      all()
    } else if (news.told === "switches") {
      Object.assign(world, { see: news.see, click: news.click })
      all()
    } else if (news.told === "changed") {
      const job = jobs.get(owners.get(news.window) ?? "")
      if (job && job.windows.at(-1) === news.window) {
        job.changed++
        wake(job)
      }
    } else if (news.told === "usable") {
      // a window that has only just been asked for has no job yet: every waiting job tries again
      const owner = jobs.get(owners.get(news.window) ?? "")
      for (const job of owner ? [owner] : jobs.values()) {
        job.usable++
        wake(job)
      }
    } else if (news.told === "front") stage.front(news.window)
    else if (news.told === "gone") gone(news.window)
    else if (news.told === "opened") opened(news.window)
  }
  const offTold = hands.onTold(told)
  const offHere = hands.onHere(here => {
    Object.assign(world, { awake: true, locked: false, see: true, click: true })
    watched = ""
    if (here) {
      hands.ask("switches", {}).then(({ see, click }) => told({ told: "switches", see, click, mic: false }), () => {})
      watch()
      stage.reset()
    }
    all()
  })

  const offPause = o.onPause(on => {
    paused = on
    if (on) for (const job of jobs.values()) {
      job.taken = { n: job.taken.n + 1, why: "paused" }
      delete job.spot
      questions.withdraw(job.id, "paused", question => question.id !== job.offer)
    }
    all()
  })

  // ---------- A new job, and one from before ----------

  function going(id: Id, kept: JobKept, grant: Id, most?: Money): Going {
    const job: Going = {
      id, grant, kept, ...(most && { most }), you: false, taken: { n: 0, why: "taken" }, seenTaken: 0, said: [], heard: [kept.wish], filled: [], notices: [],
      declined: new Set(), did: new Map(), windows: [], bundles: new Map(), changed: 0, usable: 0, moved: ++ticks, skip: [], nudged: false,
      generation: 0, starting: false, cut: new AbortController(), queue: Promise.resolve(), wake: new Set(),
    }
    jobs.set(id, job)
    return job
  }

  function create({ words, mostCents, after, record: recorded }: Commands["ask"][0], following?: Following): Id {
    const putBack = o.limitsPutBack?.()
    const wish = hideText(following ? following.wish : words.trim())
    const id = newId(), grant = newId()
    const me = store.get("me", "me")!
    const limits = store.get("limits", "limits")!
    const ai = following?.exact ? "the recipe" : o.ais.pick()?.brain.name ?? ""
    const most = mostCents === undefined ? undefined : { cents: mostCents, currency: limits.currency }
    const opened = now(), lasts = opened + LASTS
    record.write(id, "person", {
      kind: "pact.opened", terms: { goal: store.keep(wish, id), members: [keys.person.id], opened, until: lasts },
      // a proof says nothing of whose Mac it was
      devices: [{ id: keys.person.device, name: "Mac", key: keys.person.key }], gate: keys.gate.key,
    })
    record.write(id, "person", { kind: "passport.added", passport: { pact: keys.pact.id, person: keys.person.id, key: keys.pact.key, avatar: me.avatar, ai } })
    record.write(id, "person", { kind: "grant.given", grant: { id: grant, from: keys.person.id, to: keys.pact.id, ...(most && { most }), limits: store.keep(JSON.stringify(limits), id), until: lasts } })
    if (paused) record.write(id, "person", { kind: "passport.paused" })
    const title = following?.name ?? shortTitle(wish.replace(/\s+/g, " "), 40)
    const kept: JobKept = {
      id, title, line: "Getting started", state: "working", wish, ai, control: "pact", plan: [], started: opened, grant,
      ...(after !== undefined && { after }), ...(recorded !== undefined && { record: recorded }),
    }
    if (following) {
      const steps = following.steps.map(step => step.words)
      kept.recipe = following.recipe
      kept.stood = { [following.recipe]: following.filled }
      kept.follows = { recipe: following.recipe, name: following.name, exact: following.exact, alone: following.exact, steps }
      kept.plan = following.steps.map((step, i) => ({ words: step.words, state: i ? "next" : "doing", who: step.yours ? "you" : "pact" }))
    }
    const job = going(id, kept, grant, most)
    if (putBack) say(job, "Your limits had been changed outside Pact, so it went back to the ones you signed.", "pact")
    if (following) job.filled = Object.values(following.filled)
    save(job)
    if (following?.exact) {
      job.queue = replay(job, following).catch((error: unknown) => {
        if (job.end || closing) return
        console.error(`Pact couldn't follow a recipe: ${error instanceof Error ? error.name : "unknown"}`)
        job.kept.follows!.alone = false
        job.ai = { line: "Pact couldn't go on with the recipe. Carry on to let an AI try", carry: true }
        save(job)
      })
    } else void start(job)
    return id
  }

  /** After a restart: it waits to be carried on, and what may have happened is written as that. */
  function restore(kept: JobKept) {
    const state = record.state(kept.id)
    // cut off between writing that it ended and noting it in the list
    const closed = record.entries(kept.id).map(entry => entry.event.body).find(body => body.kind === "pact.closed")
    if (closed?.kind === "pact.closed") {
      const outcome = closed.outcome === "done" || closed.outcome === "stopped" ? closed.outcome : "failed"
      return store.put("job", kept.id, { ...kept, state: outcome, ended: now() }, kept.id)
    }
    const grant = state.grants[kept.grant ?? ""] ?? Object.values(state.grants)[0]
    if (!grant) throw new Error("no grant")
    const job = going(kept.id, kept, grant.id, grant.most)
    job.you = state.control === "person"
    job.heard.push(...store.list("message", job.id).filter(message => message.about === "steer" || message.about === "answer").map(message => message.words))
    job.ai = { line: "Pact was restarted. Carry on when you're ready", carry: true }
    if (job.kept.follows) job.kept.follows.alone = false // from here on it is an AI's
    for (const step of store.list("step", job.id)) {
      const deed = state.deeds[step.id]
      let next = step.state
      if (deed?.outcome === "allow" && deed.result === undefined) {
        record.write(job.id, "gate", { kind: "action.done", action: step.id, result: "unknown", evidence: store.keep("", job.id) })
        next = "unknown"
      } else if (deed && deed.outcome !== "allow" && deed.outcome !== "refuse") {
        if (state.status === "open") record.write(job.id, "gate", { kind: "action.decided", action: step.id, outcome: "refuse", reason: "needs_yes" })
        next = "refused"
      } else if (next === "doing" || next === "asked") next = deed?.result ?? "refused"
      if (next !== step.state) store.put("step", step.id, { ...step, state: next }, job.id)
      if (deed && next === "unknown" && step.state !== "unknown") {
        const { meaning, money } = deed.action
        job.kept.went = [...(job.kept.went ?? []), { meaning, ...(money && { money }), place: step.site ?? job.kept.app?.name ?? "the app", result: "unknown" }]
      }
      if (step.what && (next === "done" || next === "unknown")) job.did.set(step.what, { at: step.at, result: next })
    }
    for (const question of store.list("question", job.id)) {
      if (!question.answered) store.put("question", question.id, { ...question, answered: { at: now() } }, job.id)
    }
    save(job)
  }

  // ---------- What a window asks for ----------

  const sorry = () => new Sorry("Pact couldn't use that. Check what you entered and try again.")
  const text = (value: unknown, most = 4000): string => {
    if (typeof value !== "string" || !value.trim() || value.length > most) throw sorry()
    return value
  }
  /** What the person wrote: a wish, something to steer by or an answer. */
  const theirWords = (value: unknown) => (fits(value, 4000, "What you wrote"), text(value))
  function live(id: unknown): Going {
    const job = jobs.get(text(id, 100))
    if (job) return job
    throw new Sorry(store.get("job", id as string) ? "That job has ended." : "Pact doesn't know that job.")
  }

  function steer(job: Going, words: string) {
    job.said.push(words)
    job.heard.push(words)
    if (job.kept.follows) job.kept.follows.blameless = true
    job.declined.clear() // they brought it up
    say(job, words, "you", "steer")
    try {
      record.write(job.id, "person", { kind: "steer.given", words: store.keep(words, job.id) })
    } finally {
      questions.withdraw(job.id, "steered", question => question.kind === "yes" && question.id !== job.offer)
      save(job)
    }
  }

  function answer({ question, yes, words, ahead }: Commands["answer"][0]) {
    const id = text(question, 100)
    if ((yes !== undefined && typeof yes !== "boolean") || (ahead !== undefined && typeof ahead !== "boolean")) throw sorry()
    const said = words === undefined ? undefined : hideText(theirWords(words).trim())
    if (yes === undefined && said === undefined) throw sorry()
    const job = jobs.get(store.get("question", id)?.job ?? "")
    const open = store.get("question", id) as Question | undefined
    questions.answer(id, { yes: yes ?? true, ...(said !== undefined && { words: said }), ...(ahead && { ahead }) })
    if (!job || job.end) return
    if (said !== undefined && open?.kind === "open") {
      job.heard.push(said)
      say(job, said, "you", "answer")
    }
    save(job)
  }

  const handlers: Pick<Handlers, "ask" | "say" | "answer" | "take" | "back" | "stop" | "carryOn" | "show"> = {
    async ask(details) {
      const { words, mostCents, after, recipe, blanks, record: recorded } = details
      if (recipe === undefined) {
        if (typeof words !== "string" || !words.trim()) throw new Sorry("Tell Pact what you want.")
        theirWords(words)
      }
      if (mostCents !== undefined && !(Number.isSafeInteger(mostCents) && mostCents >= 0)) throw sorry()
      if (recorded !== undefined && typeof recorded !== "boolean") throw sorry()
      if (after !== undefined && !over(store.get("job", text(after, 100))?.state ?? "")) throw sorry()
      if (recipe !== undefined && !o.recipes) throw new Sorry("Not in this version yet")
      return { job: create(details, recipe === undefined ? undefined : o.recipes!.ready(text(recipe, 100), blanks)) }
    },
    async say({ job: id, words }) {
      const said = hideText(theirWords(words).trim())
      const kept = store.get("job", text(id, 100))
      if (kept && over(kept.state)) return void create({ words: said, after: id })
      const job = live(id)
      const question = questions.of(job.id)
      if (question?.kind === "open") return answer({ question: question.id, words: said })
      steer(job, said)
    },
    async answer(details) { answer(details) },
    async take({ job }) { take(live(job), "chose") },
    async back({ job: id }) {
      const job = live(id)
      if (!job.you) return
      // which step was theirs is what Pact asked them to do, never what a window says
      if (job.kept.theirs) record.write(job.id, "person", { kind: "private.done", what: job.kept.theirs })
      record.write(job.id, "person", { kind: "control.returned" })
      delete job.kept.theirs
      job.you = false
      job.say = "Having a look" // not what it did before they took over
      delete job.because
      save(job)
    },
    async stop({ job }) {
      const id = text(job, 100)
      if (jobs.has(id)) end(jobs.get(id)!, "stopped", "person")
      else if (!store.get("job", id)) throw new Sorry("Pact doesn't know that job.")
    },
    async carryOn({ job: id }) {
      const job = live(id)
      if (!job.ai) return
      await o.ais.look()
      if (job.end || !job.ai) return
      delete job.ai
      job.skip = []
      if (job.offer) questions.withdraw(job.id, "moot", question => question.id === job.offer)
      save(job)
      void start(job)
    },
    async show({ job: id, what }) {
      if (what === "recording") {
        const film = store.get("job", text(id, 100))?.recordings?.findLast(one => existsSync(one.file))
        if (!film) throw new Sorry("This job has no recording.")
        return void await hands.ask("reveal", { file: film.file })
      }
      if (what !== "window") throw sorry()
      const window = live(id).windows.at(-1)
      if (window === undefined) throw new Sorry("This job has no window open.")
      await hands.ask("front", { window })
    },
  }

  // ---------- What acting needs ----------

  const floor = {
    record, store, hands, now, questions, stage, later: o.later, closing: () => closing, free, save, until, wake, take, end, claim, gone,
    job: (id: Id) => jobs.get(id),
    paused: () => paused,
    own: (address: string) => o.own?.(address) ?? false,
    limits: () => store.get("limits", "limits")!,
    spent() {
      const month = new Date(now())
      month.setDate(1)
      month.setHours(0, 0, 0, 0)
      return record.spent(store.get("limits", "limits")!.currency, month.getTime())
    },
    allow: o.allow,
    owner: (window: number) => owners.get(window),
    changes: () => changes,
    locked() {
      world.locked = true
      all()
    },
    /** It is about to do something: what the person reads, and where in the plan it is. */
    moved(job: Going, wanted: Pick<Wanted, "say" | "why" | "step">) {
      job.moved = ++ticks
      if (wanted.say !== undefined) job.say = wanted.say
      job.because = wanted.why
      floor.reached(job, wanted.step)
      save(job)
    },
    /** Where in the plan it is. What follows saves it. */
    reached(job: Going, at?: number) {
      if (at === undefined || at > job.kept.plan.length) return
      job.kept.plan = job.kept.plan.map((step, i) => ({ ...step, state: i + 1 < at ? "done" : i + 1 === at ? "doing" : "next" }))
    },
    spentOn(job: Going, money: Money) {
      keep(job.id, kept => {
        kept.cents = (kept.cents ?? 0) + money.cents
        kept.currency = money.currency
      })
    },
    went: (job: Going, one: Went) => wentOut(job.id, one),
    tell(job: Going, words: string) { say(job, words, "pact") },
    picture(job: Going, base64: string) {
      const file = join(o.home, "files", `${stillsOf(job.id)}${++ticks}-${now()}.jpg`)
      keep(job.id, kept => {
        try {
          writeFileSync(file, Buffer.from(base64, "base64"), { mode: 0o600 })
        } catch { return }
        clearStills(now() - STILL_KEPT)
        if (kept.picture) replaced.push({ file: kept.picture, at: now() })
        kept.picture = file
      })
    },
  }

  const actor = openAct(floor)
  const use = openTools(floor, actor)

  // pictures that no job names were left by a Pact that was cut off
  const named = new Set(store.list("job").map(kept => kept.picture && basename(kept.picture)))
  for (const name of readdirSync(join(o.home, "files"))) {
    if (name.startsWith("job-") && name.endsWith(".jpg") && !named.has(name)) rmSync(join(o.home, "files", name), { force: true })
  }

  for (const kept of store.list("job")) {
    if (over(kept.state)) continue
    try { restore(kept) } catch (error) {
      console.error(`Pact couldn't take up a job again: ${error instanceof Error ? error.name : "unknown"}`)
    }
  }

  return {
    floor,
    handlers,
    act: actor.act,
    use: (job: Id): Use => use(job),
    /** The processes of the AIs that are running, for This Mac. */
    pids: (): number[] => [...jobs.values()].flatMap(job => job.run?.pid ?? []),
    /** The window a job that hasn't ended is working in. */
    window: (job: Id) => jobs.get(job)?.windows.at(-1),
    keep,
    /** What an ended job still had under way has finished. */
    async settled(job: Id) { await finishing.get(job)?.catch(() => {}) },
    /** Another window is now the one a job works in. */
    onWindow(listen: (job: Id, window: number) => void) { windowed.add(listen); return () => { windowed.delete(listen) } },
    onEnded(listen: (job: Id, outcome: Outcome) => void) { ended.add(listen); return () => { ended.delete(listen) } },
    /** The service is stopping: nothing ends, everything under way is let go. */
    close() {
      closing = true
      offRoom()
      offTold()
      offHere()
      offPause()
      clearStills(Infinity)
      for (const job of jobs.values()) {
        job.cut.abort()
        stopRun(job)
        wake(job)
      }
    },
    async idle() { await Promise.allSettled([...finishing.values(), ...[...jobs.values()].flatMap(job => [job.queue, job.picturing])]) },
  }
}

export type Jobs = Omit<ReturnType<typeof openFloor>, "floor">
export const openJobs = (o: Deps): Jobs => openFloor(o)
