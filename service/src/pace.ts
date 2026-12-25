export const EVERY = 1000 / 15 // ms
export const FEWEST = 1, MOST = 6
const LOWEST = 300_000, HIGHEST = 4_000_000, START = 1_000_000 // bits a second

export const MEETING = { bits: 1_000_000, every: 100 }
export const carries = (rate: number, far: boolean, way: "meeting" | "direct"): number => (far && way === "meeting" ? Math.min(rate, MEETING.bits) : rate)
export const mayAsk = (sinceLast: number, overMeeting: boolean): boolean => !overMeeting || sinceLast >= MEETING.every

export const most = (rtt: number) => Math.min(MOST, FEWEST + Math.ceil(rtt / EVERY))

type Out = { n: number; bytes: number; at: number; had: number; hadAt: number }

export class Pace {
  rate: number
  ceiling = HIGHEST
  #out: Out[] = []
  #had = 0
  #hadAt = 0
  #trips: number[] = []
  #late = 0
  #told: number
  constructor(o: { start?: number } = {}) {
    this.rate = this.#told = o.start ?? START
  }

  get rtt() { return this.#trips.length ? Math.min(...this.#trips) : 50 }
  get waiting() { return this.#out.length }

  sent(n: number, bytes: number, now: number) {
    if (!this.#out.length) this.#hadAt = now
    this.#out.push({ n, bytes, at: now, had: this.#had, hadAt: this.#hadAt })
  }

  left(n: number, now: number) {
    const out = this.#out.find(one => one.n === n)
    if (out) out.at = now
  }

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
    const speed = (this.#had - last.had) * 8000 / Math.max(1, now - last.hadAt)
    this.#late = late > 70 ? this.#late + 1 : 0
    let next = this.rate
    if (this.#late > 2) {
      next = Math.max(this.rate * 0.7, Math.min(this.rate, speed * 0.8))
      this.#late = 0
    } else if (late < 40 && (last.bytes > 3000 || this.rate < START)) next = this.rate * 1.02
    this.rate = Math.max(LOWEST, Math.min(this.ceiling, HIGHEST, next))
    if (Math.abs(this.rate - this.#told) > this.#told * 0.1) return this.#told = Math.round(this.rate)
  }
}
