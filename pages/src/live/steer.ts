import type { Cursor } from "../../../service/src/hand.ts"
import type { Moused, Spot } from "../../../service/src/contract.ts"

const AT_ONCE = 4 // moves on their way: with fewer the pointer lags on a long line, with more they queue up
const SETTLES = 90 // ms until what is under the pointer has changed how it looks
const BEAT = 1000 // ms: the Mac lets go of a button it hears nothing of for three times as long
const AGAIN = 450 // ms
const NEAR = 5 // px

export type Steer = ReturnType<typeof steer>

/** Sends the pointer to the Mac: always the newest place, never a queue of old ones. */
export function steer(say: (finger: Moused) => Promise<{ cursor?: Cursor } | void>, looks: (cursor: Cursor) => void) {
  let want: Spot | undefined, last: Spot | undefined, out = 0, held = false, saw: string | undefined
  let settle: ReturnType<typeof setTimeout> | undefined, beat: ReturnType<typeof setInterval> | undefined
  const heard = (got: { cursor?: Cursor } | void) => {
    if (!got?.cursor || got.cursor.id === saw || !got.cursor.png) return
    saw = got.cursor.id
    looks(got.cursor)
  }
  function flush() {
    if (!want || out >= AT_ONCE) return
    const at = want
    want = undefined
    out++
    void say({ move: at, ...(saw !== undefined && { saw }) }).then(heard, () => {}).finally(() => (out--, flush()))
  }
  const send = (at: Spot) => ((want = last = at), flush())
  function rests() {
    clearTimeout(settle)
    settle = setTimeout(() => last && send(last), SETTLES)
  }
  function let_go() {
    held = false
    clearInterval(beat)
  }
  return {
    get held() { return held },
    move(at: Spot) {
      send(at)
      rests()
    },
    press(at: Spot, o: { right?: boolean; times?: 1 | 2 | 3; with?: string } = {}) {
      want = undefined
      last = at
      held = true
      clearInterval(beat)
      beat = setInterval(() => last && send(last), BEAT)
      void say({ press: at, ...(o.right && { right: true as const }), ...(o.times && o.times > 1 && { times: o.times }), ...(o.with && { with: o.with }) }).then(heard, () => {})
    },
    lift(at: Spot) {
      if (!held) return
      let_go()
      want = undefined
      last = at
      void say({ lift: at }).then(heard, () => {})
      rests()
    },
    leave() {
      const at = last
      if (!at) return
      if (held) this.lift(at)
      clearTimeout(settle)
      want = last = undefined
      void say({ leave: at }).catch(() => {})
    },
  }
}

/** Which press of a double or triple one this is. */
export function counting() {
  let was = { at: -Infinity, x: 0, y: 0, right: false, times: 0 }
  return (now: { at: number; x: number; y: number; right: boolean }): 1 | 2 | 3 => {
    const goes = now.at - was.at < AGAIN && now.right === was.right && Math.hypot(now.x - was.x, now.y - was.y) < NEAR
    was = { ...now, times: goes ? (was.times % 3) + 1 : 1 }
    return was.times as 1 | 2 | 3
  }
}

/** On a touchpad the pointer goes further the faster the finger does. */
export const padStep = (px: number, ms: number): number => px * Math.min(2.6, 1.1 + (Math.abs(px) / Math.max(ms, 1)) * 0.9)
