import type { Every } from "../../engine/src/promise.ts"
import type { Cursor } from "./hand.ts"
import type { Blank, Entry, Event, Kind, Limits, Money, Private, Recipe, RecipeStep, Result, RoomBody, Rule, Why } from "../../engine/src/types.ts"
import type { PartAsk, PartResult } from "./parts.ts"
import type { RecipeRuns, RunHow } from "./recipe-runs.ts"
import type { TheirsLine } from "./shared-recipes.ts"
export type { Why }

export type Box = [x: number, y: number, w: number, h: number] // from 0 to 1 of the window it is in

export type JobState =
  | "working"
  | "asking"
  | "yours"
  | "waiting"
  | "done" | "stopped" | "failed"

export type JobLine = {
  id: string
  title: string
  line: string
  state: JobState
  carry?: boolean
  app?: { name: string; icon?: string }
  picture?: string
  cents?: number
  currency?: string
  started: number
  ended?: number
  room?: string
  from?: { name: string; how: RunHow; recipe?: string }
  promise?: { what: string; asleep?: true; next?: number; paused?: true; does?: true; last?: number }
  on?: On
  closes?: true // something it opened is still open
}

/** On another Mac of the person. The id of such a job or question is that Mac's id here, "@", and its id there. away: as it was last known. */
export type On = { mac: string; name: string; away?: true }

export type PartLine = { id: string; n: number; title: string; state: "waiting" | "open" | "working" | "checking" | "right" | "used" | "disputed" | "stuck"
  minutes: number; who?: string; mac?: string; ai?: string; found?: number; of?: number; after: number[]; from?: number; for?: string; own?: string[]; checks: { by: string; how: "form" | "looked" | "read" | "person"; right: boolean; why?: string; ai?: string; at?: number }[]; note?: string; times: { taken?: number; done?: number; used?: number }
  done?: string }
export type WorkList = { id: string; room?: string; job?: string; asker: string; title: string; parts: PartLine[]; state: "draft" | "going" | "done" | "stopped"; you: "asker" | "asked" | "helping" | "no"; helpers: string[]
  asks?: Record<string, PartAsk & { mentions: string[] }>
  stuck?: { part: string; words: string }
  sign?: { log: string; circle: string; made?: object } }
export type Share = { step: string; from: string; to: string; cents: number; currency: string; paid: boolean }

export type PlanStep = { words: string; state: "done" | "doing" | "next"; who: "pact" | "you" }

export type Step = {
  id: string
  words: string
  why?: string
  who: "pact" | "you" | "friend"
  at: number
  state: "doing" | "asked" | Result | "refused"
  reason?: string
  app?: string
  site?: string
  spot?: Box
  second?: number
  /** After they handed back: everything private was covered, and then Pact looked. */
  covers?: true
}

export type Message = {
  id: string; from: "you" | "pact"; words: string; at: number; about?: "steer" | "answer" | "result"
  spoken?: true
}

export type Parts = {
  sum?: string
  orMore?: boolean
  own?: number
  place?: number
  to?: number[]
  found?: number[]
}

export type Question = {
  id: string
  job: string
  jobTitle: string
  kind: "yes" | "open" | "yours" | "second" | "room" | "help" | "own" | "leaves"
  shows?: string
  money?: Money
  title: string
  lines: string[]
  yes: string
  no: string
  choices?: string[]
  parts?: Parts
  ahead?: string
  private?: Private
  waiting?: true
  spot?: Box
  keep?: Box[]
  at: number
  sign?: { log: string; action: string; asked: string; over?: true }
  entry?: Entry
  on?: On
}

export type Recording = {
  url: string
  from: number // where it begins, in seconds over all of them
  started: number
  seconds: number
  bytes: number
  small?: number // the bytes of its smaller copy
  file: string
  ended?: "disk" | "sleep" | "turned off" | "cut"
  whole?: true // the job's one video, with its call, Pact and the steps in the picture
}

/** One piece of a finished job's result, composed by its AI. A button is only its label: what a press sends is made from what is shown. */
export type Block =
  | { is: "choices"; title?: string; options: { name: string; about?: string; price?: string; more?: string[]; url?: string; best?: string; button?: string }[] }
  | { is: "answer"; of?: string; value: string; more?: string }
  | { is: "compare"; title?: string; columns: { name: string; number?: true }[]; rows: { cells: string[]; best?: string }[] }
  | { is: "chart"; title?: string; as: "line" | "bars"; before?: string; after?: string; points: { at: string; value: number }[]; more?: string }
  | { is: "receipt"; state: string; rows: { name: string; value: string }[] }
  | { is: "list"; title?: string; items: { title: string; about?: string; from?: string; url?: string; button?: string }[] }
  | { is: "words"; words: string }
  | { is: "buttons"; buttons: string[] }

