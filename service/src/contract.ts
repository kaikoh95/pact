// What the service and its windows say to each other. Every window is the same client: the Mac app's own,
// one in a browser, the layer over other apps, and later the portal. They all get this and nothing else.
//
// One two-way line. A window says which views it is showing, and the service sends each one whole and then
// only what changed, when it changes. Nothing asks again and again. After a gap, a window says which
// version it has of each view and gets what it missed.
//
// Pictures, icons and recordings are addresses on the service that nobody could guess. A window loads them as they are.
import type { Every } from "../../engine/src/promise.ts"
import type { Blank, Entry, Event, Kind, Limits, Money, Private, Recipe, RecipeStep, Result, RoomBody, Rule, Why } from "../../engine/src/types.ts"
import type { PartAsk, PartResult } from "./parts.ts"
import type { RecipeRuns, RunHow } from "./recipe-runs.ts"
import type { TheirsLine } from "./shared-recipes.ts"
export type { Why }

export type Box = [x: number, y: number, w: number, h: number] // from 0 to 1 of the window it is in

export type JobState =
  | "working" // Pact is at it
  | "asking" // it needs the person
  | "yours" // the person is in control
  | "waiting" // for something outside, such as a queue, a locked Mac or its AI's limit
  | "done" | "stopped" | "failed"

/** One job in a list. */
export type JobLine = {
  id: string
  title: string // "Desk lamp"
  line: string // the short line: "Comparing prices"
  state: JobState
  carry?: boolean // the page offers "Carry on". Without it, a waiting job goes on by itself when it can
  app?: { name: string; icon?: string }
  picture?: string // a small still of its window
  cents?: number
  currency?: string
  started: number
  ended?: number
  room?: string // the room it was asked for in
  /** The recipe it used. recipe: its id, while it is still kept. */
  from?: { name: string; how: RunHow; recipe?: string }
  /** It is a promise, and this is what it is about. asleep: it is between two looks, and nothing of it is open or busy.
   *  next: when it looks again. A run for it says so in the history: "For your promise: …". */
  promise?: { what: string; asleep?: true; next?: number }
}

export type PartLine = { id: string; n: number; title: string; state: "waiting" | "open" | "working" | "checking" | "right" | "used" | "disputed" | "stuck"
  minutes: number; who?: string; mac?: string; ai?: string; found?: number; of?: number; after: number[]; from?: number; for?: string; own?: string[]; checks: { by: string; how: "form" | "looked" | "read" | "person"; right: boolean; why?: string; ai?: string; at?: number }[]; note?: string; times: { taken?: number; done?: number; used?: number }
  done?: string } // done: the entry that handed it in, which a phone names when it signs "It's right" or "Something's wrong"
export type WorkList = { id: string; room?: string; job?: string; asker: string; title: string; parts: PartLine[]; state: "draft" | "going" | "done" | "stopped"; you: "asker" | "asked" | "helping" | "no"; helpers: string[]
  asks?: Record<string, PartAsk & { mentions: string[] }>       // the asker's own, and a helper's own part
  stuck?: { part: string; words: string }
  /** What a phone signs with the circle's own key: the room's record, and for a draft the very list that Send would sign. */
  sign?: { log: string; circle: string; made?: object } }
export type Share = { step: string; from: string; to: string; cents: number; currency: string; paid: boolean }

/** The few steps a person follows. An AI suggests them, and they change as the job does. */
export type PlanStep = { words: string; state: "done" | "doing" | "next"; who: "pact" | "you" }

/** One thing that was done, for Replay and "Why?". */
export type Step = {
  id: string
  words: string // "Adding Lamp B"
  why?: string // "It's $6.00 cheaper"
  who: "pact" | "you" | "friend" // friend: someone the owner let in pressed it
  at: number
  state: "doing" | "asked" | Result | "refused"
  reason?: string // why it was asked about or refused, in plain words
  app?: string
  site?: string
  spot?: Box
  second?: number // where it is in the recordings, counted over all of them
}

export type Message = {
  id: string; from: "you" | "pact"; words: string; at: number; about?: "steer" | "answer" | "result"
  spoken?: true // it was said on a call
}

/**
 * What a question of a deed is made of, so that nothing has to read it back out of the sentences. A number is a line's
 * place in lines. A question without this is Pact's own, or an AI's asked in words.
 */
export type Parts = {
  sum?: string // as the title writes it, "$18.00"
  orMore?: boolean // the sum is the least it can be
  own?: number // the AI's own words
  place?: number // the shop, the site or the app
  to?: number[] // who it goes to
  found?: number[] // what Pact found: a limit, what the page asks, that it was done before
}

/** Something that needs the person. It never blocks anything but its own job. */
export type Question = {
  id: string
  job: string
  jobTitle: string
  kind: "yes" | "open" | "yours" | "second" | "room" | "help" | "own" | "leaves" // a yes or no, a question in words, something only they can do, waiting for someone else's yes, what the room would read, a friend who would like help, a part that uses one's own apps, or what would leave
  shows?: string // Markdown, exactly what would go. It can be changed there
  money?: Money // asked for by the pages: what a "room" question would pay, so that it can be shared
  title: string // "Pay $24.00?"
  lines: string[] // "Lamp A, arrives Friday", "Within your $30.00 limit"
  yes: string // "Pay", "Take over"
  no: string // "Not now"
  choices?: string[]
  parts?: Parts
  ahead?: string // offered as a tick: "Don't ask again on this site today"
  private?: Private
  waiting?: true // the room has it: nothing is needed from them, though they may take it back
  spot?: Box // it stands beside this
  keep?: Box[] // on money: where else the amount stands, the nearest to the button first. The card keeps off them if there is a way
  at: number
  /** What a paired browser signs its answer about: the job's record, the action in it, and, for a second yes, the entry that asked. */
  sign?: { log: string; action: string; asked: string; over?: true }
  entry?: Entry // of a second yes: the signed entry that asks for the action
}

/** One film of a job. A job has several if it had no window for a while, or if Pact was restarted. */
export type Recording = {
  url: string
  from: number // where it begins, in seconds over all of them
  started: number // when its first picture was taken, to play a call's sound beside it
  seconds: number
  bytes: number
  file: string
  ended?: "disk" | "sleep" | "turned off" | "cut" // why it ended before the job did. cut: Pact was closed or stopped
}

