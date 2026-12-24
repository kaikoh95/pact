// The service's side of PactVoice, against the real program: swift build --package-path mac --product PactVoice.
// Sound goes in and out as samples and packets. No microphone, no loudspeaker, no download.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import { openVoice, readWav, type FromVoice, type Voices } from "../src/voice.ts"

const program = process.env.PACT_VOICE ?? fileURLToPath(new URL("../../mac/.build/debug/PactVoice", import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), "pact-voice-test-"))
after(() => rmSync(scratch, { recursive: true, force: true }))

// Made once, into a folder of their own, and kept for the next run. They never go into git.
const clips = join(tmpdir(), "pact-voice-clips")
function clip(name: string, voice: string, words: string) {
  const path = join(clips, `${name}.wav`)
  if (!existsSync(path)) {
    mkdirSync(clips, { recursive: true })
    execFileSync("say", ["-v", voice, "-o", `${path}.part.wav`, "--file-format=WAVE", "--data-format=LEI16@16000", words], { timeout: 20_000 })
    renameSync(`${path}.part.wav`, path)
  }
  return readWav(readFileSync(path))
}

// What the trial heard in Samantha saying each of these.
const SENTENCES: [said: string, heard: string][] = [
  ["Find me a brass desk lamp under forty dollars and put it in the basket.", "Find me a brass desk lamp under $40 and put it in the basket."],
  ["What are you doing right now?", "What are you doing right now?"],
  ["Stop.", "Stop."],
  ["Wait a moment.", "Wait a moment."],
  ["How much is it?", "How much is it?"],
  ["The cheaper one, please.", "The cheaper one, please."],
  ["Book the dentist for Tuesday the fourteenth at half past nine.", "The dentist for Tuesday, the 14th, at half past nine."],
  ["No, not that one, the one with the wooden handle.", "No, not that one. The one with the wooden handle."],
  ["Send Sam a message that I will be ten minutes late.", "Send Sam a message that I will be 10 minutes late."],
  ["I'll do it myself.", "I'll do it myself."],
  ["Yes, pay it.", "Yes, pay it."],
  ["Pay thirteen dollars and fifty cents, not fifty dollars.", "Pay $13.50, not $50."],
]

type Got = { at: number; message: FromVoice }
/** A PactVoice with everything it sends written down. */
function open(path = program) {
  const got: Got[] = [], packets: { at: number; body: Uint8Array }[] = [], samples: { voice: number; number: number; samples: Int16Array }[] = []
  const waiting = new Set<() => void>()
  const told = () => { for (const look of waiting) look() }
  const voice = openVoice({
    program: path,
    heard: message => { got.push({ at: performance.now(), message }); told() },
    samples: (who, number, some) => { samples.push({ voice: who, number, samples: some }); told() },
    packet: body => { packets.push({ at: performance.now(), body: body.slice() }); told() },
  })
  /** The first message with this name, from `from` on. */
  const next = <K extends string>(name: K, from = 0, within = 8000) => new Promise<Got & { message: Extract<FromVoice, Record<K, unknown>> }>((done, fail) => {
    const look = () => {
      const found = got.slice(from).find(one => name in one.message)
      if (!found) return false
      clearTimeout(timer)
      waiting.delete(look)
      done(found as Got & { message: Extract<FromVoice, Record<K, unknown>> })
      return true
    }
    const timer = setTimeout(() => { waiting.delete(look); fail(new Error(`no "${name}" within ${within} ms, only ${JSON.stringify(got.slice(from).map(one => one.message)).slice(0, 600)}`)) }, within)
    if (!look()) waiting.add(look)
  })
  const until = async (is: () => boolean, what: string) => {
    for (let i = 0; i < 800 && !is(); i++) await wait(10)
    assert.ok(is(), what)
  }
  return { voice, got, packets, samples, next, until }
}
const wait = (ms: number) => new Promise(done => setTimeout(done, ms))

/** As a microphone would hand it on: 20 ms every 20 ms, and then the quiet that ends a sentence. */
async function play(voice: { hear(samples: Int16Array): void }, sound: Int16Array, quiet = 0.3) {
  const all = new Int16Array(sound.length + quiet * 16_000)
  all.set(sound)
  const began = performance.now()
  for (let at = 0; at < all.length; at += 320) {
    voice.hear(all.subarray(at, at + 320))
    await wait(Math.max(0, began + (at + 320) / 16 - performance.now()))
  }
}