export type Found = { at: number; from?: { name: string; url?: string }[]; blocks: Block[] }

export type Job = JobLine & {
  wish: string
  ai: string
  control: "pact" | "you" | "friend"
  resumes?: number // ms since 1970 when Pact carries on by itself, while it counts down to that
  unlocking?: true
  desktop?: true // it has the Mac's desktop
  queued?: true // another job has the Mac's desktop, and this one waits its turn
  plan: PlanStep[]
  goal?: string
  path?: Walk[]
  met?: Met[]
  steps: Step[]
  chat: Message[]
  questions: Question[]
  result?: string
  found?: Found
  went?: string // what Pact itself knows was paid or sent, which "found" can't leave out
  making?: { share?: number } // its one video is being made, or waits for the call to end
  list?: WorkList
  part?: { for: string; room?: string; sent?: string }
  recordings: Recording[]
  why: Why[]
  labels: { allowed: "enforced" | "not controlled"; happened: "claimed" | "witnessed" | "disputed" }
  proof: { entries: number; ok: boolean; problem?: string }
  recipe?: string
  offer?: boolean
  look?: boolean
  again?: "Try again" | "Start again" | "Start this again outside the shared job"
  used?: { in: number; out: number; cached: number }
}

export type Ai = {
  id: string
  name: string
  about: string
  state: "in use" | "ready" | "not asked" | "signed out" | "at its limit" | "off" | "not here"
  local: boolean
  note?: string
  get?: string
  models?: string[]
  model?: string
  plan?: { used: number; until?: number } // used: from 0 to 1
}

export type Switches = { see: boolean; click: boolean; mic?: boolean }

export type Me = {
  name: string
  avatar: Kind
  pact: string
  setUp: "avatar" | "ai" | "switches" | "floating" | "done"
  switches: Switches
  login?: boolean
  paused: boolean
  print: string
  currency: string
  mac: { id: string; name: string; awake: boolean; hands: boolean; mouse?: true; version?: string; newer?: string; updates?: true }
  you: "mine" | "friend" | "second"
  lost?: string
}

// mac: another Mac of the person, said by that Mac when it was paired and never changed afterwards
export type Browser = { id: string; name: string; what: "mine" | "friend" | "second"; mac?: true; of?: string; here: boolean; seen: number; paired?: number; by?: "account";
  called?: string; job?: string; may?: "watch" | "control"; until?: number }

export type Figure = { all: number; pact: number }
export type Machine = {
  name: string
  cpu: Figure // 0 to 1
  gpu: Figure | null
  memory: Figure & { total: number } // bytes
  storage: Figure & { total: number; free: number }
  kept: { what: "recordings" | "history" | "files" | "recipes" | "ai"; bytes: number; items: { id: string; name: string; at: number; bytes: number }[] }[]
}

export type TaskPart = "when" | "often" | "how" | "budget"
export type TaskOption = { say: string; by?: number; first?: number; every?: Every; cents?: number }
export type TaskAsk = { part: TaskPart; label: string; options: [TaskOption, TaskOption, TaskOption]; filled?: true }
export type TaskPick = { part: TaskPart; label: string; shown: string[]; took?: string; skipped?: true }
/** What a button did when Pact pressed it: it only opened the next step, or it did the thing. */
export type Pressed = { id: string; name: string; where: string; did: "opens" | "acts"; at: number; on?: On }
export type Learning = { id: string; words: string; from: string; on?: On }

export type Settings = {
  theme: "light" | "dark" | "system"
  stillness: boolean
  largerText: boolean
  readAloud: boolean
  record: boolean
  offerRecipes: boolean
  displayOn?: boolean // never chosen: on while a promise is open, on mains power, so that the Mac doesn't lock by itself
  floating?: boolean // never chosen: shown
  floatingAt?: [x: number, y: number] // its middle, in shares of what the menu bar and the Dock leave free. Never moved: the top, in the middle
  floatingKeys?: string // "alt+space", pressed anywhere on this Mac
}

export type Caption = { id: string; who: string; name: string; pact?: true; words: string; at: number; draft?: true; aside?: true } // aside: it wasn't said to Pact, which did nothing with it
export type Call = {
  id: string; since: number; job?: string; room?: string; language: string
  on: string
  there?: { mac: string; name: string } // the other Mac of the person that it goes on at
  state: "starting" | "listening" | "heard" | "thinking" | "speaking" | "away"
  muted: boolean; hold: boolean; talking: boolean
  captions: Caption[]
  recording: boolean
  ends?: number // ms since 1970 when it ends by itself, as its job is over and nobody has said more
  note?: string
  word?: { question: string; word: string }
  heard?: { question: string; until: number }
  people?: { id: string; name: string; on: boolean; voice: number; pact: number }[]
} | null
export type RoomCall = { people: NonNullable<NonNullable<Call>["people"]>; recording: boolean } | null
export type Hearing = { language: string; state: "ready" | "download" | "downloading" | "none"; bytes?: number; done?: number }
export type Voices = {
  hears: Hearing[]; speaks: { language: string; voice: string | null; better: boolean }[]
  old?: true
  speed: 0.8 | 1 | 1.25 | 1.5; hold: boolean; spoken?: { cents: number; also: ("book" | "send" | "delete" | "share" | "sign_in")[] }
}
export type CallFile = { url: string; started: number; seconds: number; bytes: number; file: string; films: { from: number; started: number; seconds: number }[] }

