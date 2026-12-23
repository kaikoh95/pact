import assert from "node:assert/strict"
import { test } from "node:test"
import { control, number, pact, pretendHands, puppet, scripted, type Page } from "./scripted.ts"

const page = (title: string) => (): Page => ({ title, controls: [control("button", "Add to basket", { at: [80, 60, 160, 30] })], words: [] })

test("the layer follows the window that is in front, or else the job that moved last", async t => {
  const ais = [puppet(), puppet()]
  let next = 0
  const brain = scripted(async () => new Promise<string>(() => {}))
  brain.run = given => ais[next++]!.brain.run(given)
  const hands = pretendHands({ "https://a.example": page("A"), "https://b.example": page("B") })
  const s = await pact(t, { brains: [brain], hands })
  assert.equal(await s.window.view("now").then(() => hands.count("stage")), 0)
  const a = await s.window.ask("ask", { words: "a" })
  const b = await s.window.ask("ask", { words: "b" })
  const one = await ais[0]!.call("open", { address: "https://a.example", say: "Opening A" })
  const stage = await s.window.view("stage", st => st?.job === a.job && st.recording)
  assert.deepEqual([stage!.window, stage!.control, stage!.avatar.at, stage!.recording], [1, "pact", "home", true])
  assert.deepEqual(await hands.heard("stage"), { window: 1 })
  await ais[1]!.call("open", { address: "https://b.example", say: "Opening B" })
  await s.window.view("stage", st => st?.job === b.job)
  hands.tell({ told: "front", window: 1 })
  await s.window.view("stage", st => st?.job === a.job)
  await ais[1]!.call("press", { number: 1, say: "Adding it" })
  assert.equal((await s.window.view("stage")).job, a.job, "the one in front stays")
  hands.tell({ told: "front", window: null })
  await s.window.view("stage", st => st?.job === b.job)
  await ais[0]!.call("press", { number: number(one, 'button "Add to basket"'), say: "Adding it", why: "It's cheaper" })
  const moved = await s.window.view("stage", st => st?.job === a.job && st.bar?.words === "Adding it")
  assert.equal(moved!.bar!.why, "It's cheaper")
  assert.deepEqual([moved!.avatar.at, moved!.avatar.mood], ["out", "working"])
  assert.deepEqual(moved!.avatar.spot, [0.1, 0.1, 0.2, 0.05])
  await ais[0]!.call("finish", { result: "Done.", done: true })
  await s.window.view("stage", st => st?.job === b.job)
  await s.window.ask("stop", { job: b.job })
  await s.window.view("job/" + b.job as `job/${string}`, j => j.state === "stopped")
  await new Promise<void>(done => { const look = () => (hands.asked.findLast(one => one.do === "stage")!.with as any).window === null ? done() : void hands.heard("stage", hands.count("stage") + 1).then(look); look() })
})
