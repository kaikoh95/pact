// What gets signed and kept. Contents never appear here, only their fingerprints.
// Each job is a Pact with one member. A room is a record of its own, which several people write in.
import type { Hidden } from "./room.ts"

export type Id = string // 16 random bytes in base64url. Whoever calls the engine makes them
export type Hex = string
/** A salted SHA-256 of contents that stay in their owner's own store. */
export type Print = Hex

export type Kind = "fire" | "water" | "grass"

/** Six things in the world that can't simply be undone. Pact always asks before them. */
export type Weighty = "pay" | "book" | "send" | "delete" | "share" | "sign_in"
/** What an action does in the world. Pact works it out for itself. What an AI says about it never counts. */
export type Meaning = "look" | "harmless" | "unsure" | Weighty

/** A person signs with the key of the device they used. Their Pact and the gate have keys of their own. */
export type Signer =
  | { as: "person"; id: Id; device: Id }
  | { as: "pact"; id: Id }
  | { as: "gate"; id: Id }
  | { as: "guest"; id: Id; pact?: true } // a friend, or the one who gives the second yes. pact: the friend's own Pact

export type Device = { id: Id; name: string; key: Hex }
export type Guest = { id: Id; key: Hex; may: "watch" | "control"; until: number; pact?: Hex } // no name: it is private. pact: their Pact's key, only with control
export type Passport = { pact: Id; person: Id; key: Hex; avatar: Kind; ai: string } // ai: what it says it uses

export type Money = { cents: number; currency: string } // whole cents, and three letters such as USD

/** What a person lets their Pact do. It is in their own log and never in a job's: there, only its fingerprint shows. */
export type Limits = {
  currency: string
  freeCents: number // paid without asking, up to this much for one thing. Starts at 0
  oneCents: number // above this, the question says that it is over their limit. They can still say yes
  monthCents: number // the same, for everything in one calendar month
  messages: "draft" | "ask" | "people" | "never"
  people: string[] // who "people" means
  off: string[] // apps and sites they have switched off, by bundle id or host name
  /** Weighty things they no longer want to be asked about, each with an end date. */
  free: { what: Exclude<Weighty, "pay">; where?: string; until: number }[]
  second?: { cents: number; from: Id; key: Hex } // above this, someone they trust has to say yes as well
  spoken?: { cents: number; also: Exclude<Weighty, "pay">[] } // what may be agreed out loud. Not there: nothing
}

export type Terms = { goal: Print; members: Id[]; opened: number; until: number }
/** Permission for one job, which everyone in it can see. most: this job's own limit, if it was given one. */
/** part: this job is one part of somebody's list. only: an own part's places. Without it: the clean window. */
/** after: the grant whose place this one takes, which its person ended first: a promise's budget that they changed. What
 *  was paid under the earlier one counts under this one too, so that a new amount never starts the count again. */
export type Grant = { id: Id; from: Id; to: Id; parent?: Id; most?: Money; limits: Print; until: number; part?: { room?: Id; list: Id; part: Id; only?: string[] }; after?: Id }

export type Role = "button" | "link" | "field" | "box" | "choice" | "menu" | "tab" | "slider" | "item" | "other"
export type Act = "open" | "look" | "press" | "choose" | "point" | "type" | "keys" | "scroll" | "wait"
export type Where = { app: string; site?: string } // bundle id, and host name in a browser
/** what: the fingerprint of exactly which control or words. A yes is for this one action, once. */
export type Action = { id: Id; grant: Id; act: Act; meaning: Meaning; where: Where; money?: Money; to?: string; what: Print; touch?: Id; step?: Id; owes?: Id } // touch: a friend's finger, not the Pact's. step: it waits for the room's yes to this. owes: a share, and whom it is owed to

export type Outcome = "allow" | "ask" | "refuse"
export type Reason =
  | "ok" | "allowed_ahead" | "needs_yes" | "unsure" | "over_limit" | "over_month" | "amount_unclear"
  | "declined" | "drafts_only" | "messages_off" | "switched_off"
  | "person_in_control" | "paused" | "no_grant" | "expired" | "closed" | "already_decided" | "unproven" | "needs_second"
  | "needs_group" | "month_unknown" | "for_asker" | "outside"
  | "needs_press" // a spoken yes that isn't enough. The question stays open

