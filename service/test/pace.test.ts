// How much picture a line can take, against a pretend line of a given width, with no clock but its own.
import assert from "node:assert/strict"
import test from "node:test"
import { EVERY, Pace, carries, mayAsk, most } from "../src/pace.ts"

/** Sends pictures of the size the rate asks for, as many at once as may be on their way, over a line `bits` wide. */
function run(bits: number, o: { there?: number; seconds?: number; lost?: (n: number) => number } = {}) {
  const pace = new Pace(), there = o.there ?? 40, due: [number, number][] = [], rates: number[] = []
  let n = 0, free = 0, over = 0, last = -EVERY
  for (let now = 0; now < (o.seconds ?? 30) * 1000; now += 1) {
    while (due.length && due[0]![0] <= now) pace.arrived(due.shift()![1], now)
    // as the hands do: the next picture once there is room for it, and never more than 15 a second
    if (now - last >= EVERY && pace.waiting < most(pace.rtt)) {
      last = now
      const bytes = Math.round(pace.rate / 8 / 15)
      free = Math.max(free, now) + bytes * 8000 / bits
      pace.sent(++n, bytes, now)
      due.push([Math.max(due.at(-1)?.[0] ?? 0, free + there + (o.lost?.(n) ?? 0)), n])
    }
    over = Math.max(over, pace.waiting)
    if (now > 10_000) rates.push(pace.rate)
  }
  return { pace, over, rate: rates.reduce((a, b) => a + b, 0) / rates.length }
}

test("a line of 1 Mbit settles between 400,000 and 1,000,000", () => {
  const { rate } = run(1_000_000)
  assert.ok(rate > 400_000 && rate < 1_000_000, `${Math.round(rate)}`)
})

test("a wide line goes up to the most there is, and a very narrow one down to the least", () => {
  assert.equal(run(50_000_000).pace.rate, 4_000_000)
  assert.ok(run(100_000).rate < 400_000)
})

test("one late picture changes nothing, and three in a row do", () => {
  const settled = () => {
    const pace = new Pace()
    let now = 0
    for (let n = 1; n <= 20; n++, now += 100) { pace.sent(n, 2000, now); pace.arrived(n, now + 40) }
    return { pace, now }
  }
  const one = settled(), before = one.pace.rate
  one.pace.sent(21, 2000, one.now)
  assert.equal(one.pace.arrived(21, one.now + 400), undefined)
  assert.equal(one.pace.rate, before)

  const three = settled()
  for (let n = 21; n <= 23; n++, three.now += 500) { three.pace.sent(n, 8000, three.now); three.pace.arrived(n, three.now + 400) }
  assert.ok(three.pace.rate < before * 0.8, `${three.pace.rate} after ${before}`)
})

test("never more than 6 on their way, and 1 more for each 67 ms there and back before that", () => {
  assert.deepEqual([0, 1, 67, 68, 134, 200, 1000, 60_000].map(most), [1, 2, 3, 3, 4, 4, 6, 6])
  assert.ok(run(50_000_000, { there: 900 }).over <= 6)
})

test("over the meeting point a paired browser gets at most 1 Mbit and 10 pictures a second, and a direct line or the Mac's own window more", () => {
  assert.equal(carries(4_000_000, true, "meeting"), 1_000_000)
  assert.equal(carries(600_000, true, "meeting"), 600_000)
  assert.equal(carries(4_000_000, true, "direct"), 4_000_000)
  assert.equal(carries(4_000_000, false, "meeting"), 4_000_000)
  assert.deepEqual([0, 67, 99, 100, 250].map(ms => mayAsk(ms, true)), [false, false, false, true, true])
  assert.equal(mayAsk(0, false), true)
})
