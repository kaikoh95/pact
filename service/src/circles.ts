// Circles: lists of people who know each other, signed by whoever started them. A circle is a folder of its own, with
// keys, a meeting point and lines that no other circle has, so that nothing of one can be found in another.
//
// A Mac takes in what it is told only if it is signed by the right one: a list by a Mac of the starter in the list
// before it, a card by a key on the card before it. Macs tell each other which numbers they have, and send what the
// other one lacks.
import { chmodSync, mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { x25519 } from "@noble/curves/ed25519.js"
import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { wordlist } from "@scure/bip39/wordlists/english.js"
import { WebSocket } from "ws"
import { canon } from "../../engine/src/canon.ts"
import { sign, signed } from "../../engine/src/crypto.ts"
import type { Id, Kind, Seen } from "../../engine/src/types.ts"
import { b64, passOf, printOf, readCode, say, seal, threeOf, unb64, type Code, type Sealed } from "../../sealed/src/seal.ts"
import { NAME, PEOPLE, readBetween, type Between, type Card, type Left, type List, type Signed } from "./between.ts"
import type { Circle, Joining, RoomLine } from "./contract.ts"
import { newId, openKeys, type Keyring } from "./keys.ts"
import { Sorry, type Handlers } from "./line.ts"
import { openMesh, type Mesh, type Peer } from "./mesh.ts"
import { openPortal, plain } from "./portal.ts"
import type { Private } from "./private.ts"

/** What is kept of a circle, with the words in it. Its keys are in its folder. */
export type CircleKept = {
  id: Id; folder: string
  lists: Signed<List>[] // from the one that this Mac came in with, each after the other
  cards: Record<Id, Signed<Card>[]> // by member, from their first one
  lefts: Signed<Left>[]
  shows: Circle["shows"]
  note?: string
  over?: true // this Mac is no longer in it
  brought?: Circle["brought"]
}

const LASTS = 24 * 3_600_000 // how long an invitation works
const AGAIN = [0, 1000, 2000, 5000, 15_000] // between tries to reach the meeting point of an invitation
const PING = 45_000
const SOON = 2000 // how long a last word is waited with
const NO_PORTAL = "Circles need Pact's meeting point, and this Mac was given none."
const NO_GOOD = "That invitation didn’t work. It may be used or too old. Ask for a new one."
const TWO = "Two different versions came in with one number. Pact kept the one it had."
const NOT_UNDERSTOOD = "Pact couldn't use that. Check what you entered and try again."

const text = new TextEncoder()

/** The pass of a line between two Macs: both work it out from their two keys, so nothing has to be handed over. */
export function passBetween(mine: { secret: string; public: string }, theirs: Uint8Array, dialler: Uint8Array, circle: Id): string {
  return b64(hkdf(sha256, x25519.getSharedSecret(unb64(mine.secret), theirs), text.encode(circle), text.encode("pact/1 circle pass " + b64(dialler)), 32))
}

type Word = "list" | "card" | "left"
const signedBy = <T>(word: Word, what: T, keys: Keyring): Signed<T> => ({ what, key: keys.person.key, sig: sign([`pact/1 ${word}`, what], keys.person.secret) })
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

const inList = (kept: CircleKept, member: Id) => listOf(kept).members.some(m => m.id === member)

/** Takes a list in, if it is the next one and the starter signed it. "two" means that there is another with its number. */
function takeList(kept: CircleKept, s: Signed<List>): "taken" | "two" | undefined {
  const now = listOf(kept), next = s.what
  if (next.circle !== kept.id || !real("list", s)) return
  if (next.v === now.v) {
    const before = kept.lists.at(-2)?.what ?? now
    return canon(next) !== canon(now) && macKeys(cardOf(kept, before.starter)).includes(s.key) ? "two" : undefined
  }
  if (next.v !== now.v + 1 || !macKeys(cardOf(kept, now.starter)).includes(s.key)) return
  if (new Set(next.members.map(m => m.id)).size !== next.members.length) return
  if (next.members.length && !next.members.some(m => m.id === next.starter)) return
  // who someone is never changes: it is the key that signed their first card
  if (next.members.some(m => now.members.some(was => was.id === m.id && was.root !== m.root))) return
  kept.lists.push(s)
  // cards stay, also of whoever is out: a room that was opened with one may have to be checked
  kept.lefts = kept.lefts.filter(l => next.members.some(m => m.id === l.what.member))
  return "taken"
}

/** Takes a card in, if a key of the card before it signed it. A practice card has no place in a circle of real people. */
function takeCard(kept: CircleKept, s: Signed<Card>): "taken" | "two" | undefined {
  const next = s.what
  const member = listOf(kept).members.find(m => m.id === next.member)
  if (next.circle !== kept.id || next.practice || !member || !next.macs.length || !real("card", s)) return
  const held = kept.cards[next.member], last = held?.at(-1)?.what
  if (!held || !last) {
    if (s.key !== member.root) return
    kept.cards[next.member] = [s]
    return "taken"
  }
  if (next.v === last.v) return canon(next) !== canon(last) && macKeys(held.at(-2)?.what ?? last).includes(s.key) ? "two" : undefined
  if (next.v !== last.v + 1 || !macKeys(last).includes(s.key)) return
  held.push(s)
  return "taken"
}

export type Circles = ReturnType<typeof openCircles>

export function openCircles(o: {
  home: string
  at?: string // the portal's address. Without one nothing is connected to
  private: Private
  now(): number
  later?(ms: number, done: () => void): () => void
  heard?(text: string): void // every word that another Mac sends, for tests
}) {
  type Live = { kept: CircleKept; keys: Keyring; portal?: ReturnType<typeof openPortal>; mesh?: Mesh & ReturnType<typeof openMesh> }
  const later = o.later ?? ((ms: number, done: () => void) => { const timer = setTimeout(done, ms); return () => clearTimeout(timer) })
  const at = o.at && new URL(o.at).origin
  const live = new Map<Id, Live>()
  const listeners = new Set<(circle: Id) => void>()
  const joining = new Map<Id, Joining & { give(): void }>() // the invitations opened here that aren't through
  let closed = false

  const changed = (id: Id) => { for (const listen of [...listeners]) listen(id) }
  /** What the rooms add to a circle: how far each record is that both are named in, and the lines of the list. */
  let rooms: { seen(circle: Id, member: Id): Record<Id, Seen>; lines(circle: Id): RoomLine[] } | undefined
  const save = (c: Live) => o.private.put("circle", c.kept.id, c.kept)
  const meOf = (c: Live) => c.keys.person.id

  // ---------- Who is reached ----------

  const know = (c: Live, to?: Id): Between => ({
    know: {
      list: listOf(c.kept).v, cards: Object.fromEntries(Object.keys(c.kept.cards).filter(m => inList(c.kept, m)).map(m => [m, cardOf(c.kept, m)!.v])),
      rooms: to === undefined ? {} : rooms?.seen(c.kept.id, to) ?? {},
    },
  })

  /** Tells the meeting point and the lines who is in it now. */
  function sync(c: Live) {
    if (!c.portal || !c.mesh) return
    const mine = c.portal.own().me
    const peers: Peer[] = membersOf(c.kept).flatMap(({ id: member }) =>
      (cardOf(c.kept, member)?.macs ?? []).filter(mac => mac.id !== c.keys.person.device).map(mac => ({
        member, mac, own: member === meOf(c), pass: passBetween(mine, unb64(mac.line), unb64(mine.public), c.kept.id),
      })))
    c.portal.members(peers.map(({ mac }) => ({ id: mac.id, key: mac.line, print: printOf(passBetween(mine, unb64(mac.line), unb64(mac.line), c.kept.id)) })))
    c.mesh.peers(peers)
  }

  /** After something was taken in or written here: kept, and in force. */
  function settle(c: Live) {
    const out = !listOf(c.kept).members.some(m => m.id === meOf(c))
    if (out && !c.kept.over) {
      c.kept.over = true
      c.kept.note = "You are no longer in this circle."
    }
    save(c)
    if (c.kept.over) queueMicrotask(() => hangUp(c)) // not in the middle of the line that said so
    else sync(c)
    changed(c.kept.id)
  }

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

  /** Waits until what was to be said is on its way, but not for a Mac that is away. */
  async function flush(c: Live, to: Id | "all" = "all") {
    const until = Date.now() + SOON
    while (c.mesh?.waiting(to) && Date.now() < until) await new Promise<void>(done => { later(20, done) })
  }

  // ---------- What another Mac says ----------

  /** Everyone is told of two versions once, so that they see it too. */
  const told = new Set<string>()
  function two(c: Live, m: Between) {
    c.kept.note = TWO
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

  const chains = (c: Live, after: Record<Id, number>, only?: Id[]) =>
    Object.entries(c.kept.cards).filter(([m]) => inList(c.kept, m) && (!only || only.includes(m)))
      .map(([m, held]) => held.filter(s => s.what.v > (Object.hasOwn(after, m) ? after[m]! : 0))).filter(held => held.length)

  function heard(c: Live, from: { member: Id; mac: Id }, m: Between) {
    const reply = (one: Between) => c.mesh?.send(from.member, one)
    if ("know" in m) {
      const lists = c.kept.lists.filter(s => s.what.v > m.know.list)
      for (const list of lists) reply({ lists: [list] })
      for (const cards of chains(c, m.know.cards)) reply({ cards })
      for (const left of c.kept.lefts) reply({ left })
      if (m.know.list > listOf(c.kept).v) reply({ want: { list: true } })
      const behind = Object.entries(m.know.cards).filter(([member, v]) => v > (cardOf(c.kept, member)?.v ?? 0)).map(([member]) => member)
      if (behind.length) reply({ want: { cards: behind.slice(0, PEOPLE) } })
      return
    }
    if ("want" in m) {
      if (m.want.list) for (const list of c.kept.lists.slice(-100)) reply({ lists: [list] })
      if (m.want.cards) for (const cards of chains(c, {}, m.want.cards)) reply({ cards })
      return
    }
    if ("left" in m) return takeLeft(c, m.left)
    if ("bring" in m) {
      c.kept.brought = { circle: plain(m.bring.circle), code: m.bring.code, by: cardOf(c.kept, from.member)?.name ?? "" }
      save(c)
      return changed(c.kept.id)
    }
    let took = false
    if ("lists" in m) {
      for (const s of m.lists) {
        const got = takeList(c.kept, s)
        if (got === "two") two(c, { lists: [s] })
        took ||= got === "taken"
      }
    } else if ("cards" in m) {
      for (const s of m.cards) {
        const got = takeCard(c.kept, s)
        if (got === "two") two(c, { cards: [s] })
        took ||= got === "taken"
      }
    }
    if (!took) return
    settle(c)
    c.mesh?.tell(know(c))
  }

  // ---------- A circle of this Mac ----------

  /** The folder's meeting point and keys. The circle itself may not be there yet, while an invitation is being opened. */
  function meetingPoint(folder: string, guest: (hello: Uint8Array) => { name: string; letIn(line: Sealed): void }) {
    return openPortal({ home: folder, at: at!, now: o.now, later: o.later, lasts: LASTS, guest })
  }

  function start(kept: CircleKept): Live {
    const c: Live = { kept, keys: openKeys(kept.folder, "Mac") }
    live.set(kept.id, c)
    if (!at || kept.over) return c
    c.portal = meetingPoint(kept.folder, hello => guest(c, hello))
    reach(c)
    return c
  }

  function reach(c: Live) {
    const portal = c.portal!
    c.mesh = openMesh({ at: at!, me: portal.own().me, later, greet: to => know(c, to.member), heard: o.heard, changed: () => changed(c.kept.id) })
    c.mesh.on((from, m) => heard(c, from, m))
    portal.onMember((mac, line) => c.mesh?.came(mac, line))
    portal.onChange(() => changed(c.kept.id))
    sync(c)
  }

  /** The next list, or the next card of this Mac's person, signed here and taken in as any other. */
  function write(c: Live, change: Partial<List>) {
    const list = { ...listOf(c.kept), ...change, v: listOf(c.kept).v + 1 }
    if (takeList(c.kept, signedBy("list", list, c.keys)) !== "taken") throw new Sorry(NOT_UNDERSTOOD)
    settle(c)
    announce(c)
  }

  function destroy(c: Live) {
    hangUp(c)
    live.delete(c.kept.id)
    o.private.remove("circle", c.kept.id)
    rmSync(c.kept.folder, { recursive: true, force: true })
    changed(c.kept.id)
  }

  // ---------- Coming in ----------

  /** A card as the one who comes in sends it, before they know which circle it is. */
  type Draft = Omit<Card, "circle" | "v">

  /** On the starter's Mac: someone came with an invitation. Nothing is said to them before the yes. */
  function guest(c: Live, hello: Uint8Array) {
    const draft = JSON.parse(say(hello)) as Draft
    const whole: Card = { ...draft, circle: c.kept.id, v: 1 }
    const shaped = readBetween(JSON.stringify({ cards: [{ what: whole, key: draft.macs?.[0]?.key, sig: "0".repeat(128) }] }), false)
    if (!shaped || draft.macs.length !== 1 || draft.phones.length || draft.name !== plain(draft.name) || listOf(c.kept).members.some(m => m.id === draft.member)) {
      throw new Error("not someone who can come in")
    }
    return {
      name: draft.name,
      letIn(line: Sealed) {
        if (membersOf(c.kept).length >= PEOPLE) throw new Sorry(`A circle holds ${PEOPLE} people.`)
        line.onmessage = (kind, data) => {
          const said = kind === 0 ? readBetween(say(data), false) : null
          if (said === "unknown") return
          const s = said && "cards" in said && said.cards.length === 1 ? said.cards[0]! : undefined
          // the card they signed has to be the one they showed
          if (!s || canon(s.what) !== canon(whole) || s.key !== draft.macs[0]!.key || !real("card", s)) return line.close()
          if (listOf(c.kept).members.some(m => m.id === draft.member)) return
          write(c, { members: [...listOf(c.kept).members, { id: draft.member, root: s.key }] })
          if (takeCard(c.kept, s) !== "taken") return line.close()
          settle(c) // the meeting point has them on its list before they hear of it
          line.send(0, JSON.stringify({ lists: [c.kept.lists.at(-1)!] }))
          for (const cards of chains(c, {})) line.send(0, JSON.stringify({ cards }))
          announce(c)
        }
        line.send(0, JSON.stringify({ paired: true, circle: c.kept.id }))
      },
    }
  }

  /** On the Mac of the one who comes in. Resolves with the three words, or without them if the other Mac is away: then
   *  it waits for as long as the invitation can be good, and the words are in the view "joining" once it has come. */
  async function comeIn(link: string, code: Code, given: { name: string; avatar: Kind }): Promise<{ id: Id; words?: string[] }> {
    const folder = makeFolder()
    const keys = openKeys(folder, "Mac")
    let c: Live | undefined
    const portal = meetingPoint(folder, hello => guest(c!, hello))
    const own = portal.own()
    const draft: Draft = {
      member: keys.person.id, name: given.name, avatar: given.avatar,
      pact: { id: keys.pact.id, key: keys.pact.key, name: `${given.name}'s Pact`.slice(0, 2 * NAME), ai: "" },
      macs: [{ id: keys.person.device, key: keys.person.key, line: own.line, meet: own.meet }], phones: [],
    }
    const me = { secret: unb64(own.me.secret), public: unb64(own.me.public) }
    // whose Mac it is, if someone sent the invitation along
    const from = [...live.values()].find(one => one.kept.brought?.code === link)?.kept.brought?.by
    const waiting = `Waiting for ${from ? `${from}’s` : "the other"} Mac. It goes on by itself when it’s there.`
    const id = newId()

    return new Promise((done, fail) => {
      let socket: WebSocket | undefined, again: (() => void) | undefined, ping: (() => void) | undefined
      let over = false, answered = false, tries = 0
      let circle: Id | undefined, list: Signed<List> | undefined
      const cards: Signed<Card>[] = []
      const answer = (words?: string[]) => {
        if (answered) return
        answered = true
        done({ id, ...words && { words } })
      }
      const show = (now: Omit<Joining, "id">) => {
        joining.set(id, { id, ...now, give: () => stop() })
        changed("")
      }
      /** why: it came to nothing. Without it there is nothing to say: it is through, or whoever opened it stopped. */
      const stop = (why?: string) => {
        if (over) return
        over = true
        off()
        again?.()
        ping?.()
        socket?.close()
        if (!c) {
          portal.close()
          rmSync(folder, { recursive: true, force: true })
        }
        // said to whoever is still being answered, and else shown until they close it
        if (why && !answered) {
          answered = true
          joining.delete(id)
          fail(new Sorry(why))
        } else if (why) joining.set(id, { id, note: why, give: () => {} })
        else joining.delete(id)
        changed("")
      }
      const off = later(LASTS, () => stop(NO_GOOD))
      show({})

      function told(line: Sealed, data: Uint8Array) {
        const raw = say(data)
        o.heard?.(raw)
        if (!circle) {
          const said = Object(JSON.parse(raw)) as { paired?: unknown; circle?: unknown }
          if (said.paired !== true || typeof said.circle !== "string") return stop(NO_GOOD)
          circle = said.circle
          return line.send(0, JSON.stringify({ cards: [signedBy("card", { ...draft, circle, v: 1 }, keys)] }))
        }
        const said = readBetween(raw, false)
        if (said === "unknown") return
        if (said && "lists" in said) list = said.lists.at(-1)
        if (said && "cards" in said) cards.push(...said.cards)
        // a message to each person on the list
        if (!list || !list.what.members.every(m => cards.some(s => s.what.member === m.id))) return
        // The words were compared over this line, so the list on it is where this Mac starts from.
        const kept: CircleKept = { id: circle, folder, lists: [list], cards: {}, lefts: [], shows: "plain" }
        for (const s of cards) takeCard(kept, s)
        const starter = cardOf(kept, list.what.starter)
        if (list.what.circle !== circle || live.has(circle) || !real("list", list) || !macKeys(starter).includes(list.key) || !cardOf(kept, keys.person.id)) return stop(NO_GOOD)
        c = { kept, keys, portal }
        live.set(circle, c)
        reach(c)
        settle(c)
        announce(c)
        stop()
      }

      function connect() {
        let feed: ((packet: Uint8Array) => void) | undefined, heard = true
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
        ws.on("message", (data: Buffer, binary) => {
          if (over) return
          heard = true
          if (binary) return feed?.(new Uint8Array(data))
          const said = String(data)
          if (said === "!") return
          if (feed) return stop(NO_GOOD) // the other Mac went, or came back with new keys
          tries = 0
          if (said === "away") {
            show({ waiting })
            return answer()
          }
          if (said !== "here") return
          feed = seal({
            pattern: "XKpsk3", role: "initiator", me, them: code.mac, secret: code.secret, meet: code.meet,
            hello: text.encode(JSON.stringify(draft)),
            put: packet => { if (!over && ws.readyState === 1) ws.send(packet) },
            broken: () => stop(NO_GOOD),
            ready(line, { hash }) {
              line.onmessage = (_, data) => told(line, data)
              const words = threeOf(hash).map(i => wordlist[i]!)
              show({ words })
              answer(words)
            },
          })
        })
        ws.on("error", () => {}) // "close" follows
        ws.on("close", closedWith => {
          if (over || ws !== socket) return
          ping?.()
          // used, too old, taken back or said no to. Anything else is the way there, and is tried again
          if (closedWith === 4401 || closedWith === 4403 || feed) return stop(NO_GOOD)
          show({ waiting })
          answer()
          again = later(AGAIN[Math.min(tries++, AGAIN.length - 1)]!, connect)
        })
      }
      connect()
    })
  }

  function makeFolder() {
    const folder = join(o.home, "circles", newId())
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    chmodSync(folder, 0o700)
    return folder
  }

  // ---------- What a window asks ----------

  const needPortal = () => { if (!at) throw new Sorry(NO_PORTAL) }
  function live_(id: unknown): Live {
    const c = typeof id === "string" ? live.get(id) : undefined
    if (!c || c.kept.over) throw new Sorry("That circle isn’t here any more.")
    return c
  }
  const starterOnly = (c: Live) => {
    const starter = listOf(c.kept).starter
    if (starter !== meOf(c)) throw new Sorry(`Only ${cardOf(c.kept, starter)?.name ?? "whoever started it"} can do that.`)
  }
  const another = (c: Live, member: unknown): Id => {
    const found = membersOf(c.kept).find(m => m.id === member && m.id !== meOf(c))
    if (!found) throw new Sorry("That person isn’t in the circle.")
    return found.id
  }

  const handlers: Pick<Handlers, "newCircle" | "invite" | "joinCircle" | "stopJoining" | "letIn" | "circle"> = {
    async newCircle(details) {
      needPortal()
      const circle = name(details.name), mine = name(details.me?.name), look = avatar(details.me?.avatar)
      const folder = makeFolder(), keys = openKeys(folder, "Mac"), id = newId()
      let c: Live | undefined
      const portal = meetingPoint(folder, hello => guest(c!, hello))
      const { line, meet } = portal.own()
      const card: Card = {
        circle: id, member: keys.person.id, v: 1, name: mine, avatar: look,
        pact: { id: keys.pact.id, key: keys.pact.key, name: `${mine}'s Pact`.slice(0, 2 * NAME), ai: "" },
        macs: [{ id: keys.person.device, key: keys.person.key, line, meet }], phones: [],
      }
      const list: List = { circle: id, v: 1, name: circle, starter: keys.person.id, members: [{ id: keys.person.id, root: keys.person.key }] }
      c = { kept: { id, folder, lists: [signedBy("list", list, keys)], cards: { [keys.person.id]: [signedBy("card", card, keys)] }, lefts: [], shows: "plain" }, keys, portal }
      live.set(id, c)
      reach(c)
      settle(c)
      return { circle: id }
    },

    async invite(details) {
      needPortal()
      const c = live_(details.circle)
      starterOnly(c)
      let by: string | undefined, through: Live | undefined, person: Id | undefined
      if ("person" in details) {
        through = live_(details.from)
        person = another(through, details.person)
        by = cardOf(through.kept, person)!.name
      }
      const { code, until } = await c.portal!.code({ what: "circle", ...by !== undefined && { by } })
      if (through) {
        through.mesh!.send(person!, { bring: { circle: listOf(c.kept).name, code } })
        await flush(through, person)
      }
      changed(c.kept.id)
      return { code: `${at}/#join=${code}`, until }
    },

    async joinCircle(details) {
      needPortal()
      const given = { name: name(details.me?.name), avatar: avatar(details.me?.avatar) }
      const code = typeof details.code === "string" ? readCode(details.code.split("#join=").at(-1)!.trim()) : null
      if (!code) throw new Sorry("That isn’t an invitation from Pact.")
      return comeIn(details.code.trim(), code, given)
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
      const found = typeof details.id === "string" ? live.get(details.id) : undefined
      if (found?.kept.over && details.leave) return destroy(found)
      const c = live_(details.id)
      if (details.uninvite !== undefined) c.portal!.drop(String(details.uninvite))
      if (details.shows !== undefined) {
        if (details.shows !== "plain" && details.shows !== "words") throw new Sorry(NOT_UNDERSTOOD)
        c.kept.shows = details.shows
        settle(c)
      }
      if (details.name !== undefined) {
        starterOnly(c)
        write(c, { name: name(details.name) })
      }
      if (details.me !== undefined) {
        const now = cardOf(c.kept, meOf(c))!
        const next: Card = {
          ...now, v: now.v + 1,
          ...details.me.name !== undefined && { name: name(details.me.name) }, ...details.me.avatar !== undefined && { avatar: avatar(details.me.avatar) },
        }
        takeCard(c.kept, signedBy("card", next, c.keys))
        settle(c)
        announce(c)
      }
      if (details.starter !== undefined) {
        starterOnly(c)
        write(c, { starter: another(c, details.starter) })
      }
      if (details.remove !== undefined) {
        starterOnly(c)
        const gone = another(c, details.remove)
        const list = { ...listOf(c.kept), v: listOf(c.kept).v + 1, members: listOf(c.kept).members.filter(m => m.id !== gone) }
        const next = signedBy("list", list, c.keys)
        c.mesh!.send(gone, { lists: [next] }) // so that their Mac knows it, before it is shut out
        await flush(c, gone)
        if (takeList(c.kept, next) !== "taken") throw new Sorry(NOT_UNDERSTOOD)
        c.portal!.drop() // an invitation from before is for the circle as it was
        settle(c)
        announce(c)
      }
      if (details.leave) {
        const starter = listOf(c.kept).starter === meOf(c)
        // a starter who goes without handing it over ends the circle for everyone
        const last: Between = starter
          ? { lists: [signedBy("list", { ...listOf(c.kept), v: listOf(c.kept).v + 1, members: [] }, c.keys)] }
          : { left: signedBy("left", { circle: c.kept.id, member: meOf(c) }, c.keys) }
        c.mesh!.send("all", last)
        await flush(c)
        destroy(c)
      }
    },
  }

  function view(c: Live): Circle {
    const list = listOf(c.kept), me = meOf(c)
    const people = (c.kept.over ? [{ id: me }] : membersOf(c.kept)).flatMap(({ id }) => {
      const card = cardOf(c.kept, id)
      return card ? [{ id, name: card.name, avatar: card.avatar, pact: card.pact.name, ...id === me && { you: true as const }, here: id === me || !!c.mesh?.here(id), macs: card.macs.length }] : []
    })
    const asks = c.portal?.asks() ?? []
    return {
      id: c.kept.id, name: list.name, people, starter: list.starter, ...asks.length && { asks }, invites: c.portal?.codes() ?? [], rooms: rooms?.lines(c.kept.id) ?? [],
      ...c.kept.note !== undefined && { note: c.kept.note }, ...c.kept.brought && { brought: c.kept.brought }, shows: c.kept.shows,
    }
  }

  for (const kept of o.private.list("circle")) start(kept)
  for (const c of live.values()) c.mesh?.wake() // the Mac has just started

  return {
    handlers,
    list: (): Circle[] => [...live.values()].map(view),
    joining: (): Joining[] => [...joining.values()].map(({ give, ...shown }) => shown),
    of(circle: Id) {
      const c = live_(circle)
      return {
        me: meOf(c), keys: c.keys, list: listOf(c.kept), mesh: c.mesh! as Mesh,
        cards: Object.fromEntries(Object.keys(c.kept.cards).filter(m => inList(c.kept, m)).map(m => [m, cardOf(c.kept, m)!])) as Record<Id, Card>,
        /** Every card of theirs that this Mac has, the oldest first. */
        history: (member: Id): Card[] => (c.kept.cards[member] ?? []).map(s => s.what),
        /** The next card of this Mac's person, with other devices on it. */
        recard(change: Partial<Pick<Card, "macs" | "phones">>): void {
          const now = cardOf(c.kept, meOf(c))!
          takeCard(c.kept, signedBy("card", { ...now, ...change, v: now.v + 1 }, c.keys))
          settle(c)
          announce(c)
        },
        /** A card of that number, also of someone who is out. */
        card: (member: Id, v: number): Card | undefined => c.kept.cards[member]?.find(s => s.what.v === v)?.what,
      }
    },
    attach(hooks: NonNullable<typeof rooms>): void { rooms = hooks },
    /** A room's line changed, so the circle's view did. */
    touched: changed,
    onChange(listen: (circle: Id) => void): () => void {
      listeners.add(listen)
      return () => { listeners.delete(listen) }
    },
    /** The Mac has woken up. */
    check(): void {
      for (const c of live.values()) {
        c.portal?.check()
        c.mesh?.wake()
      }
    },
    close(): void {
      if (closed) return
      closed = true
      for (const one of [...joining.values()]) one.give()
      for (const c of live.values()) hangUp(c)
    },
  }
}