export type Result = "done" | "failed" | "unknown"
export type Private = "password" | "card" | "code" | "check" // what only the person does, while the avatar covers its eyes

/** What can be written about a job. */
export type JobBody =
  | { kind: "pact.opened"; terms: Terms; devices: Device[]; gate: Hex } // the devices of whoever opens it, and the gate they trust with it
  | { kind: "passport.added"; passport: Passport }
  | { kind: "grant.given"; grant: Grant }
  | { kind: "grant.ended"; grant: Id }
  | { kind: "action.asked"; action: Action }
  | { kind: "action.answered"; action: Id; yes: boolean; over?: boolean; spoken?: true } // over: yes, although it is over their limit. spoken: it was heard, not pressed. The gate checks what it may cover
  | { kind: "action.decided"; action: Id; outcome: Outcome; reason: Reason; also?: "month_unknown" } // also: what else the question says
  | { kind: "action.done"; action: Id; result: Result; evidence: Print }
  | { kind: "question.asked"; question: Id; words: Print }
  | { kind: "question.answered"; question: Id; words: Print }
  | { kind: "steer.given"; words: Print }
  | { kind: "control.taken"; why: "chose" | "touched" | "private" }
  | { kind: "control.returned"; to?: Id }
  | { kind: "device.added"; device: Device } // a phone paired while the job runs. Signed by a device already in it
  | { kind: "guest.added"; guest: Guest }
  | { kind: "guest.ended"; guest: Id; why: "time" | "owner" | "left" }
  | { kind: "touch.made"; touch: Id; what: Print } // signed by the friend's browser: which touch, where, in which picture
  | { kind: "action.seconded"; action: Id; asked: Hex; yes: boolean } // asked: the hash of the whole entry they said yes to
  | { kind: "step.heard"; action: Id; step: Id; yes: boolean; seen: Seen } // signed by the gate: what the room said, and where in its record
  | { kind: "private.done"; what: Private }
  | { kind: "passport.paused" }
  | { kind: "passport.resumed" }
  | { kind: "recording.kept"; print: Hex; seconds: number }
  | { kind: "checkpoint.signed"; n: number; head: Hex }
  | { kind: "pact.closed"; outcome: "done" | "stopped" | "failed" | "expired"; result: Print }
  | PromiseBody
  | Exclude<ListBody, { kind: "help.offered" | "help.ended" }>

/** A promise: a job that sleeps and comes back, in one record from the word given to how it ended.
 *  terms: the print of what was promised, in words that stay with the person. by: the date it is for; without one it
 *  is a routine. A look is signed by the Pact that did it: found is the print of what it found and why it looks next
 *  when it does. missed: the looks that fell away before this one, while the Mac slept or was off.
 *  A budget is never rewritten: the person ends the grant that carried it and gives a fresh one, and the change names it.
 *  A date that its person moves, or takes away, moves the end of the record with it, and only they can: the change
 *  names the new end (until), and the grant is given anew to that end in the same way. Without a date the end is NO_END.
 *  kept and broken are the gate's to say, and only about what the Pact did. released is the person's alone.
 *  seen: what the same person's Pact saw of it while it was doing another job of theirs, with no look of its own. It
 *  is signed as a look is, and is no look: found is the print of what it saw and where, job the job it was doing. */
export type PromiseBody =
  | { kind: "promise.made"; terms: Print; by?: number }
  | { kind: "promise.changed"; terms: Print; by?: number; paused?: boolean; grant?: Id; budget?: Money; until?: number } // grant: its budget or its end changed, and this is the fresh grant the person gave for it. budget: that grant's amount, or none with it. until: the record's end from here on
  | { kind: "promise.looked"; n: number; due: number; found: Print; next?: number; missed?: number }
  | { kind: "promise.seen"; found: Print; job: Id }
  | { kind: "promise.ended"; outcome: "kept" | "broken" | "released"; why: Print }

