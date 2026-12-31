import assert from "node:assert/strict"
import { test } from "node:test"
import type { Finger } from "../src/contract.ts"
import { openFingers } from "../src/fingers.ts"
import type { Hands } from "../src/hands.ts"
import type { Picture } from "../src/viewing.ts"

function world(picture: Picture) {
  const asked: { do: string; with: Record<string, unknown> }[] = [], used: string[] = []
  const hands = { async ask(what: string, details: Record<string, unknown>) {
    asked.push({ do: what, with: details })
    if (what === "windows") return { windows: [{ id: 7, frame: [0, 0, 1000, 500] }] }
    return { did: true, how: "pointer", ...(what === "mouse" && { cursor: { id: "ab", size: [16, 16], spot: [1, 1] } }) }
  } } as unknown as Hands
  const fingers = openFingers({ hands, jobs: { seen: () => ({ picture, window: picture === "window" ? 7 : 0 }), holds: () => true, used: (_, how) => void used.push(how) } })
  return { asked, used, touch: (finger: Finger) => fingers.touch({ job: "j", picture: 1, finger }, 40) }
}

test("on the whole screen the mouse goes through as it moves, and the pointer's look comes back", async () => {
  const w = world("screen")
  assert.deepEqual(await w.touch({ move: [0.5, 0.5], saw: "x" }), { cursor: { id: "ab", size: [16, 16], spot: [1, 1] } })
  await w.touch({ press: [0.5, 0.5], times: 2, with: "cmd+shift" })
  await w.touch({ lift: [0.6, 0.5] })
  await w.touch({ leave: [0.6, 0.5] })
  assert.deepEqual(w.asked.map(one => one.with), [
    { act: "move", at: [0.5, 0.5], saw: "x" }, { act: "press", at: [0.5, 0.5], times: 2, with: "cmd+shift" }, { act: "lift", at: [0.6, 0.5] }, { act: "leave", at: [0.6, 0.5] },
  ])
  assert.deepEqual(w.used, ["move", "use", "use"], "a move is no use of the Mac, and leaving is nothing")
})

test("where only a window is shown, a press and its lift are one tap or one drag", async () => {
  for (const [name, press, lift, does] of [
    ["a tap", { press: [0.5, 0.5] }, [0.502, 0.5], { do: "point", with: { window: 7, at: [500, 250], seen: 40 } }],
    ["the second of two", { press: [0.5, 0.5], times: 2 }, [0.5, 0.5], { do: "point", with: { window: 7, at: [500, 250], again: true, seen: 40 } }],
    ["the other button", { press: [0.5, 0.5], right: true }, [0.5, 0.5], { do: "point", with: { window: 7, at: [500, 250], right: true, seen: 40 } }],
    ["a drag", { press: [0.5, 0.5] }, [0.7, 0.5], { do: "drag", with: { window: 7, from: [500, 250], to: [700, 250], seen: 40 } }],
  ] as const) {
    const w = world("window")
    await w.touch({ move: [0.1, 0.1] })
    await w.touch(press as unknown as Finger)
    assert.equal(w.asked.length, 0, name)
    await w.touch({ lift: [...lift] })
    assert.deepEqual(w.asked.at(-1), does, name)
  }
})

test("the locked screen takes a press alone", async () => {
  const w = world("lock")
  await w.touch({ move: [0.5, 0.5] })
  await w.touch({ press: [0.5, 0.5] })
  await w.touch({ lift: [0.5, 0.5] })
  assert.deepEqual(w.asked, [{ do: "unlock", with: { at: [0.5, 0.5] } }])
})

test("what isn't a mouse is refused", async () => {
  const w = world("screen")
  for (const finger of [{ move: [2, 0] }, { press: [0, 0], times: 9 }, { press: [0, 0], with: "cmd+q" }, { press: [0, 0], with: "cmd+" }, { move: [0, 0], saw: 3 }, { tap: [0, 0], press: [1, 1] }, { hold: [0, 0], lift: [1, 1] }, { drag: [0, 0], to: [0, 0], move: [1, 1] }]) await assert.rejects(w.touch(finger as unknown as Finger), JSON.stringify(finger))
  assert.equal(w.asked.length, 0)
})
