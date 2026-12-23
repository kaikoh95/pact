import assert from "node:assert/strict"
import test from "node:test"
import { HUE } from "../public/journey/light.js"
import { createFace, createScene } from "../public/journey/scene.js"
import { BOX, STEPS, camera } from "../public/journey/story.js"

const SIZE = { w: 1440, h: 900 }, SAFE = { top: 72, right: 0, bottom: 231, left: 0 }

// Writes down what is drawn, without a graphics chip.
function written(draw) {
  const calls = []
  draw(new Proxy({}, { get: (_, what) => (...args) => (calls.push([what, ...args]), what === "labelWidth" ? 4 : undefined) }))
  return calls
}
const drawn = (own, t, name = "Ember") => written(L => {
  const view = camera(t, SIZE, SAFE)
  createScene(L, own, null, name).draw(t, t, { ...view, half: SIZE.w / 2 / view.zoom, word: [0, SIZE.h / 2 - SAFE.bottom / 2] }, false, 0)
})
const within = ([x, y, w, h], px, py) => px >= x && px <= x + w && py >= y && py <= y + h
const every = (from, to) => Array.from({ length: Math.round((to - from) * 30) }, (_, i) => from + i / 30)

for (const own of ["fire", "water", "grass"]) test(`the ${own} Pact covers its eyes before the first digit and until the last is in`, () => {
  const frames = every(STEPS[4], STEPS[5]).map(t => {
    const calls = drawn(own, t)
    return {
      t, typed: calls.filter(([what, x, y, , tint]) => what === "bead" && tint === HUE.gold && within(BOX.card, x, y)).length,
      looking: calls.some(([what, , x, y, size, o]) => what === "avatar" && within(BOX.mac, x, y - size * .3) && o.pose !== "hide" && (o.alpha ?? 1) > .01),
    }
  })
  const all = Math.max(...frames.map(f => f.typed)), first = frames.findIndex(f => f.typed > 0), last = frames.findIndex(f => f.typed === all)
  assert.equal(all, 23, "sixteen for the number, four for the date, three for the code")
  assert.deepEqual(frames.slice(first - 3, last + 6).filter(f => f.looking).map(f => f.t.toFixed(2)), [])
  assert.ok(frames[0].looking && frames.at(-1).looking, "it looks again once the card is in")
})

test("your Pact goes by its own name", () => {
  const labels = t => drawn("water", t, "Dew").filter(([what, , , , , o]) => what === "label" && o.alpha > .5).map(([, words]) => words)
  assert.ok(labels(STEPS[1] + 1).includes("Dew"))
  assert.ok(labels(1e3).includes("Dew, your Pact"))
})

for (const own of ["fire", "water", "grass"]) test(`a line ties the ${own} Pact to its round window for as long as it is out`, () => {
  let out = 0
  for (const t of every(STEPS[3], STEPS[5])) {
    const calls = drawn(own, t), [, hx, hy, r] = calls.find(([what]) => what === "homeBack") ?? []
    // Standing somewhere on the screen. On its way it is a stream of light, and in its window it needs no line.
    const bodies = calls.filter(([what, kind, x, y, size, o]) => what === "avatar" && kind === own && !o.clip && (o.alpha ?? 1) > .01 && size > 95 && within(BOX.mac, x, y - size * .3) && Math.hypot(x - hx, y - size * .35 - hy) > r + 20)
    for (const [, , x, y, size] of bodies) {
      out++
      const tied = calls.some(([what, path, from, to, kind]) => {
        if (what !== "ribbon" || kind !== `${own}-line`) return false
        const [ax, ay] = path.at(from), [bx, by] = path.at(to)
        return Math.hypot(ax - hx, ay - hy) < r + 4 && Math.hypot(bx - x, by - (y - size * .35)) < size * .45
      })
      assert.ok(tied, `nothing ties it at ${t.toFixed(2)}`)
    }
  }
  assert.ok(out > 200, `it is out for ${out} frames`)
  const home = drawn(own, STEPS[5] + .5).filter(([what, , , , kind]) => what === "ribbon" && kind === `${own}-line`)
  assert.equal(home.length, 0, "no line once it is home")
})

