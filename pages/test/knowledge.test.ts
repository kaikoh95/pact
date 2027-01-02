import assert from "node:assert/strict"
import { test } from "node:test"
import type { Like, PromiseLine, RecipeLine } from "../../service/src/contract.ts"
import { grouped, holding, inView, many, placed, ties } from "../src/app/knowledge.ts"

const like = (id: string, more: Partial<Like> = {}) => ({ id, words: id, at: 1, ...more }) as Like

test("everything stands at its place, what was set aside apart, and a recipe for two sites in both", () => {
  const known = grouped({
    likes: [like("a"), like("b", { where: "www.Salon.example", task: "booking" }), like("c", { where: "salon.example", aside: "unused" }), like("d", { where: "Mail", task: "booking" })],
    recipes: [{ id: "r", name: "Cut", about: "", places: ["salon.example", "pay.example"] } as RecipeLine], promises: [{ id: "p", title: "Watch", sentence: "" } as PromiseLine],
  })
  assert.deepEqual(known.places.map((one) => [one.name, many(one)]), [["salon.example", 2], ["Mail", 1], ["pay.example", 1]])
  assert.equal(many(known.everywhere), 2)
  assert.deepEqual(known.aside.map((one) => one.id), ["c"])
  assert.equal(holding(known.places[0]!, "cut")!.recipes.length, 1)
  assert.equal(holding(known.places[0]!, "nothing like it"), undefined)
  assert.equal(holding(known.places[0]!, "salon"), known.places[0])
  assert.ok(ties(known.places).some((line) => line.kind === "task" && line.from === "salon.example" && line.to === "mail"))
  assert.ok(!ties(known.places.slice(0, 1)).some((line) => line.kind === "task"), "nothing is tied to what doesn't show")
})

test("every place has a spot of its own on any screen, and only those in view are drawn", () => {
  for (const wide of [true, false]) for (const n of [1, 2, 5, 10, 14, 15, 40, 1000]) {
    const { spots, high } = placed(grouped({ likes: Array.from({ length: n }, (_, i) => like(`${i}`, { where: `s${i}.example` })) }).places, wide)
    assert.equal(spots.length, n)
    for (let top = 0; top <= high - 100; top += 130) {
      const shown = inView(spots, top)
      assert.ok(shown.length <= 24)
      shown.forEach((a, i) => shown.slice(i + 1).forEach((b) => assert.ok(Math.abs(a.x - b.x) > 17 || Math.abs(a.y - b.y) > 7.5, `${n} ${wide}`)))
    }
    assert.ok(spots.every(({ x, y }) => x > 5 && x < 95 && y > 3 && y < high - 3))
    assert.ok(inView(spots, high - 100).some((spot) => spot.id === spots.at(-1)!.id), "the last can be reached")
  }
})
