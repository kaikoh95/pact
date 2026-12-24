// What a call does with what was said, with turns and a PactVoice that are told and not heard: no sound, no clock.
import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { openCalls } from "../src/call.ts"
import type { Call, Job, Question } from "../src/contract.ts"
import { openRoomCalls, type RoomSaid } from "../src/room-call.ts"
import type { Turn } from "../src/turns.ts"
import { openViews } from "../src/views.ts"
import { CANT_HEAR, type FromVoice, type ToVoice } from "../src/voice.ts"

const question: Question = { id: "q1", job: "j1", jobTitle: "Desk lamp", kind: "yes", title: "Pay $18.00?", lines: ["lamps.example"], yes: "Pay", no: "Not now", at: 0, parts: { sum: "$18.00", place: 0 } }
const job = (questions: Question[]): Job => ({
  id: "j1", title: "Desk lamp", line: "Going to checkout", state: questions.length ? "asking" : "working", started: 0, wish: "Buy a desk lamp", ai: "Claude Code", control: "pact",
  plan: [], steps: [], chat: [], questions, recordings: [], why: [], labels: { allowed: "enforced", happened: "claimed" }, proof: { entries: 0, ok: true },
})

function calling(t: TestContext, o: { room?: boolean; covers?: boolean } = {}) {
  const views = openViews()
  let now = 1_000_000, seen: Job | null = job([])
  views.provide("job/", () => seen)
  const told: ToVoice[] = [], spoke: string[] = [], yeses: string[] = [], toRoom: RoomSaid[] = []
  const waits: { at: number; done: () => void }[] = []
  let turn!: (turn: Turn) => void
  let voice!: { heard(message: FromVoice): void; packet(body: Uint8Array): void }
  const rooms = openRoomCalls({
    now: () => now,
    net: { room: () => ({ people: [{ id: "ana", name: "Ana", in: true }, { id: "ben", name: "Ben", in: true }], me: "ben" }), tell: (_, __, said) => void toRoom.push(said), sound: () => {}, cut: () => {} },
  })
  const calls = openCalls({
    views, now: () => now, model: "", rooms,
    later: (ms, done) => { const one = { at: now + ms, done }; waits.push(one); return () => { const at = waits.indexOf(one); if (at >= 0) waits.splice(at, 1) } },
    turns: listener => { turn = listener.turn; return { hear: () => {}, words: () => {}, press: () => {}, close: () => {} } },
    voice: listener => { voice = listener; return { pid: undefined, say: message => void told.push(message), packet: () => {}, hear: () => {}, close: async () => {} } },
    jobs: { handlers: {} as never, spoke: async (_, words) => void spoke.push(words), typing: () => false },
    spoken: { covers: () => o.covers ?? false, yes: async id => void yeses.push(id), pick: () => 0 },
  })
  t.after(async () => { await calls.close(); views.close() })
  const window = calls.window("mac", { call: () => {}, speak: () => {}, listen: () => {} })
  let call: Call = null
  t.after(views.watch("call", 0, (_, value) => { call = value as Call }))
  const settled = () => new Promise<void>(done => setTimeout(done, 5))
  /** Time goes on, and whatever was waiting for it happens. */
  const pass = async (ms: number) => {
    now += ms
    for (const one of waits.filter(wait => wait.at <= now).sort((a, b) => a.at - b.at)) { if (waits.includes(one)) { waits.splice(waits.indexOf(one), 1); one.done() } }
    await settled()
  }
  /** Pact finishes the sentence it is saying: one packet of it, and its end. */
  const finish = async () => {
    const said = told.findLast(one => "speak" in one) as { speak: number; words: string }
    voice.packet(new Uint8Array(8))
    voice.heard({ spoken: said.speak })
    await pass(1100)
    return said.words
  }
  /** The person says one sentence, and stops. */
  const say = async (words: string) => {
    turn({ began: 1 })
    await pass(600)
    turn({ paused: [1] })
    voice.heard({ heard: 1, words })
    await settled()
    turn({ done: [1] })
    await settled()
  }
  const show = async (questions: Question[]) => { seen = job(questions); views.changed("job/j1"); await settled(); await pass(1100) }
  return { window, voice: () => voice, told, spoke, yeses, toRoom, call: () => call!, pass, finish, say, show, settled, speaks: () => told.filter(one => "speak" in one).map(one => (one as { words: string }).words) }
}