export type Draft = { about: string; needs: Recipe["needs"]; blanks: Blank[]; steps: RecipeStep[]; note?: string; cannot?: string }
export type RecipeLine = { id: string; name: string; about: string; kind: "steps" | "exact"; worked: number; failed: number; needs: Recipe["needs"]; avatar: Kind; runs: RecipeRuns; unfinished?: true; on?: On; places?: string[]; task?: string }
/** In the list, `title` is what the row is called and `words` one line under it. Read by its id, an entry has its words whole and a title only if it was given one. */
export type Like = { id: string; words: string; at: number; from?: string; circle?: string; title?: string; where?: string; noted?: true; job?: string; long?: true; on?: On; task?: string; keep?: true; aside?: "replaced" | "unused"; seen?: number; helped?: number }
export type Stopped = { at: number; job: string; jobTitle: string; words: string }

export type Stage = {
  job: string
  window: number
  avatar: { at: "home" | "out"; spot?: Box; used?: true; mood: "resting" | "working" | "asking" | "eyes shut" | "pleased" }
  line: string
  bar: { words: string; why?: string } | null
  control: "pact" | "you" | "friend"
  frame?: Box // a job that keeps to one window: where that window is, in shares of the display. Every spot is then in shares of the window
  resumes?: number // as a job's: when Pact carries on by itself
  question?: Question
  recording: boolean
  call?: "listening" | "speaking"
} | null

export type Person = { id: string; name: string; avatar: Kind; pact: string; you?: true; here: boolean; macs: number; beside?: string }
export type RoomLine = { id: string; circle: string; title: string; people: number; state: "asked" | "in" | "over" }
export type ChatLine = { id: string; at: number; who?: string; words?: string; pact?: true; job?: { room: string; title: string; is: "started" | "ended" } }
export type CircleChat = { circle: string; lines: ChatLine[]; more: boolean; unseen: number; mute: boolean; pact: boolean; pactName: string; answering?: true }
export type Circle = {
  id: string; name: string; people: Person[]; starter: string
  rule?: Exclude<Rule, { by: "own" }>
  asks?: { id: string; name: string; words: string[]; by?: string; mail?: string; note?: string }[]
  invites: { id: string; until: number; note?: string }[]; rooms: RoomLine[]; note?: string; shows: "plain" | "words"
  brought?: { circle: string; code: string; by: string }
  wishes?: { id: string; by: string }[]
  wished?: { person: string; from: string }
  myMacs?: { id: string; you?: true }[]
  chat?: { unseen: number; mute?: true; by?: string[]; job?: true; at?: number }
  mailed?: { id: string; to: string; until: number; accepted?: true }[]
}

export type Joining = { id: string; words?: string[]; waiting?: string; note?: string; rule?: { by: "all" | "most" } | { by: "leader"; leader: string } }

export type Trouble = { words: string; goOn?: true; proof?: true }
export type GroupQuestion = {
  step: string; by: string; title: string; lines: string[]; answers: Record<string, boolean>; without: string[]; need: number; of: number; until: number; you?: boolean
  sign: { log: string; asked: string; circle: string; seen: { n: number; head: string }; me: string; done?: string }; state: "waiting" | "yes" | "no" | "late" | "ended" | "begun" | "done" | "failed" | "unknown"
  checked: Record<string, "right" | "wrong">
  why?: "changed" | "withdrawn" | "left"
  disputed?: true
  gone?: string[]
  early?: true
  late?: number
  lateAt?: number
}
export type Room = Omit<RoomLine, "people"> & {
  rule: Rule; opener: string; until: number; people: (Person & { state: "asked" | "in" | "left" })[]
  steps: GroupQuestion[]; chat: { id: string; who: string; words: string; at: number }[]; trouble?: Trouble
  mine: { jobs: JobLine[]; shares: Record<string, { may: "watch" | "control"; until: number }>; hand?: string }
  lists: WorkList[]; shares: Share[]; most?: Money; usedCents: number
  sign?: { seen: { n: number; head: string }; devices: string[]; keys?: string[] }
}

export type Macs = { role: "main" | "other"; here?: boolean; joining?: { words?: string[]; note?: string }; missing?: string; both?: { name: string; picked?: true } }