export type Job = JobLine & {
  wish: string
  ai: string // "Claude Code"
  control: "pact" | "you" | "friend" // friend: someone the owner let in has the window
  covered?: true // another window on the Mac hides all of its window, so the live picture may stand still
  unlocking?: true // they are unlocking the Mac: their own live picture is its locked screen, whether or not the job has a window
  whole?: true // they switched to the whole screen: their own live picture is that, and their finger and keys go to it
  shown?: true // a friend in the job is shown the whole screen: their own live picture is that too
  plan: PlanStep[]
  steps: Step[]
  chat: Message[]
  questions: Question[]
  result?: string // Markdown
  list?: WorkList
  part?: { for: string; room?: string; sent?: string } // a part of somebody else's job
  recordings: Recording[] // one after the other, each once it has ended
  why: Why[]
  labels: { allowed: "enforced" | "not controlled"; happened: "claimed" | "witnessed" | "disputed" }
  proof: { entries: number; ok: boolean; problem?: string }
  recipe?: string
  offer?: boolean // it has worked twice, so Pact offers to save it
  look?: boolean // it waits for its AI, so the page offers "Look again"
  again?: "Try again" | "Start again" | "Start this again outside the shared job" // it ended without getting there: the page offers the same words once more, under this name
  used?: { in: number; out: number; cached: number } // tokens its AI counted. cached: the part of in that cost less
}

export type Ai = {
  id: string
  name: string // "Claude Code"
  about: string // "Found on this Mac"
  state: "in use" | "ready" | "not asked" | "signed out" | "at its limit" | "off" | "not here"
  local: boolean // it runs on this Mac, so nothing leaves it
  note?: string // one plain line, such as how to sign in
  get?: string // where to get one that is not here
  models?: string[]
  model?: string // the one chosen, or nothing for its own choice
  plan?: { used: number; until?: number } // how full it was when it last said, from 0 to 1, and when it starts again
}

export type Switches = { see: boolean; click: boolean; mic?: boolean }

export type Me = {
  name: string
  avatar: Kind
  pact: string // what they call their Pact
  setUp: "avatar" | "ai" | "switches" | "done"
  switches: Switches
  paused: boolean
  print: string // the passport's number, such as "7F3A 91C2 04BE"
  currency: string // the one they pay in
  mac: { id: string; name: string; awake: boolean; hands: boolean; version?: string; newer?: string; updates?: true } // hands: the app that sees and clicks is connected. version: this Mac's Pact; one from before 0.1.15 doesn't say. newer: a newer Pact that is out, which this Mac found by asking. updates: this Mac can put a newer Pact in by itself, with its person's yes (the command `update`); one that can't doesn't say, and its person downloads it
  you: "mine" | "friend" | "second" // what this window may do
  lost?: string // who said a second yes and has left: what is above the amount waits until this is changed on the Mac
}

/** A phone or another computer that is paired with this Mac. here: it has a line open now. seen: when it last had one. */
export type Browser = { id: string; name: string; what: "mine" | "friend" | "second"; here: boolean; seen: number; by?: "account"; // by: let in by signing in, with no code
  called?: string; job?: string; may?: "watch" | "control"; until?: number }

export type Figure = { all: number; pact: number }
export type Machine = {
  name: string
  cpu: Figure // 0 to 1
  gpu: Figure | null // not every Mac says
  memory: Figure & { total: number } // bytes
  storage: Figure & { total: number; free: number }
  kept: { what: "recordings" | "history" | "files" | "recipes" | "ai"; bytes: number; items: { id: string; name: string; at: number; bytes: number }[] }[]
}

/** One part of a task that the box on Now can ask about. budget: the task's own money, never what its AI uses. */
export type TaskPart = "when" | "often" | "how" | "budget"
/** One answer to choose: its words, and what they mean for the promise command. The meaning is worked out and checked on
 *  the Mac, by its own clock, so nothing a person or an AI wrote freely reaches that command. by: the day to keep at it
 *  until, as the last minute of that day. first: when it starts, if later. every: a rhythm as the promise engine holds
 *  them, from every minute to every month. cents: a plain amount of money. Without any of these it is only words. */
export type TaskOption = { say: string; by?: number; first?: number; every?: Every; cents?: number }
/** One part to ask, always with three answers, the likeliest first. filled: the answer is plain, so the first is taken unasked. */
export type TaskAsk = { part: TaskPart; label: string; options: [TaskOption, TaskOption, TaskOption]; filled?: true }
/** What was done with one row of answers: one taken, or skipped. Kept on this Mac only, to lead with it the next time. */
export type TaskPick = { part: TaskPart; label: string; shown: string[]; took?: string; skipped?: true }
/** One thing Pact noticed about how its person asks, in plain words, and what it was noticed from. */
export type Learning = { id: string; words: string; from: string }

export type Settings = {
  theme: "light" | "dark" | "system"
  stillness: boolean // reduce motion
  largerText: boolean
  readAloud: boolean
  record: boolean
  offerRecipes: boolean
  wholeScreen?: boolean // Pact may look at the whole screen without asking first. Off until they say Always, or turn it on
  askedOnce?: boolean // kept from 0.1.7, where the resting line showed until the list had been opened once; nothing reads it now
}

export type Caption = { id: string; who: string; name: string; pact?: true; words: string; at: number; draft?: true } // who: "you", "pact", or a member's id
export type Call = {
  id: string; since: number; job?: string; room?: string; language: string
  on: string // "mac", or the paired browser's id
  state: "starting" | "listening" | "heard" | "thinking" | "speaking" | "away"
  muted: boolean; hold: boolean; talking: boolean // hold: only while pressed. talking: what they say now is for their Pact
  captions: Caption[] // the newest 50. All of them are in the job's chat
  recording: boolean
  note?: string // one plain line, such as "Pact hears itself. Headphones help."
  word?: { question: string; word: string } // the spoken yes that would count now
  heard?: { question: string; until: number } // that yes was heard. It counts at this time unless they press Not now
  people?: { id: string; name: string; on: boolean; voice: number; pact: number }[] // in a room: who is on, and the numbers in their packets
} | null
/** A room's call, for whoever is in the room, on it or not. */
export type RoomCall = { people: NonNullable<NonNullable<Call>["people"]>; recording: boolean } | null
export type Hearing = { language: string; state: "ready" | "download" | "downloading" | "none"; bytes?: number; done?: number }
/** What the Mac can hear and speak, and how the person likes their calls. spoken: what a yes out loud may answer. Not there: nothing. */
export type Voices = {
  hears: Hearing[]; speaks: { language: string; voice: string | null; better: boolean }[] // better: a larger one is on this Mac
  old?: true // this Mac's macOS has nothing to hear with: voice needs macOS 26
  speed: 0.8 | 1 | 1.25 | 1.5; hold: boolean; spoken?: { cents: number; also: ("book" | "send" | "delete" | "share" | "sign_in")[] }
}
/** A call's sound file that a job was part of. */
export type CallFile = { url: string; started: number; seconds: number; bytes: number; file: string; films: { from: number; started: number; seconds: number }[] } // films: when each of the job's began, to play both together

