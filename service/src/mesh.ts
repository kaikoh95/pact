// The lines between the Macs of one circle: who to dial, when, and what goes over them. A Mac is dialled only when
// there is a reason, and a line that was dialled for one is closed after ten quiet seconds.
import { WebSocket } from "ws"
import { open, type Socket } from "../../sealed/src/browser.ts"
import { say, type Sealed } from "../../sealed/src/seal.ts"
import type { Id } from "../../engine/src/types.ts"
import { readBetween, type Between, type Mac } from "./between.ts"
import { againAfter } from "./cards.ts"

// own: a Mac of the same person. owes: what it is still to get, so it is kept dialled until it has it.
// going: it is out, or this Mac is: the line is good for that and nothing else
export type Peer = { member: Id; mac: Mac; pass: string; own: boolean; owes?: string; going?: true }
export type From = { member: Id; mac: Id }

export type Mesh = {
  here(member: Id): boolean
  /** Keeps lines to all until it is called off. */
  open(why: string): () => void
  send(member: Id | "all", m: Between): void
  /** Many messages to the one Mac that asked, on its line, as fast as it takes them. */
  pour(to: From, all: Iterable<Between>): void
  pictures(to: From, b: Uint8Array): void
  on(listen: (from: From, m: Between) => void): () => void
  onPictures(listen: (from: From, b: Uint8Array) => void): () => void
  // A call's sound: one message of packets to every Mac of a member, and what comes from them. cut: ends a Mac's lines
  sound?(member: Id, b: Uint8Array): void
  onSound?(listen: (from: From, b: Uint8Array) => void): () => void
  cut?(from: From): void
}

const QUIET = 10_000 // how long a dialled line outlasts its last word
const WAITING = 100 // words kept for a Mac while its line is being made
const TRIES = 5 // dials that are turned away before what waits is given up
const LATER = 500
const LOOK = 45_000 // how often a line that waits for a Mac is looked at: it can be gone without a word

/** A Mac is named by its member and its id together: an id alone is only what a card says, and decides nothing. */
export const nameOf = (one: From) => `${one.member} ${one.mac}`

/** Node's own WebSocket sends no Origin, and the meeting point lets no line in without the portal's. */
export const socketFrom = (at: string) => (url: string, protocols: string[]) => new WebSocket(url, protocols, { origin: at, perMessageDeflate: false }) as unknown as Socket

type Pour = { rest: Iterator<unknown>; done?: () => void }
const pouring = new WeakMap<Sealed, Pour[]>()
const AT_A_STRETCH = 10 // ms of work, and then whatever else waits gets a moment

/** Sends one message after the other, the next only once the line has room for it: a line that has too much waiting
 *  ends. Each is made only when it is sent. done: all of it is on its way. */
export function pour(line: Sealed, all: Iterable<unknown>, done?: () => void): void {
  const before = pouring.get(line), one = { rest: all[Symbol.iterator](), done }
  if (before) return void before.push(one)
  const queue: Pour[] = [one]
  pouring.set(line, queue)
  const go = () => {
    const from = performance.now()
    while (queue.length && !line.behind) {
      const next = queue[0]!.rest.next()
      if (next.done) queue.shift()!.done?.()
      else line.send(0, JSON.stringify(next.value))
      if (performance.now() - from > AT_A_STRETCH) return void setImmediate(go)
    }
    if (!queue.length) pouring.delete(line)
  }
  line.ondrain = go
  setImmediate(go) // not on top of whatever asked for it
}

