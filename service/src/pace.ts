// How much picture the line can take. A picture is only made when there is room for it, so nothing piles up:
// a slow line gets fewer and softer pictures, never late ones.
export const EVERY = 1000 / 15 // ms from one picture to the next, at the most
export const FEWEST = 1, MOST = 6 // on their way
const LOWEST = 300_000, HIGHEST = 4_000_000, START = 1_000_000 // bits a second

/** A browser that has no direct line gets its pictures over the meeting point: at most this much, and this often. */
export const MEETING = { bits: 1_000_000, every: 100 } // 1 Mbit and 10 pictures a second
/** What a watcher's line is taken to carry. far: it is a paired browser, whose meeting way is the meeting point's. */
export const carries = (rate: number, far: boolean, way: "meeting" | "direct"): number => (far && way === "meeting" ? Math.min(rate, MEETING.bits) : rate)
/** Whether the next picture may be asked for, this long after the last one was. */
export const mayAsk = (sinceLast: number, overMeeting: boolean): boolean => !overMeeting || sinceLast >= MEETING.every

/** How many may be on their way at once on a line that long there and back. */
export const most = (rtt: number) => Math.min(MOST, FEWEST + Math.ceil(rtt / EVERY))

type Out = { n: number; bytes: number; at: number; had: number; hadAt: number }

export class Pace {
  rate: number
  ceiling = HIGHEST // while a call is on, what the line was found to carry when it began
  #out: Out[] = []
  #had = 0 // bytes that have arrived
  #hadAt = 0
  #trips: number[] = []
  #late = 0
  #told: number
  constructor(o: { start?: number } = {}) {
    this.rate = this.#told = o.start ?? START
  }

  /** The shortest way there and back lately, in ms. */
  get rtt() { return this.#trips.length ? Math.min(...this.#trips) : 50 }
  get waiting() { return this.#out.length }

  sent(n: number, bytes: number, now: number) {
    if (!this.#out.length) this.#hadAt = now
    this.#out.push({ n, bytes, at: now, had: this.#had, hadAt: this.#hadAt })
  }

  /** The last piece of picture n has left only now: what came before was waited for here, not on the line. */
  left(n: number, now: number) {
    const out = this.#out.find(one => one.n === n)
    if (out) out.at = now
  }

  /** Everything up to n has arrived. The new rate, if it has changed by a tenth since it was last told. */
  arrived(n: number, now: number): number | undefined {
    let last: Out | undefined
    while (this.#out.length && this.#out[0]!.n <= n) {
      last = this.#out.shift()!
      this.#had += last.bytes
    }
    if (!last) return
    this.#hadAt = now
    this.#trips.push(now - last.at)
    if (this.#trips.length > 60) this.#trips.shift()
    const late = now - last.at - this.rtt
    const speed = (this.#had - last.had) * 8000 / Math.max(1, now - last.hadAt) // what got through while it was on its way
    this.#late = late > 70 ? this.#late + 1 : 0
    let next = this.rate
    // One late picture is a lost packet. Several in a row are a line that is too narrow.
    if (this.#late > 2) {
      next = Math.max(this.rate * 0.7, Math.min(this.rate, speed * 0.8))
      this.#late = 0
    } else if (late < 40 && (last.bytes > 3000 || this.rate < START)) next = this.rate * 1.02 // gently: what is too much only shows once it has queued
    this.rate = Math.max(LOWEST, Math.min(this.ceiling, HIGHEST, next))
    if (Math.abs(this.rate - this.#told) > this.#told * 0.1) return this.#told = Math.round(this.rate)
  }
}
