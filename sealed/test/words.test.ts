// The three words both screens show.
import test from "node:test"
import assert from "node:assert/strict"
import { Worker } from "node:worker_threads"
import { threeOf } from "../src/seal.ts"

const PAIRINGS = 10_000, AT_ONCE = 6 // split, or it takes a minute on one core

test("ten thousand pairings: both sides get the same three words, and every one of the 2,048 comes up", async () => {
  const parts = await Promise.all(Array.from({ length: AT_ONCE }, (_, part) => new Promise<{ same: number; seen: number[] }>((done, fail) => {
    const worker = new Worker(new URL("pairings.ts", import.meta.url), { workerData: { seed: 0x2545f491 + part, count: Math.floor(PAIRINGS / AT_ONCE) + (part < PAIRINGS % AT_ONCE ? 1 : 0) } })
    worker.once("message", done)
    worker.once("error", fail)
  })))
  const seen = new Set(parts.flatMap(p => p.seen))
  assert.equal(parts.reduce((n, p) => n + p.same, 0), PAIRINGS)
  assert.equal(seen.size, 2048)
  assert.ok([...seen].every(n => Number.isInteger(n) && n >= 0 && n < 2048))
})

test("changing any of the hash's first 33 bits changes a word, and no other bit does", () => {
  const hash = Uint8Array.from({ length: 32 }, (_, i) => 37 * i + 11)
  const words = threeOf(hash).join()
  for (let bit = 0; bit < 256; bit++) {
    const changed = hash.slice()
    changed[bit >> 3]! ^= 128 >> (bit & 7)
    assert.equal(threeOf(changed).join() !== words, bit < 33, `bit ${bit}`)
  }
})