/** What a recipe from this job would hold, shown whole before it is kept. cannot: why this kind can't be made from it. */
export type Draft = { about: string; needs: Recipe["needs"]; blanks: Blank[]; steps: RecipeStep[]; note?: string; cannot?: string }
/** runs: how its runs went, from the jobs that are kept. unfinished: the job it was made from didn't finish. */
export type RecipeLine = { id: string; name: string; about: string; kind: "steps" | "exact"; worked: number; failed: number; needs: Recipe["needs"]; avatar: Kind; runs: RecipeRuns; unfinished?: true }
export type Like = { id: string; words: string; at: number; from?: string; circle?: string } // circle: said in a room of it, and used in its rooms only
export type Stopped = { at: number; job: string; jobTitle: string; words: string }

/** Where the avatar is, for the layer over the window Pact is working in. */
export type Stage = {
  job: string
  window: number
  avatar: { at: "home" | "out"; spot?: Box; used?: true; mood: "resting" | "working" | "asking" | "eyes shut" | "pleased" } // used: it has been pressed, so it isn't outlined any more
  line: string
  bar: { words: string; why?: string } | null
  control: "pact" | "you" | "friend"
  question?: Question
  recording: boolean
  call?: "listening" | "speaking" // on a call: the avatar has rings, one while it listens and two while it speaks
} | null

export type Person = { id: string; name: string; avatar: Kind; pact: string; you?: true; here: boolean; practice?: true; macs: number; beside?: string } // beside: what tells them from another of the same name
export type RoomLine = { id: string; circle: string; title: string; people: number; state: "asked" | "in" | "over" }
/** One line of a circle's chat. who, words: what a member wrote. pact: their Pact wrote it for them. job: a shared job began
 *  or ended, and who, if anyone, began it. */
export type ChatLine = { id: string; at: number; who?: string; words?: string; pact?: true; job?: { room: string; title: string; is: "started" | "ended" } }
/** A circle's chat as this person has it on this Mac. lines: the newest. more: there are older ones, see the command.
 *  unseen: how many came that they haven't looked at. mute: no notice of it. pact: their Pact may answer here, and
 *  pactName is what it is spoken to by. answering: it is writing an answer now. */
export type CircleChat = { circle: string; lines: ChatLine[]; more: boolean; unseen: number; mute: boolean; pact: boolean; pactName: string; answering?: true }
export type Circle = {
  id: string; name: string; people: Person[]; starter: string
  rule?: Exclude<Rule, { by: "own" }> // who has to say yes in it, kept until it is gone and changed only by its starter. Nothing: it is from before rooms had one, and each shared job chooses
  asks?: { id: string; name: string; words: string[]; by?: string; mail?: string; note?: string }[] // mail: they accepted the invitation mailed to that address
  invites: { id: string; until: number; note?: string }[]; rooms: RoomLine[]; note?: string; shows: "plain" | "words"
  brought?: { circle: string; code: string; by: string } // an invitation that someone in this circle sent along
  wishes?: { id: string; by: string }[] // on the starter's Mac: who would like to bring someone in. by: the member's id
  wished?: { person: string; from: string } // on the Mac of someone who asked the starter to bring a person from another circle in, while that waits
  myMacs?: { id: string; you?: true }[] // this person's own Macs on their card here, when there is more than one. you: this Mac
  chat?: { unseen: number; mute?: true; by?: string[]; job?: true } // its chat: what came and isn't looked at, by whom, and whether a shared job began. Nothing: all is seen
  mailed?: { id: string; to: string; until: number; accepted?: true }[] // who confirmed an invitation into this circle and hasn't joined yet: their place is kept. accepted: the circle's own invitation is with them
}

/** An invitation that was opened here and isn't through yet. words: to compare, once the other Mac is there.
 *  waiting: what to say until then. note: why it came to nothing. */
export type Joining = { id: string; words?: string[]; waiting?: string; note?: string; rule?: { by: "all" | "most" } | { by: "leader"; leader: string } } // rule: they were let in, and this is the circle's rule to read before coming in. leader: that person's name

export type Trouble = { words: string; goOn?: true; proof?: true } // proof: two stories were told, and Save proof gives both signed entries
export type GroupQuestion = {
  step: string; by: string; title: string; lines: string[]; answers: Record<string, boolean>; without: string[]; need: number; of: number; until: number; you?: boolean
  sign: { log: string; asked: string; circle: string; seen: { n: number; head: string }; me: string; done?: string }; state: "waiting" | "yes" | "no" | "late" | "ended" | "begun" | "done" | "failed" | "unknown"
  checked: Record<string, "right" | "wrong">
  why?: "changed" | "withdrawn" | "left" // of one that ended: the price or place changed, the asker's Pact took it back, someone left
  disputed?: true // somebody who looked says it's wrong, which outweighs any number of right
  gone?: string[] // whose lost device isn't counted
  early?: true // asked before everyone had time to join
  late?: number // by how long the beginning came after the time it gives
  lateAt?: number // the time it gives. It reached this Mac at lateAt + late
}
export type Room = Omit<RoomLine, "people"> & { // a line counts the people, a room names them
  rule: Rule; opener: string; until: number; people: (Person & { state: "asked" | "in" | "left" })[]
  steps: GroupQuestion[]; chat: { id: string; who: string; words: string; at: number }[]; trouble?: Trouble
  mine: { jobs: JobLine[]; shares: Record<string, { may: "watch" | "control"; until: number }>; hand?: string } // this person's own, for this room
  lists: WorkList[]; shares: Share[]; most?: Money; usedCents: number
  /** What a paired browser needs to sign here as this person: the record's newest entry, and which devices of theirs the room knows.
   *  A Mac with an older Pact sends none. keys: the public keys the room has for those devices, so that a browser
   *  with a new key sees that the room doesn't have it yet. An older Pact sends none of these. */
  sign?: { seen: { n: number; head: string }; devices: string[]; keys?: string[] }
}