/** What can be written in a person's own log, which is about them and not about one job. */
export type OwnBody =
  | { kind: "person.made"; person: Id; device: Device; gate: Hex }
  | { kind: "device.added"; device: Device }
  | { kind: "device.removed"; device: Id }
  | { kind: "passport.added"; passport: Passport }
  | { kind: "passport.paused" }
  | { kind: "passport.resumed" }
  | { kind: "limits.set"; limits: Limits }
  | { kind: "recipe.signed"; recipe: Id; version: number; print: Hex }
  | { kind: "recipe.ended"; recipe: Id }
  | { kind: "update.approved"; version: string; had: string; from?: Id } // their yes to putting a newer Pact on this Mac. had: the one it has. from: the paired browser of theirs that asked, if it wasn't the Mac's own window
  | { kind: "update.ended"; version: string; had: string; outcome: "done" | "back" | "failed" | "refused" | "later" } // signed by the gate: how that went. back: the new one didn't start well and the one from before is back. refused: the download didn't check out
  | { kind: "wider.asked"; what: "device" | "mac" | "limits" | "second" | "spoken" | "signIn"; from: Id } // something that widens what can be done, asked from a paired browser. from: which one. signIn: a browser was let in by signing in to the person's account, and from is that browser

export type Body = JobBody | OwnBody

// ---------- A list of parts ----------

/** One part of a job. ask: the print of its words. own: the places an own part needs, bundle ids and host names, and then `for` has exactly one. */
export type Part = { id: Id; title: Print; ask: Print; after: Id[]; from?: number; minutes: number; for?: Id[]; own?: string[] }

/** The same in a room's record and, for one's own Macs, in a job's. by a member's person or Pact. */
export type ListBody =
  | { kind: "list.made"; list: Id; v: number; parts: Part[] } // whole each time
  | { kind: "help.offered"; list: Id }
  | { kind: "help.ended"; list: Id }
  | { kind: "part.taken"; list: Id; part: Id; mac?: Id } // mac: which of the person's own, if not the one that signs
  | { kind: "part.back"; list: Id; part: Id; taken: Hex; why: "back" | "quiet" | "late" }
  | { kind: "part.done"; list: Id; part: Id; taken: Hex; result: Print; ai: string } // taken: the hash of the part.taken entry. ai: the kind of AI
  | { kind: "part.checked"; list: Id; part: Id; done: Hex; how: "form" | "looked" | "read" | "person"; found: "right" | "wrong"; why: Print; ai?: string }
  | { kind: "part.used"; list: Id; part: Id; done: Hex } // without a check, or in spite of one
  | { kind: "list.ended"; list: Id; outcome: "done" | "stopped"; from: Hex[]; result: Print }

// ---------- A room's record ----------

/** The newest entry its writer had seen, so that nobody's signature can be moved into another story. */
export type Seen = { n: number; head: Hex }
/** own: everyone for themselves. No step can be asked but one with shares. */
export type Rule = { by: "all" } | { by: "most" } | { by: "leader"; leader: Id } | { by: "own" }
/** until: when the room is over. join: until then, the first step waits for those who haven't said. */
export type RoomTerms = {
  goal: Print; members: { id: Id; card: number; devices: Device[]; pact: { id: Id; key: Hex } }[]; // card: its number. The rest is exactly what is on it
  rule: Rule; opened: number; join: number; until: number
  after?: { log: Id; n: number; head: Hex; still: Id[] } // the room this one goes on from. still: who counts, here or not
  most?: Money // what all steps together may cost
}
/** own: the hash of action.asked in the asker's own record. */
export type Step = {
  id: Id; meaning: Exclude<Weighty, "sign_in"> | "unsure"; where: Where; money?: Money; what: Print; own: Hex; until: number
  shares?: { pays: Id; cents: Record<Id, number> } // who pays for all, and what each one's part of it is
}

