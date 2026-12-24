import assert from "node:assert/strict"
import test from "node:test"
import { firstView } from "../src/journey/first.ts"
import { SHARE } from "../src/journey/scene.ts"

// Name, the middle of its feet, the height of its picture and the width of its pick box, on a canvas of 1200 by 800.
type Box = Parameters<typeof firstView>[0][number]
const WATER: Box = ["water", 300, 600, 280, 250],
  FIRE: Box = ["fire", 600, 600, 280, 250],
  GRASS: Box = ["grass", 900, 600, 280, 250]
const near = (got: number, expected: number, name: string) =>
  assert.ok(Math.abs(got - expected) < 1e-6, `${name}: ${got}, not ${expected}`)

test("with all three there, fire stands where it will live and the others beside it", () => {
  const { view, places } = firstView([WATER, FIRE, GRASS], 1200, 800)!
  near(view.zoom, 0.5, "zoom")
  near(places.fire![0], 700, "fire x")
  near(places.fire![1], 1000, "fire y")
  near(places.fire!.size, 560 * SHARE.fire, "fire size")
  near(places.water![0], 100, "water x")
  near(places.water![1], 1000, "water y")
  near(places.grass![0], 1300, "grass x")
})

test("with one Pact showing, it stands where it will live and nothing else has a place", () => {
  const { places } = firstView([WATER], 1200, 800)!
  near(places.water![0], 700, "water x")
  near(places.water![1], 1000, "water y")
  near(places.water!.size, 560 * SHARE.water, "water size")
  assert.deepEqual(Object.keys(places), ["water"])
})

test("a box that isn't there doesn't count", () => {
  const gone = (box: Box): Box => [box[0], 0, 0, 60, 0]
  const { places } = firstView([gone(WATER), gone(FIRE), GRASS], 1200, 800)!
  near(places.grass![0], 700, "grass x")
  assert.deepEqual(Object.keys(places), ["grass"])
  assert.equal(firstView([gone(WATER), gone(FIRE), gone(GRASS)], 1200, 800), null)
})