/** This Mac among the person's own. role: the main one keeps the limits and the month's total. here: whether the main Mac
 *  is within reach of this other one. joining: the words to compare while it is being added, or why that came to nothing. */
export type Macs = { role: "main" | "other"; here?: boolean; joining?: { words?: string[]; note?: string }; missing?: string; both?: { name: string; picked?: true } } // missing: the Mac that isn't in the month's total, after another main Mac was picked by hand. both: that Mac and this one both think they are the main one, so each asks before every payment. picked: the person picked the other one

/** Watch and Control in one room, as this person sees it. gave: a row for everyone else in the room, what they may do on
 *  this Mac, and the sentence to read before Control goes on. changed: their Pact's AI is another one since, so its hands
 *  wait. got: what this person may do on theirs. hand: whose turn it is on this Mac. signs: what each one's Pact shows of
 *  itself, one's own included. recording: whose Mac is recording now. */
export type Sharing = {
  room: string
  gave: Record<string, { watch: boolean; control: boolean; until: number; says: string; changed?: string }>
  got: Record<string, { may: "watch" | "control"; until: number }>
  hand?: { who: string; pact: boolean }
  signs: Record<string, { line: string; mood: "working" | "waiting" | "yours" | "resting"; recording: boolean }>
  recording: string[]
  keeps: boolean // the window still goes out while its owner uses it themselves
}

/** Asked of the person alone before Pact closes under a job that runs. why: an update waits, or Pact was told to quit.
 *  sheet: the Mac shows it in a window of its own too. go: they said yes, the jobs are stopped and the app closes. null: nothing is asked. */
/** One look of a promise, as its trail shows it. trouble: why it couldn't read, and then it names no price. */
export type PromiseLook = { n: number; at: number; found: string; where?: string; price?: Money; trouble?: string; limit?: true; told?: true; missed?: number } // limit: the look couldn't be done at all: its AI's provider was at its own limit, or its AI stopped answering
/**
 * A promise: Pact's word on something that can't be finished now, and how it stands. It is the job of the same id.
 * sentence: the promise as Pact gave it, which is only about what Pact will do. rhythm: "every Monday", for a routine.
 * state: looking is a look under way. used: what its AI has used so far, which is only shown: Pact keeps no cap on it.
 * missed: the looks that fell away while the Mac slept or was off.
 * news: what it has told that hasn't been seen yet. ended: how, and why in Pact's words.
 */
export type PromiseLine = {
  id: string; title: string; what: string; sentence: string; made: number
  by?: number; every?: Every; rhythm?: string; tell?: string; budget?: Money
  state: "open" | "looking" | "paused" | "kept" | "broken" | "released"
  last?: PromiseLook; next?: { at: number; why: string }
  used: number; looks: number; missed: number
  news?: { at: number; words: string }; ended?: { at: number; why: string }; room?: string // room: the circle it was started in
}
/** One line of a promise's trail that is no look. by: who it is from. you: a part they changed, or words they gave the
 *  next look. room: what the room said to something it would buy. pact: Pact's own, such as that it asked the room. */
export type PromiseNote = { at: number; words: string; by: "you" | "pact" | "room" | "tip" } // tip: somebody else's Pact saw something, which is no fact until a look of its own checked it
/** What another job of the same person saw of what a promise watches, along the way: no look, and no AI call of its
 *  own. job, title: the job that saw it. told: it met what they asked to be told at once, and they were told. */
export type PromiseSighting = { at: number; found: string; where?: string; price?: Money; job: string; title: string; told?: true }
/** lowest: the lowest price it read, at a look or along the way. notes: the newest first, as the trail is. seen: sightings, the newest first. asked: what Pact asked back when it couldn't read what they wrote into a
 *  part, until they write again. asking: the shared job that is asked about something it would buy, while that is on. */
export type PromiseWhole = PromiseLine & { trail: PromiseLook[]; lowest?: { at: number; price: Money; where?: string }; notes?: PromiseNote[]; asked?: { at: number; words: string }; asking?: string; seen?: PromiseSighting[] }
/** A promise of somebody in a room, as the room's other members see it: what it is about, how it stands and what its
 *  last look found. They can only read it. next: when it looks again. ended: when it was kept, broken or released. */
export type RoomPromise = {
  id: string; what: string; by?: number; rhythm?: string; state: PromiseLine["state"]
  last?: { at: number; found: string }; next?: number; ended?: number
}
/** A room's promises: this person's own, which they open, and everyone else's by who gave them, as their Mac last said. */
export type RoomPromises = { mine: RoomPromise[]; theirs: { member: string; at: number; list: RoomPromise[] }[] }
/**
 * What this person's own Pact offers them after a line of their own, in a room's chat or a job's, that reads as a task.
 * Only their own windows are told: nobody else in a room learns of it. line, words: the line of theirs it arose from.
 * ask: the offer, as one short question. is: an ordinary job, or a promise, whose sentence they see before their yes.
 * for: whom it would be started for. either: they choose, in the same line. started: what their yes began.
 */
export type Offer = {
  id: string; line: string; words: string; ask: string; is: "job" | "promise"; for: "me" | "room" | "either"
  state: "open" | "started"; started?: { for: "me" | "room"; job?: string; room?: string; promise?: string }
}
/** One tip this person's Pact sent, as their own log shows it: to whom, for which of their words, and exactly what went:
 *  the site's name, the price if one was read there, and when. */
export type TipSent = { at: number; to: string; name: string; watch: string; words: string; where: string; price?: Money }
/** A room keeping an eye out, as this person has it on this Mac. ask: they ask this room's Pacts to look out for their
 *  promises. help: their Pact may tip this room off. shares: exactly what is, or would be, shared: these words and
 *  nothing else. kept: what stays here, and why: they took it out, or no words fit to share. helpers: the members whose
 *  Pacts help here. asking: who asks this person's Pact, and for what. sent: the newest tips their Pact sent here. */
export type RoomEyes = {
  circle: string; ask: boolean; help: boolean
  shares: { promise: string; title: string; words: string }[]; kept: { promise: string; title: string; why: "off" | "words" }[]
  helpers: string[]; asking: { member: string; words: string[] }[]; sent: TipSent[]; total: number
}
/** For the Promises page. rooms: the rooms this person asks, and how many Pacts help in each. promises: by id, of those
 *  looking now: the words it is shared by, whether they wrote them (own), whether it is taken out (off), and the words
 *  Pact works out by itself. */