export type RoomBody =
  | { kind: "room.opened"; terms: RoomTerms; gate: Hex } // the terms name everyone's keys, so that joining brings none
  | { kind: "member.joined"; terms: Hex } // the hash of entry 1
  | { kind: "member.left"; member: Id; why: "left" | "removed" }
  | { kind: "device.added"; device: Device }
  | { kind: "device.removed"; device: Id; pact?: Hex } // one of one's own, from a Mac: a lost phone. pact: the new key of their Pact, for a lost Mac
  | { kind: "step.asked"; step: Step; without: Id[] } // without: who is named in the room and isn't asked
  | { kind: "step.answered"; step: Id; asked: Hex; yes: boolean } // asked: the hash of the whole entry that asked
  | { kind: "step.ended"; step: Id; why: "changed" | "withdrawn" } // withdrawn covers every reason that is private
  | { kind: "step.begun"; step: Id }
  | { kind: "step.done"; step: Id; result: Result; evidence: Print }
  | { kind: "step.checked"; step: Id; done: Hex; found: "right" | "wrong" }
  | { kind: "checkpoint.signed"; n: number; head: Hex }
  | { kind: "room.closed"; outcome: "done" | "stopped" | "failed" | "expired" }
  | ListBody
  | { kind: "share.paid"; step: Id; member: Id } // signed by who paid: this one has paid them back

/** Signed by whoever did it, over the canonical form of everything but sig. seen: only in a room's record. */
export type Event<B extends Body | RoomBody = Body> = { log: Id; nonce: Id; by: Signer; seen?: Seen; body: B; sig: Hex }
/** Added by the service, which signs { n, prev, at, event }, or in a room's record { n, prev, step, rest }, where rest
 *  is the hash of { at, event }. hash is the SHA-256 of the same form. The first prev is 64 zeros. */
export type Entry<B extends Body | RoomBody = Body> = { n: number; prev: Hex; at: number; event: Event<B>; hash: Hex; sig: Hex }

/** What one person keeps on their own device, apart from the record, to catch it being rewritten. */
/** rooms: the gate of each room's record, which is the Mac's that keeps its order. The devices there are in `devices`. */
export type Kept = { gate: Hex; devices: Device[]; checkpoints: { log: Id; n: number; head: Hex }[]; rooms?: { log: Id; gate: Hex }[] }

/** What someone needs to check a job without trusting whoever sent it. A kept copy of their own makes it certain. */
/** room: for a job that had a group's yes, its room's record without what belongs to other steps. */
export type Proof = { pact: 1; entries: Entry[]; room?: (Entry<RoomBody> | Hidden)[] }

/** One line of the answer to "Why?". */
export type Why = { words: string; who: "you" | "pact" | "gate" | "ai" | "other"; note?: string; at: number } // other: someone else, named in the words

// ---------- Recipes ----------

/** How to find a control again: its kind and name, and where it sits if several match. */
export type Find = { role: Role; name: string; near?: string; nth?: number }
/** Something the person fills in each time. What they typed the first time is never kept. */
export type Blank = { id: string; ask: string; like?: string; private?: Private }
export type Words = string // may hold {blank ids}
export type RecipeStep = {
  words: Words // what the person reads, such as "Pick the first free time"
  // Only in an exact recipe:
  act?: Exclude<Act, "look" | "point">
  where?: Where
  url?: Words
  find?: Find
  type?: Words // or what to choose
  keys?: string
  /** What Pact found it to mean when it was made. It is worked out again every time it runs. */
  meaning?: Meaning
  yours?: Private // the person does this one
}
export type Recipe = {
  id: Id
  version: number
  name: string
  about: string
  kind: "steps" | "exact"
  needs: { macs: number; apps: string[]; signedIn: string[]; people?: number } // people: how many different ones a list of parts needs, with the asker
  blanks: Blank[]
  steps: RecipeStep[]
  made: { by: Id; at: number; from: Id } // the person, when, and the job it came from
  parts?: RecipePart[] // a list for several: never who did them, their Macs or what came back
}
/** One part of a recipe for several. after: places in the list, from 1. person: "person 1", "person 2", for a part that was for somebody certain. */
export type RecipePart = { title: Words; words: Words; columns?: string[]; rows?: Words[]; after: number[]; minutes: number; person?: number; own?: string[] }
