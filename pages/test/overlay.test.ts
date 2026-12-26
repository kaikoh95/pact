import assert from "node:assert/strict"
import test from "node:test"
import { limits } from "../../engine/src/limits.ts"
import { counted } from "../src/look/resumes.ts"
import { placeOn } from "../src/stage/geometry.ts"
import { lineWords } from "../src/stage/presence.ts"

test("a paused job counts down to going on by itself", () => {
  const most = limits.job.noticeSeconds
  const rows: [string, number | undefined, string][] = [
    ["Paused while you use your Mac", undefined, "Paused while you use your Mac"],
    ["Carrying on in a moment", 3000, `Carrying on in ${Math.min(3, most)}`],
    ["Carrying on in a moment", 1001, `Carrying on in ${Math.min(2, most)}`],
    ["Starting in a moment", 400, "Starting in 1"],
    ["You have the screen", 1000, "Carrying on in 1"],
    ["Carrying on in a moment", 0, "Carrying on now"],
    ["Carrying on in a moment", 90_000, `Carrying on in ${most}`],
  ]
  for (const [line, left, says] of rows) assert.equal(counted({ line, resumes: left === undefined ? undefined : 5000 + left }, 5000), says, `${line} ${left}`)
})

test("the circle says why nothing moves, and the countdown before who has the screen", () => {
  const rows: [Parameters<typeof lineWords>[0], string][] = [
    [{ line: "Paused while you use your Mac", control: "pact" }, "Paused while you use your Mac"],
    [{ line: "Carrying on in 3", counts: true, control: "you" }, "Carrying on in 3"],
    [{ line: "You have the screen", control: "you" }, "You’re in control"],
  ]
  for (const [stage, says] of rows) assert.equal(lineWords(stage, [], null).words, says)
})

test("a place on the display lands under the layer, which starts below the menu bar", () => {
  const display = { x: -80, y: -30, w: 1000, h: 500 }
  assert.deepEqual(placeOn(display, [0.5, 0.5, 0.1, 0.1]), { x: 420, y: 220, w: 100, h: 50 })
  assert.deepEqual(placeOn(display, [0.5, 0.5, 0.5, 0.5], [0.2, 0.2, 0.4, 0.4]), { x: 320, y: 170, w: 200, h: 100 }, "a place in one window on it")
})
