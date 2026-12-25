// The live picture of one window, from the hands to each browser that watches it. It starts over the meeting point,
// moves to the direct line when that opens, and back when the direct line stops answering. Each browser has its own
// count, pace and numbers. The hands make one stream, so all who watch share it: it goes at the slowest one's pace,
// and whoever falls under 5 a second is left out until it is ready, then gets a picture that can be shown by itself.
import type { Hands } from "./hands.ts"
import { MEETING, MOST, Pace, carries, mayAsk, most } from "./pace.ts"
import { privateNames } from "./private-fields.ts"

export const HEAD = 13 // in front of each piece: u8 1 fresh, 2 last piece; u32 number; f64 ms
const PIECE = 32_768 - HEAD // so that a piece is one packet on a sealed line
const LONGEST = 1280
const KEPT = 120 // pictures whose time a finger can still name: 8 s
const BEHIND = 200 // ms without room before the others stop waiting for it: under 5 a second
const SILENT = 1500 // ms without an answer on the direct line before it is given up
const SMALL = 4096 - HEAD // while a call is on, so that a sound never waits for more than this
const SPREAD = 0.6 // and at this much of what the line can carry
const DRY = 1000 // ms without a picture that was asked for, with nothing on its way, before it is asked for again

export type Way = "meeting" | "direct"
export type Live = {
  arrived(n: number): void
  direct(send: (piece: Uint8Array) => void): void
  back(): void
  fresh(): void // the browser can't show what comes next without a whole picture
  drained(): void // the line that was behind has room again
  calling(on: boolean): void // a call is on: pictures give way to sound
  rate(): number // bits a second that the line is taken to carry
  drawn(n: number): number | undefined // when the Mac captured the picture of that number, for one sent lately
  to(window: number): void // the same watcher, another window: the numbers go on
  stop(): void
}
export type Watch = {
  hands: Hands; window: number
  may(): boolean // asked right before anything is sent
  own?: boolean // the person's own window or browser. Only while all who watch are, the picture has what lies over the window
  whole?: () => boolean // window 0 is the whole screen, not the locked one
  far?: boolean // a paired browser: without a direct line its pictures go over the meeting point, at most 1 Mbit and 10 a second
  meeting(piece: Uint8Array): void
  behind?(): boolean // the meeting point's line can't take more now: pieces wait here, not in it
  spread?(bits: number): void // for the meeting point's line, which keeps a pace itself: during a call, else 0
  after?: (ms: number, done: () => void) => () => void
  moved(way: Way): void
  now?: () => number
  every?: (ms: number, tick: () => void) => () => void
}

type Viewer = Omit<Watch, "spread"> & {
  spreads?: Watch["spread"] | undefined
  pace: Pace; n: number; way: Way; send(piece: Uint8Array): void; waits: Uint8Array[]
  wants: boolean // nothing until a picture that can be shown by itself
  full?: number; left?: boolean // since when it has had no room, and whether the others have stopped waiting
  heard: number
  spread: number // bits a second while a call is on, else 0
  resting?: (() => void) | undefined // the direct line: the next piece waits
  times: Map<number, number> // when each picture sent lately was captured, by its number
}
type Camera = { add(o: Watch): Live }
const cameras = new WeakMap<Hands, Camera>()

