// The lines between the Macs of one circle: who to dial, when, and what goes over them. A Mac is dialled only when
// there is a reason, and a line that was dialled for one is closed after ten quiet seconds.
import { WebSocket } from "ws"
import { open, type Socket } from "../../sealed/src/browser.ts"
import { say, type Sealed } from "../../sealed/src/seal.ts"
import type { Id } from "../../engine/src/types.ts"
import { readBetween, type Between, type Mac } from "./between.ts"

export type Peer = { member: Id; mac: Mac; pass: string; own: boolean } // own: a Mac of the same person
export type From = { member: Id; mac: Id }

export type Mesh = {
  here(member: Id): boolean
  /** Keeps lines to all until it is called off. */
  open(why: string): () => void
  send(member: Id | "all", m: Between): void
  pictures(mac: Id, b: Uint8Array): void
  on(listen: (from: From, m: Between) => void): () => void
  onPictures(listen: (from: From, b: Uint8Array) => void): () => void
}

const QUIET = 10_000 // how long a dialled line outlasts its last word
const WAITING = 100 // words kept for a Mac while its line is being made
const TRIES = 5 // dials that are turned away before what waits is given up
const LATER = 500

export function openMesh(o: {
  at: string // the portal's address
  me: { secret: string; public: string } // the keys of this Mac's lines in this circle
  later(ms: number, done: () => void): () => void
  greet(to: From): Between // the first word on every line
  heard?(text: string): void // every word that arrives, for tests
  changed?(): void // someone came within reach, or went
}) {
  type Line = { sealed: Sealed }
  type Dialled = { handle: { close(): void; check(): void }; off?: () => void }
  let peers = new Map<Id, Peer>()
  const lines = new Map<Id, Line[]>() // by Mac, the newest last
  const dials = new Map<Id, Dialled>()
  const waiting = new Map<Id, string[]>()
  const turned = new Map<Id, number>()
  const listeners = new Set<(from: From, m: Between) => void>()
  const picturing = new Set<(from: From, b: Uint8Array) => void>()
  let holds = 0, closed = false

  // Node's own WebSocket sends no Origin, and the meeting point lets no line in without the portal's.
  const socket = (url: string, protocols: string[]) => new WebSocket(url, protocols, { origin: o.at, perMessageDeflate: false }) as unknown as Socket

  const newest = (mac: Id) => lines.get(mac)?.at(-1)?.sealed

  /** Something was said on it, or is about to be: the ten seconds start again. */
  function touch(mac: Id) {
    const dialled = dials.get(mac)
    if (!dialled) return
    dialled.off?.()
    dialled.off = holds > 0 ? undefined : o.later(QUIET, () => hangUp(mac))
  }

  function hangUp(mac: Id, keep = false) {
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
  function turnedAway(mac: Id) {
    const tries = (turned.get(mac) ?? 0) + 1
    if (!waiting.has(mac) || tries > TRIES) return hangUp(mac)
    hangUp(mac, true)
    turned.set(mac, tries)
    o.later(LATER, () => { if (waiting.has(mac) && !newest(mac)) dial(mac) })
  }

  function drop(mac: Id) {
    hangUp(mac)
    for (const line of [...lines.get(mac) ?? []]) line.sealed.close()
    lines.delete(mac)
  }

  function attach(mac: Id, sealed: Sealed) {
    const peer = peers.get(mac)
    if (!peer || closed) return sealed.close()
    const from = { member: peer.member, mac }, line = { sealed }
    lines.set(mac, [...lines.get(mac) ?? [], line])
    sealed.onclose = () => {
      const left = (lines.get(mac) ?? []).filter(one => one !== line)
      if (left.length) lines.set(mac, left)
      else lines.delete(mac)
      o.changed?.()
    }
    sealed.onmessage = (kind, data) => {
      touch(mac)
      if (kind === 2) { for (const listen of [...picturing]) listen(from, data) }
      if (kind !== 0) return
      const text = say(data)
      o.heard?.(text)
      const message = readBetween(text, peer.own)
      if (!message) return sealed.close()
      if (message === "unknown") return
      for (const listen of [...listeners]) listen(from, message)
    }
    sealed.send(0, JSON.stringify(o.greet(from)))
    for (const text of waiting.get(mac) ?? []) sealed.send(0, text)
    waiting.delete(mac)
    turned.delete(mac)
    touch(mac)
    o.changed?.()
  }

  function dial(mac: Id) {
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
  }

  function put(mac: Id, text: string) {
    const line = newest(mac)
    if (line) {
      line.send(0, text)
      return touch(mac)
    }
    const queue = waiting.get(mac) ?? []
    if (queue.length < WAITING) waiting.set(mac, [...queue, text])
    dial(mac)
  }

  const macsOf = (member: Id | "all") => [...peers.values()].filter(p => member === "all" || p.member === member).map(p => p.mac.id)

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
    pictures(mac: Id, b: Uint8Array) {
      const line = newest(mac)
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

    /** Everyone who is in the circle now, whole each time. Whoever isn't among them has no line left. */
    peers(all: Peer[]) {
      const next = new Map(all.map(p => [p.mac.id, p]))
      for (const [mac, was] of peers) {
        const is = next.get(mac)
        if (!is || is.pass !== was.pass || is.mac.meet !== was.mac.meet) drop(mac)
      }
      peers = next
    },
    /** Something changed here, or the Mac has just started or woken up: everyone is dialled. */
    wake() {
      for (const mac of peers.keys()) dial(mac)
    },
    /** Says it on every line that is there, and dials nobody. */
    tell(m: Between) {
      const text = JSON.stringify(m)
      for (const mac of lines.keys()) put(mac, text)
    },
    /** A line that the other Mac dialled. */
    came: (mac: Id, sealed: Sealed) => attach(mac, sealed),
    /** Whether something to say to them hasn't gone yet. */
    waiting: (member: Id | "all") => macsOf(member).some(mac => waiting.has(mac)),
    close() {
      closed = true
      for (const mac of new Set([...dials.keys(), ...lines.keys(), ...waiting.keys()])) drop(mac)
    },
  }
  return mesh
}
