// Rooms on several Macs. The Mac that opened a room puts its entries in order, and every other Mac checks each one and
// does its own counting. What a person signs goes to everyone in the room, not only to that Mac, so that it can't
// leave something out unnoticed. Nothing here believes another Mac: an entry is taken only by the rules of the record.
import { days, limits, minutes, shown } from "../../engine/src/limits.ts"
import { storiesProof } from "./room-proof.ts"
import { randomBytes } from "node:crypto"
import { newKeys, print } from "../../engine/src/crypto.ts"
import { written } from "../../engine/src/money.ts"
import { append, write } from "../../engine/src/record.ts"
import { acceptsRoom, applyRoom, follows, forked, full, gone, late, readRoom, take, tally, without, type Cards, type RoomState, type Theirs, partOf, type Hidden } from "../../engine/src/room.ts"
import type { Device, Entry, Event, Hex, Id, Kind, RoomBody, RoomTerms, Result, Rule, Seen, Signer, Step, Print } from "../../engine/src/types.ts"
import { readBetween, type Between, type Card } from "./between.ts"
import { newDevices, removal } from "./cards.ts"
import type { Circles } from "./circles.ts"
import type { JobLine, Room, RoomLine, Trouble } from "./contract.ts"
import { OVER } from "./group.ts"
import { newId } from "./keys.ts"
import { Sorry, type Handlers } from "./line.ts"
import type { Private } from "./private.ts"
import { ruleToStart } from "./room-rule.ts"

/** What is kept of a room beside its entries, which are kept one by one. */
export type RoomKept = {
  id: Id; circle: Id
  gate?: { secret: Hex; key: Hex } // only on the Mac that keeps the order
  title?: { salt: string; text: string }
  said?: Record<Hex, { salt: string; text: string }> // by their print: the lines a step came with, one list in each
  chat: { id: Id; who: Id; words: string; at: number }[]
  outbox: Event<RoomBody>[] // signed here and not in the record yet
  trouble?: string // what ends all that is shared here
  two?: [Entry<RoomBody>, Entry<RoomBody>] // the two entries with one number that its keeper signed
  me: Id // who this person is in it
  who: Record<Id, { name: string; avatar: Kind; pact: string }> // as last known, so that it can be read when its circle is gone
  pressing?: Id[] // steps this Mac's Pact has begun, or was beginning, and hasn't written as done
  went?: Id // the room this person went on to from this one. Nothing more is signed here but how something ended
}
export type EntryKept = { entry: Entry<RoomBody>; got: number } // got: when this Mac had it

const JOINING = minutes(limits.sharedJob.joinMinutes) // how long the first question waits for those who haven't said
const BACK = 10_000 // how long what was signed here is waited for
const LEFT_OUT = 10_000 // how long the keeper has for what somebody else signed
const AWAY = 60_000 // how long it is away before the others may go on without it
const BEAT = 500
const HOUR = minutes(limits.sharedJob.questionMinutes) // how long a question of a job's waits
// What another member can make this Mac hold has a bound.
const EARLY = limits.sharedJob.entriesAhead // entries ahead of what is here
const WAITING = limits.sharedJob.signedWaiting // things one person signed that the keeper hasn't put in
const ON = limits.room.sharedJobs // rooms that are on, for each person who opens them
const NOT_HERE = "That shared job isn’t here any more."
const NOT_UNDERSTOOD = "Pact couldn't use that. Check what you entered and try again."

export type Rooms = ReturnType<typeof openRooms>

/** What the job of this Mac's own Pact needs of its room. */
export type Group = {
  /** Asks the room, and answers yes as this person, who has just pressed. */
  ask(step: Pick<Step, "id" | "meaning" | "where" | "money" | "own">, lines: string[]): Promise<void>
  tally(step: Id): ReturnType<typeof tally>
  until(step: Id): number
  now(): number
  seen(): Seen
  /** Why nothing shared can go ahead here, if nothing can. */
  stopped(): string | undefined
  end(step: Id, why: "changed" | "withdrawn"): Promise<void>
  /** Resolves once "begun" is in this Mac's own copy. If it rejects, nothing may be pressed. */
  begin(step: Id): Promise<void>
  done(step: Id, result: Result, evidence: Print): Promise<void>
}

/** What rooms need of the circles they are in. Practice brings its own, with lines inside the Mac. */
export type Under = {
  list(): { id: Id }[]
  of(circle: Id): Pick<ReturnType<Circles["of"]>, "me" | "keys" | "mesh" | "cards" | "history" | "card"> & { rule?: ReturnType<Circles["of"]>["rule"] } // rule: the circle's own. The practice circle has none
  attach: Circles["attach"]
  touched: Circles["touched"]
  onChange: Circles["onChange"]
}

