import assert from "node:assert/strict"
import test from "node:test"
import { Dropped, fetchWhole, openCarry } from "../src/portal/carry.ts"

const now = () => Promise.resolve()
const mac = (size: number, carry: ReturnType<typeof openCarry>, drops: number[]) => {
  const asked: string[] = []
  let address = "a"
  return {
    asked,
    moves: (to: string) => void (address = to),
    find: async () => address,
    ask: async (at: string, i: number) => {
      asked.push(`${at}${i}`)
      if (drops[0] === i) {
        drops.shift()
        carry.down()
        setImmediate(carry.up)
        throw new Dropped()
      }
      return at === address ? { total: size, type: "video/mp4", bytes: new Uint8Array(Math.min(10, size - i * 10)).fill(i) } : { total: undefined, type: "", bytes: new Uint8Array() }
    },
  }
}

test("a file goes on with the piece it had come to, however often the line drops", async () => {
  const carry = openCarry(), { ask, find, asked } = mac(35, carry, [1, 1, 3]), told: [number, boolean][] = []
  setImmediate(carry.up)
  const { parts } = await fetchWhole(carry, ask, find, (share, waits) => told.push([Math.round(share * 100), waits]), now)
  assert.deepEqual(asked, ["a0", "a1", "a1", "a1", "a2", "a3", "a3"])
  assert.deepEqual(parts.map((part) => [part[0], part.length]), [[0, 10], [1, 10], [2, 10], [3, 5]])
  assert.deepEqual(told, [[29, false], [29, true], [29, true], [57, false], [86, false], [86, true], [100, false]])
})

test("it finds the file's new address once Pact was opened again, and says gone only when the file is", async () => {
  const carry = openCarry(), one = mac(20, carry, [1])
  carry.up()
  let found = 0
  const find = async () => (++found > 2 ? "b" : "a")
  const ask = (at: string, i: number) => (found === 2 ? Promise.resolve({ total: undefined, type: "", bytes: new Uint8Array() }) : (found > 2 && one.moves("b"), one.ask(at, i)))
  assert.equal((await fetchWhole(carry, ask, find, () => {}, now)).parts.length, 2)
  await assert.rejects(fetchWhole(carry, async () => ({ total: undefined, type: "", bytes: new Uint8Array() }), async () => "x", () => {}, now), { why: "gone" })
})
test("what fails for another reason isn't asked again", async () => {
  const carry = openCarry()
  carry.up()
  await assert.rejects(carry.through(async () => { throw new Error("no room") }), /no room/)
})
