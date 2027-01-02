import assert from "node:assert/strict"
import { test } from "node:test"
import { chatOf, directed, linesOf, weaving, type CallLine } from "../src/weave.ts"

const S = 1000
const said: CallLine[] = [
  { who: "You", words: "Book the gym", at: 2 * S }, { who: "Pact", words: "One moment.", at: 5 * S }, { who: "Pact", words: "The gym is booked.", at: 29 * S },
  { who: "You", words: "Find the latest news", at: 40 * S }, { who: "Pact", words: "One moment.", at: 44 * S }, { who: "Pact", words: "Here is the news.", at: 82 * S },
  { who: "You", words: "Thanks. Now the weather", at: 100 * S },
]
const call = { file: "call.m4a", started: 0, seconds: 120, lines: said }

test("a job has the words that began it and those that told its end, and none of another job's on the same call", () => {
  assert.deepEqual(linesOf(said, { started: 43 * S, ended: 80 * S }).map(one => one.at / S), [40, 44, 82])
  assert.deepEqual(linesOf(said, { started: 43 * S }).map(one => one.at / S), [40, 44, 82, 100], "it still goes on")
  assert.deepEqual(linesOf([], { started: 0 }), [])
})

test("one video: the words, then the films, then the words after them, each with the call's sound of that moment", () => {
  const woven = weaving([{ file: "b.mp4", started: 65 * S, seconds: 15 }, { file: "a.mp4", started: 46 * S, seconds: 10 }], [call], { started: 43 * S, ended: 80 * S })
  assert.deepEqual(woven.pieces.map(one => "film" in one ? one.film : one.scenes.map(scene => scene.words).join(" / ")), ["Find the latest news / One moment.", "a.mp4", "b.mp4", "Here is the news."])
  let at = 0
  for (const piece of woven.pieces) {
    assert.ok(Math.abs(piece.at - at) < 1e-9, "one right after the other")
    at += piece.seconds
  }
  assert.equal(woven.seconds, at)
  assert.deepEqual(woven.films.map(one => [one.file, one.at]), [["a.mp4", woven.pieces[1]!.at], ["b.mp4", woven.pieces[2]!.at]])
  const inFilm = woven.calls.find(one => one.at === woven.pieces[1]!.at)!
  assert.deepEqual([inFilm.from, inFilm.seconds], [46, 10], "under a film goes what was said while it was made")
  assert.ok(woven.calls.every(one => one.from >= 0 && one.from + one.seconds <= 120))
})

test("films alone stay films alone, and an older call without its words only gives its sound", () => {
  const films = [{ file: "a.mp4", started: 46 * S, seconds: 10 }]
  assert.deepEqual(weaving(films, [], { started: 43 * S }).pieces.length, 1)
  const old = weaving(films, [{ file: "call.m4a", started: 0, seconds: 50 }], { started: 43 * S })
  assert.equal(old.pieces.length, 1)
  assert.deepEqual(old.calls, [{ file: "call.m4a", at: 0, from: 46, seconds: 4 }])
})

test("the job's one video: an opening, the way to the Mac, its films, what came of it and an end, one right after the other", () => {
  const film = { file: "a.mp4", started: 46 * S, seconds: 10 }
  const whats = (one: ReturnType<typeof directed>) => one.scenes.map(scene => scene.what)
  const typed = directed(weaving([film], [], { started: 43 * S }), { asked: "Find the news", result: "Here it is." })
  assert.deepEqual(whats(typed), ["typed", "reach", "film", "result", "end"])
  assert.deepEqual(whats(directed(weaving([film], [], { started: 43 * S }), { asked: "Find the news" })), ["typed", "reach", "film", "end"], "nothing to tell")
  const spoken = directed(weaving([film], [call], { started: 43 * S, ended: 80 * S }), { asked: "Find the news", result: "Here it is." })
  assert.deepEqual(whats(spoken), ["said", "reach", "film", "said", "result", "end"].filter((_, i) => i !== 3))
  for (const one of [typed, spoken]) {
    let at = 0
    for (const scene of one.scenes) { assert.ok(Math.abs(scene.at - at) < 1e-9); at += scene.seconds }
    assert.equal(one.seconds, at)
    const shown = one.scenes.find(scene => scene.what === "film")!
    assert.deepEqual(one.films, [{ file: "a.mp4", at: shown.at, from: 0, seconds: 10 }], "a film keeps its own sound")
    assert.ok(one.calls.every(part => part.at + part.seconds <= one.seconds))
  }
})