test("without ears and mouth the call goes on with words on the screen", async t => {
  const it = calling(t)
  await it.window.call({})
  it.voice().heard({ failed: CANT_HEAR })
  await it.settled()
  assert.equal(it.call().state, "listening")
  assert.equal(it.call().note, CANT_HEAR)
  assert.deepEqual(it.call().captions.map(one => one.words), ["Hi. What can I do for you?"])
  assert.deepEqual(it.speaks(), [], "nothing is asked of a voice that isn't there")
})

test("the right word before the question was read to its end doesn't count", async t => {
  const it = calling(t, { covers: true })
  await it.window.call({ job: "j1" })
  it.voice().heard({ ready: true })
  await it.finish()
  await it.show([question])
  assert.match(it.speaks().at(-1)!, /eighteen dollars.*yes, river/i)
  assert.deepEqual(it.call().word, { question: "q1", word: "river" })
  await it.say("Yes, river.") // Pact is still reading it: this is a recording, or someone who knew
  await it.pass(3000)
  assert.deepEqual(it.yeses, [])
  assert.match(it.speaks().at(-1)!, /Please press Pay on your Mac/)
})

test("a yes out loud after the question's end is shown, then counts. Not now within the two seconds takes it back", async t => {
  const it = calling(t, { covers: true })
  await it.window.call({ job: "j1" })
  it.voice().heard({ ready: true })
  await it.finish()
  await it.show([question])
  await it.finish()
  await it.say("Yes, river.")
  assert.equal(it.call().heard?.question, "q1")
  assert.deepEqual(it.yeses, [], "not yet")
  await it.window.onCall({ notNow: true })
  await it.pass(3000)
  assert.deepEqual(it.yeses, [])

  await it.show([])
  await it.show([{ ...question, id: "q2" }])
  await it.finish()
  assert.deepEqual(it.call().word, { question: "q2", word: "mountain" }, "another question has another word")
  await it.say("Yes, river.")
  await it.pass(3000)
  assert.deepEqual(it.yeses, [], "the old word")
  await it.say("Yes, mountain.")
  await it.pass(2100)
  assert.deepEqual(it.yeses, ["q2"])
})

test("with the setting off a question has no word, and yes with a word is a press", async t => {
  const it = calling(t)
  await it.window.call({ job: "j1" })
  it.voice().heard({ ready: true })
  await it.finish()
  await it.show([question])
  assert.match(it.speaks().at(-1)!, /Press Pay on your Mac/)
  assert.equal(it.call().word, undefined)
  await it.finish()
  await it.say("Yes, river.")
  await it.pass(3000)
  assert.deepEqual(it.yeses, [])
})

test("in a room, what they say goes to nobody's AI unless they talk to their Pact, and a spoken yes has no word", async t => {
  const it = calling(t, { covers: true })
  await it.window.call({ job: "j1", room: "r1" })
  it.voice().heard({ ready: true })
  await it.pass(2000)
  await it.finish()
  assert.deepEqual(it.call().people?.map(one => [one.name, one.on, one.voice, one.pact]), [["Ana", false, 1, 2], ["Ben", true, 3, 4]])
  await it.say("Buy the blue one.")
  assert.deepEqual(it.spoke, [], "0 AIs are told")
  assert.ok(it.toRoom.some(said => "callSaid" in said && said.callSaid.words === "Buy the blue one." && !said.callSaid.pact), "the others get it as text")
  await it.window.onCall({ talking: true })
  await it.say("Buy the blue one.")
  assert.deepEqual(it.spoke, ["Buy the blue one."], "only Ben's, once")
  await it.show([question])
  assert.equal(it.call().word, undefined, "the room's yes is a press")
})
