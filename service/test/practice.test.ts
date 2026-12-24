// Practice friends: made-up people on this Mac, in a circle whose lines never leave it.
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import { check } from "../../engine/src/record.ts"
import { openPractice, PRACTICE, type Script } from "../src/practice.ts"
import { openPrivate } from "../src/private.ts"
import { openRooms } from "../src/rooms.ts"
import { pact } from "./scripted.ts"

const until = async <T>(what: () => T, ms = 8000, label = "it"): Promise<NonNullable<T>> => {
  const end = Date.now() + ms
  for (;;) {
    const got = what()
    if (got) return got
    assert.ok(Date.now() < end, `waited ${ms} ms for ${label}`)
    await new Promise(done => setTimeout(done, 20))
  }
}

test("Try a room, with no meeting point and no AI: three friends join within 5 s, and one buys Lamp B once all said yes", { timeout: 60_000 }, async t => {
  const it = await pact(t) // no portal: there is nothing outside this Mac to reach
  const from = Date.now()
  const { circle, room } = await it.window.ask("tryRoom", {})
  assert.equal(circle, PRACTICE)
  const joined = await it.window.view(`room/${room}`, r => r.people.every(p => p.state === "in"))
  assert.ok(Date.now() - from < 5000, `${Date.now() - from} ms`)
  assert.equal(joined.people.length, 4)
  for (const who of joined.people) {
    assert.equal(who.practice, true)
    if (!who.you) assert.match(who.name, /\(practice\)$/)
  }
  const asked = (await it.window.view(`room/${room}`, r => r.steps.length)).steps[0]!
  assert.match(asked.by, /./)
  assert.deepEqual([asked.title, asked.state], ["Pay $24.00?", "waiting"])
  assert.match(asked.lines.join(" "), /Lamp B.*pretend shop/)
  await new Promise(done => setTimeout(done, 1500))
  assert.equal((await it.window.view(`room/${room}`)).steps[0]!.state, "waiting", "not before their own yes")
  await it.window.ask("vote", { room, step: asked.step, yes: true })
  await it.window.view(`room/${room}`, r => r.steps[0]!.state === "done")

  const circleView = await it.window.view(`circle/${PRACTICE}`)
  assert.deepEqual([circleView!.name, circleView!.people.length, circleView!.invites], ["Practice", 4, []])
  assert.ok((await it.window.view("circles")).some(c => c.id === PRACTICE))
  // trying again while it is on leads to the same room
  assert.deepEqual(await it.window.ask("tryRoom", {}), { circle, room })
  // nobody real gets in
  await assert.rejects(it.window.ask("invite", { circle: PRACTICE }), /Practice/)
  // and removing it leaves nothing
  await it.window.ask("circle", { id: PRACTICE, leave: true })
  await it.window.view("circles", all => !all.some(c => c.id === PRACTICE))
  await assert.rejects(it.window.ask("vote", { room, step: asked.step, yes: true }))
  assert.ok(!existsSync(join(it.home, "practice")))
  const again = await it.window.ask("tryRoom", {})
  await it.window.view(`room/${again.room}`, r => r.people.every(p => p.state === "in"))
})

test("Practice is still there after a restart, and its friends go on", { timeout: 60_000 }, async t => {
  const first = await pact(t)
  const { room } = await first.window.ask("tryRoom", {})
  const asked = (await first.window.view(`room/${room}`, r => r.steps.length)).steps[0]!
  await first.close()
  const back = await pact(t, { home: first.home, name: false })
  await back.window.view(`room/${room}`, r => r.steps.length === 1)
  await back.window.ask("vote", { room, step: asked.step, yes: true })
  await back.window.view(`room/${room}`, r => r.steps[0]!.state === "done")
})

/** A Mac with nothing but its practice friends, and a clock the test holds. */
function held(t: TestContext, people: Script[]) {
  const home = mkdtempSync(join(tmpdir(), "practice-"))
  const waiting: { at: number; done: () => void }[] = []
  let at = 0
  const later = (ms: number, done: () => void) => {
    const one = { at: at + ms, done }
    waiting.push(one)
    return () => { const i = waiting.indexOf(one); if (i >= 0) waiting.splice(i, 1) }
  }
  const practice = openPractice({ home, people, now: Date.now, later, me: () => ({ name: "Ana", avatar: "fire" }), currency: () => "USD" })
  const store = openPrivate(home)
  const rooms = openRooms({ circles: practice.under, private: store, now: Date.now })
  t.after(() => {
    rooms.close()
    practice.close()
    store.close()
    rmSync(home, { recursive: true, force: true })
  })
  /** Lets the friends' waits run out, one after another, until this is so. */
  const run = async <T>(what: () => T, label: string) => {
    const end = Date.now() + 10_000
    for (;;) {
      const got = what()
      if (got) return got
      assert.ok(Date.now() < end, `waited for ${label}`)
      const next = waiting.sort((a, b) => a.at - b.at).shift()
      if (next) { at = next.at; next.done() }
      await new Promise(done => setTimeout(done, 1))
    }
  }
  return { practice, rooms, run }
}

test("twelve run a whole room in under 10 s, with a clock the test holds", { timeout: 30_000 }, async t => {
  const people: Script[] = Array.from({ length: 11 }, (_, i) => ({
    name: `Friend ${i + 1}`, avatar: "water", joins: 1000 + i, ...i === 0 && { buys: true }, answers: () => ({ yes: true, after: 60_000 }),
  }))
  const from = performance.now()
  const s = held(t, people)
  const friends = s.practice.start()
  const { room } = await s.rooms.handlers.openRoom({ circle: PRACTICE, words: "A lamp", people: friends, rule: { by: "all" }, minutes: 60 })
  const view = () => s.rooms.list().find(r => r.id === room)!
  await s.run(() => view().people.every(p => p.state === "in"), "everyone in")
  const step = await s.run(() => view().steps[0], "the question")
  await s.rooms.handlers.vote({ room, step: step.step, yes: true })
  await s.run(() => view().steps[0]!.state === "done", "done")
  assert.equal(Object.keys(view().steps[0]!.answers).length, 12)
  assert.equal(check(s.rooms.record(room).entries()).ok, true)
  t.diagnostic(`a room of 12 took ${Math.round(performance.now() - from)} ms`)
  assert.ok(performance.now() - from < 10_000)
})

test("a friend who says no, or never joins, or leaves, behaves as their script says", { timeout: 30_000 }, async t => {
  const s = held(t, [
    { name: "Mo", avatar: "water", buys: true, answers: () => "never" },
    { name: "Kim", avatar: "grass", answers: () => ({ yes: false, after: 100 }) },
    { name: "Lee", avatar: "fire", joins: "never" },
  ])
  const friends = s.practice.start()
  const { room } = await s.rooms.handlers.openRoom({ circle: PRACTICE, words: "A lamp", people: friends, rule: { by: "all" }, minutes: 60 })
  const view = () => s.rooms.list().find(r => r.id === room)!
  await s.run(() => view().people.filter(p => p.state === "in").length === 3, "two friends in")
  assert.equal(view().people.filter(p => p.state === "asked").length, 1)
  assert.equal(view().steps.length, 0, "Lee may still come, so nothing is asked")
})
