import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { openCalls, type Ear } from "../src/call.ts"
import { answered, type ForPact, type Heard } from "../src/for-pact.ts"
import { alone, readPacket, unbundle, writePacket } from "../src/sound.ts"
import type { FromVoice, ToVoice } from "../src/voice.ts"
import { vowel } from "./vowel.ts"

const STEP = 320 // 20 ms at 16,000 a second
function call(t: TestContext, early = 0, forPact?: (heard: Heard) => Promise<ForPact | undefined>) {
  let now = 1_000_000
  let view: () => unknown = () => null
  let watched: (v: number, job: unknown) => void = () => {}
  const timers = new Set<{ at: number; done(): void }>()
  const said: ToVoice[] = [], spoke: string[] = [], numbers: number[] = []
  let sounds!: (body: Uint8Array) => void
  let heard!: (message: FromVoice) => void, samples!: (voice: number, number: number, samples: Int16Array) => void, at = 0
  const calls = openCalls({
    ...(forPact && { forPact: { warm() {}, ask: forPact } }),
    jobs: { handlers: {} as never, typing: () => false, spoke: async (_, words) => void spoke.push(words) },
    views: { provide(_: string, get: () => unknown) { view = get }, changed() {}, watch: (_: string, __: number, tell: typeof watched) => ((watched = tell), () => {}) } as never,
    voice: (listener) => {
      heard = listener.heard
      samples = listener.samples
      sounds = listener.packet
      return { say: (message) => void said.push(message), packet(voice, number, opus) { numbers.push(number); samples(voice, number, opus[0] ? vowel.slice(at, at += STEP) : new Int16Array(STEP)); if (at + STEP > vowel.length) at = 0 }, close: async () => {} }
    },
    model: fileURLToPath(new URL("../models/silero_vad.int8.onnx", import.meta.url)),
    now: () => now,
    later(ms, done) { const one = { at: now + Math.max(ms > 0 ? 1 : 0, ms - early), done }; timers.add(one); return () => void timers.delete(one) },
  })
  t.after(() => calls.close())
  const phone = (who = "phone") => {
    const ear: Ear & { take(packet: Uint8Array): void } = { call() {}, speak() {}, take() {}, listen(take) { ear.take = take } }
    const window = calls.window(who, ear)
    let number = 0
    return {
      ...window, gone: () => calls.gone(ear),
      sound(ms: number, voice: boolean) {
        for (let n = 0; n < ms / 20; n++) { ear.take(writePacket({ voice: 0, number: number++, opus: Uint8Array.of(voice ? 1 : 0, 1) })); pass(20) }
      },
    }
  }
  const pass = (ms: number) => {
    const until = now + ms
    for (;;) {
      const next = [...timers].filter((one) => one.at <= until).sort((a, b) => a.at - b.at)[0]
      if (!next) break
      now = Math.max(now, next.at)
      timers.delete(next)
      next.done()
    }
    now = until
  }
  const state = () => view() as { state: string; id: string; talking: boolean; ends?: number; captions: { who: string; words: string; aside?: true }[] } | null
  const job = (state: string) => watched(0, { id: "j", title: "News", state, line: "", chat: [], questions: [], plan: [], steps: [], result: state })
  /** Everything Pact is saying has been said. */
  const spoken = () => {
    for (let n = 0; n < 5; n++) {
      pass(1500)
      const last = said.findLast((one) => "speak" in one)
      if (!last || !("speak" in last)) continue
      sounds(new Uint8Array(6))
      heard({ spoken: last.speak })
    }
  }
  const spokenOnce = () => {
    const last = said.findLast((one) => "speak" in one)!
    sounds(new Uint8Array(6))
    heard({ spoken: (last as { speak: number }).speak })
    pass(1000)
  }
  return { phone, pass, job, spoken, spokenOnce, now: () => now, state, said, spoke, numbers, heard: (message: FromVoice) => heard(message), ends: () => said.flatMap((one) => ("end" in one ? [one.end] : [])) }
}
const settled = () => new Promise((done) => setImmediate(done))

