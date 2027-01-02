import assert from "node:assert/strict"
import test from "node:test"
import type { Found } from "../../service/src/contract.ts"
import { broad, fitted, rows, type Paint } from "../src/film/found.ts"
import { figure, named, pressWords, scale } from "../src/look/found-words.ts"

test("a press sends the button's words and only what is shown beside it", () => {
  assert.equal(pressWords("Remind me at 7 pm"), "Remind me at 7 pm")
  assert.equal(pressWords("Book this", { name: "Harbour Courts", about: "Court 3", price: "$28" }), "Book this: Harbour Courts, Court 3, $28")
  assert.equal(pressWords("More", { name: "Late ferry", about: undefined }), "More: Late ferry")
})

const chart = (as: "line" | "bars", ...values: number[]) => ({ is: "chart" as const, as, points: values.map((value, i) => ({ at: `${i}`, value })) })

test("a chart's scale holds every value, and bars start at nought", () => {
  for (const values of [[229, 189, 245], [5, 5], [0, 0], [-3, 4], [0.001, 0.002], [1e12, 3e12]]) {
    for (const as of ["line", "bars"] as const) {
      const { low, high, ticks } = scale(chart(as, ...values))
      assert.ok(low <= Math.min(...values) && high >= Math.max(...values) && high > low && ticks.length >= 2 && ticks.length <= 12, `${as} ${values}`)
      if (as === "bars") assert.ok(low <= 0 && high >= 0)
    }
  }
  assert.deepEqual([figure(-1234.5, { before: "$" }), figure(11, { after: "km" }), figure(40, { after: "%" })], ["−$1,234.5", "11 km", "40%"])
  const shows = named(30, 300, 30)
  assert.ok(shows(29) && !shows(28))
})

const paint: Paint = { g: {} as Paint["g"], write: () => 0, measure: (size) => (words) => words.length * size * 0.5, tick: () => {} }
const found = (...blocks: Found["blocks"]): Found => ({ at: 0, blocks })

test("the video lays out what it can draw, and says when something is left off", () => {
  assert.equal(rows(found({ is: "buttons", buttons: ["Go"] }), undefined, 500, paint).rows.length, 0)
  const options = Array.from({ length: 5 }, (_, i) => ({ name: `Court ${i}` }))
  const laid = rows(found({ is: "choices", options }), "Stopped. $28 was already paid.", 780, paint)
  assert.equal(laid.rows.length, 3, "what was paid, the cards, and how many more")
  assert.equal(fitted(laid, 1000).cut, false)
  assert.equal(fitted(laid, 40).cut, true)
  const table = rows(found({ is: "compare", title: "Plans", columns: [{ name: "Plan" }], rows: [{ cells: ["A"] }, { cells: ["B"] }] }), undefined, 500, paint)
  const small = fitted(table, table.rows[0]!.high + table.rows[1]!.gap + table.rows[1]!.high)
  assert.deepEqual([small.shown.length, small.cut], [1, true], "a table's names never stand without a row")
  assert.deepEqual([broad(found({ is: "answer", value: "9" })), broad(found({ is: "chart", as: "line", points: [] }))], [false, true])
})