export type MacHas = { recipes: string[]; apps: string[]; sites: string[] }
/** What a Mac says of itself to the person's other Macs. meet: where a browser that is paired with it finds it. */
/** The Pact a Mac runs. newer: one it found to be out. updates: it can update itself. at, said: how its update goes. */
export type MacPact = { version: string; newer?: string; updates?: true; at?: NonNullable<UpdateView["at"]>; said?: string }
/** on: its display stays on. promises: never chosen there, so a promise that is open keeps it on. */
export type MacDisplay = { on: boolean; promises?: true }
/** Whether a Mac is paused, and when that was last said. Of two, the later one counts, wherever it was said. */
export type Pause = { on: boolean; at: number }
/** What a Mac says of its own key: the number of it, and whether it is paused. */
export type MacStamp = Pause & { print: string }
/** pauses: what this Mac knows was last said of each of the person's Macs, by its meeting point. */
export type MacCard = { display?: MacDisplay; login?: boolean; name: string; awake: boolean; locked: boolean; hands: boolean; has: MacHas; meet?: string; pact?: MacPact; stamp?: MacStamp; pauses?: Record<string, Pause>; jobs: JobLine[]; asks: Question[] }
/** here: the Mac this window is on. asleep: within reach, and its screen is asleep. away: out of reach, or Pact isn't open there. */
export type MacLine = { display?: MacDisplay; login?: boolean; id: string; name: string; main?: true; here?: true; reach: "here" | "asleep" | "away"; locked?: true; paired?: number; running: number; has: MacHas; meet?: string; pact?: MacPact; stamp?: MacStamp; paused?: true; jobs: JobLine[]; asks: Question[] }
/** watch: nothing now. A Mac whose Pact is older takes the rest only with it. */
export type ForMac = {
  asks: { id: number; do: string; with: unknown }[]; watch: []
  pauses?: Record<string, Pause>
  revoked?: RevokedMac[]
  off?: { account: boolean } // this Mac is revoked. account: the main Mac knows it by the account
}
/** back: it is let in again as soon as it is on. code: it isn't on the account, so it comes back with a code. */
export type RevokedMac = { meet: string; name: string; at: number; print?: string; back?: true; code?: true }

/** One Mac in the person's passport. code: it isn't on the account, so revoked it only leaves. waits: what was said while it was off, done when it is back. */
export type Stamp = { id: string; name: string; self?: true; main?: true; print?: string; paused?: true; waits?: "pause" | "resume"; reach: MacLine["reach"]; running: number; code?: true }

export type Sharing = {
  room: string
  gave: Record<string, { watch: boolean; control: boolean; until: number; says: string; changed?: string }>
  got: Record<string, { may: "watch" | "control"; until: number }>
  hand?: { who: string; pact: boolean }
  signs: Record<string, { line: string; mood: "working" | "waiting" | "yours" | "resting"; recording: boolean }>
  recording: string[]
  keeps: boolean
}

/** One thing a run met in what Pact knows, in the order it met them. given: it went along. helped: its AI said it did.
 *  new: this run found it out. */
export type Walk = { at: number; id: string; kind: "you" | "note" | "recipe" | "promise" | "button" | "place"; how: "given" | "helped" | "new" }
/** What those are called. One that was forgotten since is in no path. */
export type Met = { id: string; title: string; where?: string }
export type PromiseLook = { n: number; at: number; found: string; where?: string; price?: Money; trouble?: string; limit?: true; told?: true; missed?: number; path?: Walk[] }
export type PromiseLine = {
  places?: string[]; task?: string
  id: string; title: string; what: string; sentence: string; made: number
  by?: number; every?: Every; rhythm?: string; tell?: string; budget?: Money
  state: "open" | "looking" | "paused" | "kept" | "broken" | "released"
  last?: PromiseLook; next?: { at: number; why: string; clock?: string } // clock: the time of day it is on the Mac
  used?: number; looks: number; missed: number // used: absent until an AI has said how much
  news?: { at: number; words: string }; ended?: { at: number; why: string }; room?: string
  does?: true; from?: string; on?: On
}
export type PromiseNote = { at: number; words: string; by: "you" | "pact" | "room" | "tip" }
export type PromiseSighting = { at: number; found: string; where?: string; price?: Money; job: string; title: string; told?: true }
export type PromiseWhole = PromiseLine & { trail: PromiseLook[]; met?: Met[]; lowest?: { at: number; price: Money; where?: string }; notes?: PromiseNote[]; asked?: { at: number; words: string }; asking?: string; seen?: PromiseSighting[]
  proposed?: { sentence: string; first: number; clock: string }; linked?: PromiseLine[]; about?: { id: string; title: string }; sends?: string[] }