// The plan's times are for a Mac with nothing else to do: asked for by PACT_QUIET=1. Beside other suites each gets
// room, so that only something broken fails.
const within = (ms: number) => process.env.PACT_QUIET ? ms : ms * 6

const built = existsSync(program) ? false : "PactVoice isn't built: swift build --package-path mac --product PactVoice"

describe("the real program", { skip: built }, () => {
  let voices: Voices
  before(async () => {
    const one = open()
    one.voice.say({ languages: true })
    voices = (await one.next("voices")).message.voices
    await one.voice.close()
  })
  const english = () => voices.hears.some(one => one.language === "en" && one.state === "ready") ? false : "this Mac has no English files to hear with"
  const speaks = (language: string) => voices.speaks.some(one => one.language === language && one.voice) ? false : `no voice on this Mac speaks ${language}`

  async function listening(t: { after(f: () => unknown): void }) {
    const one = open()
    t.after(() => one.voice.close())
    one.voice.say({ hear: "en" })
    await one.next("ready")
    return one
  }

  test("says what it can hear and speak", () => {
    assert.ok(voices.hears.length > 5 && voices.hears.every(one => one.by === "mac"))
    assert.equal(voices.speaks.length, voices.hears.length)
  })

  test("says in plain words that a language has to be downloaded first, and doesn't download it", async t => {
    const missing = voices.hears.find(one => one.language === "de" && one.state === "download")
    if (!missing) return t.skip("this Mac has the files for German")
    const one = open()
    t.after(() => one.voice.close())
    one.voice.say({ hear: "de" })
    assert.deepEqual((await one.next("failed")).message, { failed: "This Mac has to download German first." })
    one.voice.say({ languages: true })
    assert.equal((await one.next("voices")).message.voices.hears.find(h => h.language === "de")!.state, "download")
  })

  test("gives a sentence's words within 250 ms of its end", async t => {
    if (english()) return t.skip(english() as string)
    const one = await listening(t), took: number[] = [], wrong: string[] = []
    for (const [i, [said, heard]] of SENTENCES.entries()) {
      await play(one.voice, clip(`sam-${i}`, "Samantha", said))
      const from = one.got.length, asked = performance.now()
      one.voice.say({ end: i + 1 })
      const answer = await one.next("heard", from)
      took.push(Math.round(answer.at - asked))
      assert.equal(answer.message.heard, i + 1)
      if (answer.message.words !== heard) wrong.push(`"${answer.message.words}" for "${heard}"`)
    }
    t.diagnostic(`words after end, ms: ${took.join(" ")}`)
    assert.deepEqual(wrong, [])
    assert.ok(Math.max(...took) <= within(250), `${Math.max(...took)} ms`)
    assert.ok(one.got.some(one => "draft" in one.message), "drafts, to show")
  })

  test("hears two halves of a sentence again as one", async t => {
    if (english()) return t.skip(english() as string)
    const one = await listening(t), sound = clip("sam-0", "Samantha", SENTENCES[0]![0]), cut = 1.2 * 16_000
    await play(one.voice, sound.subarray(0, cut), 0)
    one.voice.say({ end: 1 })
    await one.next("heard")
    await play(one.voice, sound.subarray(cut))
    let from = one.got.length
    one.voice.say({ end: 2 })
    await one.next("heard", from)
    from = one.got.length
    one.voice.say({ again: [1, 2] })
    assert.deepEqual((await one.next("heard", from)).message, { heard: 2, words: SENTENCES[0]![1] })
  })

  for (const [language, words] of [["en", "Lamp B is six dollars cheaper, so I'm adding that one."], ["zh", "这盏灯便宜六块钱，所以我选这一盏。"], ["de", "Die zweite Lampe ist sechs Euro billiger, deshalb nehme ich sie."]] as const) {
    test(`speaks ${language} within 100 ms and stops within 30`, async t => {
      if (speaks(language)) return t.skip(speaks(language) as string)
      const one = await listening(t)
      one.voice.say({ speak: 0, words: language === "en" ? "Ready." : words.slice(0, 4), language, speed: 1 }) // the voice's files are read
      await one.next("spoken")
      let from = one.got.length
      const packets = one.packets.length, asked = performance.now()
      one.voice.say({ speak: 7, words, language, speed: 1 })
      await one.until(() => one.packets.length >= packets + 10, "packets came")
      const first = one.packets[packets]!.at - asked
      const hushed = performance.now()
      one.voice.say({ hush: true })
      await wait(500)
      const last = one.packets.at(-1)!.at - hushed
      t.diagnostic(`first packet after ${first.toFixed(0)} ms, last one ${Math.max(0, last).toFixed(1)} ms after hush`)
      assert.equal((await one.next("speaking", from)).message.speaking, 7)
      assert.ok(first <= within(100), `${first} ms`)
      assert.ok(last <= within(30), `${last} ms`)
      assert.equal(one.got.slice(from).some(one => "spoken" in one.message), false, "it wasn't said to the end")
    })
  }

  test("what goes out as packets comes back as words, with a lost packet as silence", async t => {
    if (english() || speaks("en")) return t.skip((english() || speaks("en")) as string)
    const one = await listening(t)
    one.voice.say({ speak: 1, words: "How much is it?", language: "en", speed: 1 })
    await one.next("spoken")
    const sent = one.packets.map(packet => packet.body)
    assert.ok(sent.length > 30 && sent.every((body, i) => body[0] === 0 && Buffer.from(body).readUInt32BE(1) === Buffer.from(sent[0]!).readUInt32BE(1) + i))
    for (const [i, body] of sent.entries()) if (i !== 3) one.voice.packet(0, i, body.subarray(5))
    one.voice.packet(0, 2, sent[2]!.subarray(5)) // too late
    await one.until(() => one.samples.reduce((all, s) => all + s.samples.length, 0) >= sent.length * 320, "all of it came back")
    await wait(100)
    assert.equal(one.samples.reduce((all, s) => all + s.samples.length, 0), sent.length * 320)
    assert.deepEqual(one.samples.slice(0, 5).map(s => [s.voice, s.number, s.samples.length]), [[0, 0, 320], [0, 1, 320], [0, 2, 320], [0, 3, 640], [0, 5, 320]])
    for (let i = 0; i < 15; i++) one.voice.hear(new Int16Array(320))
    const from = one.got.length
    one.voice.say({ end: 1 })
    assert.equal((await one.next("heard", from)).message.words, "How much is it?")
  })

  test("keeps a sound file of the call", async t => {
    if (speaks("en")) return t.skip(speaks("en") as string)
    const one = open(), path = join(scratch, "call.m4a")
    t.after(() => one.voice.close())
    const began = Date.now()
    one.voice.say({ record: path })
    one.voice.say({ speak: 1, words: "This call is recorded, on your Mac only.", language: "en", speed: 1 })
    await one.next("spoken")
    one.voice.say({ recordEnd: true })
    const { recorded } = (await one.next("recorded")).message
    assert.ok(recorded.seconds > 1.5 && recorded.seconds < 6, `${recorded.seconds} s`)
    assert.ok(Math.abs(recorded.started - began) < 2000)
    assert.equal(recorded.bytes, statSync(path).size)
    assert.equal(statSync(path).mode & 0o777, 0o600)
  })

  /** What can be read of a sound file, as samples. */
  function kept(path: string) {
    execFileSync("afconvert", ["-f", "WAVE", "-d", "LEI16@16000", path, `${path}.wav`], { timeout: 20_000, stdio: "pipe" })
    return readWav(readFileSync(`${path}.wav`))
  }
  /** How many of these seconds have something to hear in them. */
  const sounding = (sound: Int16Array, seconds: number) =>
    Array.from({ length: seconds }, (_, at) => sound.subarray(at * 16_000, (at + 1) * 16_000).some(one => Math.abs(one) > 500)).filter(Boolean).length

  for (const after of [5, 20]) {
    test(`is still there up to its last 2 seconds after a kill -9 at ${after} seconds`, async t => {
      if (speaks("en")) return t.skip(speaks("en") as string)
      // What Pact says is the sound to send back, as somebody's packets.
      const mouth = open()
      t.after(() => mouth.voice.close())
      mouth.voice.say({ speak: 1, words: "One, two, three, four, five, six, seven, eight, nine, ten, eleven, twelve.", language: "en", speed: 1 })
      await mouth.next("spoken", 0, 20_000)
      const sent = mouth.packets.map(one => one.body.subarray(5))

      const one = open(), path = join(scratch, `killed-at-${after}.m4a`)
      t.after(() => one.voice.close())
      one.voice.say({ languages: true })
      await one.next("voices")
      one.voice.say({ record: path })
      const began = performance.now()
      for (let number = 0; performance.now() - began < after * 1000; number++) {
        one.voice.packet(1, number, sent[number % sent.length]!)
        await wait(Math.max(0, began + (number + 1) * 20 - performance.now()))
      }
      const gone = (performance.now() - began) / 1000
      process.kill(one.voice.pid!, "SIGKILL")
      const sound = kept(path), seconds = sound.length / 16_000
      t.diagnostic(`killed at ${gone.toFixed(2)} s, ${seconds.toFixed(2)} s can be read`)
      assert.ok(seconds >= gone - 2, `${seconds} s of ${gone} s`)
      assert.ok(sounding(sound, Math.floor(seconds)) >= Math.floor(seconds) - 1, "it is the sound that was sent")
      assert.equal(statSync(path).mode & 0o777, 0o600)
    })
  }

  test("has what Pact said in it after a kill -9, when nothing came after", async t => {
    if (speaks("en")) return t.skip(speaks("en") as string)
    const one = open(), path = join(scratch, "killed-in-the-quiet.m4a")
    t.after(() => one.voice.close())
    one.voice.say({ record: path })
    one.voice.say({ speak: 1, words: "This call is recorded, on your Mac only.", language: "en", speed: 1 })
    await one.next("spoken")
    await wait(6000)
    process.kill(one.voice.pid!, "SIGKILL")
    const sound = kept(path)
    assert.ok(sound.length >= 3.5 * 16_000, `${sound.length / 16_000} s`)
    assert.ok(sounding(sound, 2) === 2)
  })

  test("that ends in the middle of a sentence is started again, and says it again", async t => {
    if (speaks("en")) return t.skip(speaks("en") as string)
    const one = await listening(t)
    one.voice.say({ speak: 3, words: "I'm comparing three lamps, and the second one is six dollars cheaper.", language: "en", speed: 1 })
    await one.until(() => one.packets.length >= 3, "it began")
    const from = one.got.length, ended = performance.now(), old = one.voice.pid!
    process.kill(old, "SIGKILL")
    const ready = await one.next("ready", from)
    assert.ok(ready.at - ended < within(2000), `${ready.at - ended} ms`)
    assert.notEqual(one.voice.pid, old)
    assert.equal((await one.next("speaking", from)).message.speaking, 3)
    await one.next("spoken", from)
    t.diagnostic(`ready again after ${(ready.at - ended).toFixed(0)} ms`)
  })
})