export type EyesOfPromises = { rooms: { circle: string; name: string; helpers: number }[]; promises: Record<string, { words: string; own?: true; off?: true; worked: string }> }
/** What a promise is made from. See the command "promise". */
export type PromiseParts = { what: string; by?: number; every?: Every; tell?: string; budgetCents?: number; first?: number }

export type { UpdateView } from "./update.ts"
import type { UpdateView } from "./update.ts"
export type Closing = { why: "update" | "quit"; at: number; sheet?: true; go?: true } | null

/** A notice the Mac app shows as one of the Mac's own while Pact's window is closed, hidden or on another page. It
 *  says what the phone's notice says, and never what anybody wrote. thread: notices of one room stand together.
 *  go: the page a click opens. here: the pages that show it already, where the window in front needs no notice. */
export type MacNotice = { id: string; title: string; body?: string; thread: string; go: string; here: string[] }

export type Views = {
  joining: Joining[]
  me: Me
  now: { jobs: JobLine[]; asks: Question[] }
  recipes: RecipeLine[]
  limits: Limits & { usedCents: number; stopped: Stopped[]; secondName?: string; secondLeft?: true; offNames?: Record<string, string> // offNames: what the switched-off apps are called on this Mac
  }
  machine: Machine // measured only while somebody is looking at it
  ais: Ai[]
  likes: Like[]
  settings: Settings
  learnings: { on: boolean; lines: Learning[] } // on this Mac only. on: "Learn from my jobs"
  suggestion: { id: string; parts: TaskAsk[] } // the task box's question under way: its parts that are whole so far. id: the asking window's name for it
  helping: { mine: { minutes: number | null; keep: number }; always: { circle: string; person: string; until: number }[] } // on this Mac only
  stage: Stage
  call: Call
  voices: Voices
  browsers: { list: Browser[]; asks?: { id: string; name: string; words: string[] }[]; push?: string; signer?: { person: string; device: string } } | null // signer: what this paired browser signs as. asks: waiting for a yes, with the words both screens show. null: Pact was given no portal
  /** Only for a browser that says a second yes. thing: what the owner's Pact calls it. */
  second: { push?: string; guest: string; asks: { id: string; at: number; entry: Entry; thing: string }[] } | null
  friends: { list: Friend[] } // who the owner has let in, over all jobs
  closing: Closing
  update: UpdateView // the owner's alone: a newer Pact that this Mac can put in, what it is at, and what their record says of updates
  macNews: { list: MacNotice[] } // read by the app: the last minute's, so that none is missed between two looks
  visit: Visit | null // only for a friend's browser: all it is told
  /** Friends: who confirmed an invitation made here. null: Pact was given no portal. */
  known: { list: Known[] } | null
  /** The invitations made here, the newest first, and what the one window that makes them needs. can: someone can be
   *  invited, because this Mac is signed in and its portal has a place that keeps invitations. mailAfter: none is made
   *  before this moment. circles: the ones this person started, which they invite to. second: who says a second yes
   *  now, whom a new one would replace. null: Pact was given no portal. */
  invites: { list: Invite[]; can?: true; mailAfter?: number; circles: { id: string; name: string }[]; currency: string; second?: string } | null
  circles: Circle[]
  theirs: TheirsLine[] // 0.3: recipes that people in one's circles shared
  macs: Macs // 0.3: one person, several Macs
  /** The promises that haven't ended, the soonest look first. done: how many have. news: how many have told something unseen. */
  promises: { open: PromiseLine[]; done: number; news: number }
  /** Which rooms keep an eye out for this person's promises, and by which words each is shared. */
  eyes: EyesOfPromises
  account: { name?: string; asked?: true; why?: string; with?: string } | null // the account this Mac is signed in to. with: what the sign-in is called, if the portal says. Without a name: signed out. asked: sign-in is under way in a browser. why: it didn't finish. null: there is no signing in here
} & { [room: `room/${string}`]: Room } & { [circle: `circle/${string}`]: Circle } & { [chat: `chat/${string}`]: CircleChat | null } & { [job: `job/${string}`]: Job } & { [recipe: `recipe/${string}`]: RecipeLine & Recipe & { last?: Record<string, string>; ran: JobLine[] } } // last: what stood in its blanks the last time. ran: its runs, the newest first. No part of the recipe
  & { [promise: `promise/${string}`]: PromiseWhole } // by its id, with its trail
  & { [room: `roomPromises/${string}`]: RoomPromises } // by circle: the promises that were started in that room
  & { [offer: `offer/${string}`]: Offer | null } // by the room's id (a circle's) or the job's: what their Pact offers them there now
  & { [eyes: `eyes/${string}`]: RoomEyes | null } // by circle: its two switches, what is shared and the tips sent
  & { [done: `promises/${string}`]: { list: PromiseLine[]; total: number } } // promises/<how many>: the newest that many that have ended
  & { [draft: `draft/${string}`]: Draft } // draft/<job>/steps or draft/<job>/exact
  & { [history: `history/${string}`]: { jobs: JobLine[]; total: number } } // history/<how many>/<search>: the newest that many whose title holds the search, of total
  & { [sharing: `sharing/${string}`]: Sharing } // 0.3, Watch and Control: by the room's id
  & { [calls: `calls/${string}`]: CallFile[] } // the calls a job was part of
  & { [call: `roomCall/${string}`]: RoomCall }

export type Finger = { tap: Spot; again?: true } | { hold: Spot } | { drag: Spot; to: Spot } | { scroll: Spot; by: Spot } // shares of the picture, from 0 to 1. by can be less than 0
export type Spot = [x: number, y: number]