export type RoomPromise = {
  id: string; what: string; by?: number; rhythm?: string; state: PromiseLine["state"]
  last?: { at: number; found: string }; next?: number; ended?: number
}
export type RoomPromises = { mine: RoomPromise[]; theirs: { member: string; at: number; list: RoomPromise[] }[] }
export type Offer = {
  id: string; line: string; words: string; ask: string; is: "job" | "promise"; for: "me" | "room" | "either"
  state: "open" | "started"; started?: { for: "me" | "room"; job?: string; room?: string; promise?: string }
}
export type TipSent = { at: number; to: string; name: string; watch: string; words: string; where: string; price?: Money }
export type RoomEyes = {
  circle: string; ask: boolean; help: boolean
  shares: { promise: string; title: string; words: string }[]; kept: { promise: string; title: string; why: "off" | "words" }[]
  helpers: string[]; asking: { member: string; words: string[] }[]; sent: TipSent[]; total: number
}
export type EyesOfPromises = { rooms: { circle: string; name: string; helpers: number }[]; promises: Record<string, { words: string; own?: true; off?: true; worked: string }> }
export type PromiseParts = { what: string; by?: number; every?: Every; tell?: string; budgetCents?: number; first?: number }

export type { UpdateView } from "./update.ts"
import type { UpdateView } from "./update.ts"
export type Closing = { why: "update" | "quit"; at: number; sheet?: true; go?: true } | null

/** It says what the phone's notice says, and never what anybody wrote. */
export type MacNotice = { id: string; title: string; body?: string; thread: string; go: string; here: string[] }

export type Views = {
  joining: Joining[]
  me: Me
  now: { jobs: JobLine[]; asks: Question[] }
  recipes: RecipeLine[]
  limits: Limits & { usedCents: number; stopped: Stopped[]; secondName?: string; secondLeft?: true; offNames?: Record<string, string>
  }
  machine: Machine
  ais: Ai[]
  likes: Like[]
  settings: Settings
  learnings: { on: boolean; lines: Learning[]; buttons?: Pressed[] }
  suggestion: { id: string; parts: TaskAsk[] }
  helping: { mine: { minutes: number | null; keep: number }; always: { circle: string; person: string; until: number }[] }
  stage: Stage
  call: Call
  voices: Voices
  browsers: { list: Browser[]; whole?: true; asks?: { id: string; name: string; words: string[]; friend?: true }[]; push?: string; signer?: { person: string; device: string } } | null
  second: { push?: string; guest: string; asks: { id: string; at: number; entry: Entry; thing: string }[] } | null
  friends: { list: Friend[] }
  closing: Closing
  update: UpdateView
  macNews: { list: MacNotice[] }
  visit: Visit | null
  known: { list: Known[] } | null
  invites: { list: Invite[]; can?: true; mailAfter?: number; circles: { id: string; name: string }[]; currency: string; second?: string } | null
  asked: { list: Asked[]; can?: true } | null
  circles: Circle[]
  theirs: TheirsLine[]
  macs: Macs
  myMacs: { macs: MacLine[]; self: string } // self: the Mac that shows this
  allNow: { jobs: JobLine[]; asks: Question[] }
  forMac: ForMac | null
  stamps: { active: Stamp[]; revoked: RevokedMac[]; may: boolean } // may: whether this Mac may revoke the others
  promises: { open: PromiseLine[]; done: number; news: number }
  eyes: EyesOfPromises
  account: { name?: string; asked?: true; why?: string; with?: string; manage?: string; macs?: { meet: string; name: string; older?: true; off?: true }[] } | null // macs: the other Macs on the account that are there now. older: its Pact doesn't join by itself yet. off: it stays by itself until its person joins it
} & { [room: `room/${string}`]: Room } & { [circle: `circle/${string}`]: Circle } & { [chat: `chat/${string}`]: CircleChat | null } & { [job: `job/${string}`]: Job } & { [like: `like/${string}`]: Like | null } & { [recipe: `recipe/${string}`]: RecipeLine & Recipe & { last?: Record<string, string>; ran: JobLine[] } }
  & { [promise: `promise/${string}`]: PromiseWhole }
  & { [room: `roomPromises/${string}`]: RoomPromises }
  & { [offer: `offer/${string}`]: Offer | null }
  & { [eyes: `eyes/${string}`]: RoomEyes | null }
  & { [done: `promises/${string}`]: { list: PromiseLine[]; total: number } } // promises/<how many>
  & { [draft: `draft/${string}`]: Draft } // draft/<job>/steps or draft/<job>/exact
  & { [history: `history/${string}`]: { jobs: JobLine[]; total: number } } // history/<how many>/<search>
  & { [history: `allHistory/${string}`]: { jobs: JobLine[]; total: number; away?: string[] } } // as history/, over all the person's Macs. away: the Macs whose jobs are missing or old
  & { [on: `on/${string}`]: unknown } // on/<mac>/<view>: that view of another Mac of the person. null: that Mac can't show it
  & { [my: `my/${string}`]: unknown } // my/<view>: that view of this Mac alone, for another Mac of the person
  & { [sharing: `sharing/${string}`]: Sharing }
  & { [calls: `calls/${string}`]: CallFile[] }
  & { [call: `roomCall/${string}`]: RoomCall }