test("after three ends in a minute it says that Pact can't hear, and stays off", async () => {
  const fake = join(scratch, "ends"), count = join(scratch, "starts")
  writeFileSync(fake, `#!/bin/sh\necho . >> '${count}'\nexit 1\n`)
  chmodSync(fake, 0o755)
  const one = open(fake)
  assert.deepEqual((await one.next("failed")).message, { failed: "Pact can't hear right now. You can type." })
  one.voice.say({ languages: true })
  await wait(300)
  assert.equal(readFileSync(count, "utf8").trim().split("\n").length, 3)
  await one.voice.close()
})

test("a stretch that was being ended is answered with no words, so that nothing waits for it", async () => {
  const fake = join(scratch, "dies-once"), mark = join(scratch, "died")
  writeFileSync(fake, `#!/bin/sh\nif [ -e '${mark}' ]; then exec cat >/dev/null; fi\n: > '${mark}'\nsleep 0.3\nexit 1\n`)
  chmodSync(fake, 0o755)
  const one = open(fake)
  one.voice.say({ end: 4 })
  assert.deepEqual((await one.next("heard")).message, { heard: 4, words: "" })
  await one.voice.close()
})

test("reads a sound file's samples, whatever else is in it", () => {
  const head = (name: string, size: number) => { const b = Buffer.alloc(8); b.write(name); b.writeUInt32LE(size, 4); return b }
  const data = Buffer.from(Int16Array.from([1, -2, 3]).buffer)
  const file = Buffer.concat([head("RIFF", 0), Buffer.from("WAVE"), head("junk", 3), Buffer.alloc(4), head("data", data.length), data])
  assert.deepEqual([...readWav(file)], [1, -2, 3])
})
