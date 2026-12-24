import assert from "node:assert/strict"
import { test } from "node:test"
import { turns } from "../src/doorway.ts"

/** A lookup that ends when the test says so. */
function lookup(take: ReturnType<typeof turns>, started: string[], name: string) {
  let end = (_: string) => {}
  const work = new Promise<string>(done => { end = done })
  return { ...take(() => { started.push(name); return work }), end }
}
const soon = () => new Promise<void>(done => setImmediate(done))

test("names are looked up two at a time, and whoever leaves frees no thread that is still busy", async () => {
  const take = turns(2), started: string[] = []
  const a = lookup(take, started, "a"), b = lookup(take, started, "b"), c = lookup(take, started, "c")
  const d = lookup(take, started, "d"), e = lookup(take, started, "e")
  assert.deepEqual(started, ["a", "b"])

  // c's page closed its connection before its turn: it never starts
  c.leave()
  assert.equal(await c.done, undefined)
  // a waited too long: it gets nothing, but its lookup still runs, so nobody takes its place yet
  a.leave()
  assert.equal(await a.done, undefined)
  await soon()
  assert.deepEqual(started, ["a", "b"])

  b.end("1.2.3.4")
  assert.equal(await b.done, "1.2.3.4")
  await soon()
  assert.deepEqual(started, ["a", "b", "d"])
  a.end("late")
  await soon()
  assert.deepEqual(started, ["a", "b", "d", "e"])
  d.end("5.6.7.8")
  e.end("9.9.9.9")
  assert.deepEqual([await d.done, await e.done], ["5.6.7.8", "9.9.9.9"])

  // a name that can't be found gives nothing and frees its place
  const none = take(() => Promise.reject(new Error("no such name"))), next = take(async () => "1.1.1.1")
  assert.deepEqual([await none.done, await next.done], [undefined, "1.1.1.1"])
})