export function openMesh(o: {
  at: string // the portal's address
  me: { secret: string; public: string } // the keys of this Mac's lines in this circle
  later(ms: number, done: () => void): () => void
  greet(to: From): Between[] // the first words on every line
  got(from: From, what: string): void // they have what was owed to them
  refused?(from: From): void // their meeting point doesn't have this Mac on its list
  met?(from: From): void // there is a line with them
  heard?(text: string): void // every word that arrives, for tests
  changed?(): void // someone came within reach, or went
}) {
  type Line = { sealed: Sealed }
  type Dialled = { handle: { close(): void; check(): void }; off?: () => void }
  let peers = new Map<Id, Peer>()
  const lines = new Map<string, Line[]>() // by Mac, the newest last
  const dials = new Map<string, Dialled>()
  const waiting = new Map<string, string[]>()
  const turned = new Map<string, number>()
  const rounds = new Map<string, number>() // how often a Mac that turned this one away for good was dialled once more
  const retries = new Set<() => void>()
  const listeners = new Set<(from: From, m: Between) => void>()
  const picturing = new Set<(from: From, b: Uint8Array) => void>()
  const sounding = new Set<(from: From, b: Uint8Array) => void>()
  let holds = 0, closed = false

  const socket = socketFrom(o.at)
  let looking: (() => void) | undefined

  const newest = (mac: string) => lines.get(mac)?.at(-1)?.sealed
  const kept = (mac: string) => !!(peers.get(mac)?.going || peers.get(mac)?.owes)

  /** Something was said on it, or is about to be: the ten seconds start again. */
  function touch(mac: string) {
    const dialled = dials.get(mac)
    if (!dialled) return
    dialled.off?.()
    dialled.off = holds > 0 || kept(mac) ? undefined : o.later(QUIET, () => hangUp(mac))
  }

  function hangUp(mac: string, keep = false) {
    if (!keep) {
      waiting.delete(mac)
      turned.delete(mac)
    }
    const dialled = dials.get(mac)
    if (!dialled) return
    dials.delete(mac)
    dialled.off?.()
    dialled.handle.close()
  }

  /** Its meeting point says that this Mac isn't on the list. It may not have the newest list yet, or this one is out.
   *  What waits to be said is kept while it is tried a few more times. */
  function turnedAway(mac: string) {
    const peer = peers.get(mac), tries = (turned.get(mac) ?? 0) + 1
    const wanted = () => waiting.has(mac) || kept(mac)
    if (!wanted() || tries > TRIES) {
      hangUp(mac)
      if (peer) o.refused?.({ member: peer.member, mac: peer.mac.id })
      // It may only not have the newest card yet, as when this Mac was just put on its person's card. So it is dialled
      // again by itself a few times, later each time, and not only when this Mac next wakes.
      const round = rounds.get(mac) ?? 0, wait = peer && !peer.going ? againAfter(round) : undefined
      if (wait === undefined) return
      rounds.set(mac, round + 1)
      const off = o.later(wait, () => {
        retries.delete(off)
        if (!closed && peers.has(mac) && !newest(mac)) dial(mac)
      })
      retries.add(off)
      return
    }
    hangUp(mac, true)
    turned.set(mac, tries)
    const off = o.later(LATER, () => {
      retries.delete(off)
      if (wanted() && !newest(mac)) dial(mac)
    })
    retries.add(off)
  }

  /** While something is owed to a Mac its line is looked at now and then. */
  function look() {
    if (looking || closed || ![...dials.keys()].some(kept)) return
    looking = o.later(LOOK, () => {
      looking = undefined
      for (const [mac, dialled] of dials) if (kept(mac) && !newest(mac)) dialled.handle.check()
      look()
    })
  }

  function drop(mac: string) {
    hangUp(mac)
    for (const line of [...lines.get(mac) ?? []]) line.sealed.close()
    lines.delete(mac)
  }

  const greet = (to: From, sealed: Sealed) => { for (const m of o.greet(to)) sealed.send(0, JSON.stringify(m)) }

  function attach(mac: string, sealed: Sealed) {
    const peer = peers.get(mac)
    if (!peer || closed) return sealed.close()
    const from = { member: peer.member, mac: peer.mac.id }, line = { sealed }
    lines.set(mac, [...lines.get(mac) ?? [], line])
    sealed.onclose = () => {
      const left = (lines.get(mac) ?? []).filter(one => one !== line)
      if (left.length) lines.set(mac, left)
      else lines.delete(mac)
      // what is still owed to a Mac that had dialled here is brought to it from this side
      if (!left.length) queueMicrotask(() => { if (!closed && kept(mac) && !dials.has(mac) && !newest(mac)) dial(mac) })
      o.changed?.()
    }
    sealed.onmessage = (kind, data) => {
      touch(mac)
      const going = !!peers.get(mac)?.going
      if (kind === 2 && !going) { for (const listen of [...picturing]) listen(from, data) }
      if (kind === 4 && !going) { for (const listen of [...sounding]) listen(from, data) }
      if (kind !== 0) return
      const text = say(data)
      o.heard?.(text)
      const message = readBetween(text, peer.own)
      if (!message) return sealed.close()
      if (message === "unknown") return
      if ("has" in message) return o.got(from, message.has)
      if (!going) for (const listen of [...listeners]) listen(from, message)
    }
    greet(from, sealed)
    for (const text of waiting.get(mac) ?? []) sealed.send(0, text)
    waiting.delete(mac)
    turned.delete(mac)
    rounds.delete(mac)
    touch(mac)
    o.met?.(from)
    o.changed?.()
  }

  function dial(mac: string) {
    const peer = peers.get(mac)
    if (closed || !peer) return
    const under = dials.get(mac)
    if (under) {
      if (!newest(mac)) under.handle.check() // it may be waiting before it tries again, and there is a reason now
      return touch(mac)
    }
    const dialled: Dialled = { handle: { close: () => {}, check: () => {} } }
    dials.set(mac, dialled)
    dialled.handle = open({ at: o.at, meet: peer.mac.meet, mac: peer.mac.line, me: o.me, pass: peer.pass }, {
      socket, later: o.later,
      state: s => { if (s === "removed" && dials.get(mac) === dialled) turnedAway(mac) },
      ready: sealed => attach(mac, sealed),
    })
    touch(mac)
    look()
  }

  function put(mac: string, text: string) {
    const line = newest(mac)
    if (line) {
      line.send(0, text)
      return touch(mac)
    }
    const queue = waiting.get(mac) ?? []
    if (queue.length < WAITING) waiting.set(mac, [...queue, text])
    dial(mac)
  }

  const macsOf = (member: Id | "all") => [...peers].filter(([, p]) => !p.going && (member === "all" || p.member === member)).map(([mac]) => mac)

  const mesh = {
    here: (member: Id) => macsOf(member).some(mac => newest(mac) !== undefined),
    open(_why: string) {
      let on = true
      holds++
      for (const mac of peers.keys()) dial(mac)
      return () => {
        if (!on) return
        on = false
        holds--
        for (const mac of dials.keys()) touch(mac)
      }
    },
    send(member: Id | "all", m: Between) {
      const text = JSON.stringify(m)
      for (const mac of macsOf(member)) put(mac, text)
    },
    pour(to: From, all: Iterable<Between>) {
      const mac = nameOf(to), line = newest(mac)
      if (!line) return
      pour(line, function* () {
        for (const m of all) {
          touch(mac)
          yield m
        }
      }())
    },
    pictures(to: From, b: Uint8Array) {
      const mac = nameOf(to), line = peers.get(mac)?.going ? undefined : newest(mac)
      if (!line || line.behind) return // the next one is newer anyway
      line.send(2, b)
      touch(mac)
    },
    on(listen: (from: From, m: Between) => void) {
      listeners.add(listen)
      return () => { listeners.delete(listen) }
    },
    onPictures(listen: (from: From, b: Uint8Array) => void) {
      picturing.add(listen)
      return () => { picturing.delete(listen) }
    },
    /** A call's sound, on the lines that are there. It dials nobody: a voice that waited would be of no use. */
    sound(member: Id, b: Uint8Array) {
      for (const mac of macsOf(member)) {
        const line = newest(mac)
        if (!line) continue
        line.send(4, b)
        touch(mac)
      }
    },
    onSound(listen: (from: From, b: Uint8Array) => void) {
      sounding.add(listen)
      return () => { sounding.delete(listen) }
    },
    cut(from: From) {
      for (const line of [...lines.get(nameOf(from)) ?? []]) line.sealed.close()
    },

    /** Everyone who is in the circle now, and whoever is still owed something, whole each time. Whoever isn't among
     *  them has no line left. */
    peers(all: Peer[]) {
      const next = new Map(all.map(p => [nameOf({ member: p.member, mac: p.mac.id }), p]))
      const before = peers
      for (const [mac, was] of before) {
        const is = next.get(mac)
        if (!is || is.pass !== was.pass || is.mac.meet !== was.mac.meet) drop(mac)
      }
      peers = next
      // what is owed is said on a line that is there, and a line is dialled where there is none
      for (const [mac, is] of next) {
        const was = before.get(mac)
        if (was?.owes === is.owes && was?.going === is.going) continue
        const line = newest(mac)
        if (!is.owes && !is.going) touch(mac)
        else if (!line) dial(mac)
        else {
          greet({ member: is.member, mac: is.mac.id }, line)
          touch(mac)
        }
      }
      look()
    },
    /** Something changed here, or the Mac has just started or woken up: everyone is dialled. */
    wake() {
      rounds.clear()
      for (const mac of peers.keys()) dial(mac)
    },
    /** Says it on every line that is there, and dials nobody. */
    tell(m: Between) {
      const text = JSON.stringify(m)
      for (const mac of lines.keys()) if (!peers.get(mac)?.going) put(mac, text)
    },
    /** To the one Mac that said something, on its line. Also when it is going. */
    answer(to: From, m: Between) {
      newest(nameOf(to))?.send(0, JSON.stringify(m))
    },
    /** A line that the other Mac dialled. */
    came: (mac: string, sealed: Sealed) => attach(mac, sealed),
    close() {
      closed = true
      looking?.()
      for (const off of retries) off()
      for (const mac of new Set([...dials.keys(), ...lines.keys(), ...waiting.keys()])) drop(mac)
    },
  }
  return mesh
}
