// The jobs: each one's state, changed here and nowhere else, what the person does to them, the windows they use,
// and the AI that works on each.
import { NO_END } from "../../engine/src/state.ts"
import { existsSync, readdirSync, rmSync, statfsSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { print } from "../../engine/src/crypto.ts"
import { written } from "../../engine/src/money.ts"
import type { Device, Hex, Id, Limits, Money, Print, Private as Theirs, Result } from "../../engine/src/types.ts"
import { openAct, type Wanted } from "./act.ts"
import { atLimit, type Ais } from "./ais.ts"
import type { Brain, Got, News, Run, Use } from "./brains/brain.ts"
import { answers, brief, theirsAlone, type Stuck, ON_CALL } from "./brief.ts"
import type { Box, Commands, Message, Question } from "./contract.ts"
import type { Sight, Told, Window } from "./hand.ts"
import type { Hands } from "./hands.ts"
import { newId, type Keyring } from "./keys.ts"
import { fits, Sorry, type Handlers } from "./line.ts"
import { regrant } from "./regrant.ts"
import type { JobKept, Private, Went } from "./private.ts"
import { hideText, visible } from "./private-fields.ts"
import { openQuestions, type Questions } from "./questions.ts"
import { follow, type Following, type Recipes } from "./recipes.ts"
import type { Ledger } from "./record.ts"
import type { Group } from "./rooms.ts"
import { openStage, type OnStage } from "./stage.ts"
import { title as shortTitle } from "./title.ts"
import { openTools } from "./tools.ts"
import type { Views } from "./views.ts"

export type Outcome = "done" | "stopped" | "failed"
/** 0.4: a part of somebody else's job, as a job here. grant: what its grant carries. for: whose it is, by name. */
export type PartOf = { grant: NonNullable<import("../../engine/src/types.ts").Grant["part"]>; for: string; title: string; minutes: number }
/** What the file that does parts gives the jobs: the brief and first message, the tools a part has, and its clean window. */
export type PartHooks = {
  brief(job: Going): { brief: string; wish: string; folder?: string }
  /** Every call of a part's AI comes through here. usual: the tool as any job has it. */
  tool(job: Going, tool: string, details: Record<string, any>, signal: AbortSignal, usual: () => Promise<Got>): Promise<Got>
  /** Where an address opens: the clean window of this part. Nothing for an own part, which uses the person's own apps. */
  clean(job: Going): Promise<{ part: string; door: number; folder: string }> | undefined
  saw(job: Going, sight: import("./hand.ts").Sight): void
}
/** A promise: what its file gives the jobs. brief: what this look's AI is told of the promise. tool: its answer to
 *  look_done and promise. limit: its AI's provider said it is at its own limit, during a look: until, if it said when. */
/** A room keeping an eye out: what its file gives the jobs. brief: the list a job's AI is given to notice, in a job
 *  that runs anyway. tool: its answer to tip, held against the page as Pact itself last read it for that job. */
export type EyesHooks = {
  brief(job: Id): string | undefined
  tool(job: Id, details: Record<string, any>, saw: { sight?: Sight | undefined; text?: string | undefined }): Got
}
export type PromiseHooks = {
  brief(job: Id): string | undefined
  /** What any job's AI is told of the promises its person has open: what they watch, to note if it happens to see one. */
  watching?(job: Going): string | undefined
  limit?(job: Id, words: string, until?: number): void
  /** The AI of its look has hung: the look is put down as one that couldn't, and the next comes at its usual time. */
  hung?(job: Id): void
  tool(job: Going, tool: string, details: Record<string, any>): Promise<Got>
  /** What its person wrote on its job's page: read into the promise's parts, and what is no part goes to the next look. */
  steer?(job: Id, words: string): Promise<unknown>
  /** A look of a promise that was started in a room has come to something that pays: the shared job that is asked is
   *  there after this, opened now if none is on. It rejects with words for the AI when the room can't be asked. */
  room?(job: Going): Promise<void>
  /** How that came out: what the room and its starter said, or what the press did. */
  heard?(job: Id, how: RoomSaid): void
}
/** What became of something a room's promise asked its room about. is: the room's yes isn't a purchase yet; done, failed
 *  and unknown are what the press did. */
export type RoomSaid = { is: "yes" | "no" | "late" | "back" | "cannot" | "done" | "failed" | "unknown"; title: string; why?: string }
/** Why the AI isn't working on it. carry: "Carry on" is offered. auto: it goes on by itself once an AI can be picked.
 *  brain: the one it waits for. look: "Look again" is offered. */
type Hold = { line: string; carry: boolean; auto?: boolean; brain?: string; look?: boolean }

/** A job that hasn't ended. */
export type Going = {
  id: Id
  grant: Id
  most?: Money
  kept: JobKept
  until: number // when its permission ends, and with it the job
  expiry?: () => void // cancels the timer for that
  end?: Outcome
  brain?: string // whose AI is running
  closing?: Id // the question asked for an AI that stopped talking
  you: boolean // the person has the window
  lent?: boolean // 0.3: a member of a room has the hand in its window, and its own AI waits
  /** Counts take-overs and pauses: what was begun before one is never finished after it. */
  taken: { n: number; why: "taken" | "paused" }
  seenTaken: number // that count when the AI was last given a window
  said: string[] // steering the AI hasn't had yet
  onCall?: true // something of it was said on a call
  heard: string[] // everything the person said in this job, to hold `remember` against
  filled: string[] // and what they filled into a recipe's blanks
  notices: string[] // Pact's own words for the next answer
  declined: Set<string>
  did: Map<string, { at: number; result: Result }>
  handing?: Theirs | "other" // the step the person is asked to do
  /** While the Mac is locked. asked: it has asked them to unlock it, once. theirs: they took over to do that. */
  unlock?: "asked" | "theirs"
  unlockAsk?: Id // the question that asked
  whole?: true // they switched to the whole screen, for as long as they have the window
  looks?: true // they let Pact look at the whole screen until the job ends
  noted?: Set<string> // what was written down of what they did alone since they took over, each once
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
  /** A promise between two looks: nothing of it is open or busy. The words are its line, such as when it looks next. */
  asleep?: string
  offer?: Id // the question that offers another AI
  skip: string[] // AIs not to go on with
  nudged: boolean // told once to go on or finish
  run?: Run
  generation: number // of its AI's run: an older one is no longer heard
  /** Of the run it has now. signs: how often it showed that it is alive, by anything its AI said, used or asked for.
   *  calls: tools of Pact it waits in, where the wait is Pact's or the person's. lively: its AI's program says things
   *  while it works. One on this Mac is so only once its server has sent an answer piece by piece: where it answers
   *  all at once, its silence tells nothing. quiet: its silence, as it is counted. */
  signs: number
  calls: number
  lively: boolean
  quiet: Quiet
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
  mayWork?(room: Id): string | undefined // why a job can't be asked for in a room, if it can't
  circleOf?(room: Id): Id | undefined
  group?(room: Id): Group // what a room's job asks of its room
  onPause(listen: (on: boolean) => void): () => void
  limitsPutBack?: () => boolean // whether what is used had been changed outside Pact, and was put back
  recording?: (job: Id) => boolean // whether a film of it is running
  call?: () => "listening" | "speaking" | undefined // on a call: what the avatar's rings show
  own?: (address: string) => boolean // whether it is Pact's own
  second?: Seconding // who says a second yes, if a browser can say one
  friend?: (job: Id) => string | undefined // the friend who has that job's window, by name
  shown?: (job: Id) => boolean // whether a friend in that job is shown the whole screen
  till?: Pick<import("./till.ts").Till, "active" | "total" | "hold" | "end"> // one limit over the person's own Macs
  held?: () => number // 0.4: what their yes to shares holds in this month, which counts as paid until it is let go
  /** Recipes that came from someone else. firstRun: nothing allowed ahead holds yet. quoted: their steps, for the AI. */
  theirs?: { firstRun(recipe: Id | undefined): boolean; quoted(recipe: Id | undefined): string | undefined }
}

export type Seconding = {
  who(): { id: Id; key: Hex; name: string; here: boolean } | undefined // here: their browser is still paired
  watch(changed: () => void): () => void
}

const over = (state: string) => state === "done" || state === "stopped" || state === "failed"

// ---------- An AI that has hung ----------

// How long an AI's run may show nothing at all of itself before it is taken to have hung, for any job and for a look
// of a promise alike. It is no bound on a job: one that works for hours says or uses something every few minutes, and
// every sign starts this again. Only silence counts, and only the AI's own: not a wait in one of Pact's tools, for a
// window, the person or a room, not the Mac's sleep, and not an AI on this Mac whose server answers all at once.
// Between two signs the longest quiet a working AI has is one answer from its provider, and the programs give up on
// one themselves: Claude's after ten minutes, Codex's after five without a word. Three times the longer of those is
// no slow answer any more. It is a way to tell, not a platform bound, so it is here and not in limits.json.
export const SILENT = 30 * 60_000
/** How often the silence is counted. A Mac that slept counts as one of these, however long it was. */
export const LISTEN = 60_000
const HUNG = "The AI stopped answering. Try again?"

/** A run's silence. signs: what it had shown of itself when it was last counted. still: how long nothing has been
 *  added since. seen: when it was last counted. */
export type Quiet = { signs?: number; still: number; seen: number }

/** Counts on: the same number of signs as last time adds the time since, and anything else starts again. signs is
 *  nothing while silence tells nothing. True in hung: nothing for as long as SILENT. */
export function silence(was: Quiet, signs: number | undefined, at: number): Quiet & { hung: boolean } {
  const since = Math.min(Math.max(0, at - was.seen), LISTEN)
  const still = signs !== undefined && signs === was.signs ? was.still + since : 0
  return { ...(signs !== undefined && { signs }), still, seen: at, hung: still >= SILENT }
}
const RAN_OUT = "This job ran out of time" // only one whose own record names an end: a part, a promise, or a job begun before jobs had none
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

/** What a job that ended without being done says had gone out all the same. Nothing, if nothing that matters had. */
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

/** How the files of a job's pictures begin. */
export const stillsOf = (job: Id) => `job-${print(job, "still").slice(0, 16)}-`

function openFloor(o: Deps) {
  const { record, private: store, hands, views, keys, now } = o
  const jobs = new Map<Id, Going>()
  const owners = new Map<number, Id>() // a window belongs to one job at a time
  const covered = new Set<number>() // the windows another one hides all of, as the hands tell it
  const finishing = new Map<Id, Promise<unknown>>() // what ended jobs still have under way
  // a window that hasn't heard of the newest picture may still ask for one it replaced
  const replaced: { file: string; at: number }[] = [] // oldest first
  const clearStills = (before: number) => {
    while (replaced[0] && replaced[0].at <= before) rmSync(replaced.shift()!.file, { force: true })
  }
  const world: World = { awake: true, locked: false, see: true, click: true }
  let woken = false // whether Pact has asked for the display to be turned on since it last slept
  const windowed = new Set<(job: Id, window: number) => void>()
  const unlockings = new Set<(job: Id) => void>()
  const lockings = new Set<() => void>() // told when the Mac is locked or unlocked, whatever the jobs are at
  const ended = new Set<(job: Id, outcome: Outcome) => void>()
  let paused = store.get("me", "me")?.paused ?? false
  let closing = false
  let ticks = 0, changes = 0, watched = ""

  const questions: Questions = openQuestions({ private: store, now, title: job => store.get("job", job)?.title ?? "" })
  const stage = openStage({ views, hands, later: o.later, jobs: () => [...jobs.values()].flatMap(onStage) })

  // ---------- What couldn't be written ----------

  /** Jobs that have ended where the record couldn't take it. Each is written when something else can be, or at the next start. */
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

  /** Why something couldn't be written, as a person reads it. A full disk is often told as a folder that can't be written to. */
  function because(error: unknown) {
    const { code, errcode } = (error ?? {}) as { code?: string; errcode?: number }
    let full = code === "ENOSPC" || (errcode! & 0xff) === 13
    try {
      const { bavail, bsize } = statfsSync(o.home)
      full ||= bavail * bsize < 1024 * 1024
    } catch { /* told by the error alone */ }
    return full ? "the disk is full" : "it can't write to its folder"
  }

  // ---------- A job's state ----------

  const free = (job: Going) => !job.end && job.asleep === undefined && !job.you && !paused && !closing && hands.here && world.awake && !world.locked && world.see && world.click

  function stuck(job: Going): { line: string; carry?: boolean; look?: boolean } | undefined {
    if (job.asleep !== undefined) return { line: job.asleep } // it waits for its next look, whatever the Mac is at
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
    if (!job.end && job.asleep === undefined) askToUnlock(job)
    if (!job.end && job.asleep === undefined) wakeFor(job)
    const hold = job.end ? undefined : stuck(job)
    const card = questions.of(job.id), others = card?.waiting ? card.title : undefined // whom it waits for, if it is the room
    job.kept.state = job.end ?? (job.you ? "yours" : card && !card.waiting ? "asking" : card || hold ? "waiting" : "working")
    const friend = job.you && !job.end ? o.friend?.(job.id) : undefined
    job.kept.control = friend !== undefined ? "friend" : job.you ? "you" : "pact"
    job.kept.line = job.end ? wentWords(job.end, job.kept.went, mine()) ?? { done: "Done", ...NOT_DONE }[job.end]
      : friend !== undefined ? `${friend} has the window` : unlocking(job) ? "You are unlocking your Mac" : whole(job) ? "You have the whole screen" : job.you ? "You have the window" : hold?.line ?? others ?? job.say ?? "Getting started"
    if (hold?.carry && !job.you) job.kept.carry = true
    else delete job.kept.carry
    if (hold?.look && !job.you) job.kept.look = true
    else delete job.kept.look
    if (unlocking(job)) job.kept.unlocking = true
    else delete job.kept.unlocking
    // the whole screen is theirs only for as long as the window is, and never a friend's or a locked Mac's
    const hadWhole = job.kept.whole === true, hadShown = job.kept.shown === true
    if (job.whole && !whole(job)) delete job.whole
    if (job.whole) job.kept.whole = true
    else delete job.kept.whole
    if (shown(job)) job.kept.shown = true
    else delete job.kept.shown
    if (!job.end && covered.has(job.windows.at(-1) ?? -1)) job.kept.covered = true
    else delete job.kept.covered
    store.anyway("job", job.id, job.kept, job.id) // what a window shows is true even on a full disk
    wake(job)
    stage.change()
    if (hadWhole !== (job.kept.whole === true) || hadShown !== (job.kept.shown === true)) tellUnlocking(job) // their live picture is another one now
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

  function say(job: Going, words: string, from: Message["from"], about?: Message["about"], spoken = false) {
    const id = newId()
    store.anyway("message", id, { id, from, words: from === "you" ? words : visible(words), at: now(), ...(about && { about }), ...(spoken && { spoken: true }) }, job.id)
  }

  function onStage(job: Going): OnStage[] {
    const window = job.windows.at(-1)
    if (window === undefined || job.end) return []
    const out = job.spot && !job.you
    const question = questions.of(job.id), call = o.call?.()
    return [{
      ...(call && { call }),
      job: job.id, window, moved: job.moved, line: job.kept.line, control: job.kept.control, recording: o.recording?.(job.id) ?? false, ...(question && { question }),
      avatar: { at: out ? "out" : "home", ...(out && { spot: job.spot }), ...(out && job.used && { used: true as const }), mood: job.you ? "eyes shut" : question && !question.waiting ? "asking" : question || stuck(job) ? "resting" : "working" },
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
    covered.delete(window)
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

  // ---------- A locked Mac ----------

  /** They took over while the Mac is locked: what they see and touch from their own browser is its locked screen. */
  const unlocking = (job: Going) => !job.end && job.you && job.unlock === "theirs" && world.locked
  const tellUnlocking = (job: Going) => { for (const listen of unlockings) listen(job.id) }

  // ---------- The whole screen ----------

  /** They have the window and switched to the whole screen: what they see and touch from their own browser is that. */
  const whole = (job: Going) => !job.end && job.you && job.whole === true && !world.locked && o.friend?.(job.id) === undefined
  /** A friend in the job is shown the whole screen. Their own live picture is that too then, so that all see the same. Never a locked Mac's. */
  const shown = (job: Going) => !job.end && !world.locked && o.shown?.(job.id) === true

  /** What they did alone, in one step, once for each time they take over. Never what was on the screen or in the clipboard. */
  function note(job: Going, words: string) {
    if ((job.noted ??= new Set()).has(words)) return
    job.noted.add(words)
    const step = newId()
    store.anyway("step", step, { id: step, words, who: "you", at: now(), state: "done" }, job.id)
  }

  /** A job that would work but for a sleeping display has Pact turn it on, once each time it sleeps. If it doesn't come
   *  on, the job waits as it did. If the Mac is locked, the question below asks its person, awake or not. */
  function wakeFor(job: Going) {
    if (world.awake || woken || world.locked || job.you || paused || closing || !hands.here || !world.see || !world.click || job.ai || questions.of(job.id) || !store.get("job", job.id)) return
    woken = true
    void hands.ask("wake", {}).catch(() => {})
  }

  /** A job that would work but for the lock asks its person, once each time the Mac is locked. Pact never unlocks it. */
  function askToUnlock(job: Going) {
    if (!world.locked || job.unlock || job.you || paused || !hands.here || job.ai || questions.of(job.id) || !store.get("job", job.id)) return
    job.unlock = "asked"
    job.unlockAsk = questions.ask(job.id, { kind: "yours", title: "Your Mac is locked. Unlock it to carry on.", lines: [], yes: "Unlock", no: "Not now", private: "password" },
      { heard: answer => { if (answer.yes) take(job, "private") } }).id
  }

  /** The Mac says it is unlocked: nothing asks for that any more, and whoever took over to unlock it has done so. */
  function unlocked() {
    for (const job of jobs.values()) {
      const was = job.unlock, asked = job.unlockAsk
      delete job.unlock
      delete job.unlockAsk
      if (!was) continue
      questions.withdraw(job.id, "moot", question => question.id === asked)
      if (was !== "theirs" || !job.you) continue
      tellUnlocking(job)
      // a step of a window that they also took over for stays theirs until they hand back themselves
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
    // locked: nobody has the whole screen any more. Unlocked: a friend who is shown it sees it again
    if (was !== locked) for (const job of jobs.values()) if (job.whole || o.shown?.(job.id)) save(job)
    if (was !== locked) for (const listen of lockings) listen()
  }

  // ---------- The person ----------

  /** Taking over and pausing leave these: they ask nothing of a window. */
  const stays = (job: Going, question: Question) => question.id === job.offer || question.id === job.closing

  /** They have the window from here on, whatever else can be written. */
  function take(job: Going, why: "chose" | "touched" | "private") {
    if (job.you || job.end) return
    job.you = true
    job.kept.theirs = job.handing === "other" ? undefined : job.handing
    if (world.locked) {
      job.unlock = "theirs"
      job.kept.theirs ??= "password"
    }
    job.taken = { n: job.taken.n + 1, why: "taken" }
    delete job.spot
    try {
      record.write(job.id, "person", { kind: "control.taken", why: job.unlock === "theirs" ? "private" : why })
    } catch (error) {
      throw new Sorry(`You have the window. Pact couldn't write it down, because ${because(error)}.`)
    } finally {
      questions.withdraw(job.id, "taken", question => !stays(job, question))
      save(job)
      if (job.unlock === "theirs") tellUnlocking(job)
    }
  }

  /** The window is Pact's again. Which step was theirs is what Pact asked them to do, never what a window says. */
  function handBack(job: Going) {
    if (!job.you) return
    // unless the disk was full when they took over, and the record never heard of it
    if (record.state(job.id).control === "person") {
      if (job.kept.theirs) record.write(job.id, "person", { kind: "private.done", what: job.kept.theirs })
      record.write(job.id, "person", { kind: "control.returned" })
    }
    const was = unlocking(job)
    if (job.unlock === "theirs") job.unlock = "asked" // they gave it back still locked: it waits, and doesn't ask again
    delete job.kept.theirs
    delete job.whole
    delete job.noted
    job.you = false
    job.say = "Having a look" // not what it did before they took over
    delete job.because
    save(job)
    if (was) tellUnlocking(job)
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

  /** told: the words are in the chat already. expired: the time its record names is over. */
  function end(job: Going, outcome: Outcome, by: "person" | "gate", result = "", how: { told?: boolean; expired?: boolean; again?: NonNullable<JobKept["again"]> } = {}) {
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
    // words that were kept when the record couldn't take them begin with it already
    const words = [went, hideText((how.told ? result.replace(LED_IN, "") : result).trim())].filter(Boolean).join("\n\n").slice(0, 20_000)
    let kept: Print | undefined // once, however often the writing is tried
    writeDown(job.id, outcome, () => {
      if (record.state(job.id).status === "open") {
        refuseWhatWaits(job) // while the record still takes it
        kept ??= store.keep(words, job.id)
        record.write(job.id, by, { kind: "pact.closed", outcome: how.expired ? "expired" : outcome, result: kept })
      }
      record.seal(job.id)
    })
    if (words) {
      job.kept.result = words
      if (!how.told) say(job, words, "pact", "result")
    }
    job.kept.ended = now()
    if (how.again) job.kept.again = how.again
    // An AI or a recipe that finished got through the plan. Somebody saying that's all did not.
    if (outcome === "done" && by === "gate") job.kept.plan = job.kept.plan.map(step => ({ ...step, state: "done" }))
    for (const window of job.windows) owners.delete(window)
    job.windows = []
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

  /** A record that names an end takes nothing after it, so the job ends then. A person's own job names none. */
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

  // ---------- The AI ----------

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
        await o.ais.look() // they may have signed in since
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
      chosen = o.ais.pick(job.skip) // they may have switched it off or chosen another while this waited
      // a part is given back rather than kept waiting for an AI, and nobody is told why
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
      // it has seen nothing yet
      delete job.sight
      delete job.knows
      job.seenTaken = job.taken.n
      // 0.4: a part of somebody else's job has a brief of its own, which says nothing of whose Mac this is
      const part = job.kept.part && floor.part ? floor.part.brief(job) : undefined
      const told = part?.brief ?? brief(briefing(job, browser))
      job.said = [] // it is all in the brief
      job.run = brain.run({
        job: job.id, wish: part?.wish ?? job.kept.wish, ...(chosen.model !== undefined && { model: chosen.model }),
        brief: told,
        ...(part ? part.folder !== undefined && { folder: part.folder } : { person: store.get("me", "me")!.name }),
        use: async (tool, details, signal) => {
          if (!current()) return { words: answers.ended, ended: true }
          // while it waits in a tool, it is Pact or the person that takes the time
          job.calls++
          job.signs++
          try { return await tools(tool, details, signal) } finally { if (current()) { job.calls--; job.signs++ } }
        },
        news: news => {
          if (current()) job.signs++ // whatever it says, it is alive
          // counts are taken whenever they come
          if (news.is === "used") return count(job.id, news)
          if (news.is === "plan") return o.ais.heard(brain.id, news)
          // an AI on this Mac says so only where its server sends the answer piece by piece: from then on its silence tells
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

  // ---------- An AI that has hung ----------

  /** What its AI's run has shown of itself: a number that stands still only while the AI neither says, uses nor asks
   *  anything. Nothing: silence tells nothing just now. No AI runs for it, it waits in one of Pact's own tools (for a
   *  window, the person, a room), the Mac is asleep, or its AI answers all at once. */
  const signsOf = (job: Going): number | undefined =>
    !job.end && job.run && job.lively && job.calls === 0 && world.awake ? job.signs : undefined

  let listening: (() => void) | undefined
  /** Counts the silence of every run while there is one, and of none otherwise. */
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

  /** Its AI has shown nothing of itself for so long that it has hung. Nothing of the job is lost or ended: that run
   *  of its AI is stopped, as one that broke is, and the job waits for its person, who carries on from where it was.
   *  A look of a promise waits for nobody: it is put down as a look that couldn't. */
  function stalled(job: Going) {
    job.quiet = { still: 0, seen: now() }
    if (job.kept.promise && job.asleep === undefined && floor.promise?.hung) {
      floor.promise.hung(job.id)
      if (job.end || !job.run) return // put down, and its run with it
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

  function briefing(job: Going, browser: string) {
    const me = store.get("me", "me")!
    const { currency } = store.get("limits", "limits")!
    const before = job.kept.after ? store.get("job", job.kept.after) : undefined
    const done = store.list("step", job.id).filter(step => step.state === "done").map(step => step.words)
    return {
      name: me.name, pact: me.pact, at: now(), zone: Intl.DateTimeFormat().resolvedOptions().timeZone, currency, browser,
      likes: store.list("like").filter(like => like.circle === job.kept.circle).map(like => like.words), // a circle's stay in it
      ...(job.most && { most: written(job.most, currency) }),
      ...(before && { before: { wish: before.wish, result: before.result ?? "Nothing was written down." } }),
      ...(done.length && { soFar: done }),
      ...(job.kept.follows && { recipe: { name: job.kept.follows.name, steps: job.kept.follows.steps, ...(job.kept.follows.stuck && { stuck: job.kept.follows.stuck }), ...(o.theirs?.quoted(job.kept.follows.recipe) !== undefined && { quoted: o.theirs.quoted(job.kept.follows.recipe)! }) } }),
      ...(job.kept.asked && { asked: job.kept.asked }),
      ...(job.heard.length > 1 && { said: job.heard.slice(1) }), // the first is the wish
      ...(job.onCall && { onCall: true as const }),
      ...(job.kept.promise && floor.promise?.brief(job.id) !== undefined && { promise: floor.promise.brief(job.id)! }),
      ...(floor.promise?.watching?.(job) !== undefined && { watching: floor.promise.watching(job)! }),
      ...(floor.eyes?.brief(job.id) !== undefined && { eyes: floor.eyes.brief(job.id)! }),
    }
  }

  // ---------- A recipe without an AI ----------

  /** Where an exact recipe can't go on, an AI takes over, with what was done and where and why Pact stopped. */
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

  /** Something that matters went out, or may have. It can be heard of after the job ended, which then says so. */
  function wentOut(id: Id, one: Went) {
    keep(id, kept => {
      const before = wentWords(kept.state, kept.went, mine())
      kept.went = [...(kept.went ?? []), one]
      const now = wentWords(kept.state, kept.went, mine())
      if (!now) return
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
      const words = visible(hideText((news.words ?? "").trim())).slice(0, 20_000)
      if (!words.trim()) return end(job, "failed", "gate", "The AI stopped without saying why.", { again: "Try again" })
      return askInstead(job, words)
    }
    o.ais.heard(brain.id, news)
    stopRun(job)
    // a look of a promise doesn't wait for anybody: it is written down as a look that couldn't, and tried again later
    if (news.is === "limit" && job.kept.promise && job.asleep === undefined && floor.promise?.limit) return floor.promise.limit(job.id, atLimit(brain.name, news.until, now()), news.until)
    job.ai = news.is === "limit" ? { line: atLimit(brain.name, news.until, now()), carry: true, auto: news.until !== undefined && news.until > now(), brain: brain.id, look: true }
      : news.is === "signed out" ? { line: `${brain.name} is signed out`, carry: true, brain: brain.id, look: true }
        : { line: `${brain.name} stopped working`, carry: true, brain: brain.id }
    if (news.is === "broken") say(job, hideText(news.words).slice(0, 500), "pact")
    offer(job, brain)
    save(job)
  }

  /** Only finish finishes a job. One that stops talking has asked something: its words are shown, and the person answers. */
  function askInstead(job: Going, words: string) {
    stopRun(job)
    say(job, words, "pact")
    job.kept.asked = words
    if (job.said.length) return void start(job) // they have said something it hasn't heard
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
      void start(job) // with what was done so far, and what they answered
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

  /** An AI can be used again: whoever waits for it, and can go on by itself, does. */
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
        // it waits for them, and no longer says what isn't so
        job.ai = { line: `${nameOf(id)} is ready again`, carry: true }
        save(job)
      }
    }
  })

  const nameOf = (id: string) => o.ais.list().find(ai => ai.id === id)?.name ?? "Your AI"

  /** Switching one off stops it at once. Its jobs wait. */
  const offSwitch = o.ais.onOff(id => {
    for (const job of jobs.values()) {
      if (job.brain !== id && job.ai?.brain !== id) continue
      // what it began is not finished, as after a pause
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
      world.awake = news.awake
      if (news.awake) woken = false // the next time it sleeps, it is woken again
      setLocked(news.locked)
      if (news.awake) for (const job of jobs.values()) expire(job) // timers stand still while it sleeps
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
    } else if (news.told === "covered") {
      if (news.covered) covered.add(news.window)
      else covered.delete(news.window)
      const job = jobs.get(owners.get(news.window) ?? "")
      if (job) save(job)
    } else if (news.told === "front") stage.front(news.window)
    else if (news.told === "gone") gone(news.window)
    else if (news.told === "opened") opened(news.window)
  }
  const offTold = hands.onTold(told)
  const offHere = hands.onHere(here => {
    Object.assign(world, { awake: true, see: true, click: true })
    woken = false
    setLocked(false)
    watched = ""
    covered.clear() // new hands tell it again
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

  // ---------- A new job, and one from before ----------

  function going(id: Id, kept: JobKept, grant: Id, until: number, most?: Money): Going {
    const job: Going = {
      id, grant, kept, until, ...(most && { most }), you: false, taken: { n: 0, why: "taken" }, seenTaken: 0, said: [], heard: [kept.wish], filled: [], notices: [],
      declined: new Set(), did: new Map(), windows: [], bundles: new Map(), changed: 0, usable: 0, moved: ++ticks, skip: [], nudged: false,
      generation: 0, signs: 0, calls: 0, lively: false, quiet: { still: 0, seen: 0 }, starting: false, cut: new AbortController(), queue: Promise.resolve(), wake: new Set(),
    }
    jobs.set(id, job)
    return job
  }

  /** promise: it is one. until: how long its record takes entries. asleep: it starts between looks, with this line. */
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
    if (putBack) say(job, "Your limits had been changed outside Pact, so it went back to the ones you signed.", "pact")
    if (following) job.filled = Object.values(following.filled)
    if (promise?.asleep !== undefined) job.asleep = promise.asleep
    save(job)
    if (job.asleep !== undefined) {
      // its first look is still to come, and an AI reads its recipe then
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
      if (onCall) job.onCall = true // before the AI is briefed
      void start(job)
    }
    return id
  }

  /** After a restart: it waits to be carried on, and what may have happened is written as that. */
  function restore(kept: JobKept) {
    const state = record.state(kept.id)
    // cut off between writing that it ended and noting it in the list
    const closed = record.entries(kept.id).map(entry => entry.event.body).find(body => body.kind === "pact.closed")
    if (closed?.kind === "pact.closed") {
      const outcome = closed.outcome === "done" || closed.outcome === "stopped" ? closed.outcome : closed.outcome === "expired" ? "stopped" : "failed"
      const line = wentWords(outcome, kept.went, mine()) ?? { done: "Done", ...NOT_DONE }[outcome]
      return store.put("job", kept.id, { ...kept, state: outcome, line, ended: kept.ended ?? now() }, kept.id)
    }
    const grant = state.grants[kept.grant ?? ""] ?? Object.values(state.grants)[0]
    if (!grant) throw new Error("no grant")
    const job = going(kept.id, kept, grant.id, grant.until, grant.most)
    job.you = state.control === "person"
    job.heard.push(...store.list("message", job.id).filter(message => message.about === "steer" || message.about === "answer").map(message => message.words))
    // a promise goes on by itself: a look that was cut off is done again when its heartbeat finds it due
    if (job.kept.promise) {
      job.asleep = job.kept.promise.asleep ? job.kept.line : "Waiting for its look"
      job.kept.promise = { ...job.kept.promise, asleep: true }
    }
    else job.ai = { line: "Pact was restarted. Carry on when you're ready", carry: true }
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
    if (now() >= job.until) expire(job)
    else arm(job)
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
    if (job) expire(job)
    if (job && !job.end) return job
    throw new Sorry(store.get("job", id as string) ? "That job has ended." : "Pact doesn't know that job.")
  }

  /** Goes on with a job that waits for its AI, or that was cut off. */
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
    job.declined.clear() // they brought it up
    say(job, words, "you", "steer", spoken)
    try {
      record.write(job.id, "person", { kind: "steer.given", words: store.keep(words, job.id) })
    } finally {
      // a yes or no, and a step of their own: they have said something else instead
      questions.withdraw(job.id, "steered", question => question.kind !== "open" && question.id !== job.offer)
      save(job)
    }
  }

  /** from: the paired browser that answers, which signed its yes itself. */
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

  const handlers: Pick<Handlers, "ask" | "say" | "answer" | "take" | "back" | "stop" | "carryOn" | "show" | "screen"> = {
    async screen({ job: id, on }) {
      const job = live(id)
      if (typeof on !== "boolean") throw sorry()
      if (!job.you || o.friend?.(job.id) !== undefined) throw new Sorry("Take over first.")
      if (on && world.locked) throw new Sorry("Your Mac is locked.")
      if (on === (job.whole === true)) return
      if (on) {
        job.whole = true
        note(job, "You looked at and used your whole screen")
      } else delete job.whole
      save(job)
    },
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
      // what goes on from a room's job is that room's too, while it is on
      if (kept && over(kept.state)) return { job: create({ words: said, after: id, ...(kept.room !== undefined && !o.mayWork?.(kept.room) && { room: kept.room }) }) }
      const job = live(id)
      const question = questions.of(job.id)
      if (question?.kind === "open") return answer({ question: question.id, words: said })
      // a promise is steered in its parts: its own file reads the words, and passes on what is no part
      if (job.kept.promise && floor.promise?.steer) return void await floor.promise.steer(job.id, said)
      steer(job, said)
      if (job.ai?.carry) void carryOn(job) // words to a job that waits for "Carry on" carry it on
    },
    async answer(details) { answer(details) },
    async take({ job }) { take(live(job), "chose") },
    async back({ job }) { handBack(live(job)) },
    async stop({ job }) {
      const id = text(job, 100)
      const left = unwritten.get(id)
      if (left) writeDown(id, left.outcome, left.write)
      else if (jobs.has(id)) end(jobs.get(id)!, "stopped", "person")
      else if (!store.get("job", id)) throw new Sorry("Pact doesn't know that job.")
      const still = unwritten.get(id)
      if (still) throw new Sorry(`Stopped. Pact couldn't write it down, because ${because(still.error)}.`)
    },
    async carryOn({ job }) { await carryOn(live(job)) },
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

  /** The second yes, or no, of the one the person trusts. Their browser signed it. */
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
    record, store, hands, now, questions, stage, later: o.later, closing: () => closing, free, save, until, wake, take, end, claim, gone,
    several: undefined as undefined | ((job: Id, tool: string, details: unknown, signal: AbortSignal) => Promise<Got>), // 0.4: the tools split and parts
    theirWindow: undefined as undefined | ((job: Id, details: unknown, signal: AbortSignal) => Promise<Got>), // 0.3: the tool their_window
    job: (id: Id) => jobs.get(id),
    paused: () => paused,
    own: (address: string) => o.own?.(address) ?? false,
    limits: () => store.get("limits", "limits")!,
    spent(): number | null {
      const paid = floor.paid()
      return paid === null ? null : paid + (o.held?.() ?? 0)
    },
    /** What is paid this month, without what a yes to a share holds. */
    paid(): number | null {
      if (o.till?.active()) return o.till.total() // over all their Macs, or null where it isn't known
      const month = new Date(now())
      month.setDate(1)
      month.setHours(0, 0, 0, 0)
      return record.spent(store.get("limits", "limits")!.currency, month.getTime())
    },
    eyes: undefined as EyesHooks | undefined, // a room keeping an eye out: the list a job is given, and its one tool
    promise: undefined as PromiseHooks | undefined, // a promise's own file: what a look is told, and how one ends
    part: undefined as PartHooks | undefined, // 0.4: what a part of somebody else's job is told, may use, and hands in
    allow: o.allow,
    till: () => o.till?.active() ? o.till : undefined, // one limit over their own Macs, where there is more than this one
    firstRun: (job: Going) => o.theirs?.firstRun(job.kept.recipe) ?? false, // someone else's recipe that hasn't worked here yet
    owner: (window: number) => owners.get(window),
    changes: () => changes,
    locked() {
      const was = world.locked
      world.locked = true
      if (!was) for (const listen of lockings) listen()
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
    if (kept.apart) continue // a share: its own file takes it up
    const marked = (["stopped", "done", "failed"] as const).find(outcome => existsSync(mark(kept.id, outcome)))
    if (over(kept.state) && !marked) continue
    try {
      restore(kept)
      // it ended before Pact was closed, and that couldn't be written then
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
    /** 0.4: who answers the tools split and parts of a job's AI. */
    several(answer: NonNullable<typeof floor.several>) { floor.several = answer },
    /** 0.3: who answers the tool their_window of a job's AI. */
    theirWindow(answer: NonNullable<typeof floor.theirWindow>) { floor.theirWindow = answer },
    /** 0.4: parts of other people's jobs. A part is a job of its own here, with a grant that carries `part`. */
    parts(hooks: PartHooks) { floor.part = hooks },
    /** Pact's own words in a job's chat, if it hasn't ended. */
    tell(id: Id, words: string) { const job = jobs.get(id); if (job && !job.end) say(job, words, "pact") },
    /** A room keeping an eye out: its own file. */
    eyes(hooks: EyesHooks) { floor.eyes = hooks },
    /** A promise's own file. */
    promises(hooks: PromiseHooks) { floor.promise = hooks },
    /** A job that is a promise from its first entry. asleep: its first look is still to come. */
    startPromise: (ask: Commands["ask"][0], promise: { what: string; until: number; asleep?: string; circle?: Id }): Id =>
      create(ask, ask.recipe === undefined || !o.recipes ? undefined : o.recipes.ready(ask.recipe, ask.blanks), undefined, undefined, promise),
    /** Between two looks: its AI is let go, its windows are free for other jobs, and nothing of it is busy. */
    sleep(id: Id, line: string, next?: number) {
      const job = jobs.get(id)
      if (!job || job.end) return
      job.asleep = line
      job.kept.promise = { what: job.kept.promise?.what ?? job.kept.title, asleep: true, ...(next !== undefined && { next }) }
      job.taken = { n: job.taken.n + 1, why: "taken" } // what a look had begun is never finished after it
      questions.withdraw(job.id, "moot", question => !stays(job, question))
      stopRun(job)
      for (const window of job.windows) owners.delete(window)
      job.windows = []
      delete job.ai
      delete job.say
      delete job.held
      delete job.waiting
      save(job)
      windows()
      stage.change()
    },
    /** A look begins: an ordinary run of its AI, which waits its turn for a window like any job. */
    look(id: Id): boolean {
      const job = jobs.get(id)
      if (!job || job.end || job.asleep === undefined) return false
      delete job.asleep
      job.kept.promise = { what: job.kept.promise?.what ?? job.kept.title }
      job.skip = []
      job.say = "Looking"
      save(job)
      void start(job)
      return true
    },
    /** Whether a promise is between looks, is at one, or has no job that goes. */
    resting: (id: Id): boolean | undefined => { const job = jobs.get(id); return job && !job.end ? job.asleep !== undefined : undefined },
    /** When its record ends, by the grant it has now. Nothing: no such job goes. */
    ends: (id: Id): number | undefined => { const job = jobs.get(id); return job && !job.end ? job.until : undefined },
    /** Its line while it sleeps, such as when it looks next. */
    sleepLine(id: Id, line: string, next?: number) {
      const job = jobs.get(id)
      if (!job || job.end || job.asleep === undefined) return
      job.asleep = line
      job.kept.promise = { what: job.kept.promise?.what ?? job.kept.title, asleep: true, ...(next !== undefined && { next }) }
      save(job)
    },
    /** A promise's budget or date, changed by its person: the grant it had is ended and a fresh one given, both signed
     *  by them. Everything it does from here on is under the new one. until: the end of the fresh grant, and so of the
     *  job, where its date moved: the job ends then and not when the grant before would have. */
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
    /** What its person wrote to a promise. toAi: it is for the next look's AI too, and signed as steering. */
    promiseSaid(id: Id, words: string, toAi: boolean) {
      const job = jobs.get(id)
      if (!job || job.end) return
      if (toAi) return steer(job, words)
      say(job, words, "you")
      save(job)
    },
    /** A promise that was started in a room asks a shared job of that room about a purchase: it is that room's job from here on. */
    inRoom(id: Id, room: Id) {
      const job = jobs.get(id)
      if (!job || job.end) return
      job.kept.room = room
      save(job)
    },
    /** How a promise ended is in its record already. This closes the job that carried it. */
    endPromise(id: Id, outcome: Outcome, by: "person" | "gate", result: string) { const job = jobs.get(id); if (job) end(job, outcome, by, result) },
    startPart: (part: PartOf, words: string): Id => create({ words }, undefined, undefined, part),
    endPart(id: Id, outcome: Outcome, result?: string) { const job = jobs.get(id); if (job) end(job, outcome, "gate", result) },
    /** 0.4: for a share's own small job: the questions, and what is paid this month without what shares hold. */
    desk: { questions, paid: () => floor.paid() },
    /** Something happened in a room: its jobs look again. */
    roomChanged: (room: Id) => { for (const job of jobs.values()) if (job.kept.room === room) wake(job) },
    act: actor.act,
    secondYes: actor.secondYes,
    use: (job: Id): Use => use(job),
    /** The processes of the AIs that are running, for This Mac. */
    pids: (): number[] => [...jobs.values()].flatMap(job => job.run?.pid ?? []),
    /** The window a job that hasn't ended is working in. */
    window: (job: Id) => jobs.get(job)?.windows.at(-1),
    /** Whether they took that job over to unlock the Mac, and it is still locked. */
    unlocking: (job: Id) => { const going = jobs.get(job); return !!going && unlocking(going) },
    /** Whether they have switched that job to the whole screen, and still have it, or show it to a friend there. */
    whole: (job: Id) => { const going = jobs.get(job); return !!going && (whole(going) || shown(going)) },
    /** One step for what they did alone while they have the window, such as copying from their Mac. */
    note(job: Id, words: string) { const going = jobs.get(job); if (going?.you && !going.end) note(going, words) },
    /** What a window is shown of that job may be another picture now, as when a friend is shown the whole screen. */
    showsAnew(job: Id) { const going = jobs.get(job); if (going) tellUnlocking(going) },
    /** That, or the whole screen, may have changed for a job. */
    onUnlocking(listen: (job: Id) => void) { unlockings.add(listen); return () => { unlockings.delete(listen) } },
    /** Whether the Mac is locked, and when that changes: for its person's own look at the whole screen with no job. */
    locked: () => world.locked,
    onLocked(listen: () => void) { lockings.add(listen); return () => { lockings.delete(listen) } },
    /** What was said on a call: as `say`, and the AI is told that a word may be wrong. Without a job, a new one. */
    async spoke(id: Id | undefined, words: string): Promise<{ job: Id } | void> {
      const kept = id === undefined ? undefined : store.get("job", id)
      if (id === undefined || !kept || over(kept.state)) {
        return { job: create({ words, ...(kept && { after: id }) }, undefined, true) }
      }
      const job = live(id)
      const said = hideText(theirWords(words).trim())
      if (questions.of(job.id)?.kind === "open") return handlers.say({ job: id, words })
      steer(job, said, true)
      if (job.ai?.carry) void carryOn(job)
    },
    /** Whether they are typing something private into the job's window. */
    typing: (job: Id) => jobs.get(job)?.you === true && jobs.get(job)!.kept.theirs !== undefined,
    /** Whether the person has that job's window. */
    holds: (job: Id) => jobs.get(job)?.you === true,
    keep,
    /** What an ended job still had under way has finished. */
    async settled(job: Id) { await finishing.get(job)?.catch(() => {}) },
    /** Another window is now the one a job works in. */
    onWindow(listen: (job: Id, window: number) => void) { windowed.add(listen); return () => { windowed.delete(listen) } },
    onEnded(listen: (job: Id, outcome: Outcome) => void) { ended.add(listen); return () => { ended.delete(listen) } },
    /** The service is stopping: nothing ends, everything under way is let go. */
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
      clearStills(Infinity)
      for (const job of jobs.values()) {
        job.expiry?.()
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