/** What a window can ask for. Each answers once, with what is after the arrow. */
export type Commands = {
  ask: [{ words: string; recipe?: string; blanks?: Record<string, string>; mostCents?: number; record?: boolean; after?: string; room?: string }, { job: string }] // after: an ended job it goes on from. With a recipe, its own words count
  say: [{ job: string; words: string }, { job: string } | void] // steers it, or answers its open question. To an ended job: starts a new one, and says which
  answer: [{ question: string; yes?: boolean; words?: string; ahead?: boolean; signed?: Event; shares?: { pays: string; cents: Record<string, number> } }, void] // signed: from a paired browser, where the question has sign
  second: [{ ask: string; yes: boolean; signed: Event }, void] // the second yes, or no
  take: [{ job: string; signed?: Event }, void] // signed: from a friend, who signs what they do
  touch: [{ job: string; picture: number; finger: Finger; signed?: Event }, void] // on the live picture of that number, while they are in control
  keys: [{ job: string; back?: number; words?: string; key?: string; signed?: Event }, void] // what the phone's keyboard or Pact's own did. key: "Return", or one key as the hands take it, in small letters: "escape", "cmd+shift+arrowleft", "f5"
  enter: [{ job: string; what: Private; words: string }, void] // straight to the private field the caret is in, and nowhere else
  back: [{ job: string; signed?: Event }, void]
  screen: [{ job: string; on: boolean }, void] // the whole screen in place of the job's window, while they are in control. Their own only
  copy: [{ job: string }, { text: string }] // the Mac's clipboard as text, to their own device, while they are in control
  paste: [{ job: string; text: string }, void] // their device's clipboard to the Mac's, and ⌘V where they are
  stop: [{ job: string }, void]
  closing: [{ ask: "quit" } | { yes: boolean }, { why: "update" | "quit" } | void] // ask: only the app, when it was told to quit under a job that runs. yes: the person's own answer. true stops every job and lets Pact close, false is "Later"
  call: [{ job?: string; hold?: boolean; room?: string; language?: string }, { call: string }]
  onCall: [{ muted?: boolean; hold?: boolean; pressed?: boolean; interrupt?: true; talking?: boolean; notNow?: true }, void] // pressed: the hold button is down now. talking: in a room, to their Pact
  hangUp: [Record<string, never>, void]
  voice: [{ speed?: Voices["speed"]; hold?: boolean; spoken?: Voices["spoken"] | null }, void] // spoken: what a yes out loud may answer, signed with the limits. null turns it off
  hearIn: [{ language: string }, void] // has the Mac download it
  live: [{ job: string; on: boolean }, void] // the live picture of the job's window, on this line. The job YOUR_MAC (reach.ts) is their Mac's whole screen with no job, for their own windows alone: touch, keys, enter, copy and paste take it too
  carryOn: [{ job: string }, void] // after a restart, or when its AI has room again
  look: [Record<string, never>, void] // asks every AI again how it is
  pause: [{ on: boolean }, void] // the passport: everything, at once
  resetPassport: [Record<string, never>, void] // a new key for their Pact, so a new number. Not while a job is going
  me: [Partial<Pick<Me, "name" | "avatar" | "pact" | "setUp">>, void]
  switch: [{ which: "see" | "click" | "mic" }, void] // opens the right page of the Mac's settings
  ai: [{ id: string; use: boolean; model?: string | null }, void]
  limits: [Partial<Omit<Limits, "second" | "spoken">> & { second?: Limits["second"] | null; spoken?: Limits["spoken"] | null }, void] // null takes it away
  settings: [Partial<Settings>, void]
  update: [{ to: string } | { later: true }, void] // to: the owner's yes to putting that version of Pact on this Mac, signed into their own record. later: called off while it downloads or is looked at. Only their own windows: never a visitor's, a second yes's or anyone's in a room
  newer: [Record<string, never>, void] // Settings was opened: the Mac asks whether a newer Pact is out, unless it did within the hour. What it finds comes in "me"
  like: [{ id?: string; words: string | null }, void] // new, changed, or forgotten
  /** The task box on Now asks the person's own AI which parts of a task are still open, all at once. A later one, or stop,
   *  ends the one before it, which then answers null. warm: nothing is asked, the AI's small helper is only got ready.
   *  id: the window's own name for this question: with it, each part is put in the view "suggestion" as soon as it is whole,
   *  ahead of the answer, which has them all. */
  suggest: [{ words?: string; tags?: { part: TaskPart; say: string }[]; skipped?: TaskPart[]; id?: string; warm?: true; stop?: true }, { parts: TaskAsk[] } | null]
  /** What Pact learns from its person, on this Mac. on: the switch. remove: one line. clear: all of it. picks: what was
   *  chosen in the task box for a task that was started, and job: that task, so that forgetting it forgets them. */
  learn: [{ on?: boolean; remove?: string; clear?: true; picks?: TaskPick[]; job?: string }, void]
  saveRecipe: [{ job: string; kind: "steps" | "exact"; name: string }, { recipe: string; unfinished?: true }] // unfinished: the job didn't finish, and the recipe says so
  changeRecipe: [{ id: string; name?: string; about?: string; remove?: true }, void]
  tidy: [{ what: Machine["kept"][number]["what"]; ids: string[] }, { bytes: number }] // to the Trash
  forget: [{ job: string; record?: boolean }, void] // a job that has ended. record: the signed part goes too
  saveProof: [{ job: string } | { room: string } | { room: string; list: string; results?: true }, { file: string }] // file: as a person reads it, such as "~/Movies/Pact/Proofs/Pact proof 2026-12-24.json"
  saveCopy: [{ into?: string }, { file: string }] // into: the folder chosen in the Mac's own window for choosing. Without it the copy goes to Documents › Pact copies
  show: [{ job: string; what: "recording" | "window" }, void] // in the Finder, or brings the window forward
  account: [{ in: true } | { out: true } | { code: string }, { link?: string }] // signs this Mac in to the person's account, or out. code: the one a signed-in page of the portal shows under "Add a Mac", and the sign-in is finished there. link: where to sign in, for a browser that isn't on the Mac. On the Mac it opens by itself
  door: [Record<string, never>, { address: string }] // opens Pact in a browser on this Mac. It works once, for two minutes
  code: [{ what: "mine"; home?: true } | { what: "friend"; job: string; may: "watch" | "control"; minutes: number; name?: string; keep?: true }, { code: string; until: number }] // home: from a paired browser of one's own, for its copy on the Home Screen: no words, ten minutes. keep: "Keep showing" is ticked from the start. code: the whole address to scan, the portal's with the code after #
  pair: [{ id: string; yes: boolean }, void] // the words were the same
  browser: [{ id: string; end: true }, void] // removes one, or ends a friend's visit
  give: [{ job: string; to: string }, void] // the owner gives a friend control, or gives it back after taking over
  keepShowing: [{ job: string; to: string; on: boolean }, void] // the owner's tick: this friend goes on seeing the window while the owner is in control
  showScreen: [{ job: string; to: string; on: boolean }, void] // the owner's switch: this friend sees the whole screen, for this visit only
  newCircle: [{ name: string; me: { name: string; avatar: Kind }; rule?: { by: "all" | "most" | "leader" } }, { circle: string }] // rule: the circle's own, everyone's yes if none is given. A leader is whoever starts it
  /** One invitation, or one to each address. Whoever confirms becomes a friend. circle: they are asked into that circle
   *  as well. second: and to say a second yes above that amount. to: one address or several, separated by commas, and
   *  only that address can confirm. Without it: a link to pass on or show as a code, whose id comes back. */
  invitePeople: [{ to?: string; circle?: string; second?: number }, { sent: { to: string; ok: boolean }[]; id?: string }]
  /** back: an invitation is taken back, or cleared from the list. let: the answer to "let them in?" about whoever confirmed a link. */
  invitation: [{ id: string; back: true } | { id: string; let: boolean }, void]
  invite: [{ circle: string } | { circle: string; person: string; from: string }, { code: string; until: number; asked?: true }] // asked: the starter is asked first, and there is no code yet // person, from: an introduction. code: the whole link
  friend: [{ id: string; remove: true }, void] // off the list of friends, and out of the job they are in. Their browsers' keys go. Not while they say the second yes: that is ended in Limits first. A circle is left where it is
  letFriendIn: [{ friend: string; job: string; may: "watch" | "control"; minutes: number; keep?: true }, void] // a friend from the list is let into one job for a while, from any browser signed in to their account: no link, and no words to compare
  joinCircle: [{ code: string; me: { name: string; avatar: Kind } }, { id: string; words?: string[] }] // without words: the other Mac is away, see the view "joining"
  stopJoining: [{ id: string }, void]
  comeIn: [{ id: string }, void] // after reading the circle's rule: this Mac's card goes, and they are in
  tryRoom: [Record<string, never>, { circle: string; room: string }] // practice friends on this Mac, and a room with them
  openRoom: [{ circle: string; words: string; people: string[]; rule?: Rule; minutes: number; after?: string; mostCents?: number }, { room: string }]
  room: [{ id: string } & ({ join: boolean } | { leave: true } | { close: true } | { remove: string } | { say: string }), void]
  vote: [{ room: string; step: string; yes: boolean; signed?: Event<RoomBody> }, void] // from a phone it is signed there
  check: [{ room: string; step: string; right: boolean; signed?: Event<RoomBody> }, void]
  letIn: [{ circle: string; id: string; yes: boolean }, void]
  // lostMac: the id of another Mac of one's own, from myMacs, which is taken off the card. phone: one's own paired browser, with the signing key it made for this circle
  circle: [{ id: string; name?: string; rule?: Exclude<Rule, { by: "own" }>; me?: { name?: string; avatar?: Kind }; shows?: Circle["shows"]; remove?: string; starter?: string; leave?: true; uninvite?: string; unmail?: string; lostMac?: string; phone?: { id: string; key: string }; wish?: { id: string; yes: boolean } }, void] // wish: the starter's answer to one of wishes
  /** A circle's chat. say: a line to everyone in it. seen: it is open and looked at now. mute, pact: its two switches.
   *  before: the lines older than the one of this id are wanted, and come back. */
  chat: [{ circle: string; say?: string; seen?: true; mute?: boolean; pact?: boolean; before?: string }, { lines: ChatLine[]; more: boolean } | void]
  // keys: what the browser's own push service gave it to seal a notice to. With them a notice can name a room
  /** A room keeping an eye out. With circle: its two switches, each off until the person says so. ask: this room's
   *  Pacts are asked to look out for their promises. help: their Pact may tip this room off. With promise: off takes
   *  that one out of every room, words are what it is shared by, and null goes back to the words Pact works out. */
  eyes: [{ circle: string; ask?: boolean; help?: boolean } | { promise: string; off?: boolean; words?: string | null }, void]
  /** Gives a promise from its parts, which the person has seen filled in and said yes to. by: the date it is for, or
   *  every: a routine without an end. Exactly one of the two. tell: when to say so at once, in their words. budgetCents:
   *  the task's own money, in their currency. first: when to look first; without it now, or at a routine's next time.
   *  recipe and blanks: as "ask" takes them, for a look that follows a recipe. room: the room (a circle's id) it is
   *  started in, where each look then leaves a line. see: nothing is made, and the answer is what would be promised. */
  promise: [PromiseParts & { recipe?: string; blanks?: Record<string, string>; room?: string; after?: string; see?: true },
    { promise?: string; sentence: string; first: number }] // promise: its id, which is its job's too
  /** Changes one, pauses it, or releases it. Only what is named changes; null takes tell away. The budget is in the
   *  job's signed grant and stays as it was given. next: when
   *  it looks next. release: the person lets Pact off its word. seen: its news was read. */
  changePromise: [{ id: string; what?: string; by?: number | null; every?: Every; tell?: string | null; next?: number; pause?: boolean; release?: true; seen?: true; budgetCents?: number | null }, void] // budgetCents: its budget from now on, signed by the person as a fresh grant. null: none. by: its date from now on, which moves the end of its record with it, signed the same way. null: none, for one that repeats, which then has no end
  /** Steers a promise in the person's own words, as a job is steered. What their words change of its parts is changed
   *  and signed, and what is no part goes to the next look. changed: one line for each. ask: nothing changed, and this is
   *  what Pact asks back. unread: no AI of theirs could read it, so all of it went to the next look. */
  steerPromise: [{ id: string; words: string }, { changed: string[]; ask?: string; unread?: true }]
  /** Their Pact's offers. circle, job: they just wrote there, and after a short pause their newest own line is read: it
   *  is never named by the window. stop: they write on, so the reading is cut. no: Not now, and that line is not offered
   *  again. yes: it is started, for them or for the room, as an ordinary job or a promise. see: nothing is made, and the
   *  answer is the promise's sentence. opened: the shared job they started for it in the room's own form. */
  offer: [{ circle: string; stop?: true } | { job: string; stop?: true } | { id: string; no: true } | { id: string; yes: true; for?: "me" | "room"; see?: true } | { id: string; opened: string; for?: "room" },
    { sentence?: string; job?: string; promise?: string } | void]
  notices: [{ endpoint: string | null; keys?: { p256dh: string; auth: string } }, void] // where this browser's own push service wakes it, or null for no notices
  getHelp: [{ job: string; circle: string; people: string[] }, { room: string }]
  list: [{ list: string } & ({ send: true; signed?: Event } | { parts: ({ id: string } | (PartAsk & { after: number[]; from?: number; minutes: number; for?: string; own?: string[] }))[]; signed?: Event }
    | { use: string } | { mine: string } | { drop: string } | { stop: true }), void] // parts: the whole list again, those with an id unchanged. mine: do it on my Mac
  help: [{ room: string; list: string; yes: boolean; minutes?: number | null; keep?: number; always?: number; signed?: Event }, void] // always: until when
  checkPart: [{ room: string; list: string; part: string; right: boolean; why?: string; signed?: Event }, void]
  addFile: [{ job: string; list?: string; part?: string }, void] // opens the Mac's own window for choosing
  paid: [{ room: string; step: string; member: string; signed?: Event }, void]
  /** 0.4: a second Mac of the same person asks its main Mac for a part to do, and says what came of the last one. Nothing is pushed at it. */
  work: [{ free: boolean; mac?: string; done?: { id: string; result: PartResult | null } },
    { work?: { id: string; ask: PartAsk; before: { title: string; result: PartResult }[]; minutes: number; list: string; part: string; wrong?: string }; unwork?: string[] }]
  // 0.3, Watch and Control in a room. One switch at a time: each is off until it is turned on
  share: [{ room: string; person: string; watch?: boolean; control?: boolean; minutes?: number } | { room: string; keep: boolean }, void] // keep: keep it showing while one uses the window oneself
  reach: [{ room: string; person: string; point?: Spot; words?: string; key?: "Return"; pass?: true }, void] // in a window somebody gave control of. pass: lets the hand go
  // 0.3, recipes in a circle. Only the flow goes: never a login, nor any way into a Mac
  sendRecipe: [{ recipe: string; circle: string; see?: true }, { shown: Draft & { name: string } }] // see: only shows what would go
  keepRecipe: [{ id: string; newer?: true }, { recipe: string }] // someone else's, kept among one's own
  // 0.3, one person with several Macs. mac: on the Mac that is added, with the main Mac's code. till: what such a Mac asks of the main one
  // main: on a Mac that isn't the main one, it is from now on. On the main one, it only takes the note about the missing Mac away
  mac: [{ join: string } | { leave: true } | { main: true } | { both: string; picked?: true }, { words?: string[]; main?: true }] // both: said by a Mac made the main one by hand to the one before it. main: the person picked the one asked
  // what a person's other Mac asks of the main one: the circles it is in, and to be put on their card in one of them
  ownMac: [{ list: true } | { circle: string; mac: { id: string; key: string; line: string; meet: string } }, { circles?: string[]; start?: { member: string; pact: { id: string; key: string; secret: string }; lists: unknown[]; cards: Record<string, unknown[]>; lefts: unknown[] } }]
  till: [{ hold: { id: string; at: number; cents: number; currency: string } } | { spent: { id: string; at: number; cents: number; currency: string; result: Result } } | { free: string } | { limits: Partial<Limits> }, { spentCents: number }]
}

