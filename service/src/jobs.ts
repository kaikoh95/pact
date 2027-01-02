import { NO_END } from "../../engine/src/state.ts"
import { existsSync, readdirSync, rmSync, statfsSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { print } from "../../engine/src/crypto.ts"
import { written } from "../../engine/src/money.ts"
import type { Device, Hex, Id, Limits, Money, Print, Private as Theirs, Result } from "../../engine/src/types.ts"
import { keptFrom, openAct, type Wanted } from "./act.ts"
import { atLimit, type Ais } from "./ais.ts"
import type { Brain, Got, News, Run, Use } from "./brains/brain.ts"
import { answers, brief, mayCover, mayFit, theirsAlone, type Stuck, ON_CALL } from "./brief.ts"
import type { Walk, Found, Box, Commands, Message, Question, Stage } from "./contract.ts"
import { share } from "./places.ts"
import { AWAY_NOTICE, due, endsAfar, leaving, leavesIn, standing, type Away, turn, yielding, type Screen } from "./desktop.ts"
import { SCREEN, type Made, type Sight, type Told, type Window } from "./hand.ts"
import type { Hands } from "./hands.ts"
import { limits as platform } from "../../engine/src/limits.ts"
import { countUse, pathOf, placesOf, promisePlaces, shortlist, taskNamed, tasksOf, walk, type Point } from "./graph.ts"
import { arriving, keepsNotes, notesFor, offeredNotes, pickedNotes, tastes } from "./likes.ts"
import { asking, chosen, kindSaid, type Offered } from "./picking.ts"
import { learning } from "./suggest.ts"
import { newId, type Keyring } from "./keys.ts"
import { fits, Sorry, type Handlers } from "./line.ts"
import { YOUR_MAC } from "./reach.ts"
import { regrant } from "./regrant.ts"
import type { JobKept, Private, Went } from "./private.ts"
import { hideText, visible } from "./private-fields.ts"
import { openQuestions, type Questions } from "./questions.ts"
import { follow, type Following, type Recipes } from "./recipes.ts"
import type { Ledger } from "./record.ts"
import type { Group } from "./rooms.ts"
import { openStage } from "./stage.ts"
import { title as shortTitle } from "./title.ts"
import { openTools } from "./tools.ts"
import type { Views } from "./views.ts"

export type Outcome = "done" | "stopped" | "failed"
export type PartOf = { grant: NonNullable<import("../../engine/src/types.ts").Grant["part"]>; for: string; title: string; minutes: number }
export type PartHooks = {
  brief(job: Going): { brief: string; wish: string; folder?: string }
  tool(job: Going, tool: string, details: Record<string, any>, signal: AbortSignal, usual: () => Promise<Got>): Promise<Got>
  clean(job: Going): Promise<{ part: string; door: number; folder: string }> | undefined
  saw(job: Going, sight: import("./hand.ts").Sight): void
}
export type EyesHooks = {
  brief(job: Id): string | undefined
  tool(job: Id, details: Record<string, any>, saw: { sight?: Sight | undefined; text?: string | undefined }): Got
}
export type PromiseHooks = {
  brief(job: Id): string | undefined
  watching?(job: Going): string | undefined
  limit?(job: Id, words: string, until?: number): void
  hung?(job: Id): void
  tool(job: Going, tool: string, details: Record<string, any>): Promise<Got>
  steer?(job: Id, words: string): Promise<unknown>
  room?(job: Going): Promise<void>
  heard?(job: Id, how: RoomSaid): void
}
export type RoomSaid = { is: "yes" | "no" | "late" | "back" | "cannot" | "done" | "failed" | "unknown"; title: string; why?: string }
type Asleep = Omit<NonNullable<JobKept["promise"]>, "what" | "asleep">
type Hold = { line: string; carry: boolean; auto?: boolean; brain?: string; look?: boolean }

const COVERING = "Putting privacy covers up"

export type Going = {
  id: Id
  grant: Id
  most?: Money
  kept: JobKept
  until: number
  expiry?: () => void
  end?: Outcome
  brain?: string
  closing?: Id
  you: boolean
  lent?: boolean
  taken: { n: number; why: "taken" | "paused" }
  /** They only used the Mac, and never said they take over: Pact carries on by itself once they are quiet. */
  touched?: true
  /** They said they take over. Pact carries on only once they are gone. */
  away?: Away
  awayTimer?: () => void
  /** They handed back, and Pact has not looked since. */
  covering?: true
  joined: number
  seenTaken: number
  said: string[]
  onCall?: true
  heard: string[]
  filled: string[]
  notices: string[]
  declined: Set<string>
  did: Map<string, { at: number; result: Result }>
  /** Where they allowed ordinary presses for the rest of this job. */
  eased?: Set<string>
  /** Whom a promise's allowance has sent to, each with the run it was in. */
  handing?: Theirs | "other"
  unlock?: "asked" | "theirs"
  unlockAsk?: Id
  noted?: Set<string>
  hinted?: Set<string>
  /** The notes that went along, to count which of them help. */
  had?: Set<Id>
  typed?: string
  at?: number
  /** The last window the job itself opened or acted in. Whoever is let in sees this one, never one that only came to the front. */
  worked?: number
  shownWindow?: string
  browser?: number
  sight?: Sight
  text?: string
  knows?: { window: number; page?: string; text: string; all: boolean }
  pictured?: { window: number; scale: number }
  changed: number
  picturing?: Promise<void>
  stale?: boolean
  endedAt?: number
  spot?: Box
  used?: boolean
  say?: string
  because?: string
  moved: number
  held?: string
  waiting?: string
  ai?: Hold
  asleep?: string
  offer?: Id
  skip: string[]
  nudged: boolean
  run?: Run
  generation: number
  signs: number
  calls: number
  lively: boolean
  quiet: Quiet
  starting: boolean
  cut: AbortController
  queue: Promise<unknown>
  wake: Set<() => void>
}

type World = { awake: boolean; locked: boolean; see: boolean; click: boolean }

export type Floor = ReturnType<typeof openFloor>["floor"]

type Deps = {
  home: string; record: Ledger; private: Private; hands: Hands; views: Views; keys: Keyring; now: () => number
  later: (ms: number, done: () => void) => () => void
  ais: Ais
  recipes?: Pick<Recipes, "ready" | "own" | "usable">
  picker?: (sent: string, signal: AbortSignal) => Promise<string | undefined>
  looked: Promise<unknown>
  mayWork?(room: Id): string | undefined
  circleOf?(room: Id): Id | undefined
  group?(room: Id): Group
  onPause(listen: (on: boolean) => void): () => void
  limitsPutBack?: () => boolean
  recording?: (job: Id) => boolean
  call?: () => "listening" | "speaking" | undefined
  own?: (address: string) => boolean
  second?: Seconding
  friend?: (job: Id) => string | undefined
  till?: Pick<import("./till.ts").Till, "active" | "total" | "hold" | "end">
  held?: () => number
  theirs?: { firstRun(recipe: Id | undefined): boolean; quoted(recipe: Id | undefined): string | undefined }
}

export type Seconding = {
  who(): { id: Id; key: Hex; name: string; here: boolean } | undefined
  watch(changed: () => void): () => void
}

const over = (state: string) => state === "done" || state === "stopped" || state === "failed"

// Three times the longest a provider's program waits for one answer by itself (Claude's: ten minutes).
// A way to tell a hang, not a platform bound, so it is here and not in limits.json.
export const SILENT = 30 * 60_000
/** A Mac that slept counts as one of these, however long it was. */
export const LISTEN = 60_000
const IN_USE = "Another job is using your Mac. Stop that one first, or wait for this one's turn."
const HUNG = "The AI stopped answering. Try again?"

export type Quiet = { signs?: number; still: number; seen: number }

export function silence(was: Quiet, signs: number | undefined, at: number): Quiet & { hung: boolean } {
  const since = Math.min(Math.max(0, at - was.seen), LISTEN)
  const still = signs !== undefined && signs === was.signs ? was.still + since : 0
  return { ...(signs !== undefined && { signs }), still, seen: at, hung: still >= SILENT }
}
const RAN_OUT = "This job ran out of time"
const NO_RESULT = "Nothing was written down."
const PUT_BACK = "Your limits had been changed outside Pact, so it went back to the ones you signed."
const RECIPE_STOPPED: Record<Stuck, string> = { gone: "the page has changed", unknown: "that may or may not have happened", refused: "that wasn't allowed", same: "nothing changed", said: "you said something" }

const DONE: Partial<Record<Went["meaning"], (at: string) => string>> = {
  pay: at => `A payment was already made at ${at}.`, book: at => `The booking was already made at ${at}.`, send: () => "The message was already sent.",
  delete: () => "It was already deleted.", share: () => "It was already shared.", sign_in: at => `You were already signed in at ${at}.`,
}
const MAYBE: Partial<Record<Went["meaning"], (at: string) => string>> = {
  pay: at => `It may or may not have paid at ${at}.`, book: at => `It may or may not have booked at ${at}.`, send: () => "It may or may not have sent the message.",
  delete: () => "It may or may not have deleted it.", share: () => "It may or may not have shared it.", sign_in: at => `It may or may not have signed you in at ${at}.`,
}

const NOT_DONE = { stopped: "Stopped", failed: "It didn't work" }
const LED_IN = /^(Stopped|It didn't work)\. [^\n]*(\n\n|$)/

function wentWords(state: string, went: Went[] = [], mine: string): string | undefined {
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
  const lead = NOT_DONE[state as keyof typeof NOT_DONE]
  return lead && all.length ? `${lead}. ${all.join(" ")}` : undefined
}

const STILL_KEPT = 10_000

export const stillsOf = (job: Id) => `job-${print(job, "still").slice(0, 16)}-`

function openFloor(o: Deps) {
  const { record, private: store, hands, views, keys, now } = o
  const jobs = new Map<Id, Going>()
  const finishing = new Map<Id, Promise<unknown>>()
  // a window that hasn't heard of the newest picture may still ask for one it replaced
  const replaced: { file: string; at: number }[] = []
  const clearStills = (before: number) => {
    while (replaced[0] && replaced[0].at <= before) rmSync(replaced.shift()!.file, { force: true })
  }
  const world: World = { awake: true, locked: false, see: true, click: true }
  let woken = false
  const windowed = new Set<(job: Id, window: number) => void>()
  const unlockings = new Set<(job: Id) => void>()
  const lockings = new Set<() => void>()
  const desktops = new Set<(job: Id, on: boolean) => void>()
  const actings = new Set<(job: Id, on: boolean) => void>()
  let atWork: Id | undefined
  const ended = new Set<(job: Id, outcome: Outcome) => void>()
  let paused = store.get("me", "me")?.paused ?? false
  let closing = false
  let ticks = 0, changes = 0, watched = ""
  let holding: Id | undefined
  let screen: Screen = { is: "pact" }
  let secure = false
  let quiet: (() => void) | undefined

  const questions: Questions = openQuestions({ private: store, now, title: job => store.get("job", job)?.title ?? "" })
  const stage = openStage({ views, hands, later: o.later, job: () => onStage(jobs.get(holding ?? "")) })

  const unwritten = new Map<Id, { outcome: Outcome; write: () => void; error: unknown }>()
  const mark = (id: Id, outcome: Outcome) => join(o.home, `ended.${outcome}.${id}`)

  function writeDown(id: Id, outcome: Outcome, write: () => void) {
    try {
      write()
      unwritten.delete(id)
      rmSync(mark(id, outcome), { force: true })
    } catch (error) {
      console.error(`Pact couldn't write down that a job ended: ${error instanceof Error ? error.name : "unknown"}`)
      unwritten.set(id, { outcome, write, error })
      // an empty file can often still be made where nothing can be added to a database
      try { writeFileSync(mark(id, outcome), "", { mode: 0o600 }) } catch { /* then it is only known until Pact closes */ }
    }
  }
  const writeWhatWaits = () => { for (const [id, one] of unwritten) writeDown(id, one.outcome, one.write) }
  let retrying = false
  function retry() {
    if (retrying || closing || !unwritten.size) return
    retrying = true
    setImmediate(() => {
      retrying = false
      if (!closing) writeWhatWaits()
    })
  }
  const offWritten = [record.onWrite(retry), store.onChange(retry)]

  function because(error: unknown) {
    const { code, errcode } = (error ?? {}) as { code?: string; errcode?: number }
    let full = code === "ENOSPC" || (errcode! & 0xff) === 13
    try {
      const { bavail, bsize } = statfsSync(o.home)
      full ||= bavail * bsize < 1024 * 1024
    } catch { /* told by the error alone */ }
    return full ? "the disk is full" : "it can't write to its folder"
  }

  const free = (job: Going) => !job.end && job.asleep === undefined && !job.you && !paused && !closing && hands.here && world.awake && !world.locked && world.see && world.click
    && holds(job) && !theirs()

  function stuck(job: Going): { line: string; carry?: boolean; look?: boolean } | undefined {
    if (job.asleep !== undefined) return { line: job.asleep }
    if (paused) return { line: "Paused" }
    if (!hands.here) return { line: "Waiting for the Pact app to open" }
    if (!world.awake) return { line: "Waiting while your Mac is asleep" }
    if (world.locked) return { line: "Waiting for your Mac to be unlocked" }
    if (!world.see) return { line: "Pact can't see your screen. Turn that on in your Mac's settings" }
    if (!world.click) return { line: "Pact can't click for you. Turn that on in your Mac's settings" }
    if (job.ai) return job.ai
    const stands = standing({ holds: holds(job), after: jobs.get(holding ?? "")?.kept.title, screen, begun: job.say !== undefined })
    if (stands) return stands
    const line = job.held ?? job.waiting
    if (line !== undefined) return { line }
  }

  /** Not at what Pact left to them, and not where keys go unheard or somebody they let in has control: there quiet proves nothing. */
  const mayLeave = (job: Going) => job.you && !job.end && !job.touched && !job.handing && job.kept.theirs === undefined && job.unlock !== "theirs" && !secure && !closing && o.friend?.(job.id) === undefined

  function mind(job: Going) {
    job.awayTimer?.()
    delete job.awayTimer
    if (!mayLeave(job)) return void delete job.away
    job.away ??= { near: now() }
    const ms = leavesIn(job.away, now()), at = now() + ms
    job.awayTimer = o.later(ms, () => {
      delete job.awayTimer
      if (!job.away || !mayLeave(job)) return save(job)
      const next = leaving(job.away, Math.max(now(), at))
      if (next !== "gone") {
        const same = next === job.away
        job.away = next
        return same ? mind(job) : save(job)
      }
      tellStep(job, "pact", "You were away, so Pact carried on")
      try { handBack(job) } catch (error) {
        console.error(`Pact couldn't write down that they handed back: ${error instanceof Error ? error.name : "unknown"}`)
      }
    })
  }

  /** A sign of the person who took over. */
  function near(job: Going | undefined) {
    if (!job?.away) return
    const told = job.away.going !== undefined
    job.away = { near: now() }
    if (told) save(job)
  }

  function save(job: Going) {
    // one that has ended is only changed where it is kept, by keep(): what this holds of it is old, also once the job was taken up again
    if (job.end ? jobs.get(job.id) !== job : closing) return wake(job)
    settle(job)
    toldActing()
    mind(job)
    if (!job.end && job.asleep === undefined) askToUnlock(job)
    if (!job.end && job.asleep === undefined) wakeFor(job)
    const hold = job.end ? undefined : stuck(job)
    const card = questions.of(job.id), others = card?.waiting ? card.title : undefined
    job.kept.state = job.end ?? (job.you ? "yours" : card && !card.waiting ? "asking" : card || hold ? "waiting" : "working")
    const friend = job.you && !job.end ? o.friend?.(job.id) : undefined
    job.kept.control = friend !== undefined ? "friend" : job.you ? "you" : "pact"
    job.kept.line = job.end ? wentWords(job.end, job.kept.went, mine()) ?? { done: "Done", ...NOT_DONE }[job.end]
      : friend !== undefined ? `${friend} has the window` : unlocking(job) ? "You are unlocking your Mac" : job.you ? job.away?.going !== undefined ? "Handing back in a moment" : has(job) : hold?.line ?? others ?? job.say ?? "Getting started"
    if (hold?.carry && !job.you) job.kept.carry = true
    else delete job.kept.carry
    if (hold?.look && !job.you) job.kept.look = true
    else delete job.kept.look
    if (unlocking(job)) job.kept.unlocking = true
    else delete job.kept.unlocking
    const resumes = !job.end && holds(job) && (!job.you || job.touched) && screen.is === "returning" ? standing({ holds: true, screen, begun: true })!.resumes
      : job.away?.going !== undefined ? job.away.going + AWAY_NOTICE : undefined
    if (resumes !== undefined) job.kept.resumes = resumes
    else delete job.kept.resumes
    if (holds(job)) job.kept.desktop = true
    else delete job.kept.desktop
    if (!job.end && !job.you && !job.ai && job.asleep === undefined && elsewhere(job)) job.kept.queued = true
    else delete job.kept.queued
    store.anyway("job", job.id, job.kept, job.id)
    wake(job)
    stage.change()
  }
  const wake = (job: Going) => { for (const look of [...job.wake]) look() }
  const mine = () => store.get("limits", "limits")!.currency
  const all = () => { for (const job of jobs.values()) save(job) }

  function until(job: Going, ready: () => boolean, signal: AbortSignal): Promise<boolean> {
    return new Promise(done => {
      const end = (got: boolean) => { job.wake.delete(look); signal.removeEventListener("abort", look); done(got) }
      const look = () => { if (signal.aborted) end(false); else if (ready()) end(true) }
      job.wake.add(look)
      signal.addEventListener("abort", look)
      look()
    })
  }

  function say(job: Going, words: string, from: Message["from"], about?: Message["about"], spoken = false) {
    const id = newId()
    store.anyway("message", id, { id, from, words: from === "you" ? words : visible(words), at: now(), ...(about && { about }), ...(spoken && { spoken: true }) }, job.id)
  }

  /** Where the one window of a narrow job is on the display, since what is said of its places is said of that window. */
  function frameOf(job: Going): { frame?: Box } {
    const sight = job.sight
    return narrow(job) && sight?.screen ? { frame: share(sight.window.frame, sight.screen) } : {}
  }

  function onStage(job: Going | undefined): Stage {
    if (!job || job.end) return null
    const out = job.spot && !job.you
    const question = questions.of(job.id), call = o.call?.()
    return {
      ...(call && { call }),
      job: job.id, window: narrow(job) ? job.at ?? SCREEN : SCREEN, ...frameOf(job), line: job.kept.line, control: job.kept.control, recording: o.recording?.(job.id) ?? false, ...(question && { question }),
      ...(job.kept.resumes !== undefined && { resumes: job.kept.resumes }),
      avatar: { at: out ? "out" : "home", ...(out && { spot: job.spot }), ...(out && job.used && { used: true as const }), mood: job.you ? "eyes shut" : question && !question.waiting ? "asking" : question || stuck(job) ? "resting" : "working" },
      bar: job.you ? { words: job.away?.going !== undefined ? job.kept.line : "You're in control", why: "Pact can't see your screen" }
        : question?.kind === "yours" ? { words: "Waiting for you" }
        : job.say === undefined ? null : { words: job.say, ...(job.because !== undefined && { why: job.because }) },
    }
  }

  function watch() {
    const window = jobs.get(holding ?? "")?.at ?? null
    const list = JSON.stringify(window)
    if (list === watched || !hands.here) return
    watched = list
    hands.ask("watch", { window }).catch(() => { watched = "" })
  }

  function windows() {
    changes++
    watch()
    for (const job of jobs.values()) wake(job)
  }

  const icons = new Map<string, Promise<string | undefined>>()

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
      }).catch(() => { icons.delete(bundle); return undefined })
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

  const holds = (job: Going) => holding === job.id && !job.end
  const at = (job: Going) => job.at
  const theirs = () => screen.is !== "pact"
  /** It has the desktop and the person isn't using the Mac, so what the screen shows is Pact's work and not theirs. */
  const acting = (job: Going) => holds(job) && !theirs() && !job.you
  function toldActing() {
    const holder = jobs.get(holding ?? ""), next = holder && acting(holder) ? holder.id : undefined, was = atWork
    if (next === was) return
    atWork = next
    if (was !== undefined) for (const listen of actings) listen(was, false)
    if (next !== undefined) for (const listen of actings) listen(next, true)
  }
  const elsewhere = (job: Going) => holding !== undefined && holding !== job.id && !jobs.get(holding)?.end
  /** One window is all it reaches: a part of somebody else's job, and a job of a shared job. */
  const narrow = (job: Going) => job.kept.part !== undefined || job.kept.room !== undefined
  const has = (job: Going) => narrow(job) ? "You have the window" : "You have the screen"

  // a promise that waits for their yes may wait all night, so it lets another job have the desktop meanwhile
  const asksInPromise = (job: Going) => !!job.kept.promise && !job.you && questions.of(job.id)?.kind === "yes"

  /** Who has the desktop now. Asked wherever a job is saved, since that is where one ends, sleeps, wakes, or loses or gets an AI. */
  function settle(saving?: Going) {
    const next = turn([...jobs.values()].filter(job => !job.end).map(job => ({ id: job.id, joined: job.joined, able: job.asleep === undefined && (!job.ai || job.you), ...(asksInPromise(job) && { asking: true as const }) })), holding)
    if (next === holding) return
    const was = holding
    holding = next
    // a job that gets the desktop starts as one that is handed it back: after the notice
    if (next !== undefined && screen.is === "pact") {
      screen = { is: "returning", used: false, from: now() }
      wait()
    }
    watch()
    for (const job of jobs.values()) if (job !== saving) save(job)
    if (was !== undefined) for (const listen of desktops) listen(was, false)
    if (next !== undefined) for (const listen of desktops) listen(next, true)
  }

  function wait() {
    quiet?.()
    quiet = undefined
    const ms = secure && screen.is === "theirs" ? undefined : due(screen, now())
    if (ms === undefined || closing) return
    // a timer that ran its length is believed over a clock that says a little less
    const at = now() + ms
    quiet = o.later(ms, () => { quiet = undefined; turned({}, at) })
  }

  /** The person did something at the Mac, or time went by with nothing from them. */
  function turned(news: { input?: "move" | "use"; afar?: boolean }, due = 0) {
    if (news.input) near(jobs.get(holding ?? ""))
    const was = screen
    screen = yielding(was, { at: Math.max(now(), due), ...news, secure })
    if (screen === was) return quiet ? undefined : wait()
    const job = jobs.get(holding ?? "")
    if (was.is === "pact" && job) {
      job.taken = { n: job.taken.n + 1, why: "taken" }
      delete job.spot
    }
    const takes = news.input === "use" && job !== undefined && !job.you
    if (takes) {
      const alone = !job.handing && !world.locked
      try { take(job, job.handing && job.handing !== "other" ? "private" : "touched") } catch (error) {
        console.error(`Pact couldn't write down that they took over: ${error instanceof Error ? error.name : "unknown"}`)
      }
      if (alone && job.you) job.touched = true
      else delete job.touched
    }
    if (screen.is === "pact" && job?.you && job.touched) {
      try { handBack(job) } catch (error) {
        console.error(`Pact couldn't write down that they handed back: ${error instanceof Error ? error.name : "unknown"}`)
      }
    }
    if (screen.is !== was.is || !quiet) wait()
    if (screen.is !== was.is || takes) all()
  }

  function setSecure(on: boolean) {
    if (secure === on) return
    secure = on
    if (on) turned({})
    else wait()
    for (const job of jobs.values()) if (job.you) save(job)
  }

  /** by "front": the window only came to the front. */
  function moveTo(job: Going, window: Window, by: "job" | "front" = "job") {
    if (job.end) return
    job.at = window.id
    if (by === "job") job.worked = window.id
    job.kept.app = { name: window.app }
    giveIcon(job, window.bundle)
    windows()
    save(job)
    movedOn(job)
  }

  function movedOn(job: Going) {
    const window = job.at, both = `${window} ${job.worked}`
    if (window === undefined || both === job.shownWindow) return
    job.shownWindow = both
    for (const listen of windowed) listen(job.id, window)
  }

  function leave(job: Going) {
    delete job.at
    delete job.worked
  }

  function gone(window: number) {
    let any = false
    for (const job of jobs.values()) {
      if (job.browser === window) delete job.browser
      if (job.worked === window) delete job.worked
      if (job.at !== window) continue
      leave(job)
      any = true
      save(job)
    }
    if (any) windows()
  }

  const unlocking = (job: Going) => !job.end && job.you && job.unlock === "theirs" && world.locked
  const tellUnlocking = (job: Going) => { for (const listen of unlockings) listen(job.id) }

  /** What someone they let in may see of a job: the window it worked in, unless that shows a place they switched off, or another job works in it now. */
  const shared = (job: Going): number | undefined => {
    const window = job.worked, holder = jobs.get(holding ?? "")
    if (window === undefined || (holder && holder !== job && (holder.at === window || holder.worked === window))) return
    return job.sight?.window.id === window && keptFrom(job.sight.window, store.get("limits", "limits")!, o.own) ? undefined : window
  }

  /** Never what was on the screen or in the clipboard. */
  function note(job: Going, words: string) {
    if ((job.noted ??= new Set()).has(words)) return
    job.noted.add(words)
    const step = newId()
    store.anyway("step", step, { id: step, words, who: "you", at: now(), state: "done" }, job.id)
  }

  function wakeFor(job: Going) {
    if (!holds(job) || world.awake || woken || world.locked || job.you || paused || closing || !hands.here || !world.see || !world.click || job.ai || questions.of(job.id) || !store.get("job", job.id)) return
    woken = true
    void hands.ask("wake", {}).catch(() => {})
  }

  function askToUnlock(job: Going) {
    if (!holds(job) || !world.locked || job.unlock || job.you || paused || !hands.here || job.ai || questions.of(job.id) || !store.get("job", job.id)) return
    job.unlock = "asked"
    job.unlockAsk = questions.ask(job.id, { kind: "yours", title: "Your Mac is locked. Unlock it to carry on.", lines: [], yes: "Unlock", no: "Not now", private: "password" },
      { heard: answer => { if (answer.yes) take(job, "private") } }).id
  }

  function unlocked() {
    for (const job of jobs.values()) {
      const was = job.unlock, asked = job.unlockAsk
      delete job.unlock
      delete job.unlockAsk
      if (!was) continue
      questions.withdraw(job.id, "moot", question => question.id === asked)
      if (was !== "theirs" || !job.you) continue
      tellUnlocking(job)
      if (job.handing || o.friend?.(job.id) !== undefined) continue
      const step = newId()
      // the record says only that they did it
      store.anyway("step", step, { id: step, words: "You unlocked your Mac", who: "you", at: now(), state: "done" }, job.id)
      try { handBack(job) } catch (error) {
        console.error(`Pact couldn't write down that they handed back: ${error instanceof Error ? error.name : "unknown"}`)
      }
    }
  }

  function setLocked(locked: boolean) {
    const was = world.locked
    world.locked = locked
    if (was && !locked) unlocked()
    if (was !== locked) for (const job of jobs.values()) if (job.you) save(job)
    if (was !== locked) for (const listen of lockings) listen()
  }

  const stays = (job: Going, question: Question) => question.id === job.offer || question.id === job.closing

  function take(job: Going, why: "chose" | "touched" | "private") {
    if (why !== "touched") delete job.touched
    if (job.you || job.end) return
    if (elsewhere(job)) throw new Sorry(IN_USE)
    job.you = true
    job.kept.theirs = job.handing === "other" ? undefined : job.handing
    if (world.locked) {
      job.unlock = "theirs"
      job.kept.theirs ??= "password"
    }
    job.taken = { n: job.taken.n + 1, why: "taken" }
    delete job.spot
    delete job.covering
    try {
      record.write(job.id, "person", { kind: "control.taken", why: job.unlock === "theirs" ? "private" : why })
    } catch (error) {
      throw new Sorry(`${has(job)}. Pact couldn't write it down, because ${because(error)}.`)
    } finally {
      questions.withdraw(job.id, "taken", question => !stays(job, question))
      if (why === "chose" && !job.handing && !world.locked) tellStep(job, "you", "You took over. Pact stopped seeing your screen")
      save(job)
      if (job.unlock === "theirs") tellUnlocking(job)
    }
  }

  function tellStep(job: Going, who: "you" | "pact", words: string, covers?: true) {
    const step = newId()
    store.anyway("step", step, { id: step, words, who, at: now(), state: "done", ...(covers && { covers }) }, job.id)
  }

  /** Written only once a look with everything private covered has been taken. */
  function covered(job: Going) {
    if (!job.covering) return
    delete job.covering
    if (job.say === COVERING) job.say = "Having a look"
    tellStep(job, "pact", "Privacy covers went up. Pact can see your screen again", true)
    save(job)
  }

  function handBack(job: Going) {
    if (!job.you) return
    if (record.state(job.id).control === "person") {
      if (job.kept.theirs) record.write(job.id, "person", { kind: "private.done", what: job.kept.theirs })
      record.write(job.id, "person", { kind: "control.returned" })
    }
    const was = unlocking(job)
    if (job.unlock === "theirs") job.unlock = "asked"
    delete job.kept.theirs
    if (!job.touched) job.covering = true
    delete job.touched
    delete job.noted
    job.you = false
    job.say = job.covering ? COVERING : "Having a look"
    delete job.because
    save(job)
    if (was) tellUnlocking(job)
  }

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

  function end(job: Going, outcome: Outcome, by: "person" | "gate", result = "", how: { told?: boolean; expired?: boolean; again?: NonNullable<JobKept["again"]>; found?: Found; helped?: string[] } = {}) {
    if (job.end) return
    // Everything stops first, in memory, whatever can be written.
    job.end = outcome
    job.endedAt = job.taken.n
    job.taken = { n: job.taken.n + 1, why: "taken" }
    job.expiry?.()
    questions.withdraw(job.id, "ended")
    job.cut.abort()
    stopRun(job)
    const rest = Promise.all([job.queue, job.picturing])
    finishing.set(job.id, rest)
    void rest.finally(() => finishing.delete(job.id))
    const went = wentWords(outcome, job.kept.went, mine())
    const words = [went, hideText((how.told ? result.replace(LED_IN, "") : result).trim())].filter(Boolean).join("\n\n").slice(0, 20_000)
    let kept: Print | undefined
    writeDown(job.id, outcome, () => {
      if (record.state(job.id).status === "open") {
        refuseWhatWaits(job)
        kept ??= store.keep(words, job.id)
        record.write(job.id, by, { kind: "pact.closed", outcome: how.expired ? "expired" : outcome, result: kept })
      }
      record.seal(job.id)
    })
    if (words) {
      job.kept.result = words
      if (!how.told) say(job, words, "pact", "result")
    }
    if (how.found) job.kept.found = how.found
    if (went) job.kept.wentSaid = went
    job.kept.ended = now()
    delete job.kept.endedWith
    // one its person stopped says nothing of whether the notes were any good
    if (how.helped && job.had && keepsNotes(job.kept) && learning(store).on) for (const id of countUse(store, job.had, how.helped, now())) walk(job.kept, { id, kind: "note", how: "helped" }, now())
    if (how.again) job.kept.again = how.again
    if (outcome === "done" && by === "gate") job.kept.plan = job.kept.plan.map(step => ({ ...step, state: "done" }))
    leave(job)
    save(job)
    jobs.delete(job.id)
    windows()
    stage.change()
    for (const listen of ended) {
      try { listen(job.id, outcome) } catch (error) {
        console.error(`Pact couldn't follow up on a job that ended: ${error instanceof Error ? error.name : "unknown"}`)
      }
    }
  }

  function expire(job: Going) {
    if (now() >= job.until) end(job, "stopped", "gate", job.kept.promise ? "This promise ran out of time" : RAN_OUT, { expired: true, ...(!job.kept.promise && { again: "Start again" as const }) })
  }
  function arm(job: Going) {
    // no timer waits longer than this, so a far end is looked at again along the way
    job.expiry = o.later(Math.min(2_147_483_647, Math.max(0, job.until - now())), () => {
      if (now() < job.until) arm(job)
      else expire(job)
    })
  }

  function stopRun(job: Going) {
    job.generation++
    const run = job.run
    delete job.run
    delete job.brain
    run?.stop().catch(() => {})
  }

  async function start(job: Going) {
    if (job.end || job.run || job.starting || closing || job.asleep !== undefined) return
    job.starting = true
    try {
      await o.looked
      let chosen = o.ais.pick(job.skip)
      if (!chosen) {
        await o.ais.look()
        if (job.end || closing) return
        chosen = o.ais.pick(job.skip)
      }
      if (!chosen) return noAi(job)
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
      chosen = o.ais.pick(job.skip)
      if (!chosen && job.kept.part) return end(job, "stopped", "gate")
      if (!chosen) return noAi(job)
      const brain = chosen.brain
      job.kept.ai = brain.name
      job.brain = brain.id
      job.nudged = false
      const generation = ++job.generation
      const current = () => job.generation === generation && !job.end
      const tools = use(job.id)
      job.signs = job.calls = 0
      job.lively = !brain.local
      job.quiet = { still: 0, seen: now() }
      const was = job.sight?.window
      delete job.sight
      delete job.knows
      delete job.hinted
      job.seenTaken = job.taken.n
      // a part of somebody else's job has a brief of its own, which says nothing of whose Mac this is
      const part = job.kept.part && floor.part ? floor.part.brief(job) : undefined
      const told = part?.brief ?? brief(briefing(job, browser, was))
      if (!part && walked(job)) save(job)
      job.said = []
      job.run = brain.run({
        job: job.id, wish: part?.wish ?? job.kept.wish, ...(chosen.model !== undefined && { model: chosen.model }),
        brief: told,
        ...(part ? part.folder !== undefined && { folder: part.folder } : { person: store.get("me", "me")!.name }),
        use: async (tool, details, signal) => {
          if (!current()) return { words: answers.ended, ended: true }
          job.calls++
          job.signs++
          try { return await tools(tool, details, signal) } finally { if (current()) { job.calls--; job.signs++ } }
        },
        news: news => {
          if (current()) job.signs++
          if (news.is === "used") return count(job.id, news)
          if (news.is === "plan") return o.ais.heard(brain.id, news)
          if (news.is === "alive") { if (current()) job.lively = true; return }
          if (current()) heard(job, brain, news)
        },
      })
      listen()
    } catch (error) {
      console.error(`Pact couldn't start an AI: ${error instanceof Error ? error.name : "unknown"}`)
      job.ai = { line: "Pact couldn't start the AI. Carry on to try again", carry: true }
      save(job)
    } finally {
      job.starting = false
    }
  }

  const signsOf = (job: Going): number | undefined =>
    !job.end && job.run && job.lively && job.calls === 0 && world.awake ? job.signs : undefined

  let listening: (() => void) | undefined
  function listen() {
    if (listening || closing) return
    listening = o.later(LISTEN, () => {
      listening = undefined
      if (closing) return
      const at = now()
      for (const job of [...jobs.values()]) {
        if (job.end || !job.run) continue
        const { hung, ...quiet } = silence(job.quiet, signsOf(job), at)
        job.quiet = quiet
        if (!hung) continue
        try { stalled(job) } catch (error) {
          console.error(`Pact couldn't put down an AI that stopped answering: ${error instanceof Error ? error.name : "unknown"}`)
        }
      }
      if ([...jobs.values()].some(job => !job.end && job.run)) listen()
    })
  }

  function stalled(job: Going) {
    job.quiet = { still: 0, seen: now() }
    if (job.kept.promise && job.asleep === undefined && floor.promise?.hung) {
      floor.promise.hung(job.id)
      if (job.end || !job.run) return
    }
    const brain = { id: job.brain ?? "", name: job.kept.ai }
    stopRun(job)
    job.ai = { line: HUNG, carry: true }
    offer(job, brain)
    save(job)
  }

  const recipeStopped = (job: Going) => {
    const stuck = job.kept.follows?.stuck
    return stuck && `The recipe stopped at “${stuck.step}”: ${RECIPE_STOPPED[stuck.why]}.`
  }

  function noAi(job: Going) {
    const stopped = recipeStopped(job)
    job.ai = { line: stopped ? `${stopped} It needs an AI to go on.` : o.ais.why(), carry: true, auto: true, look: true }
    save(job)
  }

  const recipeHint = (id: Id) => {
    const recipe = o.recipes?.own(id)
    return recipe && mayFit({ name: recipe.name, about: recipe.about, steps: recipe.steps.map(step => step.yours ? theirsAlone(step.words) : step.words) })
  }
  const coverHint = (id: Id) => {
    const promise = store.get("promise", id)
    return promise && !promise.ended && mayCover(promise)
  }
  const usingNow = (job: Going) => [pickedNotes(store, job.kept, job.had ??= new Set()), ...(job.kept.using?.recipes ?? []).map(recipeHint), ...(job.kept.using?.promises ?? []).map(coverHint)].filter(Boolean).join("\n\n")

  /** Writes down what has gone along so far. True when there is something new on the path. */
  function walked(job: Going): boolean {
    const { using, recipe } = job.kept, at = now()
    return [
      ...(tastes(store, job.kept).length ? [{ id: "you", kind: "you" as const }] : []), ...[...new Set([...(recipe ? [recipe] : []), ...using?.recipes ?? []])].map(id => ({ id, kind: "recipe" as const })),
      ...(using?.promises ?? []).map(id => ({ id, kind: "promise" as const })), ...[...job.had ?? []].map(id => ({ id, kind: "note" as const })),
    ].map(one => walk(job.kept, { ...one, how: "given" }, at)).some(Boolean)
  }

  /** Everything of theirs that could fit this job. A promise isn't offered other promises: it is one itself. */
  function points(job: Going): Point[] {
    const recipes = (o.recipes?.usable() ?? []).map((recipe): Point => ({
      id: recipe.id, kind: "recipe", title: visible(hideText(recipe.name)), first: visible(hideText(recipe.about)),
      text: [recipe.about, ...recipe.steps.map(step => step.words)].join(" "), places: placesOf(recipe), ...(recipe.task && { task: recipe.task }), worth: (recipe.worked + 1) / (recipe.worked + recipe.failed + 2),
    }))
    const promises = job.kept.promise ? [] : store.list("promise").filter(promise => !promise.ended && promise.room === undefined).map((promise): Point => {
      const task = store.get("job", promise.id)?.task
      return { id: promise.id, kind: "promise", title: visible(hideText(promise.title)), first: visible(hideText(promise.sentence)), text: promise.what, places: promisePlaces(promise), ...(task && { task }), worth: 1 }
    })
    return [...offeredNotes(store, job.kept), ...recipes, ...promises]
  }

  /** Asked beside the start, never before it: what comes back in time is in the first brief, and what comes later with the next answer. */
  function pick(job: Going) {
    if (!o.picker || job.kept.part || job.kept.room !== undefined || job.kept.circle !== undefined || job.kept.follows || !learning(store).on) return
    const wishes = new Map<string, string>()
    for (const { task, wish, id } of store.list("job")) if (task && id !== job.id) wishes.set(task, `${wishes.get(task) ?? ""} ${wish}`)
    const offered = shortlist(job.kept.wish, points(job), wishes, platform.graph.offered)
    const kinds = tasksOf(store).slice(0, platform.graph.tasks)
    void o.picker(asking(job.kept.wish, offered, kinds), job.cut.signal).then(said => {
      if (said === undefined || job.end) return
      const task = taskNamed(kindSaid(said), kinds)
      if (task) job.kept.task = task
      const took = chosen(said, offered)
      const of = (kind: Offered["kind"]) => took.filter(one => one.kind === kind).map(one => one.id)
      if (took.length) {
        job.kept.using = { notes: of("note"), recipes: of("recipe"), ...(of("promise").length && { promises: of("promise") }) }
        const late = job.run ? usingNow(job) : ""
        if (late) job.notices.push(late), walked(job)
      }
      if (task || took.length) save(job)
    }, () => {})
  }

  function briefing(job: Going, browser: string, at?: Sight["window"]) {
    const me = store.get("me", "me")!
    const { currency } = store.get("limits", "limits")!
    // jobs kept from before a line to an ended job took that job up again
    const before = job.kept.after ? store.get("job", job.kept.after) : undefined
    const done = store.list("step", job.id).filter(step => step.state === "done").map(step => step.words)
    const notes = [notesFor(store, job.kept, undefined, job.had ??= new Set()), at && job.at === at.id ? arriving(store, job, at) : undefined].filter(Boolean).join("\n\n")
    return {
      name: me.name, pact: me.pact, at: now(), zone: Intl.DateTimeFormat().resolvedOptions().timeZone, currency, browser,
      likes: tastes(store, job.kept),
      ...(usingNow(job) && { using: usingNow(job) }),
      ...(notes && { notes }),
      ...(job.most && { most: written(job.most, currency) }),
      ...(before && { before: { wish: before.wish, result: before.result ?? NO_RESULT } }),
      ...(job.kept.endedWith !== undefined && { ended: job.kept.endedWith }),
      ...(done.length && { soFar: done }),
      ...(job.kept.follows && { recipe: { name: job.kept.follows.name, steps: job.kept.follows.steps, ...(job.kept.follows.stuck && { stuck: job.kept.follows.stuck }), ...(o.theirs?.quoted(job.kept.follows.recipe) !== undefined && { quoted: o.theirs.quoted(job.kept.follows.recipe)! }) } }),
      ...(job.kept.asked && { asked: job.kept.asked }),
      ...(job.heard.length > 1 && { said: job.heard.slice(1) }),
      ...(job.onCall && { onCall: true as const }),
      ...(job.kept.promise && floor.promise?.brief(job.id) !== undefined && { promise: floor.promise.brief(job.id)! }),
      ...(floor.promise?.watching?.(job) !== undefined && { watching: floor.promise.watching(job)! }),
      ...(floor.eyes?.brief(job.id) !== undefined && { eyes: floor.eyes.brief(job.id)! }),
    }
  }

  function giveOver(job: Going, at: number, why: Stuck) {
    const follows = job.kept.follows!
    follows.alone = false
    follows.stuck = { step: follows.steps[at]!, why }
    if (why !== "said") say(job, recipeStopped(job)!, "pact")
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
      hand: async (what, words, there) => await actor.ready(job, signal) ?? actor.handOver(job, what, words, signal, there),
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
    await job.picturing
    end(job, "done", "gate", [
      `Done, as “${following.name}” says.`,
      cents !== undefined && `Paid ${written({ cents, currency: currency! }, store.get("limits", "limits")!.currency)}.`,
      quoted.length > 0 && `The window now shows: ${quoted.join(", ")}.`,
    ].filter(Boolean).join("\n\n"))
  }

  function count(id: Id, news: Extract<News, { is: "used" }>) {
    if (closing) return
    keep(id, kept => {
      kept.used = { in: (kept.used?.in ?? 0) + news.in, out: (kept.used?.out ?? 0) + news.out, cached: (kept.used?.cached ?? 0) + news.cached }
    })
  }

  function keep(id: Id, change: (kept: JobKept) => void) {
    const job = jobs.get(id)
    const kept = job?.kept ?? store.get("job", id)
    if (!kept) return
    change(kept)
    if (job && !closing) save(job)
    else store.put("job", id, kept, id)
  }

  function wentOut(id: Id, one: Went) {
    keep(id, kept => {
      const before = wentWords(kept.state, kept.went, mine())
      kept.went = [...(kept.went ?? []), one]
      const now = wentWords(kept.state, kept.went, mine())
      if (!now) return
      const rest = before && kept.result?.startsWith(before) ? kept.result.slice(before.length).trim() : kept.result
      kept.line = now
      kept.wentSaid = now
      kept.result = [now, rest].filter(Boolean).join("\n\n")
      const old = store.list("message", id).findLast(message => message.about === "result")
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
      const words = visible(hideText((news.words ?? "").trim())).slice(0, 20_000)
      if (!words.trim()) return end(job, "failed", "gate", "The AI stopped without saying why.", { again: "Try again" })
      return askInstead(job, words)
    }
    o.ais.heard(brain.id, news)
    stopRun(job)
    if (news.is === "limit" && job.kept.promise && job.asleep === undefined && floor.promise?.limit) return floor.promise.limit(job.id, atLimit(brain.name, news.until, now()), news.until)
    job.ai = news.is === "limit" ? { line: atLimit(brain.name, news.until, now()), carry: true, auto: news.until !== undefined && news.until > now(), brain: brain.id, look: true }
      : news.is === "signed out" ? { line: `${brain.name} is signed out`, carry: true, brain: brain.id, look: true }
        : { line: `${brain.name} stopped working`, carry: true, brain: brain.id }
    if (news.is === "broken") say(job, hideText(news.words).slice(0, 500), "pact")
    offer(job, brain)
    save(job)
  }

  function askInstead(job: Going, words: string) {
    stopRun(job)
    say(job, words, "pact")
    job.kept.asked = words
    if (job.said.length) return void start(job)
    job.say = "Waiting for your answer"
    delete job.because
    delete job.spot
    const last = words.split(/(?<=[.!?…？。])\s+|\n+/).at(-1)!.replace(/\*\*/g, "").trim()
    const title = /[?？]["'”’)]*$/.test(last) ? last.slice(0, 300) : "Is there anything else?"
    const id = newId()
    try {
      record.write(job.id, "pact", { kind: "question.asked", question: id, words: store.keep(title, job.id) })
    } catch (error) {
      console.error(`Pact couldn't write down a question: ${error instanceof Error ? error.name : "unknown"}`)
    }
    const asked = questions.ask(job.id, { kind: "open", title, lines: [], yes: "Send", no: "", choices: ["That's all"] }, {
      heard: ({ yes, words }) => {
        if (yes) record.write(job.id, "person", { kind: "question.answered", question: id, words: store.keep(words ?? "", job.id) })
      },
    })
    job.closing = asked.id
    save(job)
    void asked.reply.then(reply => {
      if (job.closing === asked.id) delete job.closing
      if ("gone" in reply || job.end) return
      if (!reply.yes || /^that['’]s all[.!]?$/i.test(reply.words ?? "")) return end(job, "done", "person", words, { told: true })
      job.say = "Having a look"
      save(job)
      void start(job)
    })
  }

  function offer(job: Going, brain: Pick<Brain, "id" | "name">) {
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

  const offRoom = o.ais.onRoom(id => {
    for (const job of jobs.values()) {
      if (!job.ai || (job.ai.brain !== undefined && job.ai.brain !== id)) continue
      if (!job.ai.auto && job.ai.brain === undefined) continue
      if (job.offer) questions.withdraw(job.id, "moot", question => question.id === job.offer)
      if (job.ai.auto) {
        delete job.ai
        job.skip = []
        void start(job)
      } else {
        job.ai = { line: `${nameOf(id)} is ready again`, carry: true }
        save(job)
      }
    }
  })

  const nameOf = (id: string) => o.ais.list().find(ai => ai.id === id)?.name ?? "Your AI"

  const offSwitch = o.ais.onOff(id => {
    for (const job of jobs.values()) {
      if (job.brain !== id && job.ai?.brain !== id) continue
      job.taken = { n: job.taken.n + 1, why: "paused" }
      delete job.spot
      stopRun(job)
      job.ai = { line: `${nameOf(id)} is switched off`, carry: true, brain: id, look: true }
      questions.withdraw(job.id, "moot", question => question.id !== job.closing)
      delete job.offer
      offer(job, { id, name: nameOf(id) })
      save(job)
    }
  })

  function told(news: Told) {
    if (news.told === "theirs") turned({ input: news.how })
    else if (news.told === "secure") setSecure(news.on)
    else if (news.told === "awake") {
      world.awake = news.awake
      if (news.awake) woken = false
      setLocked(news.locked)
      if (news.awake) for (const job of jobs.values()) expire(job)
      all()
    } else if (news.told === "switches") {
      Object.assign(world, { see: news.see, click: news.click })
      all()
    } else if (news.told === "changed") {
      for (const job of jobs.values()) {
        if (job.at !== news.window) continue
        job.changed++
        wake(job)
      }
    } else if (news.told === "gone") gone(news.window)
    else if (news.told === "opened" && news.owner !== undefined) {
      const job = jobs.get(holding ?? "")
      if (job && !job.end && !job.you) opened(job.id, [{ owner: news.owner, window: news.window.id }])
    }
  }
  const offTold = hands.onTold(told)
  const offHere = hands.onHere(here => {
    Object.assign(world, { awake: true, see: true, click: true })
    woken = false
    setLocked(false)
    watched = ""
    secure = false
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
      questions.withdraw(job.id, "paused", question => !stays(job, question))
    }
    all()
  })

  function going(id: Id, kept: JobKept, grant: Id, until: number, most?: Money): Going {
    const job: Going = {
      id, grant, kept, until, ...(most && { most }), you: false, taken: { n: 0, why: "taken" }, seenTaken: 0, said: [], heard: [kept.wish], filled: [], notices: [],
      declined: new Set(), did: new Map(), joined: ++ticks, changed: 0, moved: ++ticks, skip: [], nudged: false,
      generation: 0, signs: 0, calls: 0, lively: false, quiet: { still: 0, seen: 0 }, starting: false, cut: new AbortController(), queue: Promise.resolve(), wake: new Set(),
    }
    jobs.set(id, job)
    return job
  }

  function create({ words, mostCents, after, record: recorded, room }: Commands["ask"][0], following?: Following, onCall?: true, part?: PartOf, promise?: { what: string; until: number; asleep?: string; circle?: Id }): Id {
    const putBack = o.limitsPutBack?.()
    const wish = hideText(following ? following.wish : words.trim())
    const id = newId(), grant = newId()
    const me = store.get("me", "me")!
    const limits = store.get("limits", "limits")!
    const ai = following?.exact ? "the recipe" : o.ais.pick()?.brain.name ?? ""
    const most = mostCents === undefined ? undefined : { cents: mostCents, currency: limits.currency }
    const opened = now(), lasts = promise ? promise.until : part ? opened + part.minutes * 60_000 : NO_END
    record.write(id, "person", {
      kind: "pact.opened", terms: { goal: store.keep(wish, id), members: [keys.person.id], opened, until: lasts },
      // a proof says nothing of whose Mac it was
      devices: [{ id: keys.person.device, name: "Mac", key: keys.person.key }], gate: keys.gate.key,
    })
    record.write(id, "person", { kind: "passport.added", passport: { pact: keys.pact.id, person: keys.person.id, key: keys.pact.key, avatar: me.avatar, ai } })
    record.write(id, "person", { kind: "grant.given", grant: { id: grant, from: keys.person.id, to: keys.pact.id, ...(most && { most }), limits: store.keep(JSON.stringify(limits), id), until: lasts, ...(part && { part: part.grant }) } })
    if (paused) record.write(id, "person", { kind: "passport.paused" })
    const title = part?.title ?? following?.name ?? shortTitle(wish.replace(/\s+/g, " "), 40)
    const kept: JobKept = {
      id, title, line: "Getting started", state: "working", wish, ai, control: "pact", plan: [], started: opened, grant,
      ...(after !== undefined && { after }), ...(recorded !== undefined && { record: recorded }), ...(room !== undefined && { room, circle: o.circleOf?.(room) }),
      ...(part && { part: { ...part.grant, for: part.for } }),
      ...(promise && { promise: { what: promise.what, ...(promise.asleep !== undefined && { asleep: true as const }) }, ...(promise.circle !== undefined && { circle: promise.circle }) }),
    }
    if (following) {
      const steps = following.steps.map(step => step.yours ? theirsAlone(step.words) : step.words)
      kept.recipe = following.recipe
      kept.stood = { [following.recipe]: following.filled }
      kept.follows = { recipe: following.recipe, name: following.name, exact: following.exact, alone: following.exact, steps }
      kept.plan = following.steps.map((step, i) => ({ words: step.words, state: i ? "next" : "doing", who: step.yours ? "you" : "pact" }))
    }
    const job = going(id, kept, grant, lasts, most)
    arm(job)
    if (putBack) say(job, PUT_BACK, "pact")
    if (following) job.filled = Object.values(following.filled)
    if (promise?.asleep !== undefined) job.asleep = promise.asleep
    save(job)
    if (job.asleep !== undefined) {
      if (job.kept.follows) job.kept.follows.alone = false
    } else if (following?.exact) {
      job.queue = replay(job, following).catch((error: unknown) => {
        if (job.end || closing) return
        console.error(`Pact couldn't follow a recipe: ${error instanceof Error ? error.name : "unknown"}`)
        job.kept.follows!.alone = false
        job.ai = { line: "Pact couldn't go on with the recipe. Carry on to let an AI try", carry: true }
        save(job)
      })
    } else {
      if (onCall) job.onCall = true
      pick(job)
      void start(job)
    }
    if (promise && job.asleep !== undefined) pick(job)
    return id
  }

  const theirLines = (id: Id) => store.list("message", id).filter(message => message.about === "steer" || message.about === "answer").map(message => message.words)

  /** A line to a job of their own that has ended takes that same job up again. What ended with something else stays
   *  ended and is followed by a new job: a promise, a part of a list, a job of a shared job, a small job. */
  const goesOn = (kept: JobKept) => over(kept.state) && !kept.apart && !kept.part && !kept.promise && kept.room === undefined

  function takeUp(kept: JobKept, words: string, spoken = false) {
    const id = kept.id
    const left = unwritten.get(id)
    if (left) writeDown(id, left.outcome, left.write)
    const still = unwritten.get(id)
    if (still) throw new Sorry(`Pact couldn't go on with this job, because ${because(still.error)}.`)
    const putBack = o.limitsPutBack?.()
    const ended = record.state(id)
    // the record is only added to: its end stays where it is, and this says that the same job goes on after it
    if (ended.status === "closed") record.write(id, "person", { kind: "pact.reopened", until: NO_END })
    if (ended.control === "person") record.write(id, "person", { kind: "control.returned" })
    // a passport that was reset since has another key, and a pause since was never written into a job that had ended
    if (!Object.hasOwn(ended.passports, keys.pact.id)) {
      record.write(id, "person", { kind: "passport.added", passport: { pact: keys.pact.id, person: keys.person.id, key: keys.pact.key, avatar: store.get("me", "me")!.avatar, ai: o.ais.pick()?.brain.name ?? "" } })
    }
    const state = record.state(id)
    if (state.passports[keys.pact.id]!.paused !== paused) record.write(id, "person", { kind: paused ? "passport.paused" : "passport.resumed" })
    // a fresh grant, as a new job gets one, under the limits as they are now. What was paid before still counts under it.
    const old = state.grants[kept.grant ?? ""] ?? Object.values(state.grants)[0]
    const grant = newId()
    const carries = old !== undefined && old.to === keys.pact.id && !Object.values(state.grants).some(one => one.after === old.id)
    if (old && !old.ended) record.write(id, "person", { kind: "grant.ended", grant: old.id })
    record.write(id, "person", {
      kind: "grant.given",
      grant: { id: grant, from: keys.person.id, to: keys.pact.id, ...(old?.most && { most: old.most }), limits: store.keep(JSON.stringify(store.get("limits", "limits")!), id), until: NO_END, ...(carries && { after: old.id }) },
    })
    kept.endedWith = kept.result ?? NO_RESULT
    delete kept.result
    delete kept.found
    delete kept.wentSaid
    delete kept.ended
    delete kept.again
    delete kept.missing
    delete kept.effort
    kept.grant = grant
    if (kept.follows) kept.follows.alone = false
    const job = going(id, kept, grant, NO_END, old?.most)
    job.heard.push(...theirLines(id))
    for (const step of store.list("step", id)) {
      if (step.what && (step.state === "done" || step.state === "unknown")) job.did.set(step.what, { at: step.at, result: step.state })
    }
    arm(job)
    if (putBack) say(job, PUT_BACK, "pact")
    try { steer(job, words, spoken) } finally { void start(job) }
  }

  function restore(kept: JobKept) {
    const state = record.state(kept.id)
    // cut off between writing that it ended and noting it in the list
    const closed = state.status === "closed" ? record.entries(kept.id).map(entry => entry.event.body).findLast(body => body.kind === "pact.closed") : undefined
    if (closed?.kind === "pact.closed") {
      const outcome = closed.outcome === "done" || closed.outcome === "stopped" ? closed.outcome : closed.outcome === "expired" ? "stopped" : "failed"
      const line = wentWords(outcome, kept.went, mine()) ?? { done: "Done", ...NOT_DONE }[outcome]
      return store.put("job", kept.id, { ...kept, state: outcome, line, ended: kept.ended ?? now() }, kept.id)
    }
    const grant = state.grants[kept.grant ?? ""] ?? Object.values(state.grants)[0]
    if (!grant) throw new Error("no grant")
    const job = going(kept.id, kept, grant.id, grant.until, grant.most)
    job.you = state.control === "person"
    job.heard.push(...theirLines(job.id))
    if (job.kept.promise) {
      job.asleep = job.kept.promise.asleep ? job.kept.line : "Waiting for its look"
      job.kept.promise = { ...job.kept.promise, asleep: true }
    }
    else job.ai = { line: "Pact was restarted. Carry on when you're ready", carry: true }
    if (job.kept.follows) job.kept.follows.alone = false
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
    if (now() >= job.until) expire(job)
    else arm(job)
  }

  const sorry = () => new Sorry("Pact couldn't use that. Check what you entered and try again.")
  const text = (value: unknown, most = 4000): string => {
    if (typeof value !== "string" || !value.trim() || value.length > most) throw sorry()
    return value
  }
  const theirWords = (value: unknown) => (fits(value, 4000, "What you wrote"), text(value))
  function live(id: unknown): Going {
    const job = jobs.get(text(id, 100))
    if (job) expire(job)
    if (job && !job.end) return job
    throw new Sorry(store.get("job", id as string) ? "That job has ended." : "Pact doesn't know that job.")
  }

  async function carryOn(job: Going) {
    if (!job.ai) return
    await o.ais.look()
    if (job.end || !job.ai) return
    delete job.ai
    job.skip = []
    if (job.offer) questions.withdraw(job.id, "moot", question => question.id === job.offer)
    save(job)
    void start(job)
  }

  function steer(job: Going, words: string, spoken = false) {
    if (spoken) job.onCall = true
    job.said.push(spoken ? `${words}\n${ON_CALL}` : words)
    job.heard.push(words)
    if (job.kept.follows) job.kept.follows.blameless = true
    job.declined.clear()
    say(job, words, "you", "steer", spoken)
    try {
      record.write(job.id, "person", { kind: "steer.given", words: store.keep(words, job.id) })
    } finally {
      questions.withdraw(job.id, "steered", question => question.kind !== "open" && question.id !== job.offer)
      save(job)
    }
  }

  function answer({ question, yes, words, ahead, signed }: Commands["answer"][0], from?: Device, spoken?: true) {
    const id = text(question, 100)
    if ((yes !== undefined && typeof yes !== "boolean") || (ahead !== undefined && typeof ahead !== "boolean")) throw sorry()
    const said = words === undefined ? undefined : hideText(theirWords(words).trim())
    if (yes === undefined && said === undefined) throw sorry()
    const job = jobs.get(store.get("question", id)?.job ?? "")
    if (job) expire(job)
    const open = store.get("question", id) as Question | undefined
    questions.answer(id, { yes: yes ?? true, ...(said !== undefined && { words: said }), ...(ahead && { ahead }), ...(from && { from, signed }), ...(spoken && { spoken }) })
    if (!job || job.end) return
    if (said !== undefined && open?.kind === "open") {
      job.heard.push(said)
      say(job, said, "you", "answer")
    }
    save(job)
  }

  const among = (all: Made[], one: Made) => all.some(other => other.owner === one.owner && other.window === one.window)
  function opened(id: Id, made: Made[]) {
    keep(id, kept => { kept.opened = [...(kept.opened ?? []), ...made] })
  }

  /** Why something stayed open. What another job of theirs works in is left to that job. */
  async function closeOpened(id: Id): Promise<"asks" | "used" | undefined> {
    // an open that was under way when the job ended still brings its window
    await finishing.get(id)?.catch(() => {})
    const made = store.get("job", id)?.opened ?? []
    if (!made.length || jobs.has(id)) return
    const used = new Set([...jobs.values()].flatMap(job => [job.at, job.worked, job.browser]))
    const free = made.filter(one => one.window === undefined || !used.has(one.window))
    const { left } = await hands.ask("close", { made: free })
    keep(id, kept => {
      const stays = (kept.opened ?? []).filter(one => !among(free, one) || among(left, one))
      if (stays.length) kept.opened = stays
      else delete kept.opened
    })
    return left.length ? "asks" : free.length < made.length ? "used" : undefined
  }

  const handlers: Pick<Handlers, "ask" | "say" | "answer" | "take" | "back" | "stop" | "close" | "carryOn" | "show"> = {
    async ask(details) {
      const { words, mostCents, after, recipe, blanks, record: recorded, room } = details
      if (recipe === undefined) {
        if (typeof words !== "string" || !words.trim()) throw new Sorry("Tell Pact what you want.")
        theirWords(words)
      }
      if (mostCents !== undefined && !(Number.isSafeInteger(mostCents) && mostCents >= 0)) throw sorry()
      if (recorded !== undefined && typeof recorded !== "boolean") throw sorry()
      if (after !== undefined && !over(store.get("job", text(after, 100))?.state ?? "")) throw sorry()
      if (recipe !== undefined && !o.recipes) throw new Sorry("Not in this version yet")
      if (room !== undefined) {
        const why = o.mayWork ? o.mayWork(text(room, 100)) : "Join that shared job first."
        if (why !== undefined) throw new Sorry(why)
      }
      return { job: create(details, recipe === undefined ? undefined : o.recipes!.ready(text(recipe, 100), blanks)) }
    },
    async say({ job: id, words }) {
      const said = hideText(theirWords(words).trim())
      const before = jobs.get(text(id, 100))
      if (before) expire(before)
      const kept = store.get("job", id)
      if (kept && goesOn(kept)) return void takeUp(kept, said)
      if (kept && over(kept.state)) return { job: create({ words: said, after: id, ...(kept.room !== undefined && !o.mayWork?.(kept.room) && { room: kept.room }) }) }
      const job = live(id)
      near(job)
      const question = questions.of(job.id)
      if (question?.kind === "open") return answer({ question: question.id, words: said })
      if (job.kept.promise && floor.promise?.steer) return void await floor.promise.steer(job.id, said)
      steer(job, said)
      if (job.ai?.carry) void carryOn(job)
    },
    async answer(details) { answer(details) },
    async take({ job: id }) {
      const job = live(id), was = job.touched
      near(job)
      take(job, "chose")
      if (was) save(job)
    },
    async back({ job: id }) {
      if (id === YOUR_MAC) {
        if (!endsAfar(screen, secure)) return
        screen = { is: "pact" }
        wait()
        const held = jobs.get(holding ?? "")
        return held?.you && held.touched ? handBack(held) : all()
      }
      const job = live(id)
      // they said so themselves: no quiet time and no notice
      if (holds(job)) {
        screen = { is: "pact" }
        wait()
      }
      if (job.you) handBack(job)
      else all()
    },
    async stop({ job, leave: leaves }) {
      const id = text(job, 100)
      const left = unwritten.get(id)
      if (left) writeDown(id, left.outcome, left.write)
      else if (jobs.has(id)) end(jobs.get(id)!, "stopped", "person")
      else if (!store.get("job", id)) throw new Sorry("Pact doesn't know that job.")
      if (!leaves) void closeOpened(id).catch(() => {}) // what couldn't be closed can still be closed from the job's page
      const still = unwritten.get(id)
      if (still) throw new Sorry(`Stopped. Pact couldn't write it down, because ${because(still.error)}.`)
    },
    async close({ job }) {
      const id = text(job, 100)
      if (jobs.has(id)) return handlers.stop({ job: id })
      if (!store.get("job", id)) throw new Sorry("Pact doesn't know that job.")
      const open = await closeOpened(id)
      if (open === "asks") throw new Sorry("Something is still open. It may be asking on your Mac whether to save.")
      if (open === "used") throw new Sorry("Another job is using something this one opened, so that stays open.")
    },
    async carryOn({ job }) { await carryOn(live(job)) },
    async show({ job: id, what }) {
      if (what === "recording") {
        const film = store.get("job", text(id, 100))?.recordings?.findLast(one => existsSync(one.file))
        if (!film) throw new Sorry("This job has no recording.")
        return void await hands.ask("reveal", { file: film.file })
      }
      throw sorry()
    },
  }

  function seconded({ ask, yes, signed }: Commands["second"][0], guest: Id) {
    const open = store.get("question", text(ask, 100)) as Question | undefined
    if (open?.kind !== "second" || typeof yes !== "boolean") throw sorry()
    questions.answer(open.id, { yes, signed, guest })
  }

  const floor = {
    second: () => o.second?.who(),
    onSecond: (changed: () => void) => o.second?.watch(changed) ?? (() => {}),
    group(room: Id): Group {
      if (!o.group) throw new Sorry("That shared job is over.")
      return o.group(room)
    },
    record, store, hands, now, opened, questions, stage, later: o.later, closing: () => closing, free, save, until, wake, take, covered, end, gone,
    holds, at, theirs, moveTo, secure: setSecure,
    /** Why they can't take this job over now. */
    busy: (job: Going): string | undefined => elsewhere(job) ? IN_USE : undefined,
    worked(job: Going, window: number) {
      if (job.end || job.worked === window) return
      job.worked = window
      movedOn(job)
    },
    several: undefined as undefined | ((job: Id, tool: string, details: unknown, signal: AbortSignal) => Promise<Got>),
    theirWindow: undefined as undefined | ((job: Id, details: unknown, signal: AbortSignal) => Promise<Got>),
    job: (id: Id) => jobs.get(id),
    friend: (job: Id) => o.friend?.(job),
    paused: () => paused,
    own: (address: string) => o.own?.(address) ?? false,
    limits: () => store.get("limits", "limits")!,
    spent(): number | null {
      const paid = floor.paid()
      return paid === null ? null : paid + (o.held?.() ?? 0)
    },
    paid(): number | null {
      if (o.till?.active()) return o.till.total()
      const month = new Date(now())
      month.setDate(1)
      month.setHours(0, 0, 0, 0)
      return record.spent(store.get("limits", "limits")!.currency, month.getTime())
    },
    eyes: undefined as EyesHooks | undefined,
    promise: undefined as PromiseHooks | undefined,
    part: undefined as PartHooks | undefined,
    till: () => o.till?.active() ? o.till : undefined,
    firstRun: (job: Going) => o.theirs?.firstRun(job.kept.recipe) ?? false,
    changes: () => changes,
    locked() {
      const was = world.locked
      world.locked = true
      if (!was) for (const listen of lockings) listen()
      all()
    },
    moved(job: Going, wanted: Pick<Wanted, "say" | "why" | "step">) {
      job.moved = ++ticks
      if (wanted.say !== undefined) job.say = wanted.say
      job.because = wanted.why
      floor.reached(job, wanted.step)
      save(job)
    },
    reached(job: Going, at?: number) {
      if (at === undefined || at > job.kept.plan.length) return
      job.kept.plan = job.kept.plan.map((step, i) => ({ ...step, state: i + 1 < at ? "done" : i + 1 === at ? "doing" : "next" }))
    },
    walked,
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

  const named = new Set(store.list("job").map(kept => kept.picture && basename(kept.picture)))
  for (const name of readdirSync(join(o.home, "files"))) {
    if (name.startsWith("job-") && name.endsWith(".jpg") && !named.has(name)) rmSync(join(o.home, "files", name), { force: true })
  }

  for (const kept of store.list("job")) {
    if (kept.apart) continue
    const marked = (["stopped", "done", "failed"] as const).find(outcome => existsSync(mark(kept.id, outcome)))
    if (over(kept.state) && !marked) continue
    try {
      restore(kept)
      const job = jobs.get(kept.id)
      if (marked && job) end(job, marked, "person", kept.result, { told: true })
      else if (marked) rmSync(mark(kept.id, marked), { force: true })
    } catch (error) {
      console.error(`Pact couldn't take up a job again: ${error instanceof Error ? error.name : "unknown"}`)
    }
  }

  return {
    answer,
    seconded,
    floor,
    handlers,
    several(answer: NonNullable<typeof floor.several>) { floor.several = answer },
    theirWindow(answer: NonNullable<typeof floor.theirWindow>) { floor.theirWindow = answer },
    parts(hooks: PartHooks) { floor.part = hooks },
    tell(id: Id, words: string) { const job = jobs.get(id); if (job && !job.end) say(job, words, "pact") },
    eyes(hooks: EyesHooks) { floor.eyes = hooks },
    promises(hooks: PromiseHooks) { floor.promise = hooks },
    startPromise: (ask: Commands["ask"][0], promise: { what: string; until: number; asleep?: string; circle?: Id }): Id =>
      create(ask, ask.recipe === undefined || !o.recipes ? undefined : o.recipes.ready(ask.recipe, ask.blanks), undefined, undefined, promise),
    /** What this look of a promise met, for the look to keep. */
    pathOf(id: Id): Walk[] { const job = jobs.get(id); return job ? pathOf(job.kept) : [] },
    sleep(id: Id, line: string, facts: Asleep = {}) {
      const job = jobs.get(id)
      if (!job || job.end) return
      job.asleep = line
      job.kept.promise = { what: job.kept.promise?.what ?? job.kept.title, asleep: true, ...facts }
      job.taken = { n: job.taken.n + 1, why: "taken" }
      questions.withdraw(job.id, "moot", question => !stays(job, question))
      stopRun(job)
      leave(job)
      delete job.ai
      delete job.say
      delete job.held
      delete job.waiting
      save(job)
      windows()
      stage.change()
    },
    look(id: Id): boolean {
      const job = jobs.get(id)
      if (!job || job.end || job.asleep === undefined) return false
      delete job.asleep
      job.joined = ++ticks
      job.kept.promise = { what: job.kept.promise?.what ?? job.kept.title }
      job.skip = []
      job.say = "Looking"
      delete job.had
      delete job.kept.path
      save(job)
      void start(job)
      return true
    },
    resting: (id: Id): boolean | undefined => { const job = jobs.get(id); return job && !job.end ? job.asleep !== undefined : undefined },
    ends: (id: Id): number | undefined => { const job = jobs.get(id); return job && !job.end ? job.until : undefined },
    sleepLine(id: Id, line: string, facts: Asleep = {}) {
      const job = jobs.get(id)
      if (!job || job.end || job.asleep === undefined) return
      job.asleep = line
      job.kept.promise = { what: job.kept.promise?.what ?? job.kept.title, asleep: true, ...facts }
      save(job)
    },
    regrant(id: Id, most: Money | undefined, until?: number): Id {
      const job = jobs.get(id)
      if (!job || job.end) throw new Sorry("That job has ended.")
      const fresh = regrant({ record, person: keys.person.id, pact: keys.pact.id, limits: store.keep(JSON.stringify(store.get("limits", "limits")!), id), fresh: newId() }, job, most, until)
      job.grant = fresh
      job.kept.grant = fresh
      if (until !== undefined && until !== job.until) {
        job.until = until
        job.expiry?.()
        arm(job)
      }
      if (most) job.most = most
      else delete job.most
      save(job)
      return fresh
    },
    promiseSaid(id: Id, words: string, toAi: boolean) {
      const job = jobs.get(id)
      if (!job || job.end) return
      if (toAi) return steer(job, words)
      say(job, words, "you")
      save(job)
    },
    inRoom(id: Id, room: Id) {
      const job = jobs.get(id)
      if (!job || job.end) return
      job.kept.room = room
      save(job)
    },
    endPromise(id: Id, outcome: Outcome, by: "person" | "gate", result: string) { const job = jobs.get(id); if (job) end(job, outcome, by, result) },
    startPart: (part: PartOf, words: string): Id => create({ words }, undefined, undefined, part),
    endPart(id: Id, outcome: Outcome, result?: string) { const job = jobs.get(id); if (job) end(job, outcome, "gate", result) },
    desk: { questions, paid: () => floor.paid() },
    roomChanged: (room: Id) => { for (const job of jobs.values()) if (job.kept.room === room) wake(job) },
    act: actor.act,
    secondYes: actor.secondYes,
    use: (job: Id): Use => use(job),
    pids: (): number[] => [...jobs.values()].flatMap(job => job.run?.pid ?? []),
    window: (job: Id) => jobs.get(job)?.at,
    unlocking: (job: Id) => { const going = jobs.get(job); return !!going && unlocking(going) },
    shared: (job: Id) => { const going = jobs.get(job); return going && shared(going) },
    narrow: (job: Id) => { const going = jobs.get(job); return !!going && narrow(going) },
    desktop: (job: Id) => { const going = jobs.get(job); return !!going && holds(going) },
    /** The person's own hand on the Mac from afar, which the Mac itself takes for Pact's. After they chose to take over it is only a sign that they are there. */
    used(id: Id, input: "move" | "use" = "use") {
      const job = jobs.get(id)
      if (!job?.you || job.touched) turned({ input, afar: id === YOUR_MAC })
      else near(job)
    },
    secure: setSecure,
    note(job: Id, words: string) { const going = jobs.get(job); if (going?.you && !going.end) note(going, words) },
    showsAnew(job: Id) { const going = jobs.get(job); if (going) tellUnlocking(going) },
    onUnlocking(listen: (job: Id) => void) { unlockings.add(listen); return () => { unlockings.delete(listen) } },
    locked: () => world.locked,
    awake: () => world.awake,
    onDesktop(listen: (job: Id, on: boolean) => void) { desktops.add(listen); return () => { desktops.delete(listen) } },
    acting: (job: Id) => { const going = jobs.get(job); return going !== undefined && acting(going) },
    onActing(listen: (job: Id, on: boolean) => void) { actings.add(listen); return () => { actings.delete(listen) } },
    onLocked(listen: () => void) { lockings.add(listen); return () => { lockings.delete(listen) } },
    async spoke(id: Id | undefined, words: string): Promise<{ job: Id } | void> {
      const kept = id === undefined ? undefined : store.get("job", id)
      if (kept && goesOn(kept)) return void takeUp(kept, hideText(words.trim()), true)
      if (id === undefined || !kept || over(kept.state)) {
        return { job: create({ words, ...(kept && { after: id }) }, undefined, true) }
      }
      const job = live(id)
      const said = hideText(theirWords(words).trim())
      if (questions.of(job.id)?.kind === "open") return handlers.say({ job: id, words })
      steer(job, said, true)
      if (job.ai?.carry) void carryOn(job)
    },
    typing: (job: Id) => jobs.get(job)?.you === true && jobs.get(job)!.kept.theirs !== undefined,
    holds: (job: Id) => jobs.get(job)?.you === true,
    keep,
    async settled(job: Id) { await finishing.get(job)?.catch(() => {}) },
    onWindow(listen: (job: Id, window: number) => void) { windowed.add(listen); return () => { windowed.delete(listen) } },
    onEnded(listen: (job: Id, outcome: Outcome) => void) { ended.add(listen); return () => { ended.delete(listen) } },
    close() {
      writeWhatWaits()
      closing = true
      listening?.()
      for (const off of offWritten) off()
      offRoom()
      offSwitch()
      offTold()
      offHere()
      offPause()
      quiet?.()
      clearStills(Infinity)
      for (const job of jobs.values()) {
        job.expiry?.()
        job.awayTimer?.()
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
