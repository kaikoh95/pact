import assert from "node:assert/strict"
import test from "node:test"
import { FILE_PIECE } from "../../sealed/src/files.ts"
import { Dropped, fetchWhole, openCarry, type Kept, type Whole } from "../src/portal/carry.ts"

const now = () => Promise.resolve()
const none = { total: undefined, type: "", bytes: new Uint8Array() }
const LAST = 5
const bytesOf = (i: number, pieces: number) => new Uint8Array(i === pieces - 1 ? LAST : FILE_PIECE).fill(i)

function mac(pieces: number, carry: ReturnType<typeof openCarry>, drops: number[] = []) {
  const asked: number[] = [], waiting = new Set<() => void>()
  let most = 0
  return {
    asked,
    most: () => most,
    async ask(_: string, i: number) {
      asked.push(i)
      if (drops[0] === i) {
        drops.shift()
        carry.down()
        for (const drop of waiting) drop()
        setImmediate(carry.up)
        throw new Dropped()
      }
      await new Promise<void>((done, fail) => {
        const drop = () => fail(new Dropped())
        waiting.add(drop)
        most = Math.max(most, waiting.size)
        setImmediate(() => (waiting.delete(drop), done()))
      })
      return { total: (pieces - 1) * FILE_PIECE + LAST, type: "video/mp4", bytes: bytesOf(i, pieces) }
    },
  }
}
const marks = async (parts: BlobPart[]) => {
  const all = new Uint8Array(await new Blob(parts).arrayBuffer())
  return { size: all.length, marks: Array.from({ length: Math.ceil(all.length / FILE_PIECE) }, (_, i) => all[i * FILE_PIECE]) }
}
function memory(): Kept & { stamp?: string } {
  let file: { stamp: string; total: number; type: string } | undefined
  const pieces = new Map<number, Uint8Array<ArrayBuffer>>()
  return {
    begun: async (stamp) => (file && file.stamp === stamp ? { ...file, pieces: [...pieces.keys()], bytes: [...pieces.values()].reduce((sum, one) => sum + one.length, 0) } : undefined),
    begin: async (stamp, total, type) => (pieces.clear(), void (file = { stamp, total, type })),
    put: async (i, bytes) => void pieces.set(i, bytes),
    all: async () => [...pieces].sort(([a], [b]) => a - b).map(([, bytes]) => new Blob([bytes])),
  }
}
const at = (stamp?: string) => async (): Promise<Whole> => ({ url: "a", stamp })
const up = () => {
  const carry = openCarry()
  carry.up()
  return carry
}

test("a file is whole and in order over a line that drops, and only what was on its way is asked again", async () => {
  const carry = up(), one = mac(12, carry, [3, 7, 7]), told: [number, boolean][] = []
  const { parts } = await fetchWhole(carry, one.ask, at(), (share, waits) => told.push([share, waits]), undefined, now)
  assert.deepEqual(await marks(parts), { size: 11 * FILE_PIECE + LAST, marks: Array.from({ length: 12 }, (_, i) => i) })
  assert.equal(one.most(), 4)
  assert.ok(one.asked.length <= 12 + 3 * 4)
  assert.ok(told.some(([, waits]) => waits))
  assert.deepEqual(told.at(-1), [1, false])
})

test("after the page was closed it asks only for what isn't here, and starts over when the file is another", async () => {
  const kept = memory(), first = up(), one = mac(6, first)
  await assert.rejects(fetchWhole(first, async (url, i) => (i > 2 ? Promise.reject(new Error("closed")) : one.ask(url, i)), at("s1"), () => {}, kept, now), /closed/)
  const again = up(), two = mac(6, again)
  const { parts } = await fetchWhole(again, two.ask, at("s1"), () => {}, kept, now)
  assert.deepEqual((await marks(parts)).marks, [0, 1, 2, 3, 4, 5])
  assert.ok(two.asked.length < 6 && !two.asked.includes(0))
  const other = up(), three = mac(6, other)
  await fetchWhole(other, three.ask, at("s2"), () => {}, kept, now)
  assert.equal(three.asked.length, 6)
})

test("a browser that can keep nothing still gets the whole file", async () => {
  const carry = up(), no = () => Promise.reject(new Error("no room"))
  for (const kept of [{ begun: no, begin: no, put: no, all: no }, { ...memory(), put: no }]) assert.equal((await marks((await fetchWhole(carry, mac(5, carry).ask, at("s"), () => {}, kept, now)).parts)).marks.length, 5)
})

test("it finds the file's new address once Pact was opened again, and says gone only when the file is", async () => {
  const carry = up(), one = mac(3, carry, [1])
  let found = 0
  const find = async () => ({ url: ++found > 2 ? "new" : "old" })
  const ask = async (url: string, i: number) => (found > 1 && url === "old" ? none : one.ask(url, i))
  assert.equal((await marks((await fetchWhole(carry, ask, find, () => {}, undefined, now)).parts)).marks.length, 3)
  await assert.rejects(fetchWhole(carry, async () => none, at(), () => {}, undefined, now), { why: "gone" })
})

test("what fails for another reason isn't asked again", async () => {
  await assert.rejects(up().through(async () => { throw new Error("no room") }), /no room/)
})
