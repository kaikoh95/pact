import assert from "node:assert/strict"
import { test } from "node:test"
import type { Circle } from "../../service/src/contract.ts"
import { newCount, newLines, pill, roomNews, stillDismissed } from "../src/app/news.ts"

const room = (id: string, name: string, chat?: Circle["chat"]): Circle => ({ id, name, people: [], starter: "a", invites: [], rooms: [], shows: "plain", ...(chat && { chat }) })

test("the circle's list holds one line for each room with something unseen, the newest first", () => {
  const rooms = [
    room("flat", "Flat 4B", { unseen: 1, by: ["Ben"], job: true, at: 100 }),
    room("hikers", "Hikers", { unseen: 2, by: ["Kim Okafor"], at: 300 }),
    room("quiet", "Book club", { unseen: 4, mute: true, by: ["Ana"], at: 400 }),
    room("seen", "Family", { unseen: 0, mute: true }),
    room("none", "Work"),
  ]
  assert.deepEqual(roomNews(rooms, "/"), [
    { circle: "hikers", words: "Kim Okafor wrote in Hikers", lines: 2 },
    { circle: "flat", words: "Ben started a shared job in Flat 4B", lines: 1 },
  ])
  assert.deepEqual(roomNews(rooms, "/circles/hikers").map((one) => one.circle), ["flat"], "the room that is open is not news")
  assert.deepEqual(roomNews(undefined, "/"), [])
  assert.deepEqual(roomNews(null, "/"), [])
})

test("who wrote, in the words of the list", () => {
  const cases: [string[] | undefined, string][] = [
    [undefined, "Someone wrote in Hikers"],
    [["Kim"], "Kim wrote in Hikers"],
    [["Kim", "Ben"], "Kim and Ben wrote in Hikers"],
    [["Kim", "Ben", "Ana", "Li"], "Kim and 3 others wrote in Hikers"],
    [["Maximiliana Featherstonehaugh"], "Maximiliana Featherstone… wrote in Hikers"],
  ]
  for (const [by, words] of cases) assert.equal(roomNews([room("h", "Hikers", { unseen: 1, ...(by && { by }) })], "/")[0]!.words, words)
  assert.equal(newLines(1), "1 new line")
  assert.equal(newLines(3), "3 new lines")
})

test("news is counted on the avatar, and the words under it stay what Pact is doing", () => {
  assert.equal(newCount(0), undefined)
  assert.equal(newCount(1), "1 new")
  assert.equal(newCount(12), "12 new")
  assert.equal(newCount(0, 1), "1 note")
  assert.equal(newCount(2, 3), "5 notes")
  const idle = { line: "Ask Pact", idle: true }, working = { line: "Working on 3 things", idle: false }
  const cases: [{ line: string; idle: boolean }, string | undefined, ReturnType<typeof pill>][] = [
    [idle, undefined, { line: "Ask Pact", quiet: true }],
    [working, undefined, { line: "Working on 3 things", quiet: false }],
    [idle, "On a call", { line: "On a call", quiet: false }],
    [working, "Ben is watching", { line: "Working on 3 things", quiet: false }],
  ]
  for (const [said, lasting, shown] of cases) assert.deepEqual(pill(said, lasting), shown)
})

test("what was dismissed comes back only after it was set right and went wrong again, and an offer never does", () => {
  assert.deepEqual(stillDismissed(["see", "ai", "home"], ["ai"], ["home", "notices"]), ["ai", "home"])
  assert.deepEqual(stillDismissed(["see"], [""], ["home"]), [])
})
