import assert from "node:assert/strict"
import { test } from "node:test"
import { openMacNews } from "../src/mac-news.ts"

test("a Mac notice names the room and who wrote, or the promise, opens its page, and a question is told of once", () => {
  let at = 1000, changes = 0
  const news = openMacNews({ now: () => at, changed: () => changes++ })
  news.room({ circle: "abc", room: "Trip  to Rome", by: ["Ben", "Ana", "Kim"], job: false })
  news.promise({ title: "Watch the fare" })
  news.asks([{ id: "q1", job: "j1" }])
  news.asks([{ id: "q1", job: "j1" }])
  assert.deepEqual(news.view().list.map(({ id: _, ...one }) => one), [
    { title: "Trip to Rome", body: "Ben and 2 others wrote", thread: "room-abc", go: "/circles/abc", here: ["/circles/abc"] },
    { title: "Your Pact has news on a promise", body: "Watch the fare", thread: "promises", go: "/promises", here: ["/promises"] },
    { title: "Pact needs you", thread: "needs", go: "/job/j1", here: ["/", "/job/j1"] },
  ])
  assert.equal(changes, 3)
  assert.equal(new Set(news.view().list.map(one => one.id)).size, 3)
  at += 61_000
  assert.deepEqual(news.view().list, [], "the app has read them long since")
})