export function openRooms(o: {
  circles: Under
  private: Private
  now(): number
  later?(ms: number, done: () => void): () => void
  jobs?(room: Id): JobLine[] // this person's own jobs for a room
  wait?(): number // how long a voter's Mac waits before it confirms, for tests
  currency?(): string // the person's own money, for what a room may spend together
  /** A dishonest Mac, for tests: what it sends to this person instead, or nothing. */
  lie?(to: Id, m: Between): Between | undefined
  /** A dishonest keeper, for tests: whether it leaves this one out. */
  drops?(event: Event<RoomBody>): boolean
  holds?(event: Event<RoomBody>): Promise<void> | undefined // one it takes its time over, for tests
  /** What this Mac keeps of a room's record, to catch it being rewritten: the gate, everyone's devices and the newest entry. */
  keeps?(copy: { log: Id; gate: Hex; devices: Device[]; n: number; head: Hex }): void
}) {
  type Live = {
    kept: RoomKept; state: RoomState; entries: Entry<RoomBody>[]; got: number[]
    heard: Map<Id, { event: Event<RoomBody>; at: number }> // by nonce: what others signed that isn't in the record yet
    ahead: Map<number, Entry<RoomBody>> // entries that came before their turn, or before a card did
    hold?: () => void // keeps the lines of the circle open
    since?: number // since when the keeper hasn't been within reach
    confirming?: () => void
  }
  const later = o.later ?? ((ms: number, done: () => void) => { const timer = setTimeout(done, ms); return () => clearTimeout(timer) })
  const wait = o.wait ?? (() => 1000 + Math.random() * 4000)
  const mostIn = () => o.currency?.() ?? "USD"
  const live = new Map<Id, Live>()
  const listeners = new Set<(room: Id) => void>()
  const waiting = new Map<Id, (entry: Entry<RoomBody>) => void>() // by nonce: who waits for what they signed
  const refusing = new Map<Id, (why: string) => void>() // by nonce: the same, for the keeper's "refused"
  const adding = new Map<string, Promise<void>>() // by room and device: a device of one's own on its way into the record
  const doing = new Set<Id>(), gaveUp = new Set<Id>() // steps: being pressed now, and given up before anything was
  const told = new Set<Id>() // steps of one's own whose outcome has been said once
  const followed = new Map<Id, { mesh: unknown; off(): void }>() // by circle
  let beat: (() => void) | undefined, closed = false

  const changed = (r: Live) => {
    for (const listen of [...listeners]) listen(r.kept.id)
    o.circles.touched(r.kept.circle)
  }
  const save = (r: Live) => o.private.put("room", r.kept.id, r.kept)

  // ---------- Who is who ----------

  const circle = (r: Live) => {
    try { return o.circles.of(r.kept.circle) }
    catch { return undefined } // this Mac is out of it
  }
  /** This person, while the room's circle is the one it was opened in. A later circle of the same name takes nothing on. */
  const me = (r: Live) => circle(r)?.me === r.kept.me ? r.kept.me : undefined
  /** Those in the room who are in its circle now. Nobody else is sent anything of it. */
  const reached = (r: Live): Id[] => {
    const c = me(r) === undefined ? undefined : circle(r)
    // this person too: a second Mac of theirs hears and speaks as they do. With one Mac there is nobody to send to
    return c ? named(r).filter(m => c.cards[m] && (m !== c.me || c.cards[m]!.macs.length > 1)) : []
  }
  /** The names and faces of those in it, as they are now. */
  function note(r: Live) {
    const c = circle(r)
    for (const id of named(r)) {
      const card = c?.cards[id]
      if (card) r.kept.who[id] = { name: card.name, avatar: card.avatar, pact: card.pact.name }
    }
  }
  const keeper = (r: Live) => r.state.opener!
  const keeping = (r: Live) => r.kept.gate !== undefined
  const named = (r: Live): Id[] => r.state.terms?.members.map(m => m.id) ?? []
  const devicesOf = (card: Card): Device[] => [...card.macs.map(m => ({ id: m.id, name: "Mac" as const, key: m.key })), ...card.phones.map(p => ({ id: p.id, name: "Phone" as const, key: p.key }))]
  const cards = (circleId: Id): Cards => (member, v) => {
    const card = o.circles.of(circleId).card(member, v)
    return card && { devices: devicesOf(card), pact: { id: card.pact.id, key: card.pact.key } }
  }
  const nameOf = (r: Live, member: Id) => circle(r)?.cards[member]?.name ?? r.kept.who[member]?.name ?? "Someone"
  /** The devices here that their person's newest card no longer has. */
  const lost = (r: Live): Theirs[] => {
    const c = circle(r)
    return c ? gone(r.state, member => { const all = c.history(member); return all.length ? all.map(devicesOf) : undefined }) : []
  }
  const inIt = (r: Live, member: Id) => r.state.members[member]?.joined === true && !r.state.members[member]!.left

  /** Over for this Mac: nothing more will happen in it but how something ended. */
  const over = (r: Live) => r.state.status === "closed" || o.now() >= r.state.terms!.until ||
    // one left, and nobody who may still come
    (named(r).filter(m => !r.state.members[m]!.left && r.state.members[m]!.joined).length < 2 &&
      (o.now() >= r.state.terms!.join || named(r).every(m => r.state.members[m]!.left || r.state.members[m]!.joined))) ||
    r.kept.trouble !== undefined || me(r) === undefined || r.state.members[r.kept.me]?.left === true

  /** How many rooms that are on this person opened. One whose opener told two stories is kept on until its time. */
  const onBy = (circleId: Id, opener: Id): number => [...live.values()].filter(r => r.kept.circle === circleId && keeper(r) === opener &&
    (!over(r) || r.kept.trouble !== undefined && o.now() < r.state.terms!.until)).length

  // ---------- Saying ----------

  function send(r: Live, to: Id | "all", m: Between) {
    const c = circle(r), there = reached(r)
    for (const member of to === "all" ? there : [to]) {
      if (!c || !there.includes(member)) continue // who isn't named, or isn't in the circle now, hears nothing of it
      const said = o.lie ? o.lie(member, m) : m
      if (said) c.mesh?.send(member, said)
    }
  }

  /** The words behind a step's print, for those in the room. */
  const wordsOf = (r: Live, print: Hex): Between | undefined => {
    const said = r.kept.said?.[print]
    return said && { contents: { print, salt: said.salt, text: said.text } }
  }
  const asksFor = (event: Event<RoomBody>): Hex | undefined => event.body.kind === "step.asked" ? event.body.step.what : undefined

  function sendFrom(r: Live, to: Id, from: number) {
    for (const entry of r.entries.slice(from - 1)) {
      send(r, to, { entry })
      const words = asksFor(entry.event) && wordsOf(r, asksFor(entry.event)!)
      if (words) send(r, to, words)
    }
  }

  const lines = (text: string | undefined): string[] => {
    try {
      const list = JSON.parse(text ?? "[]") as unknown
      return Array.isArray(list) ? list.filter((line): line is string => typeof line === "string").slice(0, 12).map(line => line.slice(0, 500)) : []
    } catch { return [] }
  }

  // ---------- The record ----------

  function keep(r: Live, entry: Entry<RoomBody>, got: number) {
    o.private.put("entry", `${r.kept.id} ${entry.n}`, { entry, got }, r.kept.id) // before anyone hears of it: never a second one with its number
    r.entries.push(entry)
    r.got[entry.n] = got
  }

  /** After one or more entries were taken. */
  function settle(r: Live) {
    note(r)
    for (const entry of r.entries) {
      waiting.get(entry.event.nonce)?.(entry)
      waiting.delete(entry.event.nonce)
      refusing.delete(entry.event.nonce)
      r.heard.delete(entry.event.nonce)
    }
    r.kept.outbox = r.kept.outbox.filter(event => !Object.hasOwn(r.state.nonces, event.nonce))
    save(r)
    keepCopy(r)
    hold(r)
    confirm(r)
    finish(r)
    changed(r)
    for (const other of beside(r)) changed(other)
  }

  function keepCopy({ kept: { id }, state, entries }: Live) {
    if (!o.keeps || !state.n) return
    const devices = entries.flatMap(({ event: { body } }) =>
      body.kind === "room.opened" ? body.terms.members.flatMap(m => m.devices) : body.kind === "device.added" ? [body.device] : [])
    try {
      o.keeps({ log: id, gate: state.gate!, devices, n: state.n, head: state.heads[state.n]! })
    } catch (error) {
      console.error(`Pact couldn't keep a copy of a shared job: ${error instanceof Error ? error.name : "unknown"}`)
    }
  }

  /** A step of one's own that is begun in the record and that nobody is pressing is written as done: not done if it was
   *  given up before the press, and otherwise, as after a crash, nobody knows. */
  function finish(r: Live) {
    for (const step of r.kept.pressing ?? []) {
      const asked = r.state.steps[step]
      if (asked?.done) {
        r.kept.pressing = r.kept.pressing!.filter(one => one !== step)
        save(r)
      } else if (asked?.begun && !doing.has(step)) {
        doing.add(step)
        put(r, "pact", { kind: "step.done", step, result: gaveUp.has(step) ? "failed" : "unknown", evidence: print("", newId()) })
          .catch(() => {}).finally(() => doing.delete(step))
      }
    }
  }

  /** While a room is on, its circle's lines stay. */
  function hold(r: Live) {
    const on = !over(r)
    if (on && !r.hold) r.hold = circle(r)!.mesh?.open("room")
    else if (!on && r.hold) {
      r.hold()
      r.hold = undefined
    }
  }

  /** On the Mac that keeps the order: puts what was signed in its place, or says why not. */
  function order(r: Live, event: Event<RoomBody>, from?: Id) {
    if (Object.hasOwn(r.state.nonces, event.nonce) || o.drops?.(event)) return
    const held = o.holds?.(event)
    if (held) return void held.then(() => order(r, event, from))
    const at = Math.max(o.now(), r.state.at)
    const why = acceptsRoom(r.state, event, at)
    if (why !== null) {
      if (from !== undefined) send(r, from, { refused: event.nonce, why })
      return why
    }
    const entry = append(r.entries.at(-1), event, at, r.kept.gate!.secret)
    keep(r, entry, o.now())
    applyRoom(r.state, entry)
    send(r, "all", { entry })
    settle(r)
  }

  /** Two entries at one place: the Mac that keeps the order told two stories. Everyone is shown both. */
  function fork(r: Live, theirs: Entry<RoomBody>) {
    const mine = r.entries[theirs.n - 1]!
    // Two openings are told apart by the opener's newest card. With no card to hand, forked() may blame somebody whose
    // Mac was lost, so then its answer means "not known", and nothing is decided or shown.
    if (theirs.n === 1 && !circle(r)?.cards[keeper(r)]) return
    if (!forked(mine, theirs, r.state.gate, theirs.n === 1 ? cards(r.kept.circle) : undefined)) return
    if (r.kept.trouble) return
    r.kept.trouble = `${nameOf(r, keeper(r))}’s Mac told different things to different people.`
    r.kept.two = [mine, theirs]
    save(r)
    send(r, "all", { entry: mine })
    send(r, "all", { entry: theirs })
    hold(r)
    changed(r)
  }

  /** An entry from another Mac, from the keeper or from whoever has it. */
  function entry(r: Live, from: Id, one: Entry<RoomBody>) {
    if (one.n <= r.state.n) return one.hash === r.state.heads[one.n] ? undefined : fork(r, one)
    if (keeping(r)) return // only this Mac makes them
    if (one.n - r.state.n > (r.state.n >= full ? 1 : EARLY)) return
    r.ahead.set(one.n, one)
    let took = false
    for (let next = r.ahead.get(r.state.n + 1); next && !r.kept.trouble; next = r.ahead.get(r.state.n + 1)) {
      const problem = take(r.state, next, { now: o.now(), cards: cards(r.kept.circle) })
      if (problem === null) {
        r.ahead.delete(next.n)
        keep(r, next, o.now())
        took = true
        continue
      }
      // a card that isn't here is asked for, and the entry waits for it
      if (typeof problem === "object" && "card" in problem) return void circle(r)!.mesh?.send(from, { want: { cards: [problem.card] } })
      r.ahead.delete(next.n)
      if (problem === "link" && next.n === r.state.n + 1) fork(r, next)
    }
    if (took) {
      settle(r)
      // everyone tells everyone its newest, so that two stories, or one left out, show
      const newest = r.entries.at(-1)!
      for (const member of named(r)) if (member !== from && member !== keeper(r)) send(r, member, { entry: newest })
    }
    if (r.ahead.size && !r.ahead.has(r.state.n + 1)) send(r, from, { want: { room: [r.kept.id, r.state.n + 1] } })
  }

  /** A first entry of a room that this Mac hasn't got. */
  function opened(circleId: Id, from: Id, first: Entry<RoomBody>) {
    const c = o.circles.of(circleId)
    const body = first.event.body
    if (body.kind !== "room.opened" || !body.terms?.members?.some(m => m.id === c.me) || !body.terms.members.every(m => c.cards[m.id])) return
    // one more isn't taken in until another is over. It is offered again at the next line
    if (onBy(circleId, first.event.by.id) >= ON) return
    const state = readRoom([])
    const problem = take(state, first, { now: o.now(), cards: cards(circleId) })
    if (problem !== null && typeof problem === "object" && "card" in problem) return void c.mesh?.send(from, { want: { cards: [problem.card] } })
    const kept: RoomKept = { id: first.event.log, circle: circleId, me: c.me, who: {}, chat: [], outbox: [] }
    if (problem !== null) {
      if (typeof problem !== "object") return
      kept.trouble = `This isn’t the ${c.cards[problem.stranger]?.name ?? "person"} you know.`
      c.mesh?.send(first.event.by.id, { want: { cards: [problem.stranger] } }) // two cards with one number would show
      applyRoom(state, first)
    }
    const r: Live = { kept, state, entries: [], got: [], heard: new Map(), ahead: new Map() }
    live.set(kept.id, r)
    save(r)
    keep(r, first, o.now())
    settle(r)
    send(r, from, { want: { room: [kept.id, 2] } })
  }

  /** What somebody else signed, which the keeper has to put in. */
  function event(r: Live, from: Id, one: Event<RoomBody>) {
    if (keeping(r)) return void order(r, one, from)
    if (Object.hasOwn(r.state.nonces, one.nonce) || acceptsRoom(r.state, one, Math.max(o.now(), r.state.at)) !== null) return
    if ([...r.heard.values()].filter(h => h.event.by.id === one.by.id).length >= WAITING) return
    r.heard.set(one.nonce, { event: one, at: o.now() })
  }

  function heard(circleId: Id, from: { member: Id; mac: Id }, m: Between) {
    // someone who was taken out may still be on a line, for the circle's last words and nothing else
    try { if (!o.circles.of(circleId).cards[from.member]) return } catch { return }
    const of = (id: Id) => {
      const r = live.get(id)
      return r && r.kept.circle === circleId && me(r) !== undefined && named(r).includes(from.member) ? r : undefined
    }
    if ("know" in m) {
      for (const [id, theirs] of Object.entries(m.know.rooms)) {
        const r = of(id)
        if (!r) {
          if (!live.has(id)) o.circles.of(circleId).mesh?.send(from.member, { want: { room: [id, 1] } })
          continue
        }
        if (theirs.n > r.state.n) send(r, from.member, { want: { room: [id, r.state.n + 1] } })
        else if (theirs.head !== r.state.heads[theirs.n]) send(r, from.member, { entry: r.entries[theirs.n - 1]! })
      }
      for (const r of live.values()) {
        if (r.kept.circle !== circleId || !reached(r).includes(from.member)) continue
        const theirs = m.know.rooms[r.kept.id]?.n ?? 0
        if (theirs < r.state.n) sendFrom(r, from.member, theirs + 1)
        if (theirs === 0 && r.kept.title) send(r, from.member, { contents: { print: r.state.terms!.goal, salt: r.kept.title.salt, text: r.kept.title.text } })
        // what hasn't been put in yet is said again
        for (const one of r.kept.outbox) {
          send(r, from.member, { event: one })
          const words = asksFor(one) && wordsOf(r, asksFor(one)!)
          if (words) send(r, from.member, words)
        }
      }
      return
    }
    if ("want" in m) {
      const [id, at] = m.want.room ?? []
      const r = id === undefined ? undefined : of(id)
      if (r && at !== undefined && at >= 1) {
        sendFrom(r, from.member, at)
        if (at <= 2 && r.kept.title) send(r, from.member, { contents: { print: r.state.terms!.goal, salt: r.kept.title.salt, text: r.kept.title.text } })
      }
      return
    }
    if ("entry" in m) {
      const one = m.entry as Entry<RoomBody>
      const r = live.get(one.event.log)
      if (!r) return one.n === 1 ? opened(circleId, from.member, one) : void o.circles.of(circleId).mesh?.send(from.member, { want: { room: [one.event.log, 1] } })
      if (of(one.event.log)) entry(r, from.member, one)
      return
    }
    if ("event" in m) {
      const r = of((m.event as Event<RoomBody>).log)
      if (r) event(r, from.member, m.event as Event<RoomBody>)
      return
    }
    if ("contents" in m) {
      const { print: of_, salt, text } = m.contents
      if (print(text, salt) !== of_) return
      for (const r of live.values()) {
        if (r.kept.circle !== circleId || !named(r).includes(from.member)) continue
        // the room's words, or those of a step that is in the record or on its way there
        if (!r.kept.title && r.state.terms!.goal === of_) r.kept.title = { salt, text }
        else if (!r.kept.said?.[of_] && (Object.values(r.state.steps).some(step => step.step.what === of_) || [...r.heard.values()].some(one => asksFor(one.event) === of_))) {
          r.kept.said = { ...r.kept.said, [of_]: { salt, text } }
        } else continue
        save(r)
        changed(r)
      }
      return
    }
    if ("refused" in m) {
      // only the Mac that keeps the order says so, and only of what this Mac signed and still waits for
      for (const r of live.values()) {
        if (r.kept.circle !== circleId || keeper(r) !== from.member || !r.kept.outbox.some(one => one.nonce === m.refused)) continue
        r.kept.outbox = r.kept.outbox.filter(one => one.nonce !== m.refused)
        save(r)
        refusing.get(m.refused)?.(m.why)
      }
      return
    }
    if ("said" in m) {
      const r = of(m.said.room)
      if (!r || !inIt(r, from.member) || r.kept.chat.some(line => line.id === m.said.id)) return
      r.kept.chat = [...r.kept.chat, { id: m.said.id, who: from.member, words: m.said.words, at: m.said.at }].slice(-limits.sharedJob.chatLines)
      save(r)
      return changed(r)
    }
  }

  // ---------- Signing ----------

  /** Signs as this person or their Pact, or takes what a phone of theirs signed. Resolves once the entry is back in this
   *  Mac's own copy. words: what goes to the others right after it. */
  async function put(r: Live, as: "person" | "pact", body: RoomBody, signed?: Event<RoomBody>, words?: Between): Promise<Entry<RoomBody>> {
    const c = me(r) === undefined ? undefined : circle(r)
    if (!c) throw new Sorry(NOT_HERE)
    if (r.kept.trouble) throw new Sorry(r.kept.trouble)
    if (r.kept.went && body.kind !== "step.done" && body.kind !== "checkpoint.signed") throw new Sorry("You went on in another shared job.")
    // however the opening is dated, their own Pact waits its minutes from when it came here
    if (body.kind === "step.asked" && o.now() < r.got[1]! + JOINING && named(r).some(m => !r.state.members[m]!.joined && !r.state.members[m]!.left)) throw new Sorry("Someone may still come.")
    const by: Signer = as === "person" ? { as, id: c.me, device: c.keys.person.device } : { as, id: c.keys.pact.id }
    const made = signed ?? write(r.kept.id, newId(), by, body, (as === "person" ? c.keys.person : c.keys.pact).secret, { n: r.state.n, head: r.state.heads[r.state.n]! } as Seen) as Event<RoomBody>
    const why = acceptsRoom(r.state, made, Math.max(o.now(), r.state.at))
    if (why !== null) throw new Sorry(why)
    if (keeping(r)) {
      const refused = order(r, made)
      if (refused !== undefined) throw new Sorry(refused)
      send(r, "all", { event: made }) // so that the others know what there was to put in
      if (words) send(r, "all", words)
      return r.entries.find(e => e.event.nonce === made.nonce)!
    }
    r.kept.outbox = [...r.kept.outbox, made]
    save(r)
    const back = new Promise<Entry<RoomBody>>((done, fail) => {
      const off = later(BACK, () => {
        waiting.delete(made.nonce)
        refusing.delete(made.nonce)
        // what hasn't begun in time mustn't begin later by itself
        if (body.kind === "step.begun") {
          r.kept.outbox = r.kept.outbox.filter(one => one.nonce !== made.nonce)
          save(r)
        }
        fail(new Sorry(`${nameOf(r, keeper(r))}’s Mac hasn’t answered.`))
      })
      waiting.set(made.nonce, one => { off(); done(one) })
      // the keeper said no: whoever lost a race hears it at once, not after the wait
      refusing.set(made.nonce, why => { off(); waiting.delete(made.nonce); refusing.delete(made.nonce); fail(new Sorry(why.slice(0, 200))) })
    })
    send(r, "all", { event: made })
    if (words) send(r, "all", words)
    return back
  }

  /** After a step is done, one voter's Mac signs for the record, unless somebody already has. */
  function confirm(r: Live) {
    const mine = me(r)
    /** Whether a step that is done, and that this person was asked about, has nobody's word for its beginning yet. */
    const open = () => mine !== undefined && mine !== keeper(r) && inIt(r, mine) && Object.entries(r.state.steps).some(([id, step]) => {
      if (!step.done || step.by === mine || !step.voters.includes(mine)) return false
      const begun = r.entries.find(e => e.event.body.kind === "step.begun" && e.event.body.step === id)!.n
      return !r.entries.some(({ event: { by, body } }) => body.kind === "checkpoint.signed" && body.n >= begun && by.id !== keeper(r) && by.id !== step.by)
    })
    if (r.confirming || !open()) return
    r.confirming = later(wait(), () => {
      r.confirming = undefined
      if (open()) put(r, "person", { kind: "checkpoint.signed", n: r.state.n, head: r.state.heads[r.state.n]! }).catch(() => {})
    })
  }

  // ---------- Time ----------

  function look() {
    for (const r of live.values()) {
      const c = me(r) === undefined ? undefined : circle(r)
      if (!c) {
        r.hold?.()
        r.hold = undefined
        continue
      }
      if (keeping(r) && r.state.status === "open" && o.now() >= r.state.terms!.until) {
        order(r, write(r.kept.id, newId(), { as: "gate", id: "gate" }, { kind: "room.closed", outcome: "expired" }, r.kept.gate!.secret))
      }
      const away = !keeping(r) && !over(r) && !c.mesh?.here(keeper(r))
      const was = r.since
      r.since = away ? r.since ?? o.now() : undefined
      const stale = !keeping(r) && [...r.heard].some(([, h]) => o.now() - h.at >= LEFT_OUT && acceptsRoom(r.state, h.event, Math.max(o.now(), r.state.at)) === null)
      hold(r)
      if (away || was !== r.since || stale) changed(r)
    }
    if (!closed) beat = later(BEAT, look)
  }

  /** The other rooms here that go on from the same one. */
  const beside = (r: Live): Live[] => {
    const from = r.state.terms?.after?.log
    return from === undefined ? [] : [...live.values()].filter(other => other !== r && other.kept.circle === r.kept.circle && other.state.terms?.after?.log === from)
  }

  function trouble(r: Live): Trouble | undefined {
    if (r.kept.trouble) return { words: r.kept.trouble, ...r.kept.two && { proof: true as const } }
    // no honest Mac signs into two of them. Both signatures are in the two records
    const twice = named(r).find(m => r.state.members[m]!.joined && beside(r).some(other => other.state.members[m]?.joined))
    if (twice !== undefined) return { words: `${nameOf(r, twice)} joined both shared jobs that go on from the same one.` }
    if (keeping(r) || over(r)) return
    const whose = nameOf(r, keeper(r))
    for (const { event, at } of r.heard.values()) {
      if (o.now() - at < LEFT_OUT || acceptsRoom(r.state, event, Math.max(o.now(), r.state.at)) !== null) continue
      const who = event.by.as === "pact" ? Object.keys(r.state.members).find(m => r.state.members[m]!.pact.id === event.by.id)! : event.by.id
      // a join that is left out changes who is asked, which is the point of leaving it out
      const unasked = event.body.kind === "member.joined" && Object.entries(r.state.steps).some(([step, asked]) =>
        !asked.voters.includes(who) && ["waiting", "yes"].includes(tally(r.state, step, o.now()).is))
      return { words: `${whose}’s Mac left out what ${nameOf(r, who)} said${unasked ? `, so ${nameOf(r, who)} isn’t asked` : ""}.` }
    }
    if (r.since !== undefined) return { words: `Waiting for ${whose}’s Mac`, ...o.now() - r.since >= AWAY && { goOn: true as const } }
  }

  // ---------- Coming and going ----------

  const live_ = (id: unknown): Live => {
    const r = typeof id === "string" ? live.get(id) : undefined
    if (!r) throw new Sorry(NOT_HERE)
    return r
  }

  async function join(r: Live, yes: boolean) {
    const mine = me(r)!
    if (!yes) return void await put(r, "person", { kind: "member.left", member: mine, why: "left" })
    const after = r.state.terms!.after
    if (after) {
      const old = live.get(after.log)
      if (!old || !follows(old.entries, r.state.terms!)) throw new Sorry(`${nameOf(r, keeper(r))}’s shared job doesn’t go on from the one you have.`)
      if (old.kept.went && old.kept.went !== r.kept.id) throw new Sorry("You went on in another shared job.")
      if (!keeping(old) && circle(old)!.mesh?.here(keeper(old))) throw new Sorry(`${nameOf(old, keeper(old))} is here.`)
      old.kept.went = r.kept.id
      save(old)
    }
    await put(r, "person", { kind: "member.joined", terms: r.state.heads[1]! })
    await put(r, "person", { kind: "checkpoint.signed", n: r.state.n, head: r.state.heads[r.state.n]! })
  }

  /** What a phone signed has to be this person's, and exactly what the command says. */
  async function fromPhone(r: Live, signed: unknown, body: RoomBody): Promise<Event<RoomBody> | undefined> {
    if (signed === undefined) return
    const read = readBetween(JSON.stringify({ event: signed }), false)
    const event = read !== null && typeof read === "object" && "event" in read ? read.event as Event<RoomBody> : undefined
    const same = event && JSON.stringify(Object.entries(event.body).sort()) === JSON.stringify(Object.entries(body).sort())
    if (!same || event.log !== r.kept.id || event.by.as !== "person" || event.by.id !== r.kept.me) throw new Sorry(NOT_UNDERSTOOD)
    // a key that the card has only just got is in the room's record before what it signed is looked at
    const c = circle(r)
    if (c) bringIn(r, c)
    // a new key under the id the browser had comes in two entries: the old key out, then the new one in
    for (let coming = adding.get(`${r.kept.id} ${event.by.device}`); coming; coming = adding.get(`${r.kept.id} ${event.by.device}`)) await coming
    return event
  }
  const stepIn = (r: Live, step: unknown) => {
    if (typeof step !== "string" || !Object.hasOwn(r.state.steps, step)) throw new Sorry("Pact doesn’t know that question.")
    return r.state.steps[step]!
  }

  const handlers: Pick<Handlers, "openRoom" | "room" | "vote" | "check"> = {
    async vote({ room, step, yes, signed }) {
      const r = live_(room)
      if (typeof yes !== "boolean") throw new Sorry(NOT_UNDERSTOOD)
      const body: RoomBody = { kind: "step.answered", step, asked: stepIn(r, step).hash, yes }
      await put(r, "person", body, await fromPhone(r, signed, body))
    },
    async check({ room, step, right, signed }) {
      const r = live_(room)
      stepIn(r, step)
      if (typeof right !== "boolean") throw new Sorry(NOT_UNDERSTOOD)
      const done = r.entries.find(e => e.event.body.kind === "step.done" && e.event.body.step === step)
      if (!done) throw new Sorry("That isn’t done yet.")
      const body: RoomBody = { kind: "step.checked", step, done: done.hash, found: right ? "right" : "wrong" }
      await put(r, "person", body, await fromPhone(r, signed, body))
    },

    async openRoom(details) {
      const c = o.circles.of(details.circle)
      const words = typeof details.words === "string" ? details.words.trim().slice(0, 2000) : ""
      if (!words || !Array.isArray(details.people) || !Number.isFinite(details.minutes) || details.minutes <= 0) throw new Sorry(NOT_UNDERSTOOD)
      let after: RoomTerms["after"], people = details.people
      const old = details.after === undefined ? undefined : live_(details.after)
      if (old) {
        if (old.kept.went) throw new Sorry("You went on in another shared job.")
        if (!keeping(old) && c.mesh?.here(keeper(old))) throw new Sorry(`${nameOf(old, keeper(old))} is here.`)
        const still = Object.keys(old.state.members).filter(m => m !== keeper(old) && !old.state.members[m]!.left && (old.state.terms!.after ? old.state.terms!.after.still.includes(m) : old.state.members[m]!.joined))
        after = { log: old.kept.id, n: old.state.n, head: old.state.heads[old.state.n]!, still }
        people = named(old).filter(m => m !== c.me && !old.state.members[m]!.left) // who was away is asked in too
      }
      if (onBy(details.circle, c.me) >= ON) throw new Sorry(`You have ${shown(ON)} shared jobs open. Close one first.`)
      const members = [c.me, ...new Set(people.filter(m => m !== c.me))].map(id => {
        const card = c.cards[id]
        if (!card) throw new Sorry("That person isn’t in the room.")
        return { id, card: card.v, devices: devicesOf(card), pact: { id: card.pact.id, key: card.pact.key } }
      })
      // under the circle's own rule, unless another was chosen for this one job
      const rule = ruleToStart(details.rule, c.rule, members.map(m => m.id))
      const id = newId(), salt = newId(), gate = newKeys(new Uint8Array(randomBytes(32))), at = o.now()
      const terms: RoomTerms = {
        goal: print(words, salt), members, rule: old && rule.by === "leader" && !after!.still.includes(rule.leader) ? { by: "all" } : rule,
        opened: at, join: at + JOINING, until: at + Math.min(details.minutes * 60_000, days(limits.sharedJob.days)), ...after && { after },
        // 0.4: what all steps together may cost. A room that goes on keeps the most it had
        ...(old ? old.state.terms!.most && { most: old.state.terms!.most } : Number.isSafeInteger(details.mostCents) && details.mostCents! > 0 && { most: { cents: details.mostCents!, currency: mostIn() } }),
      }
      const made = write(id, newId(), { as: "person", id: c.me, device: c.keys.person.device }, { kind: "room.opened", terms, gate: gate.key }, c.keys.person.secret) as Event<RoomBody>
      const state = readRoom([])
      const why = acceptsRoom(state, made, at)
      if (why !== null) throw new Sorry(why)
      const first = append(undefined, made, at, gate.secret)
      const r: Live = { kept: { id, circle: details.circle, me: c.me, who: {}, gate, title: { salt, text: words }, chat: [], outbox: [] }, state, entries: [], got: [], heard: new Map(), ahead: new Map() }
      live.set(id, r)
      save(r)
      keep(r, first, o.now())
      applyRoom(state, first)
      if (old) {
        old.kept.went = id
        save(old)
      }
      send(r, "all", { entry: first })
      send(r, "all", { contents: { print: terms.goal, salt, text: words } })
      settle(r)
      return { room: id }
    },

    async room(details) {
      const r = live_(details.id), mine = me(r)!
      if (mine === undefined) throw new Sorry(NOT_HERE)
      if ("join" in details) return void await join(r, details.join === true)
      if ("leave" in details) return void await put(r, "person", { kind: "member.left", member: mine, why: "left" })
      if ("close" in details) return void await put(r, "person", { kind: "room.closed", outcome: "done" })
      if ("remove" in details) return void await put(r, "person", { kind: "member.left", member: String(details.remove), why: "removed" })
      if ("say" in details) {
        const words = String(details.say).trim().slice(0, limits.chat.letters)
        if (!words || !inIt(r, mine) || over(r)) throw new Sorry(NOT_UNDERSTOOD)
        const line = { id: newId(), who: mine, words, at: o.now() }
        r.kept.chat = [...r.kept.chat, line].slice(-limits.sharedJob.chatLines)
        save(r)
        send(r, "all", { said: { room: r.kept.id, id: line.id, words, at: line.at } })
        return changed(r)
      }
      throw new Sorry(NOT_UNDERSTOOD)
    },
  }
  // ---------- What is shown ----------

  const lineOf = (r: Live): RoomLine => {
    const mine = r.kept.me
    return { id: r.kept.id, circle: r.kept.circle, title: r.kept.title?.text ?? "A shared job", people: named(r).filter(m => inIt(r, m)).length, state: over(r) ? "over" : inIt(r, mine) ? "in" : "asked" }
  }

  /** The question, from what was signed: nothing anyone wrote beside it. */
  const titleOf = ({ meaning, money }: Step): string => {
    const amount = money && written(money, money.currency)
    if (meaning === "pay") return amount ? `Pay ${amount}?` : "Pay?"
    if (meaning === "book") return amount ? `Book for ${amount}?` : "Book this?"
    return { send: "Send this?", delete: "Delete this?", share: "Share this?", unsure: "Press this?" }[meaning]
  }

  function view(r: Live): Room {
    const c = circle(r), mine = r.kept.me, { rule, opener, until } = { rule: r.state.terms!.rule, opener: r.state.opener!, until: r.state.terms!.until }
    const out = lost(r)
    const people = named(r).map(id => ({
      id, name: nameOf(r, id), avatar: c?.cards[id]?.avatar ?? r.kept.who[id]?.avatar ?? "fire" as Kind, pact: c?.cards[id]?.pact.name ?? r.kept.who[id]?.pact ?? "",
      ...id === mine && { you: true as const }, ...c?.cards[id]?.practice && { practice: true as const }, here: me(r) !== undefined && (id === mine || !!c?.mesh?.here(id)), macs: c?.cards[id]?.macs.length ?? 0,
      state: r.state.members[id]!.left ? "left" as const : r.state.members[id]!.joined ? "in" as const : "asked" as const,
    }))
    const steps = Object.entries(r.state.steps).map(([step, asked]) => {
      const t = tally(r.state, step, o.now(), asked.by === mine ? out : [])
      const begun = r.entries.find(e => e.event.body.kind === "step.begun" && e.event.body.step === step)
      const askedAt = r.entries.find(e => e.hash === asked.hash)!
      const dated = begun && late(begun, r.got[begun.n]!)
      const at = asked.step.where.site ?? asked.step.where.app
      return {
        step, by: asked.by, title: titleOf(asked.step), lines: [at, ...lines(r.kept.said?.[asked.step.what]?.text)], answers: asked.answers, without: without(r.state), need: t.need, of: t.of, until: asked.step.until,
        ...asked.voters.includes(mine) && { you: true }, sign: { log: r.kept.id, asked: asked.hash, circle: r.kept.circle, seen: { n: r.state.n, head: r.state.heads[r.state.n]! }, me: mine, ...asked.done && { done: asked.done.hash } }, state: t.is, checked: asked.checks,
        ...asked.ended && { why: asked.ended }, ...Object.values(asked.checks).includes("wrong") && { disputed: true as const },
        ...out.some(x => asked.voters.includes(x.member)) && { gone: [...new Set(out.map(x => nameOf(r, x.member)))] },
        ...askedAt.at < r.got[1]! + JOINING && named(r).some(m => !r.entries.some(e => e.n < askedAt.n && e.event.by.id === m)) && { early: true as const },
        ...dated && { late: dated, lateAt: begun.at },
      }
    })
    const why = trouble(r)
    const own = { jobs: o.jobs?.(r.kept.id) ?? [], shares: {} }
    return { ...lineOf(r), rule, opener, until, people, steps, chat: r.kept.chat, mine: own, lists: [], shares: [], usedCents: 0, sign: { seen: { n: r.state.n, head: r.state.heads[r.state.n]! }, devices: (r.state.members[mine]?.devices ?? []).map(d => d.id), keys: (r.state.members[mine]?.devices ?? []).map(d => d.key) }, ...why && { trouble: why } }
  }

  // ---------- Following the circles ----------

  /** One listener for each circle's lines, and what a change of its cards means for its rooms. */
  function follow(circleId: Id) {
    let c: ReturnType<Under["of"]>
    try { c = o.circles.of(circleId) } catch { return }
    if (c.mesh && followed.get(circleId)?.mesh !== c.mesh) {
      followed.get(circleId)?.off()
      followed.set(circleId, { mesh: c.mesh, off: c.mesh.on((from, m) => heard(circleId, from, m)) })
    }
    for (const r of live.values()) {
      if (r.kept.circle !== circleId) continue
      // a card that was waited for may be here now
      const next = r.ahead.get(r.state.n + 1)
      if (next) entry(r, keeper(r), next)
      bringIn(r, c)
      takeOut(r, c)
      dropGone(r, c)
    }
  }

  /** Whoever the circle no longer has is taken out of the rooms this Mac opened, as by hand. */
  function dropGone(r: Live, c: ReturnType<Under["of"]>) {
    // taken out oneself, this Mac says nothing more
    if (!keeping(r) || over(r) || me(r) === undefined || !c.cards[c.me]) return
    for (const member of named(r)) {
      if (!c.cards[member] && !r.state.members[member]!.left) put(r, "person", { kind: "member.left", member, why: "removed" }).catch(() => {})
    }
  }

  /** A device of one's own that the newest card has and the room hasn't, such as a phone's key made for this circle after
   *  the room opened, or a second Mac, is added to the room from a Mac that is in it. */
  function bringIn(r: Live, c: ReturnType<Under["of"]>) {
    const card = c.cards[c.me], mine = r.state.members[c.me]
    if (over(r) || !card || !mine || mine.left || !mine.devices.some(d => d.id === c.keys.person.device && d.name === "Mac")) return
    for (const device of newDevices(mine.devices, devicesOf(card))) {
      // once: what is on its way to the record isn't signed again
      if (r.kept.outbox.some(({ body }) => body.kind === "device.added" && body.device.id === device.id)) continue
      const key = `${r.kept.id} ${device.id}`
      adding.set(key, put(r, "person", { kind: "device.added", device }).then(() => {}, () => {}).finally(() => adding.delete(key)))
    }
  }

  /** A device of one's own that the newest card no longer has is taken out of the room, from a Mac. A browser that the
   *  card has under the same id with a new key lost its old one: the old key goes out, and then the new one comes in,
   *  because the engine has one device for an id. */
  function takeOut(r: Live, c: ReturnType<Under["of"]>) {
    if (over(r) || !inIt(r, c.me)) return
    for (const x of lost(r)) {
      if (x.member !== c.me || x.device === c.keys.person.device) continue
      const device = r.state.members[c.me]!.devices.find(d => d.id === x.device)!
      const body = removal(device, r.state.members[c.me]!.pact.key, c.cards[c.me]?.pact.key)
      if (!body) continue
      const key = `${r.kept.id} ${device.id}`
      if (!c.cards[c.me]?.phones.some(phone => phone.id === device.id)) put(r, "person", body).catch(() => {})
      // once: what the browser signs with its new key waits for both entries
      else if (!adding.has(key)) adding.set(key, put(r, "person", body).then(() => {}, () => {}).finally(() => {
        adding.delete(key)
        const now = circle(r)
        if (now) bringIn(r, now)
      }))
    }
  }

  o.circles.attach({
    seen: (circleId, member) => Object.fromEntries([...live.values()].filter(r => r.kept.circle === circleId && reached(r).includes(member)).map(r => [r.kept.id, { n: r.state.n, head: r.state.heads[r.state.n]! }])),
    lines: circleId => [...live.values()].filter(r => r.kept.circle === circleId).map(lineOf),
  })
  for (const kept of o.private.list("room")) {
    const saved = o.private.list("entry", kept.id).sort((a, b) => a.entry.n - b.entry.n)
    const got: number[] = []
    for (const one of saved) got[one.entry.n] = one.got
    live.set(kept.id, { kept, state: readRoom(saved.map(s => s.entry)), entries: saved.map(s => s.entry), got, heard: new Map(), ahead: new Map() })
  }
  for (const c of o.circles.list()) follow(c.id)
  const unfollow = o.circles.onChange(follow)
  for (const r of live.values()) {
    hold(r)
    // whatever was about to be said when Pact stopped mustn't begin now
    r.kept.outbox = r.kept.outbox.filter(one => one.body.kind !== "step.begun")
    finish(r)
  }
  look()

  return {
    handlers,
    group(room: Id): Group {
      const r = live_(room)
      const sign = async (body: RoomBody) => void await put(r, "pact", body)
      return {
        async ask(step, said) {
          const salt = newId(), text = JSON.stringify(said), of = print(text, salt)
          r.kept.said = { ...r.kept.said, [of]: { salt, text } }
          save(r)
          const full: Step = { ...step, what: of, until: Math.min(o.now() + HOUR, r.state.terms!.until) }
          const entry = await put(r, "pact", { kind: "step.asked", step: full, without: without(r.state) }, undefined, { contents: { print: of, salt, text } })
          // their press was their yes
          if (r.state.steps[step.id]!.voters.includes(r.kept.me)) await put(r, "person", { kind: "step.answered", step: step.id, asked: entry.hash, yes: true })
        },
        tally: step => tally(r.state, step, o.now(), lost(r)),
        until: step => r.state.steps[step]!.step.until,
        now: () => o.now(),
        seen: () => ({ n: r.state.n, head: r.state.heads[r.state.n]! }),
        stopped: () => over(r) ? OVER : r.kept.trouble ?? (me(r) === undefined || !inIt(r, r.kept.me) ? "That shared job is over." : undefined),
        end: (step, why) => sign({ kind: "step.ended", step, why }),
        async begin(step) {
          r.kept.pressing = [...r.kept.pressing ?? [], step]
          save(r)
          doing.add(step)
          try {
            await sign({ kind: "step.begun", step })
          } catch (error) {
            // it may still get into the record. Then it is written as not done
            gaveUp.add(step)
            doing.delete(step)
            sign({ kind: "step.ended", step, why: "withdrawn" }).catch(() => {})
            throw error
          }
        },
        async done(step, result, evidence) {
          if (told.has(step)) return
          told.add(step)
          try {
            await sign({ kind: "step.done", step, result, evidence })
          } finally {
            // if it couldn't be said, it is said again from the outbox, or at the next start
            doing.delete(step)
          }
        },
      }
    },
    /** The part of a room's record that a job's proof takes along: these steps of it, if it has any of them. */
    part(room: Id, steps: Id[]): (Entry<RoomBody> | Hidden)[] | undefined {
      const r = live.get(room)
      return r && steps.some(step => r.state.steps[step]) ? partOf(r.entries, steps) : undefined
    },
    /** Takes every room of a circle away, with what is kept of it here. */
    forget(circle: Id): void {
      for (const r of [...live.values()]) {
        if (r.kept.circle !== circle) continue
        r.confirming?.()
        r.hold?.()
        o.private.forget(r.kept.id)
        o.private.remove("room", r.kept.id)
        live.delete(r.kept.id)
        for (const listen of [...listeners]) listen(r.kept.id)
      }
    },
    /** The rules this circle's shared jobs were started with, the newest first: what a room's promise asks under. */
    rulesOf: (circle: Id): Rule[] => [...live.values()].filter(r => r.kept.circle === circle && r.state.terms).sort((a, b) => b.state.terms!.opened - a.state.terms!.opened).map(r => r.state.terms!.rule),
    /** The circle of a room, which what is remembered in its jobs stays with. */
    circleOf: (room: Id): Id | undefined => live.get(room)?.kept.circle,
    /** Why a job can't be asked for in this room, if it can't. */
    mayWork(room: Id): string | undefined {
      const r = live.get(room)
      return !r || me(r) === undefined || !inIt(r, r.kept.me) ? "Join that shared job first." : over(r) ? "That shared job is over." : undefined
    },
    /** What another Mac of a circle said about its rooms. Open so that a test can say what no honest Mac would. */
    heard,
    list: (): Room[] => [...live.values()].map(view),
    record(room: Id) {
      const r = live_(room)
      return {
        /** signed: what a phone of theirs signed, which has to be exactly this. */
        sign: async (as: "person" | "pact", body: RoomBody, signed?: unknown) => put(r, as, body, as === "person" ? await fromPhone(r, signed, body) : undefined),
        /** How much is waiting to be put in, for tests. */
        held: () => ({ ahead: r.ahead.size, heard: r.heard.size }),
        /** Asks the room as this person's Pact. The lines are what the room reads beside the title and the site. */
        ask(body: RoomBody & { kind: "step.asked" }, said: string[]) {
          const salt = newId(), text = JSON.stringify(said), of = print(text, salt)
          r.kept.said = { ...r.kept.said, [of]: { salt, text } }
          save(r)
          return put(r, "pact", { ...body, step: { ...body.step, what: of } }, undefined, { contents: { print: of, salt, text } })
        },
        state: (): RoomState => r.state,
        entries: (): Entry<RoomBody>[] => [...r.entries],
        /** For this Mac's own Pact's steps, without the devices that are gone. */
        tally: (step: Id) => tally(r.state, step, o.now(), r.state.steps[step]?.by === me(r) ? lost(r) : []),
        trouble: (): Trouble | undefined => trouble(r),
      }
    },
    onChange(listen: (room: Id) => void): () => void {
      listeners.add(listen)
      return () => { listeners.delete(listen) }
    },
    /** Whether a room that this Mac opened is on: it keeps the order, so it shouldn't fall asleep by itself. */
    keepsOne: (): boolean => [...live.values()].some(r => keeping(r) && !over(r)),
    /** The proof that this room's keeper told two stories, as a file's text. */
    twoStories: (room: Id): string | undefined => storiesProof(live.get(room)?.kept.two, live.get(room)?.state.gate),
    close(): void {
      if (closed) return
      closed = true
      beat?.()
      unfollow()
      for (const { off } of followed.values()) off()
      for (const r of live.values()) {
        r.confirming?.()
        r.hold?.()
      }
    },
  }
}
