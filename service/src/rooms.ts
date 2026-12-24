// Rooms on several Macs. The Mac that opened a room puts its entries in order, and every other Mac checks each one and
// does its own counting. What a person signs goes to everyone in the room, not only to that Mac, so that it can't
// leave something out unnoticed. Nothing here believes another Mac: an entry is taken only by the rules of the record.
import { randomBytes } from "node:crypto"
import { newKeys, print } from "../../engine/src/crypto.ts"
import { written } from "../../engine/src/money.ts"
import { append, write } from "../../engine/src/record.ts"
import { acceptsRoom, applyRoom, follows, forked, full, gone, late, readRoom, take, tally, without, type Cards, type RoomState, type Theirs } from "../../engine/src/room.ts"
import type { Device, Entry, Event, Hex, Id, Kind, RoomBody, RoomTerms, Rule, Seen, Signer, Step } from "../../engine/src/types.ts"
import { readBetween, type Between, type Card } from "./between.ts"
import type { Circles } from "./circles.ts"
import type { JobLine, Room, RoomLine, Trouble } from "./contract.ts"
import { newId } from "./keys.ts"
import { Sorry, type Handlers } from "./line.ts"
import type { Private } from "./private.ts"

/** What is kept of a room beside its entries, which are kept one by one. */
export type RoomKept = {
  id: Id; circle: Id
  gate?: { secret: Hex; key: Hex } // only on the Mac that keeps the order
  title?: { salt: string; text: string }
  said?: Record<Hex, { salt: string; text: string }> // by their print: the lines a step came with, one list in each
  chat: { id: Id; who: Id; words: string; at: number }[]
  outbox: Event<RoomBody>[] // signed here and not in the record yet
  trouble?: string // what ends all that is shared here
  me: Id // who this person is in it
  who: Record<Id, { name: string; avatar: Kind; pact: string }> // as last known, so that it can be read when its circle is gone
  went?: Id // the room this person went on to from this one. Nothing more is signed here but how something ended
}
export type EntryKept = { entry: Entry<RoomBody>; got: number } // got: when this Mac had it

const DAY = 24 * 3_600_000
const JOINING = 600_000 // how long the first question waits for those who haven't said
const BACK = 10_000 // how long what was signed here is waited for
const LEFT_OUT = 10_000 // how long the keeper has for what somebody else signed
const AWAY = 60_000 // how long it is away before the others may go on without it
const BEAT = 500
// What another member can make this Mac hold has a bound.
const EARLY = 1000 // entries ahead of what is here
const WAITING = 200 // things one person signed that the keeper hasn't put in
const ON = 20 // rooms that are on, for each person who opens them
const NOT_HERE = "That room isn’t here any more."
const NOT_UNDERSTOOD = "Pact couldn't use that. Check what you entered and try again."

export type Rooms = ReturnType<typeof openRooms>

