import assert from "node:assert/strict"
import test from "node:test"
import { HUE } from "../src/journey/light.ts"
import type { Avatar, AvatarOptions, LabelOptions, Light } from "../src/journey/light.ts"
import { createCast, createFace, createScene } from "../src/journey/scene.ts"
import type { Place } from "../src/journey/scene.ts"
import { BOX, STEPS, camera } from "../src/journey/story.ts"
import type { Rect } from "../src/journey/story.ts"

const SIZE = { w: 1440, h: 900 },
  SAFE = { top: 72, right: 0, bottom: 231, left: 0 }
const PACTS: [Avatar, string][] = [
  ["fire", "Ember"],
  ["water", "Dew"],
  ["grass", "Fern"],
]

type Call = [what: string, ...args: unknown[]]
type Bead = [what: string, x: number, y: number, size: number, tint: number[]]
type Body = [what: string, kind: Avatar, x: number, y: number, size: number, o: AvatarOptions]
type Label = [what: string, words: string, x: number, y: number, h: number, o: LabelOptions]

// Writes down what is drawn, without a graphics chip. Each frame has a list of its own.
function recorder() {
  let calls: Call[] = []
  const light = new Proxy({} as Light, {
    get:
      (_, what) =>
      (...args: unknown[]) => {
        calls.push([String(what), ...args])
        return what === "labelWidth" ? 4 : undefined
      },
  })
  const frame = (draw: () => void) => {
    calls = []
    draw()
    return calls
  }
  return { light, frame }
}
function scene(own: Avatar, name: string) {
  const { light, frame } = recorder(),
    made = createScene(light, own, null, name)
  return (t: number) => {
    const view = camera(t, SIZE, SAFE)
    return frame(() =>
      made.draw(
        t,
        t,
        { ...view, half: SIZE.w / 2 / view.zoom, word: [0, SIZE.h / 2 - SAFE.bottom / 2] },
        false,
      ),
    )
  }
}
function face(own: Avatar) {
  const { light, frame } = recorder(),
    made = createFace(light, own)
  return (mood: string, s: number, now = s, still = false) =>
    frame(() => made.draw(mood, s, now, still))
}

const within = ([x, y, w, h]: Rect | number[], px: number, py: number) =>
  px >= x! && px <= x! + w! && py >= y! && py <= y! + h!
const every = (from: number, to: number) =>
  Array.from({ length: Math.round((to - from) * 30) }, (_, i) => from + i / 30)

test("the Pact covers its eyes before the first digit and until the last is in", () => {
  for (const [own, name] of PACTS) {
    const drawn = scene(own, name)
    const frames = every(STEPS[4]!, STEPS[5]!).map(t => {
      const calls = drawn(t)
      return {
        t,
        typed: calls.filter(call => {
          const [what, x, y, , tint] = call as Bead
          return what === "bead" && tint === HUE.gold && within(BOX.card, x, y)
        }).length,
        looking: calls.some(call => {
          const [what, , x, y, size, o] = call as Body
          return (
            what === "avatar" &&
            within(BOX.mac, x, y - size * 0.3) &&
            o.pose !== "hide" &&
            (o.alpha ?? 1) > 0.01
          )
        }),
      }
    })
    const all = Math.max(...frames.map(f => f.typed)),
      first = frames.findIndex(f => f.typed > 0),
      last = frames.findIndex(f => f.typed === all)
    assert.equal(all, 23, `${own}: sixteen for the number, four for the date, three for the code`)
    assert.deepEqual(
      frames
        .slice(first - 3, last + 6)
        .filter(f => f.looking)
        .map(f => f.t.toFixed(2)),
      [],
      own,
    )
    assert.ok(
      frames[0]!.looking && frames.at(-1)!.looking,
      `${own} looks again once the card is in`,
    )
  }
})

test("your Pact goes by its own name", () => {
  for (const [own, name] of PACTS) {
    const drawn = scene(own, name)
    const labels = (t: number) =>
      (drawn(t) as Label[])
        .filter(([what, , , , , o]) => what === "label" && o.alpha! > 0.5)
        .map(([, words]) => words)
    assert.ok(labels(STEPS[1]! + 1).includes(name), name)
    assert.ok(labels(1e3).includes(`${name}, your Pact`), name)
  }
})

// Where one Pact waits to be picked, with nobody beside it.
const place = (): Place => Object.assign([700, 1000] as [number, number], { size: 540 })
// Everything drawn that is one of the Pacts: its body, or the stream it travels as.
const whose = (calls: Call[]) =>
  calls.flatMap(([what, ...args]) =>
    what === "avatar" ? [args[0]] : what === "ribbon" ? [args[3]] : [],
  )

test("with a place for one Pact only, the first view draws that one and no other", () => {
  for (const [own] of PACTS) {
    const { light, frame } = recorder(),
      cast = createCast(light),
      look = { water: 0, fire: 0, grass: 0 }
    // On its way in, and once it stands there.
    for (const s of [0.5, 5]) {
      const calls = frame(() => cast.draw({ [own]: place() }, s, s, false, look))
      assert.deepEqual([...new Set(whose(calls))], [own], `${own} at ${s}`)
      assert.equal(calls.filter(([what]) => what === "pool").length, 2, `${own} at ${s}`)
    }
  }
})

test("a story that starts from one place asks for no other, and nobody else leaves", () => {
  for (const [own, name] of PACTS) {
    const { light, frame } = recorder(),
      made = createScene(light, own, { [own]: place() }, name)
    for (const t of [0.1, 0.5, 1, 2]) {
      const view = camera(t, SIZE, SAFE)
      const calls = frame(() =>
        made.draw(
          t,
          t,
          { ...view, half: SIZE.w / 2 / view.zoom, word: [0, SIZE.h / 2 - SAFE.bottom / 2] },
          false,
        ),
      )
      const others = whose(calls).filter(
        kind => PACTS.some(([pact]) => pact === kind) && kind !== own,
      )
      assert.deepEqual(others, [], `${own} at ${t}`)
    }
  }
})

const body = (calls: Call[]) => (calls as Body[]).find(([what]) => what === "avatar")![5]

test("the Pact in the circle stays surprised for as long as it is startled", () => {
  for (const [own] of PACTS) {
    const drawn = face(own)
    for (const s of [0.25, 1, 5, 20]) {
      const { wow, blink, pose } = body(drawn("surprised", s))
      assert.ok(wow! > 0.9 && !blink && !pose, `${own} at ${s}`)
    }
  }
})

test("with reduced motion the Pact in the circle keeps still", () => {
  for (const [own] of PACTS) {
    const drawn = face(own)
    for (const mood of ["calm", "surprised"])
      assert.deepEqual(drawn(mood, 1, 1, true), drawn(mood, 9, 9, true), `${own}, ${mood}`)
  }
})
