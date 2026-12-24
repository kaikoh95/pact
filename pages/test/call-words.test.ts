// What a call's screen says and shows, from its view alone. No browser, no sound and no clock.
import assert from "node:assert/strict"
import { test } from "node:test"
import { announced, callSecond, clock, hearing, keyOf, languageOf, rings, STATE_WORDS, stateWord } from "../src/app/call-words.ts"

test("every state has a word: starting, listening, heard, thinking, speaking, muted, away", () => {
  assert.deepEqual(Object.keys(STATE_WORDS).sort(), ["away", "heard", "listening", "muted", "speaking", "starting", "thinking"])
  for (const words of Object.values(STATE_WORDS)) assert.ok(words.length > 0)
  assert.equal(stateWord({ state: "listening", muted: false }), "Listening")
  assert.equal(stateWord({ state: "speaking", muted: true }), "Muted")
  assert.equal(stateWord({ state: "away", muted: true }), "Lost the line. Trying again", "that the line is gone matters more")
})

test("the time of a call", () => {
  assert.equal(clock(0, 134_000), "02:14")
  assert.equal(clock(0, 999), "00:00")
  assert.equal(clock(0, 3_734_000), "1:02:14")
  assert.equal(clock(5000, 0), "00:00", "a clock that is behind shows nothing odd")
})

test("the rings follow the sound, and with reduced motion they stand still: one for listening, two for speaking", () => {
  assert.deepEqual(rings("listening", 0.2, true), { count: 1, scale: 1 })
  assert.deepEqual(rings("speaking", 0.2, true), { count: 2, scale: 1 })
  assert.deepEqual(rings("speaking", 0, false), { count: 2, scale: 1 })
  assert.ok(rings("speaking", 0.1, false).scale > 1)
  assert.equal(rings("speaking", 5, false).scale, 1.35, "never larger than this")
  assert.deepEqual(rings("thinking", 0.3, false), { count: 0, scale: 1 })
  // In 5 seconds of speech nothing moves: whatever the loudness, the rings are the same.
  const seen = new Set(Array.from({ length: 250 }, (_, i) => JSON.stringify(rings("speaking", Math.abs(Math.sin(i)), true))))
  assert.equal(seen.size, 1)
})

test("by keyboard: M mutes, space holds, Escape closes the page. In a box all three are only letters", () => {
  assert.equal(keyOf("m", { typing: false, hold: false }), "mute")
  assert.equal(keyOf("M", { typing: false, hold: false }), "mute")
  assert.equal(keyOf(" ", { typing: false, hold: true }), "hold")
  assert.equal(keyOf(" ", { typing: false, hold: false }), undefined, "without Hold to talk, space is a space")
  assert.equal(keyOf("Escape", { typing: false, hold: false }), "close")
  assert.equal(keyOf("m", { typing: true, hold: true }), undefined)
  assert.equal(keyOf(" ", { typing: true, hold: true }), undefined)
  assert.equal(keyOf("m", { typing: false, hold: false, modified: true }), undefined, "⌘M is the Mac's")
})

test("Pact's own sentences are not announced while it speaks them here, and everything else is", () => {
  const pact = { id: "1", who: "pact", name: "Pact", words: "I'm opening Lamp B.", at: 0 }
  assert.equal(announced(pact, true), "")
  assert.equal(announced(pact, false), "Pact: I'm opening Lamp B.", "on a device without the sound, it is read")
  assert.equal(announced({ ...pact, who: "you", name: "You", words: "Stop." }, true), "You: Stop.")
  assert.equal(announced(undefined, true), "")
})

test("without a language: the page says so before anything is downloaded", () => {
  const hears = [{ language: "en", state: "ready" as const, by: "mac" as const }, { language: "fr", state: "download" as const, by: "mac" as const }, { language: "de", state: "downloading" as const, done: 0.4, by: "mac" as const }]
  assert.deepEqual(hearing({ hears }, "en"), { ok: true })
  assert.deepEqual(hearing({ hears }, "fr"), { download: "Your Mac needs to download French to understand you. Apple doesn’t say how big it is. English takes about 140 MB." })
  assert.deepEqual(hearing({ hears: [{ ...hears[1]!, bytes: 139e6 }] }, "fr"), { download: "Your Mac needs to download French to understand you. It is about 139 MB." })
  assert.equal((hearing({ hears }, "de") as { done: number }).done, 0.4)
  assert.deepEqual(hearing({ hears }, "id"), { cannot: "Pact can’t hear Indonesian yet. You can type, and it can read to you." })
  assert.deepEqual(hearing(undefined, "fr"), { ok: true }, "the Mac hasn't said yet: the call says it")
  assert.equal(languageOf("zh-Hant-TW"), "zh")
  assert.equal(languageOf("EN_us"), "en")
})

test("Replay: a call's sound is where the job's film is, also after a film that began later", () => {
  const call = { started: 100_000, seconds: 120, films: [{ from: 0, started: 90_000, seconds: 30 }, { from: 30, started: 160_000, seconds: 60 }] }
  assert.equal(callSecond(call, 0), undefined, "the call hadn't begun")
  assert.equal(callSecond(call, 10), 0)
  assert.equal(callSecond(call, 25), 15)
  assert.equal(callSecond(call, 30), 60, "the film was paused for 40 seconds: the sound is still beside the right picture")
  assert.equal(callSecond(call, 89), 119)
  assert.equal(callSecond(call, 90), undefined, "the call had ended")
  assert.equal(callSecond({ ...call, films: [] }, 10), undefined)
})