// ---------- On the line ----------

// It is a WebSocket at /line. A window's first message is hello, with the code from its address (#code=…) or the key it
// got before. Without either, the service closes the line with 4401. It asks for nothing until it is welcome.
export type Hello = { hello: { code: string } | { key: string } | { paired: true } } // paired: only believed on a sealed line
export type Welcome = { welcome: { key: string } } // kept in this browser only

export type Ask =
  | { id: number; do: keyof Commands; with: unknown }
  | { watch: Record<string, number>; hidden?: true } // every view it is showing now, with the version it has, or 0. The rest stop. hidden: nobody can see the window
/**
 * Changes to a view, applied in order. With a value: set it there. In a list, the place after the last one adds to it.
 * Without a value: take it away. In a list, the later ones move down. An empty path is the whole view.
 * A list that gains something anywhere but at its end is sent whole.
 */
export type Patch = ([path: (string | number)[], value: unknown] | [path: (string | number)[]])[]
export type Tell =
  | { id: number; ok: true; got: unknown }
  | { id: number; ok: false; why: string } // in plain words, ready to show
  | { view: string; v: number; all: unknown } // null if there is no such thing, such as a job that was forgotten. A window keeps the last v it was told, whatever the number
  | { view: string; v: number; set: Patch }

// ---------- Someone else: a friend in one job for a while ----------