export type Finger = { tap: Spot; again?: true } | { hold: Spot } | { drag: Spot; to: Spot } | { scroll: Spot; by: Spot } | Moused // shares of the picture, from 0 to 1. by can be less than 0
/** A mouse as it moves, for the person's own browsers. lift and leave end what a press and a move began. */
export type Moused = { move: Spot; saw?: string } | { press: Spot; right?: true; times?: 1 | 2 | 3; with?: string } | { lift: Spot } | { leave: Spot }
export type Spot = [x: number, y: number]

export type FarNote = { words: string; at: number; title?: string; where?: string; noted?: true; task?: string; keep?: true; instead?: string[] }

export type Commands = {
  ask: [{ words: string; recipe?: string; blanks?: Record<string, string>; mostCents?: number; record?: boolean; after?: string; room?: string; mac?: string }, { job: string }] // mac: on that Mac, for this ask only
  say: [{ job: string; words: string }, { job: string } | void]
  answer: [{ question: string; yes?: boolean; words?: string; ahead?: boolean; spoken?: true; signed?: Event; shares?: { pays: string; cents: Record<string, number> } }, void]
  second: [{ ask: string; yes: boolean; signed: Event }, void]
  take: [{ job: string; signed?: Event }, void]
  touch: [{ job: string; picture: number; finger: Finger; signed?: Event }, { cursor?: Cursor } | void]
  keys: [{ job: string; back?: number; words?: string; key?: string; signed?: Event }, void] // key: "Return", or one key as the hands take it, in small letters: "escape", "cmd+shift+arrowleft", "f5"
  enter: [{ job: string; what: Private; words: string }, void]
  back: [{ job: string; signed?: Event }, void]
  unlock: [{ password: string; job?: string }, void] // job: the whole screen of another Mac, when it is for that one
  copy: [{ job: string }, { text: string }]
  paste: [{ job: string; text: string }, void]
  stop: [{ job: string; leave?: true }, void] // leave: what it opened stays open
  close: [{ job: string }, void]
  closing: [{ ask: "quit" } | { yes: boolean }, { why: "update" | "quit" } | void]
  /** `again` is the call a page was on when its line went: it goes on with that one, and starts no other. mac: the Mac that takes a call about no job yet. */
  call: [{ job?: string; hold?: boolean; room?: string; language?: string; again?: string; mac?: string }, { call: string }]
  onCall: [{ muted?: boolean; hold?: boolean; pressed?: boolean; interrupt?: true; talking?: boolean; notNow?: true }, void]
  hangUp: [Record<string, never>, void]
  voice: [{ speed?: Voices["speed"]; hold?: boolean; spoken?: Voices["spoken"] | null }, void]
  hearIn: [{ language: string; job?: string }, void] // job: one on the Mac that is to hear it
  live: [{ job: string; on: boolean }, void]
  carryOn: [{ job: string }, void]
  look: [Record<string, never>, void]
  pause: [{ on: boolean; at?: number }, void] // at: when it was said, if that was on another Mac
  stamp: [{ mac?: string; do: "pause" | "resume" } | { mac: string; do: "revoke" | "again" } | { do: "off" }, void] // no mac: all of them. again: by its meeting point. off: said to a main Mac by the one that takes its place
  resetPassport: [Record<string, never>, void]
  me: [Partial<Pick<Me, "name" | "avatar" | "pact" | "setUp">>, void]
  switch: [{ which: "see" | "click" | "mic" }, void]
  login: [{ on: boolean }, void]
  ai: [{ id: string; use: boolean; model?: string | null }, void]
  limits: [Partial<Omit<Limits, "second" | "spoken">> & { second?: Limits["second"] | null; spoken?: Limits["spoken"] | null }, void]
  settings: [Partial<Omit<Settings, "floatingAt" | "floatingKeys">> & { floatingAt?: [x: number, y: number] | null; floatingKeys?: string | null }, void]
  update: [({ to: string } | { later: true }) & { mac?: string }, void] // mac: on that Mac of the person
  newer: [Record<string, never>, void]
  like: [{ id?: string; words?: string | null; where?: string | null; title?: string | null; keep?: true }, void]
  suggest: [{ words?: string; tags?: { part: TaskPart; say: string }[]; skipped?: TaskPart[]; id?: string; warm?: true; stop?: true }, { parts: TaskAsk[] } | null]
  learn: [{ on?: boolean; remove?: string; clear?: true; picks?: TaskPick[]; job?: string }, void]
  saveRecipe: [{ job: string; kind: "steps" | "exact"; name: string }, { recipe: string; unfinished?: true }]
  changeRecipe: [{ id: string; name?: string; about?: string; remove?: true }, void]
  tidy: [{ what: Machine["kept"][number]["what"]; ids: string[] }, { bytes: number }]
  forget: [{ job: string; record?: boolean }, void]
  saveProof: [{ job: string; give?: true } | { room: string } | { room: string; list: string; results?: true }, { file: string; url?: string }] // give: for another Mac of the person, which fetches it and saves it there
  saveCopy: [{ into?: string }, { file: string }]
  show: [{ job: string; what: "recording" }, void]
  joinFilm: [{ job: string; small?: true; keep?: true }, { url?: string; bytes?: number; stamp?: string }] // keep: a copy of it goes beside them, and is shown in Finder. url: one file of all the job's recordings and the sound of its calls. None: they can't go into one as they are
  account: [{ in: true } | { out: true } | { code: string }, { link?: string }]
  door: [Record<string, never>, { address?: string }]
  code: [{ what: "mine"; home?: true } | { what: "friend"; job: string; may: "watch" | "control"; minutes: number; name?: string; keep?: true }, { code: string; until: number }]
  pair: [{ id: string; yes: boolean }, void]
  browser: [{ id: string; end: true }, void]
  give: [{ job: string; to: string }, void]
  keepShowing: [{ job: string; to: string; on: boolean }, void]
  showScreen: [{ job: string; to: string; on: boolean }, void]
  newCircle: [{ name: string; me: { name: string; avatar: Kind }; rule?: { by: "all" | "most" | "leader" } }, { circle: string }]
  invitePeople: [{ to?: string; circles?: string[]; second?: number }, { sent: { to: string; ok: boolean }[]; id?: string }]
  invitation: [{ id: string; back: true } | { id: string; let: boolean }, void]
  invite: [{ circle: string } | { circle: string; person: string; from: string }, { code: string; until: number; asked?: true }]
  friend: [{ id: string; remove: true }, void]
  letFriendIn: [{ friend: string; job: string; may: "watch" | "control"; minutes: number; keep?: true }, void]
  joinCircle: [{ code: string; me: { name: string; avatar: Kind } }, { id: string; words?: string[] }]
  stopJoining: [{ id: string }, void]
  comeIn: [{ id: string }, void]
  openRoom: [{ circle: string; words: string; people: string[]; rule?: Rule; minutes: number; after?: string; mostCents?: number }, { room: string }]
  room: [{ id: string } & ({ join: boolean } | { leave: true } | { close: true } | { remove: string } | { say: string }), void]
  vote: [{ room: string; step: string; yes: boolean; signed?: Event<RoomBody> }, void]
  check: [{ room: string; step: string; right: boolean; signed?: Event<RoomBody> }, void]
  letIn: [{ circle: string; id: string; yes: boolean }, void]
  circle: [{ id: string; name?: string; rule?: Exclude<Rule, { by: "own" }>; me?: { name?: string; avatar?: Kind }; shows?: Circle["shows"]; remove?: string; starter?: string; leave?: true; uninvite?: string; unmail?: string; lostMac?: string; phone?: { id: string; key: string }; wish?: { id: string; yes: boolean } }, void]
  chat: [{ circle: string; say?: string; seen?: true; mute?: boolean; pact?: boolean; before?: string }, { lines: ChatLine[]; more: boolean } | void]
  eyes: [{ circle: string; ask?: boolean; help?: boolean } | { promise: string; off?: boolean; words?: string | null }, void]
  promise: [PromiseParts & { recipe?: string; blanks?: Record<string, string>; room?: string; after?: string; see?: true; mac?: string },
    { promise?: string; sentence: string; first: number }]
  changePromise: [{ id: string; what?: string; by?: number | null; every?: Every; tell?: string | null; next?: number; pause?: boolean; release?: true; seen?: true; askAgain?: true; budgetCents?: number | null }, void]
  steerPromise: [{ id: string; words: string }, { changed: string[]; ask?: string; unread?: true; add?: true }]
  addPromise: [{ id: string; yes: boolean }, void]
  offer: [{ circle: string; stop?: true } | { job: string; stop?: true } | { id: string; no: true } | { id: string; yes: true; for?: "me" | "room"; see?: true } | { id: string; opened: string; for?: "room" },
    { sentence?: string; job?: string; promise?: string } | void]
  notices: [{ endpoint: string | null; keys?: { p256dh: string; auth: string } }, void]
  getHelp: [{ job: string; circle: string; people: string[] }, { room: string }]
  list: [{ list: string } & ({ send: true; signed?: Event } | { parts: ({ id: string } | (PartAsk & { after: number[]; from?: number; minutes: number; for?: string; own?: string[] }))[]; signed?: Event }
    | { use: string } | { mine: string } | { drop: string } | { stop: true }), void]
  help: [{ room: string; list: string; yes: boolean; minutes?: number | null; keep?: number; always?: number; signed?: Event }, void]
  checkPart: [{ room: string; list: string; part: string; right: boolean; why?: string; signed?: Event }, void]
  addFile: [{ job: string; list?: string; part?: string }, void]
  paid: [{ room: string; step: string; member: string; signed?: Event }, void]
  work: [{ free: boolean; mac?: string; done?: { id: string; result: PartResult | null } },
    { work?: { id: string; ask: PartAsk; before: { title: string; result: PartResult }[]; minutes: number; list: string; part: string; wrong?: string }; unwork?: string[] }]
  share: [{ room: string; person: string; watch?: boolean; control?: boolean; minutes?: number } | { room: string; keep: boolean }, void]
  reach: [{ room: string; person: string; point?: Spot; words?: string; key?: "Return"; pass?: true }, void]
  sendRecipe: [{ recipe: string; circle: string; see?: true }, { shown: Draft & { name: string } }]
  keepRecipe: [{ id: string; newer?: true }, { recipe: string }]
  mac: [{ join: string; by?: unknown } | // by: the Mac on the same account that asks for it, and what it says of itself
    { leave: true } | { main: true } | { both: string; picked?: true }, { words?: string[]; main?: true }]
  onOther: [{ mac: string; do: keyof Commands; with: Record<string, unknown> }, unknown] // what is about a whole Mac and names no job: a switch or a button, pressed for another Mac of the person
  updateMac: [{ meet: string }, void] // brings the Pact of a Mac on the same account, not joined yet, to the newest release
  bringMac: [{ meet: string }, void] // makes a Mac on the same account a second Mac of this one
  ownMac: [{ list: true } | { circle: string; mac: { id: string; key: string; line: string; meet: string } }, { circles?: string[]; start?: { member: string; pact: { id: string; key: string; secret: string }; lists: unknown[]; cards: Record<string, unknown[]>; lefts: unknown[] } }]
  note: [{ id: string }, FarNote | null] // a note of this Mac, whole, for another Mac of the person. Never a circle's
  filePart: [{ file: string; part: number }, { total: number; type: string; stamp: string; data: string }] // a part of a file this Mac has shown another Mac of the person
  letMac: [{ of?: string }, { code: string }] // a way in for another Mac of the person, to use a job here. of: which one, as the main Mac knows it
  onMac: [{ mac: string; do: string; with: unknown }, unknown]
  macTells: [{ card: MacCard } | { off: "asked" | "done" } | { did: { id: number; ok: boolean; got?: unknown; why?: string } }, void]
  till: [{ hold: { id: string; at: number; cents: number; currency: string } } | { spent: { id: string; at: number; cents: number; currency: string; result: Result } } | { free: string } | { limits: Partial<Limits> }, { spentCents: number }]
}