function openCamera(hands: Hands, o: Watch): Camera {
  const now = o.now ?? Date.now
  const every = o.every ?? ((ms: number, tick: () => void) => { const timer = setInterval(tick, ms); return () => clearInterval(timer) })
  const after = o.after ?? ((ms: number, done: () => void) => { const timer = setTimeout(done, ms); return () => clearTimeout(timer) })
  const viewers: Viewer[] = [] // the last one in says which window it is
  let window: number | null = null, asked = 0, got = 0, rate = 0, stop: (() => void) | undefined
  let askedAt = -MEETING.every // when the last picture was asked for
  let withOver = false // whether the hands were last asked for what lies over the window too
  const allOwn = () => watching().length > 0 && watching().every(v => v.own === true)
  const overMeeting = (v: Viewer) => v.far === true && v.way === "meeting"

  const tellHands = <K extends "live" | "liveNext" | "liveChange">(what: K, details: Parameters<Hands["ask"]>[1]) => void hands.ask(what, details as never).catch(() => {})
  const watching = () => viewers.filter(v => v.window === window)
  const full = (v: Viewer) => v.waits.length > 0 || v.pace.waiting >= most(v.pace.rtt)

  function point(to: number | null) {
    window = to
    asked = 0
    got = now()
    rate = watching().at(-1)?.pace.rate ?? rate
    withOver = allOwn()
    tellHands("live", { window, longest: LONGEST, rate, blank: privateNames, ...(watching().at(-1)?.whole?.() && { whole: true }), ...(withOver && { over: true }) })
    for (const v of watching()) v.wants = true
    ask()
  }

  function ask() {
    const waited = watching().filter(v => !v.left)
    const capped = waited.some(overMeeting)
    const atOnce = capped || waited.some(v => v.spread) ? 1 : MOST
    while (waited.length && asked < atOnce && mayAsk(now() - askedAt, capped) && waited.every(v => !v.waits.length && v.pace.waiting + asked < most(v.pace.rtt))) {
      asked++
      askedAt = now()
      tellHands("liveNext", {})
    }
  }

  function pace() {
    for (const v of watching()) if (v.spread && v.spread > v.pace.rate * SPREAD) slow(v, v.pace.rate * SPREAD)
    const rates = watching().filter(v => !v.left).map(v => carries(v.spread || v.pace.rate, v.far === true, v.way))
    const next = Math.min(...rates)
    if (!rates.length || Math.abs(next - rate) <= rate * 0.1) return
    rate = Math.round(next)
    tellHands("liveChange", { rate })
  }

  function flush(v: Viewer) {
    while (!v.resting && v.waits.length && !(v.way === "meeting" && v.behind?.())) {
      if (!v.may()) { v.waits = []; v.wants = true; return }
      const piece = v.waits.shift()!
      v.send(piece)
      if (piece[0]! & 2) {
        v.pace.left(new DataView(piece.buffer, piece.byteOffset).getUint32(1), now())
        if (v.pace.waiting === 1) v.heard = now()
      }
      if (v.spread && v.way === "direct") v.resting = after(piece.length * 8000 / v.spread, () => { v.resting = undefined; flush(v); ask() })
    }
  }

  function slow(v: Viewer, spread: number) {
    v.spread = Math.round(spread)
    v.spreads?.(v.spread)
  }

  function rest(v: Viewer) {
    v.resting?.()
    v.resting = undefined
  }

  function picture(data: Buffer) {
    if (data.length < 14 || window === null || data.readUInt32BE(2) !== window) return
    const fresh = (data[0]! & 1) === 1, ms = data.readDoubleBE(6), h264 = data.subarray(14)
    asked = Math.max(0, asked - 1)
    got = now()
    for (const v of watching()) {
      if (v.left) continue
      // One that still has pieces waiting misses this one, and so needs a whole picture next.
      if (v.waits.length) { if (!v.wants) freshFor(v); continue }
      if (v.wants && !fresh || !v.may()) continue
      v.wants = false
      const n = ++v.n
      v.times.set(n, ms)
      v.times.delete(n - KEPT)
      const size = v.spread ? SMALL : PIECE
      for (let at = 0; at < h264.length; at += size) {
        const part = h264.subarray(at, at + size), piece = new Uint8Array(HEAD + part.length), head = new DataView(piece.buffer)
        piece[0] = +fresh | (at + size >= h264.length ? 2 : 0)
        head.setUint32(1, n)
        head.setFloat64(5, ms)
        piece.set(part, HEAD)
        v.waits.push(piece)
      }
      if (!v.pace.waiting) v.heard = now()
      v.pace.sent(n, h264.length, now())
      flush(v)
    }
    ask()
  }

  function freshFor(v: Viewer) {
    v.wants = true
    tellHands("liveChange", { fresh: true })
  }

  function move(v: Viewer, way: Way, send: (piece: Uint8Array) => void) {
    v.way = way
    v.send = send
    v.waits = []
    rest(v)
    const { ceiling } = v.pace
    v.pace = new Pace({ start: v.pace.rate })
    v.pace.ceiling = ceiling
    v.full = undefined
    v.left = false
    freshFor(v)
    v.moved(way)
    pace() // the meeting point carries less than a direct line may
    ask()
  }

  function tick() {
    const here = watching()
    for (const v of here) {
      if (v.way === "direct" && v.pace.waiting && !v.waits.length && now() - v.heard > SILENT) move(v, "meeting", v.meeting)
      if (!full(v)) {
        v.full = undefined
        if (v.left) { v.left = false; freshFor(v) }
      } else {
        v.full ??= now()
        if (!v.left && now() - v.full > BEHIND && here.some(other => !other.left && !full(other))) v.left = true
      }
    }
    // An encoder may leave a picture out, and then nothing answers what was asked for.
    if (asked && now() - got > DRY && here.every(v => !v.pace.waiting)) { asked = 0; got = now() }
    ask()
  }

  hands.onPicture(picture)
  hands.onHere(here => { if (here && viewers.length) point(window) })

  return {
    add(watch) {
      const { spread: spreads, ...kept } = watch
      const v: Viewer = { ...kept, spreads, spread: 0, pace: new Pace(), n: 0, way: "meeting", send: watch.meeting, waits: [], wants: true, heard: now(), times: new Map() }
      viewers.push(v)
      stop ??= every(50, tick)
      if (v.window !== window || allOwn() !== withOver) point(v.window)
      else { freshFor(v); ask() }
      return {
        arrived(n) {
          v.heard = now()
          v.pace.arrived(n, now())
          pace()
          ask()
        },
        direct: send => move(v, "direct", send),
        drawn: n => v.times.get(n),
        back: () => { if (v.way === "direct") move(v, "meeting", v.meeting) },
        fresh: () => { if (viewers.includes(v)) freshFor(v) },
        drained: () => { flush(v); ask() },
        rate: () => v.pace.rate,
        calling(on) {
          if (on === !!v.spread) return
          rest(v)
          v.pace.ceiling = on ? v.pace.rate : Infinity
          slow(v, on ? v.pace.rate * SPREAD : 0)
          rate = 0 // so that the hands are told, however little it changes
          pace()
          flush(v)
          ask()
        },
        to(window) {
          if (!viewers.includes(v)) return
          viewers.push(...viewers.splice(viewers.indexOf(v), 1)) // whoever looked last says which window it is
          v.window = window
          v.waits = []
          v.wants = true
          point(window)
        },
        stop() {
          const at = viewers.indexOf(v)
          if (at < 0) return
          rest(v)
          viewers.splice(at, 1)
          if (!viewers.length) { stop?.(); stop = undefined }
          if (!watching().length) point(viewers.at(-1)?.window ?? null)
          else if (allOwn() !== withOver) point(window)
          else ask()
        },
      }
    },
  }
}

export function openLive(o: Watch): Live {
  let camera = cameras.get(o.hands)
  if (!camera) cameras.set(o.hands, camera = openCamera(o.hands, o))
  return camera.add(o)
}