/** A friend as the owner sees them. control: they have the window now. wait: the owner took it from them, and only the owner gives it back. */
export type Friend = Browser & { job: string; may: "watch" | "control"; until: number; control: boolean; wait: boolean; keep: boolean; whole: boolean } // keep: "Keep showing" is ticked. whole: "Show them my whole screen" is, for this visit

/** An invitation made here, as the one window lists it. to: the address it was mailed to. link: the whole link, for
 *  one that is passed on or scanned. circle, second: what it asks besides being a friend. sent: nobody answered yet.
 *  asks: someone confirmed a link, and the owner is asked whether to let them in. name, address: who confirmed. */
export type Invite = { id: string; to?: string; link?: string; at: number; until: number; circle?: string; second?: number; state: "sent" | "asks" | "accepted" | "declined"; name?: string; address?: string }

/** A friend on the list: someone who confirmed an invitation made here. name: theirs, or the address while they
 *  have given none. at: when they first accepted. second: they say a second yes now. circles: the circles they came
 *  into by invitation and are still in, by name. reach: this Mac knows their browser, so they can be let into a job
 *  from the list. job: the one they are in now. */
export type Known = { id: string; name: string; to: string; at: number; second?: true; circles?: string[]; reach: boolean; job?: string }

/**
 * All a friend's browser is told. No chat, wish, amounts, limits, questions' words, recording, proof or files.
 * control: who has the window. other: another friend. wait: the owner took over, and control comes back only if they give it.
 * shows: whether there is a picture for them, or why not. owner: the owner is in control. private: they type something
 * private. nothing: the job has no window open. asks: something waits for the owner.
 */
export type Visit = {
  id: string // who they are in the job's record: what their browser signs as
  owner: { name: string; avatar: Me["avatar"] }
  job: string; may: "watch" | "control"; until: number
  control: "pact" | "you" | "owner" | "other"; wait: boolean
  who?: string // with "other": the friend who is in control, as the owner calls them
  shows: "picture" | "owner" | "private" | "nothing"
  whole?: true // the owner shows them the whole screen: the picture is that, and nothing of theirs reaches it
  asks: boolean
}
