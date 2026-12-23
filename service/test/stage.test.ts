import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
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

async function adding(t: TestContext) {
  const ai = puppet()
  const hands = pretendHands({ "https://a.example": () => ({ title: "A", controls: [control("button", "Add to basket", { at: [80, 60, 160, 30] }), control("button", "Help", { at: [10, 10, 80, 30] })], words: [] }) })
  const s = await pact(t, { brains: [ai.brain], hands })
  const { job } = await s.window.ask("ask", { words: "a" })
  const got = await ai.call("open", { address: "https://a.example", say: "Opening A" })
  await s.window.view("stage", stage => stage)
  return { s, ai, hands, job, got, page: hands.windows.get(1)!, add: () => ai.call("press", { number: number(got, 'button "Add to basket"'), say: "Adding it", why: "It's cheaper" }) }
}

test("the avatar stays beside what it used while that is there, wherever it is by then, and goes home when it isn't", async t => {
  const { s, hands, page, add } = await adding(t)
  hands.on("press", (_, usual) => { page.controls[0]!.at = [80, 360, 160, 30]; return usual() })
  await add()
  assert.deepEqual((await s.window.view("stage", stage => stage?.avatar.spot?.[1] !== 0.1)).avatar.spot, [0.1, 0.6, 0.2, 0.05])
  hands.on("press", (_, usual) => { page.controls.shift(); return usual() }) // as when a press leads to another page
  await add()
  const gone = await s.window.view("stage", stage => stage?.avatar.at === "home")
  assert.deepEqual([gone.avatar.spot, gone.avatar.mood], [undefined, "working"])
})

test("what was pressed isn't outlined any more, as soon as the hands have pressed it", async t => {
  const { s, hands, add, ai, got } = await adding(t)
  assert.equal((await s.window.view("stage")).avatar.used, undefined)
  let look = () => {}
  hands.on("see", async (_, usual) => { if (hands.count("press")) await new Promise<void>(done => { look = done }); return usual() })
  const call = add()
  const pressed = await s.window.view("stage", stage => stage?.avatar.used)
  assert.deepEqual([pressed.avatar.at, pressed.avatar.spot], ["out", [0.1, 0.1, 0.2, 0.05]], "before anything is read again")
  hands.on("see", undefined)
  look()
  await call
  assert.equal((await s.window.view("stage")).avatar.used, true, "nor when it is still there afterwards")
  void ai.call("press", { number: number(got, 'button "Help"'), say: "Asking for help" })
  const next = await s.window.view("stage", stage => stage?.bar?.words === "Asking for help")
  assert.equal(next.avatar.used, undefined)
})

test("the bar says whose turn it is, and what Pact does once they have handed back", async t => {
  const { s, ai, job, add } = await adding(t)
  await add()
  const call = ai.call("hand_over", { what: "card", say: "Enter your card details" })
  assert.deepEqual((await s.window.view("stage", stage => stage?.question)).bar, { words: "Waiting for you" })
  await s.window.ask("take", { job })
  assert.deepEqual((await s.window.view("stage", stage => stage?.control === "you")).bar, { words: "You're in control", why: "Pact can't see your screen" })
  await s.window.ask("back", { job })
  const back = await s.window.view("stage", stage => stage?.control === "pact")
  assert.deepEqual([back.bar, back.line], [{ words: "Having a look" }, "Having a look"])
  await call
  await add()
  assert.equal((await s.window.view("stage")).bar!.words, "Adding it")
})