export type Hello = { hello: { code: string } | { key: string } | { paired: true } } // paired: only believed on a sealed line
export type Welcome = { welcome: { key: string } }

export type Ask =
  | { id: number; do: keyof Commands; with: unknown }
  | { watch: Record<string, number>; hidden?: true }
/** Applied in order. With a value: set it there, and the place after a list's last one adds to it. Without: take it away. An empty path is the whole view. */
export type Patch = ([path: (string | number)[], value: unknown] | [path: (string | number)[]])[]
export type Tell =
  | { id: number; ok: true; got: unknown }
  | { id: number; ok: false; why: string }
  | { view: string; v: number; all: unknown }
  | { view: string; v: number; set: Patch }

export type Friend = Browser & { job: string; may: "watch" | "control"; until: number; control: boolean; wait: boolean; keep: boolean; whole: boolean }

export type Invite = { id: string; to?: string; link?: string; at: number; until: number; circles?: string[]; second?: number; state: "sent" | "asks" | "accepted" | "declined"; name?: string; address?: string }

/** An invitation that was mailed to this person and waits for their answer. link: where they see it whole and answer. */
export type Asked = { id: string; name: string; avatar?: Kind; rooms?: string; second?: { cents: number; currency: string }; until: number; link: string }

export type Known = { id: string; name: string; to: string; at: number; second?: true; circles?: string[]; reach: boolean; job?: string }

/** All a friend's browser is told: no chat, wish, amounts, limits, questions' words, recording, proof or files. */
export type Visit = {
  id: string
  owner: { name: string; avatar: Me["avatar"] }
  job: string; may: "watch" | "control"; until: number
  control: "pact" | "you" | "owner" | "other"; wait: boolean
  who?: string
  shows: "picture" | "owner" | "private" | "nothing"
  whole?: true
  asks: boolean
}