export function openRooms(o: {
  circles: Circles
  private: Private
  now(): number
  later?(ms: number, done: () => void): () => void
  jobs?(room: Id): JobLine[] // this person's own jobs for a room
  wait?(): number // how long a voter's Mac waits before it confirms, for tests
  /** A dishonest Mac, for tests: what it sends to this person instead, or nothing. */
  lie?(to: Id, m: Between): Between | undefined
  /** A dishonest keeper, for tests: whether it leaves this one out. */
  drops?(event: Event<RoomBody>): boolean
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
  const live = new Map<Id, Live>()
  const listeners = new Set<(room: Id) => void>()
  const waiting = new Map<Id, (entry: Entry<RoomBody>) => void>() // by nonce: who waits for what they signed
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
    return c ? named(r).filter(m => m !== c.me && c.cards[m]) : []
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
    (o.now() >= r.state.terms!.join && named(r).filter(m => !r.state.members[m]!.left && r.state.members[m]!.joined).length < 2) ||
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
      if (said) c.mesh.send(member, said)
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
      r.heard.delete(entry.event.nonce)
    }
    r.kept.outbox = r.kept.outbox.filter(event => !Object.hasOwn(r.state.nonces, event.nonce))
    save(r)
    hold(r)
    confirm(r)
    changed(r)
  }

  /** While a room is on, its circle's lines stay. */
  function hold(r: Live) {
    const on = !over(r)
    if (on && !r.hold) r.hold = circle(r)!.mesh.open("room")
    else if (!on && r.hold) {
      r.hold()
      r.hold = undefined
    }
  }

  /** On the Mac that keeps the order: puts what was signed in its place, or says why not. */
  function order(r: Live, event: Event<RoomBody>, from?: Id) {
    if (Object.hasOwn(r.state.nonces, event.nonce) || o.drops?.(event)) return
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
      if (typeof problem === "object" && "card" in problem) return void circle(r)!.mesh.send(from, { want: { cards: [problem.card] } })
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
    if (problem !== null && typeof problem === "object" && "card" in problem) return void c.mesh.send(from, { want: { cards: [problem.card] } })
    const kept: RoomKept = { id: first.event.log, circle: circleId, me: c.me, who: {}, chat: [], outbox: [] }
    if (problem !== null) {
      if (typeof problem !== "object") return
      kept.trouble = `This isn’t the ${c.cards[problem.stranger]?.name ?? "person"} you know.`
      c.mesh.send(first.event.by.id, { want: { cards: [problem.stranger] } }) // two cards with one number would show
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
          if (!live.has(id)) o.circles.of(circleId).mesh.send(from.member, { want: { room: [id, 1] } })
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
      if (!r) return one.n === 1 ? opened(circleId, from.member, one) : void o.circles.of(circleId).mesh.send(from.member, { want: { room: [one.event.log, 1] } })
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
    if ("said" in m) {
      const r = of(m.said.room)
      if (!r || !inIt(r, from.member) || r.kept.chat.some(line => line.id === m.said.id)) return
      r.kept.chat = [...r.kept.chat, { id: m.said.id, who: from.member, words: m.said.words, at: m.said.at }].slice(-500)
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
    if (r.kept.went && body.kind !== "step.done" && body.kind !== "checkpoint.signed") throw new Sorry("You went on in another room.")
    // however the opening is dated, their own Pact waits its ten minutes from when it came here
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
        // what hasn't begun in time mustn't begin later by itself
        if (body.kind === "step.begun") {
          r.kept.outbox = r.kept.outbox.filter(one => one.nonce !== made.nonce)
          save(r)
        }
        fail(new Sorry(`${nameOf(r, keeper(r))}’s Mac hasn’t answered.`))
      })
      waiting.set(made.nonce, one => { off(); done(one) })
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
      const away = !keeping(r) && !over(r) && !c.mesh.here(keeper(r))
      const was = r.since
      r.since = away ? r.since ?? o.now() : undefined
      const stale = !keeping(r) && [...r.heard].some(([, h]) => o.now() - h.at >= LEFT_OUT && acceptsRoom(r.state, h.event, Math.max(o.now(), r.state.at)) === null)
      hold(r)
      if (away || was !== r.since || stale) changed(r)
    }
    if (!closed) beat = later(BEAT, look)
  }

  function trouble(r: Live): Trouble | undefined {
    if (r.kept.trouble) return { words: r.kept.trouble }
    if (keeping(r) || over(r)) return
    const whose = nameOf(r, keeper(r))
    for (const { event, at } of r.heard.values()) {
      if (o.now() - at < LEFT_OUT || acceptsRoom(r.state, event, Math.max(o.now(), r.state.at)) !== null) continue
      const who = event.by.as === "pact" ? Object.keys(r.state.members).find(m => r.state.members[m]!.pact.id === event.by.id)! : event.by.id
      // a join that is left out changes who is asked, which is the point of leaving it out
      return { words: `${whose}’s Mac left out what ${nameOf(r, who)} said.` }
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
      if (!old || !follows(old.entries, r.state.terms!)) throw new Sorry(`${nameOf(r, keeper(r))}’s room doesn’t go on from the one you have.`)
      if (old.kept.went && old.kept.went !== r.kept.id) throw new Sorry("You went on in another room.")
      if (!keeping(old) && circle(old)!.mesh.here(keeper(old))) throw new Sorry(`${nameOf(old, keeper(old))} is here.`)
      old.kept.went = r.kept.id
      save(old)
    }
    await put(r, "person", { kind: "member.joined", terms: r.state.heads[1]! })
    await put(r, "person", { kind: "checkpoint.signed", n: r.state.n, head: r.state.heads[r.state.n]! })
  }

  /** What a phone signed has to be this person's, and exactly what the command says. */
  function fromPhone(r: Live, signed: unknown, body: RoomBody): Event<RoomBody> | undefined {
    if (signed === undefined) return
    const read = readBetween(JSON.stringify({ event: signed }), false)
    const event = read !== null && typeof read === "object" && "event" in read ? read.event as Event<RoomBody> : undefined
    const same = event && JSON.stringify(Object.entries(event.body).sort()) === JSON.stringify(Object.entries(body).sort())
    if (!same || event.log !== r.kept.id || event.by.as !== "person" || event.by.id !== r.kept.me) throw new Sorry(NOT_UNDERSTOOD)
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
      await put(r, "person", body, fromPhone(r, signed, body))
    },
    async check({ room, step, right, signed }) {
      const r = live_(room)
      stepIn(r, step)
      if (typeof right !== "boolean") throw new Sorry(NOT_UNDERSTOOD)
      const done = r.entries.find(e => e.event.body.kind === "step.done" && e.event.body.step === step)
      if (!done) throw new Sorry("That isn’t done yet.")
      const body: RoomBody = { kind: "step.checked", step, done: done.hash, found: right ? "right" : "wrong" }
      await put(r, "person", body, fromPhone(r, signed, body))
    },

    async openRoom(details) {
      const c = o.circles.of(details.circle)
      const words = typeof details.words === "string" ? details.words.trim().slice(0, 2000) : ""
      const rule = details.rule as Rule
      if (!words || !Array.isArray(details.people) || !Number.isFinite(details.minutes) || details.minutes <= 0) throw new Sorry(NOT_UNDERSTOOD)
      let after: RoomTerms["after"], people = details.people
      const old = details.after === undefined ? undefined : live_(details.after)
      if (old) {
        if (old.kept.went) throw new Sorry("You went on in another room.")
        if (!keeping(old) && c.mesh.here(keeper(old))) throw new Sorry(`${nameOf(old, keeper(old))} is here.`)
        const still = Object.keys(old.state.members).filter(m => m !== keeper(old) && !old.state.members[m]!.left && (old.state.terms!.after ? old.state.terms!.after.still.includes(m) : old.state.members[m]!.joined))
        after = { log: old.kept.id, n: old.state.n, head: old.state.heads[old.state.n]!, still }
        people = named(old).filter(m => m !== c.me && !old.state.members[m]!.left) // who was away is asked in too
      }
      if (onBy(details.circle, c.me) >= ON) throw new Sorry(`You have ${ON} rooms open. Close one first.`)
      const members = [c.me, ...new Set(people.filter(m => m !== c.me))].map(id => {
        const card = c.cards[id]
        if (!card) throw new Sorry("That person isn’t in the circle.")
        return { id, card: card.v, devices: devicesOf(card), pact: { id: card.pact.id, key: card.pact.key } }
      })
      const id = newId(), salt = newId(), gate = newKeys(new Uint8Array(randomBytes(32))), at = o.now()
      const terms: RoomTerms = {
        goal: print(words, salt), members, rule: old && rule.by === "leader" && !after!.still.includes(rule.leader) ? { by: "all" } : rule,
        opened: at, join: at + JOINING, until: at + Math.min(details.minutes * 60_000, 7 * DAY), ...after && { after },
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
        const words = String(details.say).trim().slice(0, 4000)
        if (!words || !inIt(r, mine) || over(r)) throw new Sorry(NOT_UNDERSTOOD)
        const line = { id: newId(), who: mine, words, at: o.now() }
        r.kept.chat = [...r.kept.chat, line].slice(-500)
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
    return { id: r.kept.id, circle: r.kept.circle, title: r.kept.title?.text ?? "A room", people: named(r).filter(m => inIt(r, m)).length, state: over(r) ? "over" : inIt(r, mine) ? "in" : "asked" }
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
      ...id === mine && { you: true as const }, here: me(r) !== undefined && (id === mine || !!c?.mesh.here(id)), macs: c?.cards[id]?.macs.length ?? 0,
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
        ...asked.voters.includes(mine) && { you: true }, sign: { log: r.kept.id, asked: asked.hash, circle: r.kept.circle }, state: t.is, checked: asked.checks,
        ...out.some(x => asked.voters.includes(x.member)) && { gone: [...new Set(out.map(x => nameOf(r, x.member)))] },
        ...askedAt.at < r.got[1]! + JOINING && named(r).some(m => !r.entries.some(e => e.n < askedAt.n && e.event.by.id === m)) && { early: true as const },
        ...dated && { late: dated },
      }
    })
    const why = trouble(r)
    const own = { jobs: o.jobs?.(r.kept.id) ?? [], shares: {} }
    return { ...lineOf(r), rule, opener, until, people, steps, chat: r.kept.chat, mine: own, ...why && { trouble: why } }
  }

  // ---------- Following the circles ----------

  /** One listener for each circle's lines, and what a change of its cards means for its rooms. */
  function follow(circleId: Id) {
    let c: ReturnType<Circles["of"]>
    try { c = o.circles.of(circleId) } catch { return }
    if (followed.get(circleId)?.mesh !== c.mesh) {
      followed.get(circleId)?.off()
      followed.set(circleId, { mesh: c.mesh, off: c.mesh.on((from, m) => heard(circleId, from, m)) })
    }
    for (const r of live.values()) {
      if (r.kept.circle !== circleId) continue
      // a card that was waited for may be here now
      const next = r.ahead.get(r.state.n + 1)
      if (next) entry(r, keeper(r), next)
      takeOut(r, c)
      dropGone(r, c)
    }
  }

  /** Whoever the circle no longer has is taken out of the rooms this Mac opened, as by hand. */
  function dropGone(r: Live, c: ReturnType<Circles["of"]>) {
    // taken out oneself, this Mac says nothing more
    if (!keeping(r) || over(r) || me(r) === undefined || !c.cards[c.me]) return
    for (const member of named(r)) {
      if (!c.cards[member] && !r.state.members[member]!.left) put(r, "person", { kind: "member.left", member, why: "removed" }).catch(() => {})
    }
  }

  /** A device of one's own that the newest card no longer has is taken out of the room, from a Mac. */
  function takeOut(r: Live, c: ReturnType<Circles["of"]>) {
    if (over(r) || !inIt(r, c.me)) return
    for (const x of lost(r)) {
      if (x.member !== c.me || x.device === c.keys.person.device) continue
      const device = r.state.members[c.me]!.devices.find(d => d.id === x.device)!
      // a lost Mac had the Pact's key, and a new one comes with several Macs (Task 7)
      if (device.name === "Phone") put(r, "person", { kind: "device.removed", device: x.device }).catch(() => {})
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
  for (const r of live.values()) hold(r)
  look()

  return {
    handlers,
    /** Why a job can't be asked for in this room, if it can't. */
    mayWork(room: Id): string | undefined {
      const r = live.get(room)
      return !r || me(r) === undefined || !inIt(r, r.kept.me) ? "Join that room first." : over(r) ? "That room is over." : undefined
    },
    /** What another Mac of a circle said about its rooms. Open so that a test can say what no honest Mac would. */
    heard,
    list: (): Room[] => [...live.values()].map(view),
    record(room: Id) {
      const r = live_(room)
      return {
        sign: (as: "person" | "pact", body: RoomBody) => put(r, as, body),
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
