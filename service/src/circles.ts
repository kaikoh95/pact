// Circles: lists of people who know each other, signed by whoever started them. A circle is a folder of its own, with
// keys, a meeting point and lines that no other circle has, so that nothing of one can be found in another.
//
// A Mac takes in what it is told only if it is signed by the right one: a list by a Mac of the starter in the list
// before it, a card by a key on the card before it. Macs tell each other which numbers they have, and send what the
// other one lacks. What a Mac is owed, such as the last words to one who is out, is kept until it says that it has it.
import { days, hours, limits } from "../../engine/src/limits.ts"
import { randomBytes } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { basename, join } from "node:path"
import { x25519 } from "@noble/curves/ed25519.js"
import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { WebSocket } from "ws"
import { canon } from "../../engine/src/canon.ts"
import { newKeys, sign, signed } from "../../engine/src/crypto.ts"
import type { Hex, Id, Kind, Seen } from "../../engine/src/types.ts"
import { open } from "../../sealed/src/browser.ts"
import { b64, passOf, printOf, readCode, say, seal, unb64, type Sealed } from "../../sealed/src/seal.ts"
import { words } from "../../sealed/src/words.ts"
import { sealTo, wayAbout } from "../../sealed/src/invite.ts"
import type { Circling } from "./browsers.ts"
import { PEOPLE, readBetween, roomRule, type Between, type Card, type Left, type List, type Mac, type RoomRule, type Ruling, type Signed } from "./between.ts"
import type { Circle, Joining, RoomLine } from "./contract.ts"
import { afterTwo, isOut, passesOn, twoNote, wishesWith, type Wish, withMac, withoutMac, withoutPhones, withPhone } from "./cards.ts"
import { newId, openKeys, writeSafe, type Keyring } from "./keys.ts"
import { Sorry, type Handlers } from "./line.ts"
import { nameOf, openMesh, pour, socketFrom, type From, type Mesh, type Peer } from "./mesh.ts"
import { openPortal, plain, type Visit } from "./portal.ts"
import { nextRuling, ruleAmong, signRuling, signsAgain, takesRuling, type Starts } from "./room-rule.ts"
import { portalPages } from "./portal-address.ts"
import type { Private } from "./private.ts"

/** Something that one Mac of the circle is still to get: the last words, or an invitation to another circle. */
export type Owed = { member: Id; mac: Mac; until: number } & (
  | { last: { upTo: number; seen: Record<Id, number>; left?: Signed<Left> }; bring?: never } // upTo and seen: the last list and cards that are theirs to see
  | { bring: { circle: string; code: string; until: number; invite: string }; last?: never })

/** What is kept of a circle, with the words in it. Its keys are in its folder. */
export type CircleKept = {
  id: Id; folder: string
  me: Id // who this Mac's person is in it
  lists: Signed<List>[] // from the one that this Mac came in with, each after the other
  cards: Record<Id, Signed<Card>[]> // by member, from their first one
  lefts: Signed<Left>[]
  rule?: Signed<Ruling> // who has to say yes in it, as its starter signed it last. A circle from before there was one has none
  shows: Circle["shows"]
  note?: string
  noted?: Id | "list" // the note is about this one's next version, and goes when that is in
  over?: true // this Mac is no longer in it
  gone?: true // left or ended here: not shown any more, and the folder goes once nothing is owed
  owed?: Owed[]
  brought?: NonNullable<Circle["brought"]> & { until: number }
  wish?: { id: Id; person: Id; from: Id; until: number } // this person asked the starter to bring someone from another circle in
  wishes?: Wish[] // on the starter's Mac: who would like to bring someone in
}

/** An invitation that was opened here and isn't through. It goes on by itself after a restart, with the same keys. */
export type Coming = {
  id: Id; folder: string; link: string; name: string; avatar: Kind; until: number
  circle?: Id // known once the starter said yes: the card for it has been sent
  shown?: number // how often there were words for it
  leaving?: true // they stopped waiting after the card had gone: it is still to be said that they leave
}

/** What a person's other Mac gets from one of theirs to start a circle on itself: who they are in it, their Pact's keys
 *  there, which all their Macs share, and the lists and cards. */
export type OwnStart = { member: Id; pact: { id: Id; key: Hex; secret: Hex }; lists: Signed<List>[]; cards: Record<Id, Signed<Card>[]>; lefts: Signed<Left>[] }
/** How a Mac asks the main Mac of its person, over the line that it was added with. */
export type AskMain = <T>(what: string, details: unknown) => Promise<T>
/** A place in a circle that is kept for someone who confirmed an invitation into it, until their own Mac joins.
 *  them, tie: their account, as the place that keeps invitations names it. to: the address the sign-in server confirmed
 *  for it, for the starter to see whom they are letting in. offered: a browser of theirs asked for the circle's real
 *  invitation with that key, and one was made and sealed to it. */
export type Mailed = { id: string; circle: Id; to: string; them: string; tie: string; at: number; until: number; offered?: { key: string; print: string; until: number } }
declare module "./private.ts" {
  interface Kinds {
    ownMac: { id: Id; folder: string } // a circle of the main Mac that this Mac is coming into, with the folder its keys are in
    mailed: Mailed
  }
}

const LASTS = hours(limits.room.invitationHours) // how long an invitation works
const PLACE_LASTS = days(limits.room.placeDays) // and a place that is kept for someone who confirmed, until their Mac joins
const AGAIN = [1000, 2000, 5000, 15_000] // between tries to come in, longer each time until something arrives
const PING = 45_000
const OWED = days(limits.room.leftDays) // how long the last words of a circle are kept for a Mac that doesn't come
const HOURLY = 3_600_000 // when what is kept for too long goes
const LONGEST = 2 ** 31 - 1 // ms that a timer can wait. A longer one goes off at once
const VERSIONS = limits.room.cardVersions // of one person's card in one circle
const PART = 50 // the most cards in one message
const PART_BYTES = 32_000 // and the most they weigh
const TRIES = limits.room.invitationTries // how often an invitation may be shut before words, before it is taken to be no good
const WORDS = limits.room.invitationWords // how often it may show new words. The other side holds to this too, and nobody has to take its word for it
const NO_PORTAL = "Rooms need Pact's meeting point, and this Mac was given none."
const NO_GOOD = "That invitation didn’t work. It may be used or too old. Ask for a new one."
const OUT = "You are no longer in this room."
const SHUT = "Nobody in this room lets this Mac in. You may have been taken out."
const BROKEN = "Pact can't open this room on this Mac."
const OFTEN = "You’ve changed this too often in this room. Leave it and come back with a new invitation."
const NOT_UNDERSTOOD = "Pact couldn't use that. Check what you entered and try again."

const text = new TextEncoder()

/** The pass of a line between two Macs: both work it out from their two keys, so nothing has to be handed over. */
export function passBetween(mine: { secret: string; public: string }, theirs: Uint8Array, dialler: Uint8Array, circle: Id): string {
  // worked out once: the passes of a full circle take longer than anything else in Pact should have to wait
  const key = `${mine.public} ${b64(theirs)} ${b64(dialler)} ${circle}`
  let pass = passes.get(key)
  if (!pass) passes.set(key, pass = b64(hkdf(sha256, x25519.getSharedSecret(unb64(mine.secret), theirs), text.encode(circle), text.encode("pact/1 circle pass " + b64(dialler)), 32)))
  return pass
}
const passes = new Map<string, string>()

type Word = "list" | "card" | "left"
/** Signed here. Only what every other Mac takes: the same check as for what comes in. */
function signedBy<T>(word: Word, what: T, keys: Keyring): Signed<T> {
  const made = { what, key: keys.person.key, sig: sign([`pact/1 ${word}`, what], keys.person.secret) }
  const read = readBetween(JSON.stringify(word === "left" ? { left: made } : { [`${word}s`]: [made] }), false)
  if (!read || read === "unknown") throw new Sorry(NOT_UNDERSTOOD)
  return made
}
const real = <T>(word: Word, s: Signed<T>) => signed([`pact/1 ${word}`, s.what], s.sig, s.key)

const listOf = (kept: CircleKept): List => kept.lists.at(-1)!.what
const cardOf = (kept: CircleKept, member: Id): Card | undefined => kept.cards[member]?.at(-1)?.what
const membersOf = (kept: CircleKept) => listOf(kept).members.filter(m => !kept.lefts.some(l => l.what.member === m.id))
const macKeys = (card: Card | undefined) => card?.macs.map(m => m.key) ?? []
const name = (value: unknown): string => {
  const given = typeof value === "string" ? plain(value) : ""
  if (!given) throw new Sorry("Type a name first.")
  return given
}
const avatar = (value: unknown): Kind => {
  if (value !== "fire" && value !== "water" && value !== "grass") throw new Sorry(NOT_UNDERSTOOD)
  return value
}

/** What a rule is checked against: the newest list, and the starter's newest card with the Macs on it. */
const startsOf = (kept: CircleKept): Starts => {
  const list = listOf(kept), card = cardOf(kept, list.starter)
  return { circle: kept.id, list: list.v, card: card?.v ?? 0, keys: macKeys(card) }
}
/** Takes a rule in, if the starter signed it and it came later than the one kept. */
function takeRule(kept: CircleKept, s: Signed<Ruling>): boolean {
  if (!takesRuling(kept.rule, s, startsOf(kept))) return false
  kept.rule = s
  return true
}
const inList = (kept: CircleKept, member: Id) => listOf(kept).members.some(m => m.id === member)
const nameIn = (kept: CircleKept, member: Id) => cardOf(kept, member)?.name ?? "Somebody"
/** How a name looks to the eye: two that differ only in capitals and spaces look the same. */
const looks = (name: string) => name.normalize("NFKC").toLowerCase().replace(/\s+/g, "")

/** The note has done its work once the version that it was about is in. */
function quiet(kept: CircleKept, about: Id | "list") {
  if (kept.noted !== about) return
  delete kept.note
  delete kept.noted
}

/** A line key that nothing can be agreed with would stop every line, so a card with one is never kept.
 *  Most cards of one person name the same keys, and each is tried once. */
const scratch = x25519.utils.randomSecretKey(), agreed = new Set<string>()
const usable = (card: Card) => card.macs.every(mac => {
  if (agreed.has(mac.line)) return true
  try { return !!x25519.getSharedSecret(scratch, unb64(mac.line)) && !!agreed.add(mac.line) } catch { return false }
})

/** Whose newest card already has a key or a meeting point that this one names. */
function clash(kept: CircleKept, card: Card): string | undefined {
  const on = (c: Card) => [c.pact.key, ...c.macs.flatMap(m => [m.key, m.line, m.meet]), ...c.phones.map(p => p.key)]
  const mine = new Set(on(card))
  const other = membersOf(kept).find(m => m.id !== card.member && cardOf(kept, m.id) && on(cardOf(kept, m.id)!).some(one => mine.has(one)))
  return other && nameIn(kept, other.id)
}

