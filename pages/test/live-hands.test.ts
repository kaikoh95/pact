import assert from "node:assert/strict"
import { mock, test } from "node:test"
import type { Moused } from "../../service/src/contract.ts"
import { counting, padStep, steer } from "../src/live/steer.ts"
import { shortcut, type Pressed } from "../src/live/typed.ts"

const press = (key: string, more: Partial<Pressed> = {}): Pressed => ({ key, code: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, keyCode: 0, ...more })

test("a real keyboard's keys and shortcuts go to the Mac, and letters stay with the field", () => {
  for (const [event, is] of [
    [press("a"), undefined], [press("A", { shiftKey: true }), undefined], [press(" "), undefined], [press("Backspace"), undefined], [press("Enter"), undefined],
    [press("å", { altKey: true, code: "KeyA" }), undefined], [press("Dead", { altKey: true }), undefined], [press("Shift", { shiftKey: true }), undefined], [press("Meta", { metaKey: true }), undefined],
    [press("€", { ctrlKey: true, altKey: true, code: "KeyE" }), undefined], [press("a", { metaKey: true, isComposing: true }), undefined], [press("Escape", { keyCode: 229 }), undefined],
    [press("Escape"), "escape"], [press("Tab", { shiftKey: true }), "shift+tab"], [press("ArrowLeft", { metaKey: true, shiftKey: true }), "cmd+shift+arrowleft"], [press("Backspace", { altKey: true }), "alt+backspace"],
    [press("Enter", { shiftKey: true }), "shift+return"], [press("F5"), "f5"], [press("c", { metaKey: true }), "cmd+c"], [press("Z", { metaKey: true, shiftKey: true }), "cmd+shift+z"],
    [press("$", { metaKey: true, shiftKey: true, code: "Digit4" }), "cmd+shift+4"], [press("ˆ", { metaKey: true, altKey: true, code: "KeyI" }), "cmd+alt+i"], [press("?", { metaKey: true, shiftKey: true, code: "Slash" }), "cmd+shift+/"],
    [press(" ", { ctrlKey: true }), "ctrl+space"],
    [press("Dead", { metaKey: true, altKey: true, code: "KeyI" }), "cmd+alt+i"], [press("Dead", { ctrlKey: true, altKey: true, code: "KeyE" }), undefined], [press("+", { metaKey: true, code: "NumpadAdd" }), "cmd+shift+="],
  ] as const) assert.equal(shortcut(event), is, JSON.stringify(event))
  assert.equal(shortcut(press("å", { ctrlKey: true, altKey: true, code: "KeyA" }), true), "ctrl+alt+a", "a Mac has no AltGr")
  assert.equal(shortcut(press("Dead", { ctrlKey: true, altKey: true, code: "KeyE" }), true), "ctrl+alt+e")
  assert.equal(shortcut(press("Dead", { altKey: true, code: "KeyE" }), true), undefined, "Option and E is an accent on its way")
})

test("only the newest place is sent once enough are on their way", async () => {
  const said: Moused[] = [], done: (() => void)[] = []
  const one = steer((finger) => (said.push(finger), new Promise<void>((resolve) => done.push(resolve))), () => {})
  for (let i = 0; i < 20; i++) one.move([i / 100, 0])
  assert.equal(said.length, 4)
  done[0]!()
  await new Promise(setImmediate)
  assert.deepEqual(said.at(-1), { move: [0.19, 0] })
  assert.equal(said.length, 5)
  one.press([0.2, 0], { times: 2, with: "shift" })
  assert.deepEqual(said.at(-1), { press: [0.2, 0], times: 2, with: "shift" }, "a press never waits for moves")
  one.leave()
  assert.deepEqual(said.slice(-2), [{ lift: [0.2, 0] }, { leave: [0.2, 0] }], "leaving lets go first")
})

test("a held button is told of every second, and the pointer's look is asked for once it rests", async () => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] })
  try {
    const said: Moused[] = [], looks: string[] = []
    const cursor = { id: "hand", png: "x", size: [16, 16] as [number, number], spot: [1, 1] as [number, number] }
    const one = steer(async (finger) => (said.push(finger), { cursor }), (now) => looks.push(now.id))
    one.press([0.5, 0.5])
    mock.timers.tick(2000)
    assert.equal(said.filter((finger) => "move" in finger).length, 2)
    await Promise.resolve()
    one.lift([0.5, 0.5])
    const before = said.length
    mock.timers.tick(5000)
    assert.deepEqual(said.slice(before), [{ move: [0.5, 0.5], saw: "hand" }], "once, and nothing after")
    await Promise.resolve()
    assert.deepEqual(looks, ["hand"])
  } finally {
    mock.timers.reset()
  }
})

test("double and triple presses count only when quick and near", () => {
  const count = counting(), at = (ms: number, x = 0, right = false) => count({ at: ms, x, y: 0, right })
  assert.deepEqual([at(0), at(200), at(400), at(600), at(2000), at(2100, 40), at(2200, 40, true)], [1, 2, 3, 1, 1, 1, 1])
})

test("a slow finger moves the pointer finely, a fast one far", () => {
  assert.ok(padStep(1, 16) < 1.3 && padStep(40, 16) > 80 && padStep(-40, 16) < -80)
})
