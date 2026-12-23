// When someone begins, pauses and has finished, on speech that the Mac's own voices make into files. Nothing is played
// and no microphone is used.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { openTurns, type Turn } from "../src/turns.ts"

const model = new URL("../models/silero_vad.int8.onnx", import.meta.url).pathname
const RATE = 16_000, FRAME = 512

// ---------- Clips ----------

const folder = join(tmpdir(), "pact-turns-clips")
const voices = ["Samantha", "Daniel", "Rishi"]
const sentences = ["Find me a brass desk lamp under forty dollars and put it in the basket.", "What are you doing right now?", "Stop.", "Wait a moment.", "How much is it?", "The cheaper one, please.",
  "Book the dentist for Tuesday the fourteenth at half past nine.", "No, not that one, the one with the wooden handle.", "Send Sam a message that I will be ten minutes late.", "I'll do it myself.",
  "Yes, pay it.", "Pay thirteen dollars and fifty cents, not fifty dollars."]
const skip = spawnSync("say", ["-v", "?"], { timeout: 20_000, encoding: "utf8" }).stdout?.includes("Samantha") ? false : "this computer has no voices to make the clips with"

/** The samples of what a voice says, made once and kept. */
function clip(voice: string, words: string): Int16Array {
  const file = join(folder, `${voice}-${words.replace(/\W+/g, "-").slice(0, 60)}.wav`)
  if (!existsSync(file)) {
    mkdirSync(folder, { recursive: true })
    const part = `${file}.${process.pid}.wav`
    const made = spawnSync("say", ["-v", voice, "-o", part, "--file-format=WAVE", "--data-format=LEI16@16000", words], { timeout: 30_000 })
    assert.equal(made.status, 0, `say couldn't make “${words}” with ${voice}`)
    renameSync(part, file)
  }
  const bytes = readFileSync(file), at = bytes.indexOf("data") + 8
  return Int16Array.from({ length: (bytes.length - at) >> 1 }, (_, i) => bytes.readInt16LE(at + 2 * i))
}
const loud = (x: number) => Math.abs(x) >= 328
const trimmed = (s: Int16Array) => s.subarray(s.findIndex(loud), s.findLastIndex(loud) + 1)
const silence = (seconds: number) => new Int16Array(Math.round(seconds * RATE))
function joined(...parts: Int16Array[]) {
  const all = new Int16Array(parts.reduce((n, part) => n + part.length, 0))
  let at = 0
  for (const part of parts) { all.set(part, at); at += part.length }
  return all
}

/** Other voices around, as the trial's noise.py makes them, 10 dB under the speaker. */
function among(clips: Int16Array[]) {
  let seed = 4
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const babble = new Float64Array(RATE * 20)
  for (let voice = 0; voice < 8; voice++) {
    let at = 0
    while (at < babble.length) {
      const one = clips[next(clips.length)]!
      for (let i = 0; i < one.length && at < babble.length; i++, at++) babble[at]! += one[i]!
    }
  }
  const rms = (s: ArrayLike<number>) => Math.sqrt(Array.from(s).reduce((n, x) => n + x * x, 0) / s.length)
  const behind = rms(babble.subarray(0, 80_000))
  return (s: Int16Array) => {
    const gain = rms(s.filter(x => Math.abs(x) > 200)) / behind / 10 ** (10 / 20), from = next(babble.length - s.length)
    return Int16Array.from(s, (x, i) => Math.max(-32768, Math.min(32767, x + babble[from + i]! * gain)))
  }
}

// ---------- Listening ----------

/** Gives the sound as it would arrive, and says what turns were told and when, in samples. words: what each stretch is said to hold. */
function listen(sound: Int16Array, o: { words?: (stretch: number) => string | undefined } = {}) {
  const told: { at: number; turn: Turn }[] = []
  let at = 0
  const turns = openTurns({ model, turn: turn => {
    told.push({ at, turn })
    if ("paused" in turn) {
      const words = o.words?.(turn.paused.at(-1)!)
      if (words !== undefined) turns.words(turn.paused.at(-1)!, words)
    }
  } })
  for (let from = 0; from < sound.length; from += FRAME) {
    at = Math.min(sound.length, from + FRAME)
    turns.hear(sound.subarray(from, at))
  }
  turns.close()
  return { told, turns: told.map(one => one.turn) }
}
const at = (values: number[], share: number) => values.toSorted((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))]!

for (const around of [false, true]) {
  test(`36 English clips${around ? " with voices around at 10 dB" : ""}: none missed, and noticed in time`, { skip }, t => {
    const clean = voices.flatMap(voice => sentences.map(words => clip(voice, words)))
    const noisy = among([0, 6, 8].flatMap(i => voices.map(voice => clip(voice, sentences[i]!))))
    const noticed: number[] = [], paused: number[] = []
    let missed = 0
    for (const sound of clean) {
      const lead = RATE / 2, first = sound.findIndex(loud) + lead, last = sound.findLastIndex(loud) + lead
      // as noise.py has it, the voices around are there while the clip is, with silence before and after
      const { told } = listen(joined(silence(0.5), around ? noisy(sound) : sound, silence(1.5)))
      const began = told.find(one => "began" in one.turn), pause = told.findLast(one => "paused" in one.turn)
      if (!began || !pause) { missed++; continue }
      noticed.push((began.at - first) / 16)
      paused.push((pause.at - last) / 16)
    }
    t.diagnostic(`noticed after ${Math.round(at(noticed, 0.5))} / ${Math.round(at(noticed, 0.95))} ms, paused after ${Math.round(at(paused, 0.5))} / ${Math.round(at(paused, 0.95))} ms (half / 95%), missed ${missed}`)
    assert.equal(missed, 0)
    assert.ok(at(noticed, 0.5) <= 200 && at(noticed, 0.95) <= 320, "a voice was noticed too late")
    assert.ok(at(paused, 0.5) <= 450 && at(paused, 0.95) <= 600, "a pause was noticed too late")
  })
}