/** Takes a list in, if it is the next one and the starter signed it. "two" means that there is another with its number.
 *  The number is looked at first: a signature costs much more to check. */
function takeList(kept: CircleKept, s: Signed<List>): "taken" | "two" | undefined {
  const now = listOf(kept), next = s.what
  if (next.circle !== kept.id || (next.v !== now.v && next.v !== now.v + 1)) return
  if (next.v === now.v) {
    const before = kept.lists.at(-2)?.what ?? now
    return canon(next) !== canon(now) && macKeys(cardOf(kept, before.starter)).includes(s.key) && real("list", s) ? "two" : undefined
  }
  if (!macKeys(cardOf(kept, now.starter)).includes(s.key) || !real("list", s)) return
  if (new Set(next.members.map(m => m.id)).size !== next.members.length) return
  if (next.members.length && !next.members.some(m => m.id === next.starter)) return
  // who someone is never changes: it is the key that signed their first card
  if (next.members.some(m => now.members.some(was => was.id === m.id && was.root !== m.root))) return
  kept.lists.push(s)
  // cards stay, also of whoever is out: a room that was opened with one may have to be checked
  kept.lefts = kept.lefts.filter(l => next.members.some(m => m.id === l.what.member))
  quiet(kept, "list")
  return "taken"
}

/** Takes a card in, if a key of the card before it signed it. A practice card has no place in a circle of real people.
 *  "clash": it names what is somebody else's, and the note says whose. */
function takeCard(kept: CircleKept, s: Signed<Card>): "taken" | "two" | "clash" | undefined {
  const next = s.what
  const member = listOf(kept).members.find(m => m.id === next.member)
  if (next.circle !== kept.id || next.practice || !member || !next.macs.length || next.v > VERSIONS) return
  const held = kept.cards[next.member], last = held?.at(-1)?.what
  if (held && last) {
    if (next.v === last.v) return canon(next) !== canon(last) && macKeys(held.at(-2)?.what ?? last).includes(s.key) && real("card", s) ? "two" : undefined
    if (next.v !== last.v + 1 || !macKeys(last).includes(s.key)) return
  } else if (s.key !== member.root) return
  if (!real("card", s) || !usable(next)) return
  const other = clash(kept, next)
  if (other) {
    kept.note = `${last?.name ?? next.name}'s card names a Mac that is ${other}'s. Pact didn't take it.`
    kept.noted = next.member
    return "clash"
  }
  if (held) held.push(s)
  else kept.cards[next.member] = [s]
  quiet(kept, next.member)
  return "taken"
}

/** Cards in messages that are small enough, however many there are. */
function parts(cards: Signed<Card>[]): Signed<Card>[][] {
  const all: Signed<Card>[][] = []
  let size = 0
  for (const card of cards) {
    const weighs = Buffer.byteLength(JSON.stringify(card)) + 1, part = all.at(-1)
    if (!part || part.length >= PART || size + weighs > PART_BYTES) {
      all.push([card])
      size = weighs
    } else {
      part.push(card)
      size += weighs
    }
  }
  return all
}

// A circle's cards can be many megabytes, so each person's are kept by themselves and written only when they grow:
// writing all of them with every change would hold up everything else. They go by the folder, which no other circle has.
const cardsOf = (folder: string, member: Id) => `${basename(folder)} ${member}`
function dropCards(store: Private, folder: string) {
  for (const chain of store.list("cards", basename(folder))) store.remove("cards", cardsOf(folder, chain[0]!.what.member))
}
export function readCircle(store: Private, id: Id): CircleKept | undefined {
  const kept = store.get("circle", id)
  return kept && { ...kept, cards: Object.fromEntries(store.list("cards", basename(kept.folder)).map(chain => [chain[0]!.what.member, chain])) }
}
/** written: how many of each person's are kept already, brought up to date. */
export function writeCircle(store: Private, { cards, ...rest }: CircleKept, written: Map<Id, number> = new Map()) {
  for (const [member, chain] of Object.entries(cards)) {
    if (written.get(member) === chain.length) continue
    store.put("cards", cardsOf(rest.folder, member), chain, basename(rest.folder))
    written.set(member, chain.length)
  }
  store.put("circle", rest.id, rest)
}

export type Circles = ReturnType<typeof openCircles>

