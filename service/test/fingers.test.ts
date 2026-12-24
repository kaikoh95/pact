// From a finger on the picture, a key of the phone's keyboard or a private field to the Mac's hands. Hands and jobs pretend.
import assert from "node:assert/strict"
import test from "node:test"
import { openFingers } from "../src/fingers.ts"
import type { Hands } from "../src/hands.ts"
import { reachOf } from "../src/reach.ts"

function world(o: { holds?: boolean; answer?: (what: string, details: any) => unknown } = {}) {
  const asked: { do: string; with: any }[] = []
  const hands = {
    async ask(what: string, details: any) {
      asked.push({ do: what, with: details })
      if (what === "windows") return { windows: [{ id: 7, frame: [100, 50, 800, 600] }] }
      return o.answer?.(what, details) ?? { did: true, how: "pointer" }
    },
  } as unknown as Hands
  let holds = o.holds ?? true
  const queues = new Map<string, Promise<unknown>>()
  const fingers = openFingers({ hands, queues, jobs: { window: (job: string) => (job === "lamp" ? 7 : undefined), holds: () => holds } })
  return { fingers, queues, asked, acts: () => asked.filter((one) => one.do !== "windows"), give: (yes: boolean) => { holds = yes } }
}
const touch = (finger: any) => ({ job: "lamp", picture: 3, finger })

test("each finger is what the Mac would do with it, at the same place in the window", async () => {
  const w = world()
  await w.fingers.touch(touch({ tap: [0.5, 0.25] }), 1000)
  await w.fingers.touch(touch({ tap: [0, 1], again: true }), 1000)
  await w.fingers.touch(touch({ hold: [0.1, 0.1] }), 1000)
  await w.fingers.touch(touch({ drag: [0.1, 0.5], to: [0.9, 0.5] }), 1000)
  await w.fingers.touch(touch({ scroll: [0.5, 0.5], by: [0.25, -0.5] }), 1000)
  assert.deepEqual(w.acts(), [
    { do: "point", with: { window: 7, at: [400, 150], seen: 1000 } },
    { do: "point", with: { window: 7, at: [0, 600], again: true, seen: 1000 } },
    { do: "point", with: { window: 7, at: [80, 60], right: true, seen: 1000 } },
    { do: "drag", with: { window: 7, from: [80, 300], to: [720, 300], seen: 1000 } },
    // The hands count both ways in window heights.
    { do: "scroll", with: { window: 7, at: [400, 300], by: [0.3333, -0.5] } },
  ])
})

test("nothing is touched unless they are in control, and a finger that is not a finger is refused", async () => {
  const w = world({ holds: false })
  await assert.rejects(w.fingers.touch(touch({ tap: [0.5, 0.5] }), 1000), /Take over first/)
  await assert.rejects(w.fingers.keys({ job: "lamp", words: "a" }), /Take over first/)
  await assert.rejects(w.fingers.enter({ job: "lamp", what: "card", words: "4000" }), /Take over first/)
  w.give(true)
  for (const finger of [null, {}, { tap: [1.2, 0] }, { tap: ["0", 0] }, { tap: [0, 0], again: 3 }, { drag: [0, 0] }, { scroll: [0, 0], by: [NaN, 0] }])
    await assert.rejects(w.fingers.touch(touch(finger), 1000), /couldn't use that/)
  assert.deepEqual(w.acts(), [])
})

test("a tap on a picture that is no longer true presses nothing and says so", async () => {
  const w = world({ answer: () => ({ did: false, why: "gone" }) })
  await assert.rejects(w.fingers.touch(touch({ tap: [0.5, 0.5] }), 1000), /changed there/)
  const unknown = world()
  await assert.rejects(unknown.fingers.touch(touch({ tap: [0.5, 0.5] }), undefined), /changed there/)
  assert.deepEqual(unknown.acts(), [])
})

test("keys are sent in the order they were typed: deletions, the words, then Return", async () => {
  let release!: () => void
  const first = new Promise<void>((done) => (release = done))
  let n = 0
  const w = world({ answer: async () => { if (!n++) await first; return { did: true, how: "keys" } } })
  const one = w.fingers.keys({ job: "lamp", back: 2, words: "Hi 你好" })
  const two = w.fingers.keys({ job: "lamp", key: "Return" })
  release()
  await Promise.all([one, two])
  assert.deepEqual(w.acts(), [
    { do: "keys", with: { window: 7, keys: "backspace" } },
    { do: "keys", with: { window: 7, keys: "backspace" } },
    { do: "type", with: { window: 7, words: "Hi 你好" } },
    { do: "keys", with: { window: 7, keys: "return" } },
  ])
})

test("what is private goes only to the hands, marked secret, and no words of it come back", async () => {
  const w = world()
  await w.fingers.enter({ job: "lamp", what: "card", words: "4000 0000 0000 0002" })
  const [one] = w.acts()
  assert.equal(one!.do, "type")
  assert.equal(one!.with.secret, true)
  assert.ok(one!.with.blank.length > 0)
  for (const answer of [() => { throw new Error("4000 0000 0000 0002 refused") }, () => ({ did: false, why: "secret" })]) {
    const refused = world({ answer })
    await assert.rejects(refused.fingers.enter({ job: "lamp", what: "card", words: "4000 0000 0000 0002" }), (error: Error) => !error.message.includes("4000") && /private field/.test(error.message))
  }
})

test("a friend or a second is refused what is private before its words are read", () => {
  for (const what of ["friend", "second"] as const) {
    const unread = { job: "lamp", get words(): string { throw new Error("read") } }
    assert.equal(reachOf({ id: "b", name: "Ben", what, here: true, seen: 0 }).may("enter", unread), false)
  }
})

test("a job's line is forgotten when its last one is done", async () => {
  const w = world()
  const both = [w.fingers.touch(touch({ tap: [0.5, 0.5] }), 1000), w.fingers.keys({ job: "lamp", words: "a" })]
  assert.equal(w.queues.size, 1)
  await Promise.all(both)
  await assert.rejects(w.fingers.keys({ job: "other", words: "a" }), /no window/)
  await new Promise((done) => setImmediate(done))
  assert.equal(w.queues.size, 0)
})

test("scrolls that wait are added up to one, and what comes after them goes after them", async () => {
  let go: () => void = () => {}
  const held = new Promise<void>((done) => (go = done))
  const w = world({ answer: (what) => (what === "scroll" ? held.then(() => ({ did: true })) : { did: true }) })
  const scroll = (by: number, at = 0.5) => w.fingers.touch(touch({ scroll: [at, 0.5], by: [0, by] }), undefined)
  const first = scroll(0.125)
  await new Promise((done) => setImmediate(done)) // it is under way
  const all = [first, scroll(0.125), scroll(0.25), scroll(0.5), w.fingers.touch(touch({ tap: [0.5, 0.5] }), 1000), scroll(0.0625), scroll(0.125, 0.2), w.fingers.keys({ job: "lamp", words: "a" }), scroll(0.25, 0.2)]
  go()
  await Promise.all(all)
  assert.deepEqual(w.acts().map((one) => (one.do === "scroll" ? [one.with.at[0], one.with.by[1]] : one.do)), [
    [400, 0.125], [400, 0.875], "point", [400, 0.0625], [160, 0.125], "type", [160, 0.25],
  ])
})
