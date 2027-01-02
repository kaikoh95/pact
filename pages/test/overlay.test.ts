import assert from "node:assert/strict"
import test from "node:test"
import { limits } from "../../engine/src/limits.ts"
import { counted } from "../src/look/resumes.ts"
import { askAt, circleAt, opensAt, pillAt, placeOn } from "../src/stage/geometry.ts"
import { keysOf, shownKeys } from "../src/app/shortcut.ts"
import { clickable, lineWords, look, presence, start } from "../src/stage/presence.ts"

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
    ["Handing back in a moment", 90_000, `Handing back in ${limits.job.awayNoticeSeconds}`],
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

test("Pact is solid while it works, and see-through only while the person has the screen and isn't on it", () => {
  const disc = { x: 100, y: 14, w: 72, h: 72 }, far = presence(start, { pointer: [600, 400] }), near = presence(start, { pointer: [130, 50] })
  for (const at of [start, far, near, presence(far, { clicked: "page" })]) assert.equal(look(at, [disc], "pact"), "solid")
  assert.equal(look(far, [disc], "you"), "see")
  assert.equal(look(near, [disc], "you"), "solid")
  const back = presence(far, { tookOver: true })
  assert.equal(look(back, [disc], "you"), "behind")
  const on = presence(back, { pointer: [130, 50] })
  assert.equal(look(on, [disc], "you"), "solid")
  assert.deepEqual(clickable(on, { circle: disc }), [[100, 14, 72, 72]], "and can be pressed there")
})

test("wherever the circle is dragged, it, its line and what it asks stay on the display", () => {
  const win = { w: 1000, h: 640 }
  assert.deepEqual(circleAt(win, true), circleAt(win, true, [0.5, 0]), "never moved, it is at the top in the middle")
  for (const x of [0, 0.1, 0.5, 0.9, 1]) for (const y of [0, 0.4, 0.6, 1]) for (const resting of [true, false]) {
    const circle = circleAt(win, resting, [x, y]), disc = { x: circle.cx - circle.r, y: circle.cy - circle.r, w: circle.r * 2, h: circle.r * 2 }
    const pill = pillAt(win, circle, 300), { side, up, room } = opensAt(win, circle)
    const list = { x: side === "left" ? disc.x : side === "right" ? disc.x + disc.w - 352 : circle.cx - 176, w: 352 }
    const card = askAt(win, undefined, undefined, { w: 340, h: 200 }, [disc, pill], { x: 0, y: 640, w: 1000, h: 0 })
    for (const r of [disc, pill, card]) assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1000 && r.y + r.h <= 640, JSON.stringify({ x, y, r }))
    assert.ok(list.x >= 0 && list.x + list.w <= 1000 && room > 160, JSON.stringify({ x, y, list, room }))
    assert.ok(up ? card.y + card.h <= pill.y : card.y >= pill.y + pill.h, `the question isn't on the line at ${x} ${y}`)
  }
})

test("the shortcut opens the list, and again closes it", () => {
  const open = presence({ ...start, front: false, asking: "q" }, { summoned: true })
  assert.deepEqual([open.front, open.list], [true, true])
  assert.equal(presence(open, { summoned: false }).list, false)
  for (const closes of [{ summoned: false }, { tookOver: true }, { elsewhere: true }] as const) assert.equal(presence({ ...open, keyboard: true }, closes).keyboard, false, "the keyboard went with it")
})

test("a shortcut needs more than a plain key, and is named by where the key lies", () => {
  const none = { ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }
  const rows: [Parameters<typeof keysOf>[0], string | undefined][] = [
    [{ ...none, altKey: true, code: "Space" }, "alt+space"], [{ ...none, metaKey: true, shiftKey: true, code: "KeyP" }, "shift+cmd+p"], [{ ...none, code: "F6" }, "f6"],
    [{ ...none, code: "KeyP" }, undefined], [{ ...none, shiftKey: true, code: "KeyP" }, undefined], [{ ...none, altKey: true, code: "AltLeft" }, undefined], [{ ...none, ctrlKey: true, code: "F13" }, undefined],
  ]
  for (const [event, keys] of rows) assert.equal(keysOf(event), keys)
  assert.equal(shownKeys("alt+space"), "⌥ Space")
  assert.equal(shownKeys("shift+cmd+p"), "⇧ ⌘ P")
})