const films = [{ file: "a.mp4", started: 10 * S, seconds: 10 }, { file: "b.mp4", started: 60 * S, seconds: 10 }]
const made = (messages: Parameters<typeof chatOf>[0], calls: Parameters<typeof chatOf>[1] = [], job = { started: 5 * S, ended: 70 * S }) => {
  const chat = chatOf(messages, calls, job), all = directed(weaving(films, calls, job, chat), { asked: "Find a lamp", result: "Here it is.", chat })
  return { ...all, whats: all.scenes.map(one => one.what), shown: all.scenes.filter(one => one.what === "film").map(one => one.at) }
}

test("what is typed after the way to the Mac is a chat beside the films: during one at its moment, between two in a time of its own", () => {
  const { chat, whats, shown, scenes } = made([
    { from: "you", words: "Only brass", at: 14 * S, about: "steer" }, { from: "pact", words: "That one is sold.", at: 16 * S },
    { from: "you", words: "Under fifty", at: 30 * S, about: "steer" }, { from: "pact", words: "Here it is.", at: 70 * S, about: "result" },
  ])
  assert.deepEqual(whats, ["typed", "reach", "film", "said", "film", "result", "end"])
  assert.deepEqual(chat!.map(one => [one.who, one.words, one.at]), [
    ["you", "Find a lamp", 0], ["you", "Only brass", shown[0]! + 4], ["pact", "That one is sold.", shown[0]! + 6], ["you", "Under fifty", scenes[3]!.at],
  ])
  assert.ok(chat![1]!.long > 0 && chat![3]!.long < scenes[3]!.seconds, "it is written, and stands a moment before the next film")
  assert.equal(shown[1], scenes[3]!.at + scenes[3]!.seconds)
})

test("what is said while a film runs is in the chat once, though the job's messages hold it too", () => {
  const call = { file: "call.m4a", started: 8 * S, seconds: 40, lines: [{ who: "You", words: "Only brass", at: 12 * S }, { who: "Pact", words: "Brass it is.", at: 15 * S }, { who: "You", words: "Under fifty", at: 30 * S }] }
  const { chat, whats, shown, calls } = made([
    { from: "you", words: "Only brass", at: 14 * S, about: "steer", spoken: true }, { from: "pact", words: "Brass  it is.", at: 14.5 * S }, { from: "you", words: "Under fifty", at: 32 * S, about: "steer", spoken: true },
  ], [call])
  assert.deepEqual(chat!.map(one => [one.words, one.typed]), [["Find a lamp", true], ["Only brass", undefined], ["Brass it is.", undefined], ["Under fifty", undefined]])
  assert.deepEqual([chat![1]!.at, chat![2]!.at], [shown[0]! + 2, shown[0]! + 5])
  const between = calls.find(one => one.from + 8 > 25)!
  assert.ok(whats.join().includes("film,said,film") && Math.abs(chat![3]!.at - between.at - (30 - 8 - between.from)) < 1e-9, "its words come with its sound")
})

test("words said before the films are in the chat from its start, and a spoken message whose call isn't there any more is still shown", () => {
  const call = { file: "call.m4a", started: 0, seconds: 9, lines: [{ who: "You", words: "Find a lamp, please", at: 2 * S }] }
  const { chat, whats } = made([{ from: "you", words: "Only brass", at: 15 * S, spoken: true }], [call])
  assert.equal(whats[0], "said")
  assert.deepEqual(chat!.map(one => [one.words, one.at > 0]), [["Find a lamp, please", false], ["Only brass", true]])
})

test("with nothing after the way to the Mac there is no chat", () => {
  assert.equal(made([{ from: "you", words: "Quickly", at: 7 * S }, { from: "pact", words: "Here it is.", at: 69 * S, about: "result" }]).chat, undefined)
  assert.equal(made([]).chat, undefined)
})
