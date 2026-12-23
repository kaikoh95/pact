// Many pairings in a thread of their own, for words.test.ts.
import { parentPort, workerData } from "node:worker_threads"
import { threeOf } from "../src/seal.ts"
import { two } from "./two.ts"

const { seed, count } = workerData as { seed: number; count: number }
// The same keys on every run, so a word that is missed is missed every time and not now and then.
let s = seed
crypto.getRandomValues = (<T extends ArrayBufferView>(into: T) => {
  const bytes = into as unknown as Uint8Array
  for (let i = 0; i < bytes.length; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; bytes[i] = s >>> 24 }
  return into
}) as typeof crypto.getRandomValues

const seen = new Set<number>()
let same = 0
for (let i = 0; i < count; i++) {
  const line = two({ pattern: "XKpsk3" })
  line.carry()
  const mine = threeOf(line.A.about!.hash), theirs = threeOf(line.B.about!.hash)
  if (mine.every((n, k) => n === theirs[k])) same++
  for (const n of mine) seen.add(n)
}
parentPort!.postMessage({ same, seen: [...seen] })