test("letting go in the middle of a word sends what was said", async (t) => {
  const c = call(t), phone = c.phone()
  await phone.call({ hold: true })
  c.heard({ ready: true })
  await phone.onCall({ pressed: true })
  phone.sound(1000, true)
  await phone.onCall({ pressed: false })
  phone.sound(1000, false)
  assert.equal(c.ends().length, 1, "the Mac is asked for the words")
  c.heard({ heard: c.ends()[0]!, words: "Find this news on Reddit" })
  c.pass(1300)
  await settled()
  assert.deepEqual(c.spoke, ["Find this news on Reddit"])
})

test("after a pause while holding, the whole of it is sent and not only the last part", async (t) => {
  const c = call(t), phone = c.phone()
  await phone.call({ hold: true })
  c.heard({ ready: true })
  await phone.onCall({ pressed: true })
  phone.sound(800, true)
  phone.sound(1500, false)
  c.heard({ heard: c.ends()[0]!, words: "Find this" })
  phone.sound(800, true)
  await phone.onCall({ pressed: false })
  phone.sound(1000, false)
  const last = c.ends().at(-1)!
  assert.ok(c.said.some((one) => "again" in one && one.again.length === 2))
  c.heard({ heard: last, words: "news on Reddit" })
  await settled()
  assert.deepEqual(c.spoke, [])
  c.heard({ heard: last, words: "Find this news on Reddit" })
  c.pass(1300)
  await settled()
  assert.deepEqual(c.spoke, ["Find this news on Reddit"])
})

test("the line isn't lost while nobody holds the button, nor while the microphone is muted", async (t) => {
  for (const muted of [false, true]) {
    const c = call(t), phone = c.phone()
    await phone.call({ hold: true })
    c.heard({ ready: true })
    await phone.onCall({ pressed: true })
    phone.sound(200, false)
    await phone.onCall({ pressed: false, ...(muted && { muted }) })
    phone.sound(70_000, false)
    assert.ok(c.state(), "the call is still on")
    assert.notEqual(c.state()!.state, "away")
  }
})

test("a page that comes back goes on with its call, is heard from its first packet, and never starts another", async (t) => {
  const c = call(t), phone = c.phone()
  await phone.call({ hold: true })
  c.heard({ ready: true })
  await phone.onCall({ pressed: true })
  phone.sound(2000, false)
  phone.gone()
  const id = c.state()!.id
  assert.equal(c.state()!.state, "away")
  assert.equal(c.state()!.talking, false, "a line that is gone holds nothing")
  await assert.rejects(c.phone("other").call({ again: id }), "another device doesn't take it by itself")
  const back = c.phone()
  await back.call({ again: id })
  assert.equal(c.state()!.id, id)
  assert.notEqual(c.state()!.state, "away")
  const before = c.numbers.at(-1)!
  await back.onCall({ pressed: true })
  back.sound(200, true)
  assert.ok(c.numbers.slice(-10).every((number) => number > before), "numbers go on growing, or the Mac passes over them as old")
  await back.hangUp()
  await assert.rejects(back.call({ again: id }))
  assert.equal(c.state(), null)
})

test("a packet that brings the one before it gets through a window's own line", () => {
  const opus = new Uint8Array(60).fill(7)
  const got = unbundle(alone(writePacket({ voice: 0, number: 5, opus, before: opus })))
  assert.deepEqual(got.map((one) => readPacket(one)!.number), [5])
  assert.deepEqual([...readPacket(got[0]!)!.opus], [...opus])
  assert.deepEqual(unbundle(alone(new Uint8Array(3))), [])
})

test("a call goes on while its job does, also without a line, and ends a minute after the job is over unless more is said", async (t) => {
  const c = call(t), phone = c.phone()
  await phone.call({ job: "j" })
  c.heard({ ready: true })
  c.job("working")
  phone.sound(400_000, false)
  phone.gone()
  c.pass(400_000)
  assert.ok(c.state(), "only a person ends it while the job goes on")
  const back = c.phone()
  await back.call({ again: c.state()!.id })
  c.spoken()
  back.sound(3000, false)
  assert.equal(c.state()!.ends, undefined)
  c.job("failed")
  c.spoken()
  back.sound(30_000, false)
  const ends = c.state()!.ends!
  assert.ok(ends > c.now() && ends <= c.now() + 60_000)
  c.job("failed")
  assert.equal(c.state()!.ends, ends, "what changes on a job that is over doesn't start it again")
  back.sound(700, true)
  assert.equal(c.state()!.ends, undefined, "more is being said")
  back.sound(3000, false)
  c.heard({ heard: c.ends().at(-1)!, words: "And one more thing" })
  c.pass(1300)
  await settled()
  c.job("working")
  c.spoken()
  back.sound(200_000, false)
  assert.ok(c.state())
  c.job("done")
  c.spoken()
  back.sound(45_000, false)
  assert.ok(c.state())
  back.sound(20_000, false)
  assert.equal(c.state(), null)
})

