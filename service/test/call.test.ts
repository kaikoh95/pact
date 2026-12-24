// A call with their own Pact: the real service, the real PactVoice and a scripted AI, with sentences sent at the speed
// of speech. A second PactVoice says the person's part. No microphone and no loudspeaker.
// Needs: swift build --package-path mac --product PactVoice
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { test, type TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { start } from "../src/main.ts"
import { readPacket, SOUND, writePacket } from "../src/sound.ts"
import { openVoice } from "../src/voice.ts"
import { folder, openWindow, pretendHands, puppet } from "./scripted.ts"

const program = process.env.PACT_VOICE ?? fileURLToPath(new URL("../../mac/.build/debug/PactVoice", import.meta.url))
// Without the program a call never says "Hi.", and each test would wait for it until its time ran out.
const built = existsSync(program) ? false : "PactVoice isn't built: swift build --package-path mac --product PactVoice"
const wait = (ms: number) => new Promise(done => setTimeout(done, ms))

/** The Opus packets of each sentence, as someone's microphone would send them. */
const said = new Map<string, Uint8Array[]>()
async function sentence(words: string): Promise<Uint8Array[]> {
  const known = said.get(words)
  if (known) return known
  const packets: Uint8Array[] = []
  let done!: () => void, failed!: (error: Error) => void
  const spoken = new Promise<void>((yes, no) => { done = yes; failed = no })
  const voice = openVoice({
    program, samples: () => {}, packet: body => packets.push(body.slice(5)),
    heard: message => { if ("spoken" in message) done(); else if ("failed" in message) failed(new Error(message.failed)) },
  })
  voice.say({ speak: 1, words, language: "en", speed: 1 })
  await spoken
  await voice.close()
  said.set(words, packets)
  return packets
}
/** 20 ms of nothing, as a microphone sends between sentences: Opus's own silent frame. */
const silence = Uint8Array.of(0xf8, 0xff, 0xfe)

async function calling(t: TestContext) {
  const ai = puppet(), hands = pretendHands({}), home = folder(t)
  const service = await start({ home, port: 0, secret: "the-apps-own-secret-32-characters", brains: [ai.brain] })
  const window = await openWindow(service.address, service.code)
  await hands.connect(service.address)
  await window.view("me", me => me.mac.hands)
  await window.ask("ai", { id: ai.brain.id, use: true })
  await window.ask("me", { name: "Ana" })
  // What Pact says, packet by packet, with when each came.
  const came: number[] = []
  window.socket.on("message", (data: Buffer, binary: boolean) => {
    if (binary && data[0] === SOUND && readPacket(data.subarray(1))?.opus.length) came.push(performance.now())
  })
  let number = 0, queue: Uint8Array[] = [], emptied: (() => void) | undefined
  const began = performance.now()
  let sent = 0, stopped = false
  // One packet every 20 ms, by the clock and not by how late a timer is.
  const microphone = async () => {
    while (!stopped) {
      const opus = queue.shift() ?? silence
      window.socket.send(Buffer.concat([Buffer.of(SOUND), writePacket({ voice: 0, number: number++, opus })]))
      if (!queue.length && emptied) { emptied(); emptied = undefined }
      await wait(Math.max(0, began + ++sent * 20 - performance.now()))
    }
  }
  t.after(async () => {
    stopped = true
    window.close()
    await service.close()
    hands.drop()
  })
  const say = async (words: string) => {
    queue = [...await sentence(words)]
    await new Promise<void>(done => { emptied = done })
    return performance.now()
  }
  const call = (ready: (call: NonNullable<import("../src/contract.ts").Views["call"]>) => unknown) => window.view("call", ready)
  const captions = async (from: "you" | "pact", words: RegExp) => call(one => one.captions.some(c => c.who === from && words.test(c.words)))
  const begin = async (job?: string) => {
    await window.ask("call", { ...(job && { job }) })
    void microphone()
    await captions("pact", /^Hi\./)
  }
  /** Waits until Pact has stopped sending sound. */
  const quiet = async () => {
    for (;;) { if (came.length && performance.now() - came.at(-1)! > 1500) return; await wait(100) }
  }
  return { ai, hands, window, service, say, call, captions, begin, came, quiet }
}

test("from nothing: the first sentence starts one job with those words, and the next one steers it", { timeout: 60_000, skip: built }, async t => {
  const it = await calling(t)
  await it.begin()
  await it.quiet()
  await it.say("Find me a desk lamp.")
  await it.captions("pact", /One moment\./)
  await it.ai.running
  assert.equal(it.ai.brain.runs.length, 1)
  assert.equal(it.ai.brain.runs[0]!.wish, "Find me a desk lamp.")
  assert.match(it.ai.brain.runs[0]!.brief, /said this on a call/)
  await it.quiet()
  await it.say("The brass one, please.")
  await it.captions("you", /brass one/)
  await wait(500)
  assert.equal((await it.window.view("history", () => true)).length, 0)
  assert.equal((await it.window.view("now", () => true)).jobs.length, 1)
})

test("stop ends the job, and what it says it did", { timeout: 60_000, skip: built }, async t => {
  const it = await calling(t)
  const { job } = await it.window.ask("ask", { words: "Buy me a desk lamp" })
  await it.begin(job)
  await it.quiet()
  await it.say("Stop.")
  await it.captions("pact", /Stopped\./)
  await it.window.view(`job/${job}`, one => one.state === "stopped")
})

test("a second window takes the call over, and hanging up ends it", { timeout: 60_000, skip: built }, async t => {
  const it = await calling(t)
  await it.begin()
  const other = await openWindow(it.service.address, (await it.window.ask("door", {})).address.split("=")[1]!)
  t.after(() => other.close())
  const { call } = await other.ask("call", {})
  await it.call(one => one.id === call && one.captions.some(c => /moved/.test(c.words)))
  await it.window.ask("hangUp", {}) // the old one has no say any more
  await it.call(one => one.id === call)
  await other.ask("hangUp", {})
  const next = await other.ask("call", {})
  assert.notEqual(next.call, call, "that one has ended: this is a new one")
})