export function openCircles(o: {
  home: string
  at?: string // the portal's address. Without one nothing is connected to
  private: Private
  now(): number
  later?(ms: number, done: () => void): () => void
  heard?(text: string): void // every word that another Mac sends, for tests
  /** Someone whose place was kept was let into a circle: the list of friends says so. */
  befriended?(came: { to: string; name: string; circle: { circle: Id; member: Id } }): void
}) {
  // me: the keys of this Mac's lines. turned, met: the Macs that didn't and did let this one in, since Pact started
  type Live = { kept: CircleKept; written: Map<Id, number>; keys?: Keyring; me?: { secret: string; public: string }; portal?: ReturnType<typeof openPortal>; mesh?: ReturnType<typeof openMesh>; broken?: true; turned: Set<string>; met: Set<string> }
  const later = o.later ?? ((ms: number, done: () => void) => { const timer = setTimeout(done, ms); return () => clearTimeout(timer) })
  const at = o.at && new URL(o.at).origin
  const live = new Map<Id, Live>()
  const listeners = new Set<(circle: Id) => void>()
  // the invitations opened here that aren't through. give: the person stops waiting. shut: Pact stops, and goes on later
  const joining = new Map<Id, Joining & { link: string; give(): void; shut(): void; agree?(): void }>()
  let closed = false, hourly: (() => void) | undefined

  const changed = (id: Id) => { for (const listen of [...listeners]) listen(id) }
  /** What the rooms add to a circle: how far each record is that both are named in, and the lines of the list.
   *  forget: the circle is gone from here, or another has taken its place. */
  let rooms: { seen(circle: Id, member: Id): Record<Id, Seen>; lines(circle: Id): RoomLine[]; forget?(circle: Id): void } | undefined
  const save = (c: Live) => writeCircle(o.private, c.kept, c.written)
  const meOf = (c: Live) => c.kept.me
  const newCircleLive = (kept: CircleKept, more: Partial<Live>): Live => ({ kept, written: new Map(), turned: new Set(), met: new Set(), ...more })

  // ---------- Who is reached ----------

  const know = (c: Live, to?: Id): Between => ({
    know: {
      list: listOf(c.kept).v, cards: Object.fromEntries(Object.keys(c.kept.cards).filter(m => inList(c.kept, m)).map(m => [m, cardOf(c.kept, m)!.v])),
      rooms: to === undefined ? {} : rooms?.seen(c.kept.id, to) ?? {},
    },
  })

  const owedTo = (c: Live, to: From) => (c.kept.owed ?? []).filter(one => one.member === to.member && one.mac.id === to.mac)

  /** The last words for one who is out, or whom this Mac is leaving: the lists that are theirs to see, and the cards
   *  to check them with. */
  function lastWords(c: Live, member: Id, { upTo, seen, left }: { upTo: number; seen: Record<Id, number>; left?: Signed<Left> }): Between {
    // none from before they were in: those name people they never knew of
    const all = c.kept.lists.filter(s => s.what.v <= upTo), has = (s: Signed<List> | undefined) => !!s?.what.members.some(m => m.id === member)
    let from = all.length - 1
    while (from > 0 && !has(all[from])) from-- // the ones since they were taken out
    while (has(all[from - 1])) from--
    const lists = all.slice(from).slice(-100)
    // a Mac of one's own that was taken off the card learns it from the card that no longer has it
    const signers = new Set([...lists.map(s => s.what.starter), ...left ? [left.what.member] : [], ...member === meOf(c) ? [member] : []])
    const cards = [...signers].flatMap(member => (c.kept.cards[member] ?? []).filter(s => s.what.v <= (seen[member] ?? 0)))
    return { last: { lists, cards: cards.slice(-200), ...left && { left } } }
  }

  /** The first words on a line to a Mac. */
  function greet(c: Live, to: From): Between[] {
    const owed = owedTo(c, to), last = owed.find(one => one.last)?.last
    if (last) return [lastWords(c, to.member, last)]
    // a wish goes to the starter's Mac whenever it is reached, until it is done or over
    const wish = c.kept.wish && c.kept.wish.until > o.now() && to.member === listOf(c.kept).starter ? [{ wouldBring: c.kept.wish.id }] : []
    return [know(c, to.member), ...wish, ...owed.flatMap(one => one.bring ? [{ bring: { circle: one.bring.circle, code: one.bring.code, until: one.bring.until } }] : [])]
  }

  /** Tells the lines and the meeting point who is in it now, and who is still owed something. */
  function sync(c: Live) {
    if (!c.mesh || !c.me) return
    const mine = c.me, me = meOf(c)
    const peerOf = (member: Id, mac: Mac): Peer => ({ member, mac, own: member === me, pass: passBetween(mine, unb64(mac.line), unb64(mine.public), c.kept.id) })
    const members = c.kept.gone ? [] : membersOf(c.kept).flatMap(({ id: member }) =>
      (cardOf(c.kept, member)?.macs ?? []).filter(mac => member !== me || mac.id !== c.keys!.person.device).map(mac => ({ member, mac })))
    const peers = new Map(members.map(({ member, mac }) => [nameOf({ member, mac: mac.id }), peerOf(member, mac)]))
    for (const one of c.kept.owed ?? []) {
      const key = nameOf({ member: one.member, mac: one.mac.id }), there = peers.get(key)
      if (one.last) peers.set(key, { ...peerOf(one.member, one.mac), going: true })
      else if (there) there.owes = `${there.owes ?? ""} ${one.bring.invite}`
    }
    // the lines first: what is owed goes over a line that is there before the meeting point shuts it
    c.mesh.peers([...peers.values()])
    c.portal?.members(members.map(({ member, mac }) => ({ id: nameOf({ member, mac: mac.id }), key: mac.line, print: printOf(passBetween(mine, unb64(mac.line), unb64(mac.line), c.kept.id)) })))
  }

  /** After something was taken in or written here: kept, and in force. */
  function settle(c: Live) {
    // not on the list, or they left on another Mac of theirs, or their newest card no longer has this Mac
    if (!c.kept.over && isOut(listOf(c.kept), c.kept.lefts.map(l => l.what.member), cardOf(c.kept, meOf(c)), meOf(c), c.kept.gone ? undefined : c.keys?.person.device)) {
      c.kept.over = true
      c.kept.note = OUT
      delete c.kept.noted
      delete c.kept.owed
    }
    // an invitation, and a question about one, are the starter's: whoever isn't any more has none
    if (listOf(c.kept).starter !== meOf(c)) uninvite(c)
    const again = !c.kept.over && !c.kept.gone && c.keys && listOf(c.kept).starter === meOf(c) && signsAgain(c.kept.rule, startsOf(c.kept)) ? c.kept.rule.what.rule : undefined
    // the circle was handed to this person, or the Mac that signed its rule is off their card
    if (again) try { rule(c, again) } catch { console.error("Pact: a room's rule couldn't be signed again.") }
    save(c)
    if (c.kept.over) queueMicrotask(() => out(c)) // not in the middle of the line that said so
    else sync(c)
    changed(c.kept.id)
    arm()
  }

  /** This Mac is out: its keys in the circle go at once. Names stay until the person removes the circle. */
  function out(c: Live) {
    if (live.get(c.kept.id) !== c) return
    // so that whoever still tries hears that there is nothing left to say
    c.portal?.members([])
    hangUp(c)
    forgetKeys(c, ["keys.json", "portal.json"])
  }
  const forgetKeys = (c: Live, files: string[]) => { for (const file of files) rmSync(join(c.kept.folder, file), { force: true }) }

  function hangUp(c: Live) {
    c.mesh?.close()
    c.portal?.close()
    c.mesh = c.portal = undefined
  }

  /** It changed here: everyone is dialled and hears which numbers there are now. */
  function announce(c: Live) {
    c.mesh?.wake()
    c.mesh?.tell(know(c))
  }

  // ---------- What is owed ----------

  /** Some of what was owed is delivered, or too old. */
  function paid(c: Live) {
    if (c.kept.gone && !c.kept.owed?.length) return destroy(c)
    save(c)
    sync(c)
    changed(c.kept.id)
    // an invitation's line in another circle said that it was still to go
    for (const one of live.values()) if (one !== c && one.portal?.codes().length) changed(one.kept.id)
  }

  function got(c: Live, from: From, what: string) {
    const owed = c.kept.owed ?? []
    const rest = owed.filter(one => !(owedTo(c, from).includes(one) && (what === "last" ? one.last : one.bring?.code === what)))
    if (rest.length === owed.length) return
    c.kept.owed = rest
    paid(c)
  }

  /** Invitations that were taken back are no longer to be brought to anybody. */
  function unsend(invites: string[]) {
    for (const c of live.values()) {
      const rest = c.kept.owed?.filter(one => !one.bring || !invites.includes(one.bring.invite))
      if (!rest || rest.length === c.kept.owed!.length) continue
      c.kept.owed = rest
      save(c)
      sync(c)
    }
  }

  function uninvite(c: Live, id?: string) {
    // every invitation goes: the mailed ones too, also those that nobody has accepted yet
    if (id === undefined) for (const one of o.private.list("mailed")) if (one.circle === c.kept.id) unmail(one, false)
    if (!c.portal || (id === undefined && !c.portal.codes().length && !c.portal.asks().length)) return
    unsend(id === undefined ? c.portal.codes().map(code => code.id) : [id])
    c.portal.drop(id)
  }

  function expire() {
    for (const c of [...live.values()]) {
      const rest = c.kept.owed?.filter(one => one.until > o.now())
      const old = c.kept.brought && c.kept.brought.until <= o.now()
      if (old) delete c.kept.brought
      if (rest && rest.length !== c.kept.owed!.length) c.kept.owed = rest
      else if (!old) continue
      paid(c)
    }
  }

  /** Looks once an hour for what has been kept long enough, while there is such a thing. */
  function arm() {
    if (closed || hourly || ![...live.values()].some(c => c.kept.owed?.length || c.kept.brought)) return
    hourly = later(HOURLY, () => {
      hourly = undefined
      expire()
      arm()
    })
  }

  // ---------- Places kept for who confirmed an invitation ----------

  const invitesHere = (c: Live | undefined): c is Live => !!c && shown(c) && !!c.portal && listOf(c.kept).starter === meOf(c)
  let leaveWay: ((them: string, key: string, sealed: string | null) => Promise<boolean>) | undefined

  /** A kept place is over. code: the real invitation made for it goes too, and what was sealed is taken away. */
  function unmail(one: Mailed, code = true) {
    o.private.remove("mailed", one.id)
    const c = live.get(one.circle)
    if (code && c && one.offered) uninvite(c, one.offered.print)
    if (code && one.offered) void leaveWay?.(one.them, one.offered.key, null).catch(() => {})
    changed(one.circle)
  }

  /** What the place that keeps invitations says now. A browser of someone whose place is kept asked for the circle's
   *  real invitation, with a key made for that: one is made here as any other, for one use and a day, and sealed to
   *  that key. The place in between can't open it. Their own Mac then joins with it: the three words on both Macs and
   *  the starter's yes come after it, as with every invitation. */
  const invited: Circling = {
    list: () => [...live.values()].filter(c => invitesHere(c) && !c.kept.over).map(c => ({ id: c.kept.id, name: listOf(c.kept).name })),
    reserve({ circle, them, tie, to }) {
      const c = live.get(circle), id = `${them}.${circle}`
      if (!invitesHere(c) || o.private.get("mailed", id)) return
      o.private.put("mailed", id, { id, circle, to, them, tie, at: o.now(), until: o.now() + PLACE_LASTS })
      changed(circle)
    },
    release(them) {
      for (const one of o.private.list("mailed")) if (one.them === them) unmail(one)
    },
    since() {
      const open = o.private.list("mailed").filter(one => one.until > o.now())
      return open.length ? Math.max(...open.map(one => one.at)) : undefined
    },
    async looked(look, way) {
      leaveWay = way
      for (const kept of o.private.list("mailed")) {
        let one = kept
        const c = live.get(one.circle)
        if (one.them === undefined || one.until <= o.now()) {
          // its time is over, or it is a mailed invitation of an older Pact, which is no more
          unmail(one, one.them !== undefined)
          continue
        }
        if (!invitesHere(c)) {
          unmail(one)
          continue
        }
        const asking = (look.ties.find(tie => tie.them === one.them)?.devices ?? []).filter(left => left.use === "circle").sort((a, b) => b.seen - a.seen)
        if (one.offered) {
          const open = c.portal!.codes().some(code => code.id === one.offered!.print), other = asking.find(left => !left.way && left.key !== one.offered!.key)
          if (!open && o.now() < one.offered.until) {
            unmail(one, false) // used or taken back within its day: done
            continue
          }
          if (open && !other) continue // it waits for their Mac
          // Unused and over, or asked for again from another browser: what was sealed before is over.
          if (open) uninvite(c, one.offered.print)
          await way(one.them, one.offered.key, null)
          const { offered: _, ...rest } = one
          one = rest
          o.private.put("mailed", one.id, one)
          changed(one.circle)
        }
        const key = asking.find(left => !left.way)?.key
        if (key === undefined) continue
        let made: { code: string; until: number }
        try { made = await c.portal!.code({ what: "circle", mail: one.to }) } catch { continue } // five are open, or the meeting point is away: the next look tries again
        const print = printOf(passOf(readCode(made.code)!.secret))
        if (!invitesHere(c) || live.get(one.circle) !== c || !o.private.get("mailed", one.id)) {
          uninvite(c, print)
          continue
        }
        o.private.put("mailed", one.id, { ...one, offered: { key, print, until: made.until } }) // before it is left: a Pact that stops here still knows whose code it is
        if (!await way(one.them, key, sealTo(key, wayAbout(one.tie, "circle"), { code: made.code, circle: listOf(c.kept).name }))) {
          uninvite(c, print)
          if (o.private.get("mailed", one.id)) o.private.put("mailed", one.id, one)
        }
        changed(one.circle)
      }
    },
  }

  // ---------- What another Mac says ----------

  /** Everyone is told of two versions once, so that they see it too. */
  const told = new Set<string>()
  function tellTwo(c: Live, m: Between, about: Id | "list") {
    c.kept.note = twoNote(nameIn(c.kept, about === "list" ? listOf(c.kept).starter : about), about === "list" ? "list" : "card")
    c.kept.noted = about
    save(c)
    changed(c.kept.id)
    const what = canon(m)
    if (told.has(what)) return
    told.add(what)
    c.mesh?.send("all", m)
  }

  function takeLeft(c: Live, s: Signed<Left>) {
    const { circle, member } = s.what
    if (circle !== c.kept.id || !membersOf(c.kept).some(m => m.id === member) || !macKeys(cardOf(c.kept, member)).includes(s.key) || !real("left", s)) return
    c.kept.lefts.push(s)
    settle(c)
    // The starter's Mac signs a new list. Until then whoever has heard it passes it on.
    if (listOf(c.kept).starter === meOf(c)) write(c, { members: listOf(c.kept).members.filter(m => m.id !== member) })
    else c.mesh?.tell({ left: s })
  }

  /** The cards after these numbers, made into messages one after the other: there can be thousands. */
  function* chains(c: Live, after: Record<Id, number>, only?: Id[]): Generator<Between> {
    for (const [m, held] of Object.entries(c.kept.cards)) {
      if (!inList(c.kept, m) || (only && !only.includes(m))) continue
      for (const cards of parts(held.filter(s => s.what.v > (Object.hasOwn(after, m) ? after[m]! : 0)))) yield { cards }
    }
  }

  /** What someone who has just come in needs to start, and that this is all of it. have: the cards that they have. */
  function* welcome(c: Live, have: Record<Id, number> = {}): Generator<Between> {
    // a list that hands over is signed by the starter before it, so it goes with the one that says who that was
    const [before, last] = [c.kept.lists.at(-2), c.kept.lists.at(-1)!]
    yield { lists: before && before.what.starter !== last.what.starter ? [before, last] : [last] }
    yield* chains(c, have)
    if (c.kept.rule) yield { ruled: c.kept.rule } // after the cards that it is checked with
    yield { all: true }
  }

  /** Lists and cards, in the order given. Says whether anything changed. */
  function take(c: Live, lists: Signed<List>[], cards: Signed<Card>[]) {
    let took = false, refused = false
    for (const s of lists) {
      const got = takeList(c.kept, s)
      if (got === "two") {
        tellTwo(c, { lists: [s] }, "list")
        mend(c, s.what)
      }
      took ||= got === "taken"
    }
    for (const s of cards) {
      const got = takeCard(c.kept, s)
      if (got === "two") tellTwo(c, { cards: [s] }, s.what.member)
      took ||= got === "taken"
      refused ||= got === "clash"
    }
    if (took) settle(c)
    else if (refused) {
      save(c)
      changed(c.kept.id)
    }
    return took
  }

  /** Two lists with one number that this person's two Macs signed as the starter: this Mac signs the one that follows,
   *  which keeps every removal. The other Mac works out the same one. */
  function mend(c: Live, other: List) {
    const now = listOf(c.kept), me = meOf(c)
    if (!c.keys || c.kept.over || c.kept.gone || now.starter !== me || other.starter !== me || other.v !== now.v) return
    const before = c.kept.lists.at(-2)?.what
    const next = afterTwo(now, other, before?.v === now.v - 1 ? before : undefined)
    const out = now.members.filter(m => !next.members.some(still => still.id === m.id)).map(m => m.id)
    try { write(c, { name: next.name, members: next.members }, lastTo(c, out)) }
    catch { console.error("Pact: the list after two with one number couldn't be signed.") }
  }

  const setKeys = (c: Live, keys: Keyring) => {
    writeSafe(join(c.kept.folder, "keys.json"), JSON.stringify(keys))
    c.keys = keys
  }

  function heard(c: Live, from: From, m: Between) {
    // whoever is out, or has left, is heard no more
    if (!membersOf(c.kept).some(one => one.id === from.member)) return
    const reply = (one: Between) => c.mesh?.send(from.member, one)
    if ("know" in m) {
      if (m.know.list === 0) return c.mesh?.pour(from, welcome(c, m.know.cards)) // they are only now coming in
      // Another Mac of this person that has their newest card gets their Pact's key, if it changed since the first card:
      // a lost Mac was taken off, and whoever did it made the new key
      const mine = cardOf(c.kept, meOf(c))
      if (from.member === meOf(c) && c.keys && mine && c.keys.pact.key === mine.pact.key && (Object.hasOwn(m.know.cards, from.member) ? m.know.cards[from.member]! : 0) >= mine.v &&
        c.kept.cards[from.member]!.some(s => s.what.pact.key !== mine.pact.key)) reply({ pact: { key: c.keys.pact.key, secret: c.keys.pact.secret } })
      const lists = c.kept.lists.filter(s => s.what.v > m.know.list)
      for (const list of lists) reply({ lists: [list] })
      c.mesh?.pour(from, chains(c, m.know.cards))
      for (const left of c.kept.lefts) reply({ left })
      // the circle's rule, to whoever was away when it changed: after the list and the cards that it is checked with
      if (c.kept.rule) reply({ ruled: c.kept.rule })
      if (m.know.list > listOf(c.kept).v) reply({ want: { list: true } })
      const behind = Object.entries(m.know.cards).filter(([member, v]) => v > (cardOf(c.kept, member)?.v ?? 0)).map(([member]) => member)
      if (behind.length) reply({ want: { cards: behind.slice(0, PEOPLE) } })
      return
    }
    if ("want" in m) {
      if (m.want.list) for (const list of c.kept.lists.slice(-100)) reply({ lists: [list] })
      if (m.want.cards) c.mesh?.pour(from, chains(c, {}, m.want.cards))
      return
    }
    if ("left" in m) return takeLeft(c, m.left)
    if ("ruled" in m) {
      if (!takeRule(c.kept, m.ruled)) {
        // signed under a list or a card that isn't here yet: they hear what this Mac has, and say it again after those
        const at = startsOf(c.kept)
        if (m.ruled.what.list > at.list || m.ruled.what.card > at.card) reply(know(c, from.member))
        return
      }
      save(c)
      return changed(c.kept.id)
    }
    if ("pact" in m) {
      // only from a Mac of this person, and only the key that their newest card names
      const mine = cardOf(c.kept, meOf(c))
      if (from.member !== meOf(c) || !c.keys || !mine || m.pact.key !== mine.pact.key || m.pact.key === c.keys.pact.key) return
      if (newKeys(new Uint8Array(Buffer.from(m.pact.secret, "hex"))).key !== m.pact.key) return
      setKeys(c, { ...c.keys, pact: { id: c.keys.pact.id, key: m.pact.key, secret: m.pact.secret } })
      return changed(c.kept.id)
    }
    if ("last" in m) {
      c.mesh?.answer(from, { has: "last" }) // before it is taken in, which may end this line
      // the cards twice: a list is checked with them, and a new member's card with the list
      take(c, [], m.last.cards)
      take(c, m.last.lists, m.last.cards)
      if (m.last.left) takeLeft(c, m.last.left)
      return
    }
    if ("wouldBring" in m) {
      if (listOf(c.kept).starter !== meOf(c) || from.member === meOf(c)) return
      c.kept.wishes = wishesWith(c.kept.wishes ?? [], membersOf(c.kept).map(one => one.id), o.now(), { id: m.wouldBring, by: from.member, until: o.now() + LASTS })
      save(c)
      return changed(c.kept.id)
    }
    if ("bring" in m) {
      c.mesh?.answer(from, { has: m.bring.code })
      const until = m.bring.until ?? o.now() + LASTS
      if (until <= o.now()) return
      // the starter's yes to this person's wish: it goes on to whom the wish names, as the starter's own would
      if (passesOn(c.kept.wish, from.member, listOf(c.kept).starter, o.now())) {
        const wish = c.kept.wish!, through = live.get(wish.from), secret = readCode(m.bring.code)?.secret
        delete c.kept.wish
        save(c)
        if (through && !through.kept.over && !through.kept.gone && !through.broken && secret && membersOf(through.kept).some(one => one.id === wish.person)) {
          const bring = { circle: plain(m.bring.circle), code: m.bring.code, until, invite: printOf(passOf(secret)) }
          through.kept.owed = [...through.kept.owed ?? [], ...(cardOf(through.kept, wish.person)?.macs ?? []).map(mac => ({ member: wish.person, mac, until, bring }))]
          save(through)
          sync(through)
          arm()
        }
        return changed(c.kept.id)
      }
      c.kept.brought = { circle: plain(m.bring.circle), code: m.bring.code, by: cardOf(c.kept, from.member)?.name ?? "", until }
      save(c)
      arm()
      return changed(c.kept.id)
    }
    if (("lists" in m && take(c, m.lists, [])) || ("cards" in m && take(c, [], m.cards))) c.mesh?.tell(know(c))
  }

  // ---------- A circle of this Mac ----------

  /** The folder's meeting point and keys. The circle itself may not be there yet, while an invitation is being opened. */
  function meetingPoint(folder: string, guest: NonNullable<Parameters<typeof openPortal>[0]["guest"]>) {
    return openPortal({ home: folder, at: at!, now: o.now, later: o.later, lasts: LASTS, guest })
  }

  /** The lines of a circle to its other Macs. */
  function lines(c: Live) {
    const looked = (from: From, yes: boolean) => {
      const one = nameOf(from)
      c[yes ? "met" : "turned"].add(one)
      c[yes ? "turned" : "met"].delete(one)
      changed(c.kept.id)
    }
    c.mesh = openMesh({
      at: at!, me: c.me!, later, heard: o.heard, changed: () => changed(c.kept.id),
      greet: to => greet(c, to),
      got: (from, what) => got(c, from, what),
      met: from => looked(from, true),
      refused: from => {
        // one who is out there has no more use for the last words: they have them, or never knew this Mac
        if (owedTo(c, from).some(one => one.last)) return got(c, from, "last")
        looked(from, false)
      },
    })
    c.mesh.on((from, m) => heard(c, from, m))
  }

  function start(kept: CircleKept) {
    const c = newCircleLive(kept, { written: new Map(Object.entries(kept.cards).map(([member, chain]) => [member, chain.length])) })
    live.set(kept.id, c)
    try {
      const keys = join(kept.folder, "keys.json"), portal = join(kept.folder, "portal.json")
      if (kept.over) return forgetKeys(c, ["keys.json", "portal.json"])
      // new keys in the place of ones that are gone would be somebody else
      if (!existsSync(portal) || (!kept.gone && !existsSync(keys))) throw new Error("no keys")
      if (kept.gone && !kept.owed?.length) return destroy(c)
      if (kept.gone) c.me = JSON.parse(readFileSync(portal, "utf8")).me
      else {
        c.keys = openKeys(kept.folder, "Mac")
        kept.me ??= c.keys.person.id
      }
      if (!at) return
      if (!kept.gone) {
        c.portal = meetingPoint(kept.folder, (hello, visit, them) => guest(c, hello, visit, them))
        reach(c)
      } else {
        lines(c)
        sync(c)
      }
    } catch {
      // one circle that can't be opened never stops the rest
      hangUp(c)
      c.broken = true
      console.error("Pact: a room couldn't be opened.")
    }
  }

  function reach(c: Live) {
    const portal = c.portal!
    c.me = portal.own().me
    lines(c)
    portal.onMember((mac, line) => c.mesh?.came(mac, line))
    portal.onChange(() => changed(c.kept.id))
    sync(c)
  }

  /** The next list, or the next card of this Mac's person, signed here and taken in as any other.
   *  owed: what goes to whoever the change shuts out. */
  function write(c: Live, change: Partial<List>, owed: Owed[] = []) {
    const list = { ...listOf(c.kept), ...change, v: listOf(c.kept).v + 1 }
    if (takeList(c.kept, signedBy("list", list, c.keys!)) !== "taken") throw new Sorry(NOT_UNDERSTOOD)
    if (owed.length) owe(c, owed)
    settle(c)
    announce(c)
  }

  /** The circle's rule from now on, signed here as its starter and taken in as any other Mac takes it. */
  function rule(c: Live, to: RoomRule) {
    const made = signRuling(nextRuling(c.kept.rule, to, startsOf(c.kept)), c.keys!.person)
    const read = readBetween(JSON.stringify({ ruled: made }), false)
    if (!read || read === "unknown" || !takeRule(c.kept, made)) throw new Sorry(NOT_UNDERSTOOD)
    c.mesh?.tell({ ruled: made })
  }

  /** Adds to what is owed: whoever was owed something before, and isn't in this, still is. */
  const owe = (c: Live, more: Owed[]) => { c.kept.owed = [...(c.kept.owed ?? []).filter(one => !more.some(next => next.member === one.member)), ...more] }

  /** The next card of this Mac's person. */
  function recard(c: Live, change: Partial<Pick<Card, "name" | "avatar" | "macs" | "phones">>) {
    const now = cardOf(c.kept, meOf(c))!
    if (now.v >= VERSIONS) throw new Sorry(OFTEN)
    if (takeCard(c.kept, signedBy("card", { ...now, ...change, v: now.v + 1 }, c.keys!)) !== "taken") throw new Sorry(NOT_UNDERSTOOD)
    settle(c)
    announce(c)
  }

  /** A Mac of this person is lost: it is taken off their card here, and their Pact gets a new key, because the lost Mac
   *  has the old one. The lost Mac is owed the card that says so. */
  function lose(c: Live, mac: Id) {
    const now = cardOf(c.kept, meOf(c))!, lost = now.macs.find(one => one.id === mac)
    if (!lost || mac === c.keys!.person.device) throw new Sorry("That isn’t another Mac of yours in this room.")
    if (now.v >= VERSIONS) throw new Sorry(OFTEN)
    const pact = { id: c.keys!.pact.id, ...newKeys(new Uint8Array(randomBytes(32))) }
    const next = withoutMac(now, mac, pact.key)
    if (!next) throw new Sorry(NOT_UNDERSTOOD)
    const card = signedBy("card", next, c.keys!), before = c.keys!
    setKeys(c, { ...before, pact }) // written down before the card names it
    if (takeCard(c.kept, card) !== "taken") {
      setKeys(c, before)
      throw new Sorry(NOT_UNDERSTOOD)
    }
    const seen = Object.fromEntries(Object.keys(c.kept.cards).map(m => [m, cardOf(c.kept, m)!.v]))
    c.kept.owed = [...c.kept.owed ?? [], { member: meOf(c), mac: lost, until: o.now() + OWED, last: { upTo: listOf(c.kept).v, seen } }]
    settle(c)
    announce(c)
  }

  /** The last words to every Mac of these people, up to the newest list. */
  function lastTo(c: Live, members: Id[], left?: Signed<Left>): Owed[] {
    const seen = Object.fromEntries(Object.keys(c.kept.cards).map(m => [m, cardOf(c.kept, m)!.v]))
    return members.flatMap(member => (cardOf(c.kept, member)?.macs ?? []).filter(mac => member !== meOf(c) || mac.id !== c.keys!.person.device)
      .map(mac => ({ member, mac, until: o.now() + OWED, last: { upTo: listOf(c.kept).v + (left ? 0 : 1), seen, ...left && { left } } })))
  }

  /** Leaving, or ending it: gone from here at once, and kept until the others have the words. */
  function depart(c: Live) {
    const others = membersOf(c.kept).map(m => m.id)
    uninvite(c)
    if (listOf(c.kept).starter === meOf(c)) {
      // a starter who goes without handing it over ends the circle for everyone
      const owed = lastTo(c, others)
      if (takeList(c.kept, signedBy("list", { ...listOf(c.kept), v: listOf(c.kept).v + 1, members: [] }, c.keys!)) !== "taken") throw new Sorry(NOT_UNDERSTOOD)
      owe(c, owed)
    } else {
      owe(c, lastTo(c, others, signedBy("left", { circle: c.kept.id, member: meOf(c) }, c.keys!)))
    }
    c.kept.owed = c.kept.owed!.filter(one => one.last) // a circle that is gone brings nobody anywhere
    c.kept.gone = true
    delete c.kept.brought
    save(c)
    c.portal?.members([])
    c.portal?.close() // and with it the lines that others dialled: they are dialled from here
    c.portal = undefined
    forgetKeys(c, ["keys.json"])
    rooms?.forget?.(c.kept.id)
    if (!c.kept.owed.length) return destroy(c)
    sync(c)
    changed(c.kept.id)
    arm()
  }

  function destroy(c: Live) {
    hangUp(c)
    live.delete(c.kept.id)
    o.private.remove("circle", c.kept.id)
    dropCards(o.private, c.kept.folder)
    rmSync(c.kept.folder, { recursive: true, force: true })
    rooms?.forget?.(c.kept.id)
    changed(c.kept.id)
  }

  // ---------- Coming in ----------

  /** A card as the one who comes in sends it, before they know which circle it is. */
  type Draft = Omit<Card, "circle" | "v">

  /** On the starter's Mac: someone came with an invitation. Nothing is said to them before the yes. */
  function guest(c: Live, hello: Uint8Array, visit: Extract<Visit, { what: "circle" }>, them: Uint8Array) {
    const draft = JSON.parse(say(hello)) as Draft
    const whole: Card = { ...draft, circle: c.kept.id, v: 1 }
    const shaped = readBetween(JSON.stringify({ cards: [{ what: whole, key: draft.macs?.[0]?.key, sig: "0".repeat(128) }] }), false)
    // the card's line key is the one that this line was made with, or it is somebody else's card
    if (!shaped || draft.macs.length !== 1 || draft.phones.length || draft.practice || !usable(whole) || draft.macs[0]!.line !== b64(them)) {
      throw new Error("not someone who can come in")
    }
    // someone who is in already, with the same member, signing key and line key: they get it again, and nothing is written
    const first = inList(c.kept, draft.member) ? c.kept.cards[draft.member]?.[0]?.what.macs[0] : undefined
    const back = first?.key === draft.macs[0]!.key && first.line === draft.macs[0]!.line
    if (inList(c.kept, draft.member) && !back) {
      throw new Error("not someone who can come in")
    }
    const other = !back && clash(c.kept, whole)
    if (other) return { refused: `${draft.name}'s card names a Mac that is ${other}'s. Pact didn't take it.` }
    const same = membersOf(c.kept).some(m => looks(nameIn(c.kept, m.id)) === looks(draft.name))
    const note = [
      ...same ? [`There is already a ${draft.name} in this room.`] : [],
      ...visit.by !== undefined ? [`${draft.name} opened the invitation you sent to ${visit.by}.`] : [],
    ].join(" ")
    return {
      name: draft.name,
      card: printOf(canon(whole)),
      ...note && { note },
      letIn(line: Sealed, open: () => boolean, used: () => void) {
        if (!back && membersOf(c.kept).length >= PEOPLE) throw new Sorry(`A room holds ${PEOPLE} people.`)
        const send = (m: unknown) => line.send(0, JSON.stringify(m))
        const no = () => {
          used()
          send({ paired: false })
          line.close()
        }
        line.onmessage = (kind, data) => {
          const said = kind === 0 ? readBetween(say(data), false) : null
          if (said === "unknown") return
          line.onmessage = () => {} // one card, once
          const s = said && "cards" in said && said.cards.length === 1 ? said.cards[0]! : undefined
          // the card they signed has to be the one they showed
          if (!s || canon(s.what) !== canon(whole) || s.key !== draft.macs[0]!.key || !real("card", s)) return no()
          if (!back) {
            if (!open() || inList(c.kept, draft.member)) return no()
            // the list and the card are kept together, or neither
            const copy = { ...c.kept, lists: [...c.kept.lists], cards: { ...c.kept.cards }, lefts: [...c.kept.lefts] }
            const list = { ...listOf(copy), v: listOf(copy).v + 1, members: [...listOf(copy).members, { id: draft.member, root: s.key }] }
            if (takeList(copy, signedBy("list", list, c.keys!)) !== "taken" || takeCard(copy, s) !== "taken") return no()
            c.kept = copy
            settle(c) // the meeting point has them on its list before they hear of it
            announce(c)
            if (visit.mail !== undefined) o.befriended?.({ to: visit.mail, name: draft.name, circle: { circle: c.kept.id, member: draft.member } })
          }
          used()
          // the code is used up, so its last line goes too, once all of it is on its way
          pour(line, welcome(c), () => line.close())
        }
        // with the yes they hear the circle's rule, to read before their card goes. A leader by name: they have no cards yet
        const ruled = ruleAmong(c.kept.rule?.what.rule, membersOf(c.kept).map(m => m.id))
        send({ paired: true, circle: c.kept.id, ...ruled && { rule: ruled.by === "leader" ? { by: "leader", leader: nameIn(c.kept, ruled.leader) } : ruled } })
      },
    }
  }

  /** On the Mac of the one who comes in. Resolves with the three words, or without them if the other Mac is away: then
   *  it waits for as long as the invitation can be good, and the words are in the view "joining" once it has come.
   *  resumed: Pact has started again, and nobody is waiting for an answer. */
  function comeIn(coming: Coming, resumed = false): Promise<{ id: Id; words?: string[] }> {
    const { id, folder, link } = coming
    const code = readCode(link.split("#join=").at(-1)!.trim())!
    const keys = openKeys(folder, "Mac")
    let c: Live | undefined
    const portal = meetingPoint(folder, (hello, visit, them) => guest(c!, hello, visit, them))
    const own = portal.own()
    const draft: Draft = {
      member: keys.person.id, name: coming.name, avatar: coming.avatar,
      pact: { id: keys.pact.id, key: keys.pact.key, name: `${coming.name}'s Pact`, ai: "" },
      macs: [{ id: keys.person.device, key: keys.person.key, line: own.line, meet: own.meet }], phones: [],
    }
    const me = { secret: unb64(own.me.secret), public: unb64(own.me.public) }
    // whose Mac it is, if someone sent the invitation along
    const from = [...live.values()].find(one => one.kept.brought?.code === link)?.kept.brought?.by
    const waiting = `Waiting for ${from ? `${from}’s` : "the other"} Mac. It goes on by itself when it’s there.`

    return new Promise((done, fail) => {
      let socket: WebSocket | undefined, member: { close(): void } | undefined
      let again: (() => void) | undefined, ping: (() => void) | undefined
      let over = false, answered = resumed, tries = 0, shut = 0
      // What has arrived of what is needed to start. It outlasts a line, so that nothing is sent again.
      let lists: Signed<List>[] = [], kept: CircleKept | undefined, ruled: Signed<Ruling> | undefined
      // The circle's rule came with the yes: their card waits until they have read it and go on. read: they have
      let read = false, goOn: (() => void) | undefined
      const arrived: Signed<Card>[] = [], have: Record<Id, number> = {}
      let checked = 0, checking = false, complete = false // complete: all of it is here
      let ahead: (() => unknown)[] | undefined // what coming in would otherwise do all at once
      const written = new Map<Id, number>()
      const answer = (words?: string[]) => {
        if (answered) return
        answered = true
        done({ id, ...words && { words } })
      }
      const show = (now: Omit<Joining, "id">) => {
        joining.set(id, { id, ...now, link, give: () => stop(), shut: end, agree })
        changed("")
      }
      function agree() {
        read = true
        const next = goOn
        goOn = undefined
        next?.()
      }
      function hang() {
        again?.()
        ping?.()
        const ws = socket, line = member
        socket = member = undefined
        goOn = undefined // the line that the card would have gone over is no more
        ws?.close()
        line?.close()
      }
      /** Pact stops. What is written down stays, and it goes on from there. */
      function end() {
        over = true
        off()
        hang()
        if (!c) portal.close()
      }
      /** why: it came to nothing. Without it there is nothing to say: it is through, or whoever opened it stopped. */
      function stop(why?: string) {
        if (over) return
        end()
        // the card has gone, so they may be on the list: they leave again, as anybody does
        if (!why && !c && coming.circle) {
          Object.assign(coming, { leaving: true, until: o.now() + OWED })
          o.private.put("joining", id, coming)
          joining.delete(id)
          farewell(coming)
          used()
          return changed("")
        }
        if (!c) {
          dropCards(o.private, folder)
          rmSync(folder, { recursive: true, force: true })
        }
        o.private.remove("joining", id)
        if (why || c) used()
        // said to whoever is still being answered, and else shown until they close it
        if (why && !answered) {
          answered = true
          joining.delete(id)
          fail(new Sorry(why))
        } else if (why) joining.set(id, { id, note: why, link: "", give: () => {}, shut: () => {} })
        else joining.delete(id)
        changed("")
      }
      /** The invitation has done its work, or never will: it isn't offered any more. */
      function used() {
        for (const one of live.values()) {
          if (one.kept.brought?.code !== link) continue
          delete one.kept.brought
          save(one)
          changed(one.kept.id)
        }
      }
      // once the card has gone there is no end to the wait: they may be in already
      let off = coming.circle ? () => {} : later(Math.max(0, coming.until - o.now()), () => stop(NO_GOOD))
      show({ ...resumed && { waiting } })

      /** A list or cards that are needed to start, and at last the word that it is all. */
      function gather(said: ReturnType<typeof readBetween>) {
        if (!said || said === "unknown") return
        if ("lists" in said) {
          const [list, before] = [said.lists.at(-1), said.lists.at(-2)], circle = coming.circle!
          if (!list) return
          // The words were compared over this line, so the list on it is where this Mac starts from.
          const handed = before && before.what.circle === circle && before.what.v === list.what.v - 1 && before.what.starter !== list.what.starter ? before : undefined
          lists = handed ? [handed, list] : [list]
          kept ??= { id: circle, folder, me: keys.person.id, lists, cards: {}, lefts: [], shows: "plain" }
          kept.lists = [...lists]
        }
        if ("cards" in said) {
          tries = 0
          for (const s of said.cards) {
            arrived.push(s)
            have[s.what.member] = Math.max(s.what.v, have[s.what.member] ?? 0)
          }
        }
        if ("ruled" in said) ruled = said.ruled
        if ("all" in said && kept) complete = true
        if (!checking) check()
      }

      /** Checks what has arrived, a stretch at a time, and comes in once all of it has been looked at. */
      function check() {
        checking = false
        if (over || !kept) return
        const from = performance.now(), later = () => {
          if (performance.now() - from <= 10) return false
          checking = true
          setImmediate(check)
          return true
        }
        while (checked < arrived.length) {
          takeCard(kept, arrived[checked++]!)
          if (later()) return
        }
        if (!complete) return
        ahead ??= [
          ...membersOf(kept).flatMap(m => cardOf(kept!, m.id)?.macs ?? []).flatMap(mac => [
            () => passBetween(own.me, unb64(mac.line), unb64(own.me.public), kept!.id), () => passBetween(own.me, unb64(mac.line), unb64(mac.line), kept!.id)]),
          ...Object.entries(kept.cards).map(([member, chain]) => () => {
            o.private.put("cards", cardsOf(folder, member), chain, basename(folder))
            written.set(member, chain.length)
          }),
        ]
        while (ahead.length) {
          ahead.pop()!()
          if (later()) return
        }
        enter(kept)
      }

      function enter(kept: CircleKept) {
        const circle = coming.circle!, was = live.get(circle)
        const list = lists.at(-1)!, handed = lists.length > 1 ? lists[0] : undefined
        const starter = (handed ?? list).what.starter // whose Mac signed the newest
        if (list.what.circle !== circle || !real("list", list) || !macKeys(cardOf(kept, starter)).includes(list.key) || !cardOf(kept, keys.person.id)) return stop(NO_GOOD)
        if (was) {
          // A made-up circle with the same id replaces nothing. One that is over here is replaced only by a list whose
          // signer it knows by their first key. A live one only by a newer list of the starter that it knows.
          const signer = (handed ?? list).what.members.find(m => m.id === starter)!.root
          const known = was.kept.over || was.kept.gone
            ? was.kept.lists.some(s => s.what.members.some(m => m.root === signer))
            : list.what.v > listOf(was.kept).v && macKeys(cardOf(was.kept, listOf(was.kept).starter)).includes(list.key)
          if (was.broken || !known) return stop(NO_GOOD)
          destroy(was)
        }
        if (ruled) takeRule(kept, ruled) // checked as any other Mac checks it, now that the cards are here
        c = newCircleLive(kept, { keys, portal, written })
        live.set(circle, c)
        reach(c)
        c.met.add(nameOf({ member: list.what.starter, mac: cardOf(kept, list.what.starter)!.macs[0]!.id }))
        settle(c)
        announce(c)
        stop()
      }

      const retry = (how: () => void) => { again = later(AGAIN[Math.min(tries++, AGAIN.length - 1)]!, how) }

      /** After the card has gone: as anybody in the circle reaches another's Mac. */
      function asMember() {
        hang()
        show({ waiting })
        answer()
        const line = member = open({ at: at!, meet: b64(code.meet), mac: b64(code.mac), me: own.me, pass: passBetween(own.me, code.mac, me.public, coming.circle!) }, {
          socket: socketFrom(at!), later,
          state: s => {
            if (s !== "removed" || member !== line || over || complete) return
            // the card didn't arrive: the invitation is still the way in
            member = undefined
            retry(connect)
          },
          ready: sealed => {
            // a line that ends before all is here is dialled again from the start, after a while
            sealed.onclose = () => queueMicrotask(() => {
              if (over || complete || member !== line) return
              hang()
              retry(asMember)
            })
            sealed.onmessage = (kind, data) => {
              if (kind !== 0 || over) return
              o.heard?.(say(data))
              gather(readBetween(say(data), false))
            }
            sealed.send(0, JSON.stringify({ know: { list: 0, cards: have, rooms: {} } }))
          },
        })
      }

      /** With the invitation itself. */
      function connect() {
        hang()
        let feed: ((packet: Uint8Array) => void) | undefined, heard = true, sent = false
        const ws = socket = new WebSocket(`${at!.replace(/^http/, "ws")}/line/${b64(code.meet)}`, ["pact.1", passOf(code.secret)], { origin: at, perMessageDeflate: false })
        // a line that waits for hours can be gone without a word
        const look = () => {
          ping = later(PING, () => {
            if (!heard) return ws.terminate()
            heard = false
            if (ws.readyState === 1) ws.send("?")
            look()
          })
        }
        look()

        function told(line: Sealed, data: Uint8Array) {
          const raw = say(data)
          o.heard?.(raw)
          const said = Object(JSON.parse(raw)) as { paired?: unknown; circle?: unknown }
          if (said.paired === false) return stop(NO_GOOD)
          if (sent) return gather(readBetween(raw, false))
          if (said.paired !== true || typeof said.circle !== "string") return stop(NO_GOOD)
          const circle = said.circle
          const card = (asked = false) => {
            // written down before the card goes, so that a Pact that stops here still comes in
            sent = true
            coming.circle = circle
            o.private.put("joining", id, coming)
            off()
            off = () => {}
            if (asked) show({ waiting: "Coming in…" })
            line.send(0, JSON.stringify({ cards: [signedBy("card", { ...draft, circle, v: 1 }, keys)] }))
          }
          // The circle has a rule: nothing of theirs goes before they have read it. A line that ends meanwhile is
          // made again with the invitation, and then the card goes without another question.
          const rule = Object(said).rule as unknown
          const shown = roomRule(rule) ? (rule as RoomRule).by === "leader" ? { by: "leader" as const, leader: plain(String((rule as { leader: string }).leader)) } : { by: (rule as { by: "all" | "most" }).by } : undefined
          if (!shown || read) return card()
          goOn = () => card(true)
          show({ rule: shown })
        }

        ws.on("message", (data: Buffer, binary) => {
          if (over || complete || ws !== socket) return
          heard = true
          if (binary) return feed?.(new Uint8Array(data))
          const said = String(data)
          if (said === "!") return
          if (said !== "away" && said !== "here") return
          // the other Mac went, or came back: the line that was is over
          feed = undefined
          if (sent) return asMember()
          if (said === "away") {
            show({ waiting })
            return answer()
          }
          const mine = seal({
            pattern: "XKpsk3", role: "initiator", me, them: code.mac, secret: code.secret, meet: code.meet,
            hello: text.encode(JSON.stringify(draft)),
            put: packet => { if (!over && ws.readyState === 1) ws.send(packet) },
            broken: () => { if (feed === mine) ws.terminate() },
            ready(line, about) {
              coming.shown = (coming.shown ?? 0) + 1
              if (coming.shown > WORDS) return stop(NO_GOOD)
              o.private.put("joining", id, coming)
              line.onmessage = (_, data) => told(line, data)
              const three = about.words!.map(i => words[i]!)
              shut = tries = 0
              show({ words: three })
              answer(three)
            },
          })
          feed = mine
        })
        ws.on("error", () => {}) // "close" follows
        ws.on("close", closedWith => {
          if (over || complete || ws !== socket) return
          ping?.()
          // too old, used, taken back or somebody else's. The Mac may also shut a line for a passing reason
          const refused = closedWith === 4401 || closedWith === 4403
          if (refused && (closedWith === 4403 && !coming.circle || ++shut >= TRIES)) return stop(NO_GOOD)
          if (coming.circle && (sent || refused)) return retry(asMember)
          if (!refused) {
            show({ waiting })
            answer()
          }
          retry(connect)
        })
      }
      if (coming.circle) asMember()
      else connect()
    })
  }

  const farewells = new Set<() => void>() // what closes each

  /** Says that they leave, to the Mac that the invitation was of, until its meeting point has no pass for this one:
   *  then that Mac has heard it, or never had the card. */
  function farewell(coming: Coming) {
    const { id, folder, link } = coming, code = readCode(link.split("#join=").at(-1)!.trim())!
    const keys = openKeys(folder, "Mac")
    const me = (JSON.parse(readFileSync(join(folder, "portal.json"), "utf8")) as { me: { secret: string; public: string } }).me
    const left = signedBy("left", { circle: coming.circle!, member: keys.person.id }, keys)
    const done = () => {
      shut()
      o.private.remove("joining", id)
      rmSync(folder, { recursive: true, force: true })
    }
    const shut = () => {
      off()
      line.close()
      farewells.delete(shut)
    }
    const off = later(Math.min(LONGEST, Math.max(0, coming.until - o.now())), done)
    const line = open({ at: at!, meet: b64(code.meet), mac: b64(code.mac), me, pass: passBetween(me, code.mac, unb64(me.public), coming.circle!) }, {
      socket: socketFrom(at!), later,
      state: s => { if (s === "removed") done() },
      ready: sealed => sealed.send(0, JSON.stringify({ left })),
    })
    farewells.add(shut)
  }

  function makeFolder() {
    const folder = join(o.home, "circles", newId())
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    chmodSync(folder, 0o700)
    return folder
  }

  // ---------- A person's other Mac ----------

  let asking = false
  /** On a Mac that has a main Mac: comes into each circle that the main Mac is in and this one isn't, as one more Mac
   *  on the same card. Called whenever there is a line to the main Mac, or its circles changed. */
  async function fromMain(ask: AskMain) {
    if (!at || asking || closed) return
    asking = true
    try {
      const theirs = (await ask<{ circles?: unknown }>("ownMac", { list: true })).circles
      if (!Array.isArray(theirs)) return
      // one that was begun, and that the main Mac is no longer in
      for (const begun of o.private.list("ownMac")) {
        if (theirs.includes(begun.id) && !live.has(begun.id)) continue
        o.private.remove("ownMac", begun.id)
        if (!live.has(begun.id)) rmSync(begun.folder, { recursive: true, force: true })
      }
      for (const id of theirs) if (typeof id === "string" && !live.has(id) && !closed) await comeOwn(id, ask)
    } catch { /* the main Mac is away, or said no: the next line tries again */ } finally {
      asking = false
    }
  }

  /** Keys and a meeting point of this Mac's own for the circle, as for anyone who comes in. The main Mac signs the card
   *  that has them, and gives what starts the circle here. The folder is written down first, so that a Pact that stops
   *  in between asks again with the same keys, and is one Mac on the card, not two. */
  async function comeOwn(id: Id, ask: AskMain) {
    const begun = o.private.get("ownMac", id), folder = begun?.folder ?? makeFolder()
    if (!begun) o.private.put("ownMac", id, { id, folder })
    const made = openKeys(folder, "Mac")
    let c: Live | undefined
    const portal = meetingPoint(folder, (hello, visit, them) => guest(c!, hello, visit, them))
    try {
      const own = portal.own()
      const mac: Mac = { id: made.person.device, key: made.person.key, line: own.line, meet: own.meet }
      const { start } = await ask<{ start?: OwnStart }>("ownMac", { circle: id, mac })
      const list = start?.lists?.at(-1)?.what, mine = start && start.cards?.[start.member]?.at(-1)?.what
      const good = start && list?.circle === id && list.members.some(m => m.id === start.member) && mine?.macs.some(one => one.id === mac.id && one.key === mac.key) &&
        typeof start.pact?.id === "string" && typeof start.pact.key === "string" && typeof start.pact.secret === "string" && mine.pact.key === start.pact.key && Array.isArray(start.lefts)
      if (!good || live.has(id) || closed) throw new Error("not a start")
      // who this person is in the circle, and their Pact's keys there, in the place of the ones just made
      const keys: Keyring = { ...made, person: { ...made.person, id: start.member }, pact: { id: start.pact.id, key: start.pact.key, secret: start.pact.secret } }
      writeSafe(join(folder, "keys.json"), JSON.stringify(keys))
      c = newCircleLive({ id, folder, me: start.member, lists: start.lists, cards: start.cards, lefts: start.lefts, shows: "plain" }, { keys, portal })
      live.set(id, c)
      reach(c)
      settle(c)
      announce(c)
      o.private.remove("ownMac", id)
    } catch (error) {
      if (!c) portal.close()
      throw error
    }
  }

  /** Folders that belong to no circle and nobody who is coming in. Only those with a name that Pact gives. */
  function sweep() {
    const home = join(o.home, "circles")
    if (!existsSync(home)) return
    const kept = new Set([...o.private.list("circle"), ...o.private.list("joining"), ...o.private.list("ownMac")].map(one => basename(one.folder)))
    for (const found of readdirSync(home, { withFileTypes: true })) {
      if (!found.isDirectory() || !/^[\w-]{22}$/.test(found.name) || kept.has(found.name)) continue
      dropCards(o.private, found.name)
      rmSync(join(home, found.name), { recursive: true, force: true })
    }
  }

  // ---------- What a window asks ----------

  const needPortal = () => { if (!at) throw new Sorry(NO_PORTAL) }
  const shown = (c: Live) => !c.kept.over && !c.kept.gone && !c.broken
  function live_(id: unknown): Live {
    const c = typeof id === "string" ? live.get(id) : undefined
    if (!c || !shown(c)) throw new Sorry("That room isn’t here any more.")
    return c
  }
  const starterOnly = (c: Live) => {
    const starter = listOf(c.kept).starter
    if (starter !== meOf(c)) throw new Sorry(`Only ${cardOf(c.kept, starter)?.name ?? "whoever started it"} can do that.`)
  }
  const another = (c: Live, member: unknown): Id => {
    const found = membersOf(c.kept).find(m => m.id === member && m.id !== meOf(c))
    if (!found) throw new Sorry("That person isn’t in the room.")
    return found.id
  }

  /** A rule as a person may set it: everyone, most, or one of the people in the circle. */
  const ruleFrom = (value: unknown, members: Id[]): RoomRule => {
    if (!roomRule(value)) throw new Sorry(NOT_UNDERSTOOD)
    const given = value as RoomRule
    if (given.by === "leader" && !members.includes(given.leader)) throw new Sorry("That person isn’t in the room.")
    return given
  }

  const handlers: Pick<Handlers, "newCircle" | "invite" | "joinCircle" | "comeIn" | "stopJoining" | "letIn" | "circle" | "ownMac"> = {
    /** Asked by another Mac of this person, over the line it was added with: which circles there are, and to be one
     *  more Mac on their card in one of them. Asked again with the same Mac, it gets the same again. */
    async ownMac(details) {
      if ("list" in details) return { circles: [...live.values()].filter(c => shown(c) && c.keys).map(c => c.kept.id) }
      needPortal()
      const c = live_(details.circle), given = Object(details.mac) as Record<string, unknown>
      const now = cardOf(c.kept, meOf(c))!
      const next = withMac(now, { id: String(given.id), key: String(given.key), line: String(given.line), meet: String(given.meet) })
      if (!next) throw new Sorry("That Mac can’t be added to this room.")
      if (next !== now) recard(c, { macs: next.macs })
      const start: OwnStart = {
        member: meOf(c), pact: c.keys!.pact, lists: c.kept.lists.slice(-100), lefts: c.kept.lefts,
        cards: Object.fromEntries(Object.entries(c.kept.cards).filter(([member]) => inList(c.kept, member))),
      }
      return { start }
    },

    async newCircle(details) {
      needPortal()
      const circle = name(details.name), mine = name(details.me?.name), look = avatar(details.me?.avatar)
      const by = details.rule?.by ?? "all" // every new circle has a rule from the start: everyone's yes where none was chosen
      if (by !== "all" && by !== "most" && by !== "leader") throw new Sorry(NOT_UNDERSTOOD)
      const folder = makeFolder(), keys = openKeys(folder, "Mac"), id = newId()
      let c: Live | undefined
      const portal = meetingPoint(folder, (hello, visit, them) => guest(c!, hello, visit, them))
      const { line, meet } = portal.own()
      const card: Card = {
        circle: id, member: keys.person.id, v: 1, name: mine, avatar: look,
        pact: { id: keys.pact.id, key: keys.pact.key, name: `${mine}'s Pact`, ai: "" },
        macs: [{ id: keys.person.device, key: keys.person.key, line, meet }], phones: [],
      }
      const list: List = { circle: id, v: 1, name: circle, starter: keys.person.id, members: [{ id: keys.person.id, root: keys.person.key }] }
      c = newCircleLive({ id, folder, me: keys.person.id, lists: [signedBy("list", list, keys)], cards: { [keys.person.id]: [signedBy("card", card, keys)] }, lefts: [], shows: "plain" }, { keys, portal })
      live.set(id, c)
      rule(c, by === "leader" ? { by, leader: keys.person.id } : { by }) // nobody else is in it yet, so a leader is whoever starts it
      reach(c)
      settle(c)
      return { circle: id }
    },

    async invite(details) {
      needPortal()
      const c = live_(details.circle)
      // someone who didn't start it may bring a person from another circle in, if the starter says yes
      if ("person" in details && listOf(c.kept).starter !== meOf(c)) {
        const from = live_(details.from), wish = { id: newId(), person: another(from, details.person), from: from.kept.id, until: o.now() + LASTS }
        c.kept.wish = wish
        save(c)
        c.mesh?.send(listOf(c.kept).starter, { wouldBring: wish.id })
        changed(c.kept.id)
        return { code: "", until: 0, asked: true as const }
      }
      starterOnly(c)
      let by: string | undefined, through: Live | undefined, person: Id | undefined
      if ("person" in details) {
        through = live_(details.from)
        person = another(through, details.person)
        by = cardOf(through.kept, person)!.name
      }
      const { code, until } = await c.portal!.code({ what: "circle", ...by !== undefined && { by } })
      // it was handed over, or ended, while the meeting point was asked
      if (live.get(c.kept.id) !== c || !shown(c) || listOf(c.kept).starter !== meOf(c)) {
        uninvite(c)
        throw new Sorry("That room isn’t here any more.")
      }
      if (through && shown(through)) {
        const bring = { circle: listOf(c.kept).name, code, until, invite: printOf(passOf(readCode(code)!.secret)) }
        through.kept.owed = [...through.kept.owed ?? [], ...(cardOf(through.kept, person!)?.macs ?? []).map(mac => ({ member: person!, mac, until, bring }))]
        save(through)
        sync(through)
        arm()
      }
      changed(c.kept.id)
      return { code: `${portalPages(at!)}#join=${code}`, until }
    },

    /** One mail to each address. Only that address can accept, and whoever does still compares the three words. */

    async joinCircle(details) {
      needPortal()
      const mine = { name: name(details.me?.name), avatar: avatar(details.me?.avatar) }
      const code = typeof details.code === "string" ? readCode(details.code.split("#join=").at(-1)!.trim()) : null
      if (!code) throw new Sorry("That isn’t an invitation from Pact.")
      const link = details.code.trim()
      const already = [...joining.values()].find(one => one.link === link)
      if (already) return { id: already.id, ...already.words && { words: already.words } }
      const coming: Coming = { id: newId(), folder: makeFolder(), link, ...mine, until: o.now() + LASTS }
      o.private.put("joining", coming.id, coming)
      return comeIn(coming)
    },

    async comeIn(details) {
      const one = typeof details.id === "string" ? joining.get(details.id) : undefined
      one?.agree?.()
    },

    async stopJoining(details) {
      const one = typeof details.id === "string" ? joining.get(details.id) : undefined
      if (!one) return
      joining.delete(one.id)
      one.give()
      changed("")
    },

    async letIn(details) {
      const c = live_(details.circle)
      if (typeof details.id !== "string" || typeof details.yes !== "boolean") throw new Sorry(NOT_UNDERSTOOD)
      c.portal!.answer(details.id, details.yes)
    },

    async circle(details) {
      // Nothing here waits, so one change is done before the next begins.
      const found = typeof details.id === "string" ? live.get(details.id) : undefined
      if (found && !found.kept.gone && (found.kept.over || found.broken) && details.leave) return destroy(found)
      const c = live_(details.id)
      if (details.uninvite !== undefined) uninvite(c, String(details.uninvite))
      if (details.unmail !== undefined) {
        const one = o.private.get("mailed", String(details.unmail))
        if (one?.circle === c.kept.id) unmail(one)
      }
      if (details.shows !== undefined) {
        if (details.shows !== "plain" && details.shows !== "words") throw new Sorry(NOT_UNDERSTOOD)
        c.kept.shows = details.shows
        settle(c)
      }
      if (details.name !== undefined) {
        starterOnly(c)
        write(c, { name: name(details.name) })
      }
      if (details.rule !== undefined) {
        starterOnly(c)
        rule(c, ruleFrom(details.rule, membersOf(c.kept).map(m => m.id)))
        save(c)
        changed(c.kept.id)
      }
      if (details.me !== undefined) {
        recard(c, { ...details.me.name !== undefined && { name: name(details.me.name) }, ...details.me.avatar !== undefined && { avatar: avatar(details.me.avatar) } })
      }
      if (details.starter !== undefined) {
        starterOnly(c)
        write(c, { starter: another(c, details.starter) })
      }
      if (details.remove !== undefined) {
        starterOnly(c)
        const gone = another(c, details.remove)
        uninvite(c) // an invitation from before is for the circle as it was
        write(c, { members: listOf(c.kept).members.filter(m => m.id !== gone) }, lastTo(c, [gone]))
      }
      if (details.wish !== undefined) {
        starterOnly(c)
        const wish = (c.kept.wishes ?? []).find(one => one.id === details.wish!.id)
        c.kept.wishes = wishesWith(c.kept.wishes ?? [], membersOf(c.kept).map(one => one.id), o.now()).filter(one => one !== wish)
        save(c)
        changed(c.kept.id)
        // yes: an invitation as any other, which their Mac gets when it is reached and passes on
        if (wish && details.wish.yes === true && membersOf(c.kept).some(one => one.id === wish.by)) {
          needPortal()
          const { code, until } = await c.portal!.code({ what: "circle", by: nameIn(c.kept, wish.by) })
          if (live.get(c.kept.id) !== c || !shown(c) || listOf(c.kept).starter !== meOf(c)) {
            uninvite(c)
            throw new Sorry("That room isn’t here any more.")
          }
          const bring = { circle: listOf(c.kept).name, code, until, invite: printOf(passOf(readCode(code)!.secret)) }
          c.kept.owed = [...c.kept.owed ?? [], ...(cardOf(c.kept, wish.by)?.macs ?? []).map(mac => ({ member: wish.by, mac, until, bring }))]
          save(c)
          sync(c)
          arm()
          changed(c.kept.id)
        }
      }
      if (details.lostMac !== undefined) lose(c, String(details.lostMac))
      if (details.phone !== undefined) {
        // a paired browser's signing key for this circle goes on the card. reach.ts lets only that browser name its id
        const given = Object(details.phone) as Record<string, unknown>, now = cardOf(c.kept, meOf(c))!
        const next = withPhone(now, { id: String(given.id), key: String(given.key) })
        if (!next) throw new Sorry(NOT_UNDERSTOOD)
        if (next !== now) recard(c, { phones: next.phones })
      }
      if (details.leave) depart(c)
    },
  }

  /** A few words beside each of those whose names look the same. */
  function beside(c: Live, members: Id[]): Map<Id, string> {
    const words = new Map<Id, string>()
    for (const group of Map.groupBy(members, member => looks(nameIn(c.kept, member))).values()) {
      if (group.length < 2) continue
      let first = true
      for (const member of group) {
        const now = looks(nameIn(c.kept, member))
        const before = c.kept.cards[member]?.findLast(s => looks(s.what.name) !== now)?.what.name
        words.set(member, before !== undefined ? `called ${before} before` : first ? "here first" : "joined later")
        if (before === undefined) first = false
      }
    }
    return words
  }

  function view(c: Live): Circle {
    if (c.broken) return { id: c.kept.id, name: c.kept.lists?.at(-1)?.what.name ?? "", people: [], starter: "", invites: [], rooms: [], note: BROKEN, shows: "plain" }
    const list = listOf(c.kept), me = meOf(c)
    const members = c.kept.over ? [me] : membersOf(c.kept).map(m => m.id)
    const words = beside(c, members.filter(id => cardOf(c.kept, id)))
    const people = members.flatMap(id => {
      const card = cardOf(c.kept, id)
      return card ? [{ id, name: card.name, avatar: card.avatar, pact: card.pact.name, ...id === me && { you: true as const }, here: id === me || !!c.mesh?.here(id), macs: card.macs.length, ...words.has(id) && { beside: words.get(id)! } }] : []
    })
    const asks = c.portal?.asks() ?? []
    const invites = (c.portal?.codes() ?? []).map(code => {
      for (const one of live.values()) {
        const owed = one.kept.owed?.find(owed => owed.bring?.invite === code.id)
        if (owed) return { ...code, note: [`For ${nameIn(one.kept, owed.member)}. Their Mac gets it when it wakes.`, ...code.note ? [code.note] : []].join(" ") }
      }
      return code
    })
    const note = !c.kept.over && list.starter !== me && c.turned.size && !c.met.size ? SHUT : c.kept.note
    const brought = c.kept.brought && c.kept.brought.until > o.now() ? c.kept.brought : undefined
    const mine = c.kept.over ? [] : cardOf(c.kept, me)?.macs ?? []
    const wishes = list.starter === me && !c.kept.over ? wishesWith(c.kept.wishes ?? [], members, o.now()).map(({ id, by }) => ({ id, by })) : []
    const wished = c.kept.wish && c.kept.wish.until > o.now() && list.starter !== me ? { person: c.kept.wish.person, from: c.kept.wish.from } : undefined
    const mailed = list.starter === me && !c.kept.over ? o.private.list("mailed").filter(one => one.circle === c.kept.id && one.until > o.now()).map(({ id, to, until, offered }) => ({ id, to, until, ...offered && { accepted: true as const } })) : []
    const myMacs = mine.length > 1 ? mine.map(mac => ({ id: mac.id, ...mac.id === c.keys?.person.device && { you: true as const } })) : undefined
    return {
      id: c.kept.id, name: list.name, people, starter: list.starter, ...asks.length && { asks }, invites, rooms: rooms?.lines(c.kept.id) ?? [],
      ...c.kept.rule && { rule: c.kept.rule.what.rule }, ...note !== undefined && { note }, ...brought && { brought: { circle: brought.circle, code: brought.code, by: brought.by } }, ...wishes.length && { wishes }, ...wished && { wished }, ...myMacs && { myMacs }, ...mailed.length && { mailed }, shows: c.kept.shows,
    }
  }

  for (const { id } of o.private.list("circle")) start(readCircle(o.private, id)!)
  sweep()
  if (at) {
    for (const coming of o.private.list("joining")) {
      // Pact stopped right after the circle was kept: there is nothing left to do, and the folder is the circle's
      if (o.private.list("circle").some(kept => kept.folder === coming.folder)) {
        o.private.remove("joining", coming.id)
        continue
      }
      try {
        if (coming.leaving) farewell(coming)
        else comeIn(coming, true).catch(() => {})
      }
      catch {
        console.error("Pact: an invitation that was opened couldn't be taken up again.")
        o.private.remove("joining", coming.id)
      }
    }
  }
  expire()
  arm()
  for (const c of live.values()) c.mesh?.wake() // the Mac has just started

  return {
    handlers,
    /** What the circles do about invitations, for whoever makes them. */
    invited,
    list: (): Circle[] => [...live.values()].filter(c => !c.kept.gone).map(view),
    joining: (): Joining[] => [...joining.values()].map(({ give, shut, link, agree, ...shown }) => shown),
    of(circle: Id) {
      const c = live_(circle)
      return {
        me: meOf(c), keys: c.keys!, list: listOf(c.kept), mesh: c.mesh! as Mesh,
        /** Who is in it now: on the newest list, and not one who has left since. */
        members: membersOf(c.kept).map(m => m.id), name: listOf(c.kept).name,
        /** The circle's own rule, as its starter signed it last. Nothing: it is from before circles had one. */
        rule: c.kept.rule?.what.rule,
        cards: Object.fromEntries(Object.keys(c.kept.cards).filter(m => inList(c.kept, m)).map(m => [m, cardOf(c.kept, m)!])) as Record<Id, Card>,
        /** Every card of theirs that this Mac has, the oldest first. */
        history: (member: Id): Card[] => (c.kept.cards[member] ?? []).map(s => s.what),
        /** The next card of this Mac's person, with other devices on it. */
        recard: (change: Partial<Pick<Card, "macs" | "phones">>): void => recard(c, change),
        /** A card of that number, also of someone who is out. */
        card: (member: Id, v: number): Card | undefined => c.kept.cards[member]?.find(s => s.what.v === v)?.what,
      }
    },
    attach(hooks: NonNullable<typeof rooms>): void { rooms = hooks },
    /** Whether this Mac is out of that circle, or it is no longer here. One that only can't be opened isn't gone. */
    gone(circle: Id): boolean {
      const c = live.get(circle)
      return !c || !!c.kept.over || !!c.kept.gone
    },
    /** The name of a circle that this member is in now. Nothing: the circle is gone here, or they aren't in it. */
    memberIn(circle: Id, member: Id): string | undefined {
      const c = live.get(circle)
      return c && !c.kept.gone && inList(c.kept, member) ? listOf(c.kept).name : undefined
    },
    /** On a Mac that has a main Mac: there is a line to it, or its circles changed. */
    fromMain: (ask: AskMain): void => void fromMain(ask),
    /** Paired browsers that were removed from this Mac: their keys go off this person's card in every circle. */
    unphone(phones: Id[]): void {
      for (const c of live.values()) {
        const now = c.keys && shown(c) ? cardOf(c.kept, meOf(c)) : undefined
        if (!now || withoutPhones(now, phones) === now) continue
        try { recard(c, { phones: withoutPhones(now, phones).phones }) }
        catch { console.error("Pact: a removed phone couldn't be taken off a card.") }
      }
    },
    /** What this person's Pact says its AI is, on their card in every circle. A name the card can't take changes nothing. */
    ai(name: string): void {
      for (const c of live.values()) {
        const now = c.keys && !c.kept.gone && !c.kept.over && !c.broken ? cardOf(c.kept, meOf(c)) : undefined
        if (!now || now.pact.ai === name || (name !== "" && plain(name) !== name) || now.v >= VERSIONS) continue
        try {
          if (takeCard(c.kept, signedBy("card", { ...now, pact: { ...now.pact, ai: name }, v: now.v + 1 }, c.keys!)) !== "taken") continue
          settle(c)
          announce(c)
        } catch { /* the next change of AI, or the next start, tries again */ }
      }
    },
    /** A room's line changed, so the circle's view did. */
    touched: changed,
    onChange(listen: (circle: Id) => void): () => void {
      listeners.add(listen)
      return () => { listeners.delete(listen) }
    },
    /** The Mac has woken up. */
    check(): void {
      expire()
      for (const c of live.values()) {
        c.portal?.check()
        c.mesh?.wake()
      }
    },
    close(): void {
      if (closed) return
      closed = true
      hourly?.()
      for (const one of [...joining.values()]) one.shut()
      for (const shut of [...farewells]) shut()
      for (const c of live.values()) hangUp(c)
    },
  }
}