for (const own of ["fire", "water", "grass"]) test(`the ${own} Pact's round window lets the page through while the person is using the page`, () => {
  const solid = t => drawn(own, t).filter(([what]) => what === "homeBack" || what === "homeFront").map(call => call.at(-1))
  // Asking for the cheaper one, then typing the card.
  for (const t of [12.5, 12.7, ...every(16.2, 18.4)]) assert.ok(solid(t).length === 2 && solid(t).every(a => a > .2 && a < .45), `${t.toFixed(2)}: ${solid(t)}`)
  for (const t of [9.5, 11.5, 14, 15.6, 19.2, 21]) assert.deepEqual(solid(t), [1, 1], `solid at ${t}`)
})

test("the three circles show a search, a lamp and a parcel, and each one bounces when its light arrives", () => {
  const icons = t => drawn("fire", t).filter(([what, name, x]) => what === "picture" && ["search", "lamp", "parcel"].includes(name) && within(BOX.orbs, x, BOX.orbs[1] + 10))
  const last = icons(STEPS[3] - .9).sort((a, b) => a[3] - b[3])
  assert.deepEqual(last.map(([, name]) => name), ["search", "lamp", "parcel"])
  for (const name of ["search", "lamp", "parcel"]) {
    const sizes = every(STEPS[2], STEPS[3]).map(t => icons(t).find(icon => icon[1] === name)?.[4] ?? 0), end = last.find(icon => icon[1] === name)[4]
    assert.ok(Math.max(...sizes) > end * 1.12, `${name} never bounces`)
  }
  assert.ok(drawn("fire", STEPS[3] - .9).some(([what, words, , , , o]) => what === "label" && words === "Your AI" && o.alpha > .9))
})

test("every Pact holds the same kind of light while it works", () => {
  for (const own of ["fire", "water", "grass"]) for (const t of [STEPS[1] + 1.6, STEPS[2] + 1, STEPS[3] - .5]) {
    const body = drawn(own, t).find(([what, kind, , , size]) => what === "avatar" && kind === own && size > 400)
    assert.ok(body[5].ball > .9, `${own} at ${t}`)
  }
})

const face = (own, mood, s, now = s, still = false) => written(L => createFace(L, own).draw(mood, s, now, still))
const shut = calls => calls.find(([what]) => what === "avatar")[5].blink
function doing(own, s) {
  if ([-.25, 0, .25].every(d => shut(face(own, "calm", s + d)) > .98)) return "dozing"
  const calls = face(own, "calm", s)
  return calls.some(([what, , , , , o]) => what === "avatar" && o.pose === "working") || calls.some(([what, , , , tint]) => what === "bead") ? "working" : "resting"
}
for (const own of ["fire", "water", "grass"]) {
  test(`in the page's circle the ${own} Pact takes turns working, resting and dozing off`, () => {
    const turns = []
    for (let s = .3; s < 60; s += .1) { const what = doing(own, s); if (turns.at(-1)?.what !== what) turns.push({ what, from: s }) }
    assert.deepEqual(turns.slice(0, 5).map(turn => turn.what), ["working", "resting", "dozing", "resting", "working"])
    turns.slice(0, 3).forEach((turn, i) => assert.ok(turns[i + 1].from - turn.from > 2.5, `${turn.what} is over too soon`))
  })
  test(`the ${own} Pact stays surprised for as long as it is startled`, () => {
    for (const s of [.25, 1, 5, 20]) {
      const { wow, blink, pose } = face(own, "surprised", s).find(([what]) => what === "avatar")[5]
      assert.ok(wow > .9 && !blink && !pose, `at ${s}`)
    }
  })
  test(`with reduced motion the ${own} Pact in the circle keeps still`, () => {
    for (const mood of ["calm", "surprised"]) assert.deepEqual(face(own, mood, 1, 1, true), face(own, mood, 9, 9, true))
  })
}