test("what is said in bursts is sent once, and a stop takes back what wasn't sent yet", async (t) => {
  const c = call(t), phone = c.phone()
  await phone.call({ hold: true })
  c.heard({ ready: true })
  const say = async (words: string) => {
    await phone.onCall({ pressed: true })
    phone.sound(1000, true)
    await phone.onCall({ pressed: false })
    phone.sound(700, false)
    c.heard({ heard: c.ends().at(-1)!, words })
    await settled()
  }
  await say("Find a table")
  await say("for two people")
  await say("near the sea")
  assert.deepEqual(c.spoke, [], "more may come")
  c.pass(1300)
  await settled()
  assert.deepEqual(c.spoke, ["Find a table for two people near the sea"])
  await say("And order a taxi")
  await say("stop")
  c.pass(5000)
  await settled()
  assert.equal(c.spoke.length, 1)
  await say("Tell me the weather")
  await phone.hangUp()
  await settled()
  assert.equal(c.spoke.at(-1), "Tell me the weather", "hanging up doesn't lose it")
})

test("a timer that comes a moment early doesn't leave the call saying that Pact speaks", async (t) => {
  const c = call(t, 1), phone = c.phone()
  await phone.call({})
  c.heard({ ready: true })
  assert.equal(c.state()!.state, "speaking")
  c.spokenOnce()
  assert.equal(c.state()!.state, "listening")
})

test("on an open call only what was said to Pact reaches the job", async (t) => {
  const asked: string[] = []
  let says: ForPact | undefined | "never" = "no"
  const c = call(t, 0, ({ words }) => (asked.push(words), says === "never" ? new Promise(() => {}) : Promise.resolve(says))), phone = c.phone()
  await phone.call({})
  c.heard({ ready: true })
  c.spokenOnce()
  const say = async (words: string) => {
    phone.sound(1000, true)
    phone.sound(2500, false)
    c.heard({ heard: c.ends().at(-1)!, words })
    c.pass(1300)
    for (let n = 0; n < 5; n++) await settled()
  }
  await say("So so so so")
  assert.deepEqual([c.spoke, asked], [[], ["So so so so"]])
  assert.equal(c.state()!.captions.at(-1)!.aside, true, "it is shown as not for Pact")
  assert.equal(c.state()!.state, "listening")

  await say("Pact find a lamp")
  assert.deepEqual([c.spoke, asked.length], [["Pact find a lamp"], 1], "its name needs no asking")
  c.spokenOnce()

  says = "unsure"
  await say("Maybe the blue one")
  assert.equal(c.spoke.length, 1)
  assert.equal(c.state()!.captions.at(-1)!.words, "Was that for me?")
  c.spokenOnce()
  await say("yes")
  assert.equal(c.spoke.at(-1), "Maybe the blue one")
  c.spokenOnce()
  await say("And then she left")
  assert.equal(c.spoke.length, 2, "it doesn't ask about every sentence of a room")

  says = "never"
  await say("Under fifty dollars")
  assert.equal(c.spoke.length, 2)
  c.pass(4000)
  for (let n = 0; n < 5; n++) await settled()
  assert.equal(c.spoke.at(-1), "Under fifty dollars", "no answer in time lets it through")
  c.spokenOnce()

  await say("Only brass ones")
  await say("stop")
  c.pass(5000)
  for (let n = 0; n < 5; n++) await settled()
  assert.equal(c.spoke.length, 3, "stop takes back what is still being asked about")
})

test("the quick model's answer is one word, and anything else says nothing", () => {
  for (const [said, is] of [["yes", "yes"], [" No.", "no"], ['{"for":"unsure"}', "unsure"], ["I can't tell", undefined], ["", undefined], [undefined, undefined]] as const) assert.equal(answered(said), is)
})