const halves = () => [trimmed(clip("Samantha", "No, not that one")), trimmed(clip("Samantha", "the one with the wooden handle"))] as const
test("a pause of 600 ms stays within the turn, and one of 1,200 ms ends it", { skip }, () => {
  const [one, two] = halves()
  assert.deepEqual(listen(joined(silence(0.5), one, silence(0.6), two, silence(1.5))).turns, [{ began: 1 }, { paused: [1] }, { began: 2 }, { paused: [1, 2] }, { done: [1, 2] }])
  assert.deepEqual(listen(joined(silence(0.5), one, silence(1.2), two, silence(1.5))).turns, [{ began: 1 }, { paused: [1] }, { done: [1] }, { began: 2 }, { paused: [2] }, { done: [2] }])
})
test("done comes after a second of quiet, counted in the sound and not by a clock", { skip }, () => {
  const [one] = halves(), { told } = listen(joined(silence(0.5), one, silence(2)))
  const done = (told.find(x => "done" in x.turn)!.at - RATE / 2 - one.length) / 16
  assert.ok(done >= 900 && done <= 1250, `${done} ms`)
})
test("a cough of 80 ms gives nothing at all", { skip }, () => {
  const [one] = halves()
  assert.deepEqual(listen(joined(silence(0.5), one.subarray(RATE / 5, RATE / 5 + RATE * 0.08), silence(2))).turns, [])
})
test("a hum is no voice, and music that is taken for one, without words, gives nothing once", { skip }, () => {
  const hum = Int16Array.from({ length: RATE * 10 }, (_, i) => [120, 240, 360, 480, 600].reduce((n, hz, k) => n + 6000 / (k + 1) * Math.sin(2 * Math.PI * hz * i / RATE), 0))
  assert.deepEqual(listen(joined(hum, silence(2))).turns, [])
  const music = clip("Organ", "la la la la la la la la la la la la la la la la")
  assert.deepEqual(listen(joined(music, silence(2)), { words: () => "" }).turns, [{ began: 1 }, { paused: [1] }, { nothing: 1 }])
})
test("words that come after the end still tell that there were none", { skip }, () => {
  const [one] = halves(), told: Turn[] = []
  const turns = openTurns({ model, turn: turn => told.push(turn) })
  turns.hear(joined(silence(0.5), one, silence(2)))
  turns.words(1, " ")
  turns.words(1, "")
  assert.deepEqual(told.slice(-2), [{ done: [1] }, { nothing: 1 }])
  turns.close()
})
test("while the button isn't pressed nothing is heard, and letting go ends the turn at once", { skip }, () => {
  const [one, two] = halves(), told: Turn[] = []
  const turns = openTurns({ model, turn: turn => told.push(turn) })
  turns.press(false)
  turns.hear(joined(silence(0.5), one, silence(2)))
  assert.deepEqual(told, [])
  turns.press(true)
  turns.hear(joined(silence(0.3), one, silence(1.5), two)) // a long think is no end while it is held
  assert.deepEqual(told, [{ began: 1 }, { paused: [1] }, { began: 2 }])
  turns.press(false)
  assert.deepEqual(told.slice(3), [{ done: [1, 2] }])
  turns.hear(joined(one, silence(2)))
  assert.equal(told.length, 4)
  turns.press(true)
  turns.press(false) // nothing was said
  assert.equal(told.length, 4)
  turns.close()
})
test("an hour of sound takes under 30 seconds of processor, and memory doesn't grow", { skip }, t => {
  const [one, two] = halves(), round = joined(one, silence(0.6), two, silence(3))
  let turnsDone = 0
  const turns = openTurns({ model, turn: turn => { if ("done" in turn) { turnsDone++; turns.words(turn.done[0]!, "words") } } })
  const before = process.cpuUsage()
  let early = 0
  for (let heard = 0, i = 0; heard < RATE * 3600; heard += round.length, i++) {
    turns.hear(round)
    if (heard < RATE * 600) early = process.memoryUsage().rss
  }
  const used = process.cpuUsage(before), seconds = (used.user + used.system) / 1e6, grown = (process.memoryUsage().rss - early) / 1e6
  turns.close()
  t.diagnostic(`${seconds.toFixed(1)} s of processor, ${grown.toFixed(0)} MB more after the first ten minutes, ${turnsDone} turns`)
  assert.ok(seconds < 30, `${seconds} s`)
  assert.ok(grown < 50, `${grown} MB`)
  assert.ok(turnsDone > 500)
})
