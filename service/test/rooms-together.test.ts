// 0.3's pieces start together in one service: Practice, a room, Watch and Control, recipes from others, and the till.
// No meeting point, no AI and no browser: the lines of Practice are inside the Mac.
import assert from "node:assert/strict"
import test from "node:test"
import { pact } from "./scripted.ts"

test("a service starts with rooms, sharing, shared recipes and the till, and each answers", { timeout: 60_000 }, async t => {
  const it = await pact(t)
  assert.deepEqual(await it.window.view("macs"), { role: "main" })
  assert.deepEqual(await it.window.view("theirs"), [])

  const { room } = await it.window.ask("tryRoom", {})
  const joined = await it.window.view(`room/${room}`, r => r.people.every(p => p.state === "in"))
  const friends = joined.people.filter(p => !p.you)
  const kim = friends.find(p => p.name.startsWith("Kim"))!, mo = friends.find(p => p.name.startsWith("Mo"))!

  // both switches are off for everyone, and a practice friend lets the person watch
  const first = await it.window.view(`sharing/${room}`, s => s !== null && Object.keys(s.got).length === 1)
  assert.deepEqual(Object.values(first!.gave).map(g => [g.watch, g.control]), friends.map(() => [false, false]))
  assert.deepEqual(first!.got, { [kim.id]: { may: "watch", until: joined.until } })

  await it.window.ask("share", { room, person: mo.id, watch: true })
  assert.equal((await it.window.view(`sharing/${room}`, s => s!.gave[mo.id]!.watch))!.gave[mo.id]!.control, false)
  await it.window.ask("share", { room, person: mo.id, control: true })
  const on = await it.window.view(`sharing/${room}`, s => s!.gave[mo.id]!.control)
  assert.match(on!.gave[mo.id]!.says, /^Mo \(practice\) and Mo \(practice\)’s Pact can click here\./)
  await it.window.ask("share", { room, person: mo.id, watch: false, control: false })
  await it.window.view(`sharing/${room}`, s => !s!.gave[mo.id]!.watch && !s!.gave[mo.id]!.control)
  await assert.rejects(it.window.ask("reach", { room, person: mo.id, words: "hello" }), /can't use that window/)

  // the till answers as the main Mac, and a Mac by itself is asked nothing more
  assert.deepEqual(await it.window.ask("till", { hold: { id: "h1", at: Date.now(), cents: 500, currency: "USD" } }), { spentCents: 0 })
  assert.deepEqual(await it.window.ask("till", { free: "h1" }), { spentCents: 0 })
  await assert.rejects(it.window.ask("mac", { join: "nothing" }), /no portal/)
  await assert.rejects(it.window.ask("sendRecipe", { recipe: "none", circle: "none", see: true }))
})
