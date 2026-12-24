// What a call's screen says and shows, from its view alone. No browser, no sound and no clock.
import assert from "node:assert/strict"
import { test } from "node:test"
import { announced, callSecond, clock, filmSecond, hearing, KEEP_OPEN, keyOf, languageOf, mouth, movedWords, phoneSound, phoneStart, rings, STATE_WORDS, stateWord, TOOK_MICROPHONE } from "../src/app/call-words.ts"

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

test("the mouth follows the loudness of what is played, and with reduced motion it is open or closed", () => {
  assert.equal(mouth(0, false), 0, "silence closes it")
  assert.ok(mouth(0.02, false) > 0 && mouth(0.02, false) < mouth(0.1, false), "louder is wider")
  assert.equal(mouth(3, false), 1, "never wider than open")
  assert.deepEqual([...new Set(Array.from({ length: 250 }, (_, i) => mouth(Math.abs(Math.sin(i)) * 0.3 + 0.01, true)))], [1], "nothing in between")
  assert.equal(mouth(0, true), 0)
})

test("where a job's films are while its call is at a second, and back", () => {
  const call = { started: 100_000, seconds: 60, films: [{ from: 0, started: 110_000, seconds: 20 }, { from: 20, started: 140_000, seconds: 30 }] }
  assert.equal(filmSecond(call, 15), 5)
  assert.equal(filmSecond(call, 45), 25, "in the second film")
  assert.equal(filmSecond(call, 5), undefined, "before the first window opened")
  assert.equal(filmSecond(call, 32), undefined, "between two films")
  assert.equal(callSecond(call, filmSecond(call, 45)!), 45)
})

test("what a device says about a call whose sound isn't on it", () => {
  assert.equal(movedWords("b1", "mac"), "Your call moved to your phone.")
  assert.equal(movedWords("mac", "b1"), "Your call moved to your Mac.")
  assert.equal(movedWords("b1", "b1"), "Your call is still on.", "after the page was loaded again: one press brings it back")
})

test("on a phone: Keep Pact open is said once when the page comes back, and the microphone taken until Go on", () => {
  assert.equal(KEEP_OPEN, "Keep Pact open while you talk.")
  assert.equal(TOOK_MICROPHONE, "Your phone took the microphone")
  let state = phoneSound(phoneStart, "shown")
  assert.ok(!state.keepOpen, "it never went away")
  state = phoneSound(phoneSound(state, "hidden"), "shown")
  assert.ok(state.keepOpen)
  state = phoneSound(state, "read")
  state = phoneSound(phoneSound(state, "hidden"), "shown")
  assert.ok(!state.keepOpen, "once")
  state = phoneSound(state, "taken")
  assert.ok(state.taken)
  assert.ok(!phoneSound(state, "on").taken)
})

test("a Mac with little memory is told what an open model needs, and why a download came to nothing", () => {
  const told = hearing({ hears: [{ language: "de", state: "download", by: "pact", bytes: 488e6, memory: 1200e6, note: "The download didn't finish." }] }, "de")
  assert.ok("download" in told && told.download.includes("about 488 MB") && told.download.includes("about 1.2 GB of memory while you call") && told.download.endsWith("The download didn't finish."))
})
