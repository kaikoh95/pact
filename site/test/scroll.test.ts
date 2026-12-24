import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { ASK as ASKS, STEPS } from "../src/journey/story.ts"
import {
  ASK,
  COUNT,
  fresh,
  movedOn,
  pressed,
  reached,
  rested,
  restStep,
  restores,
  room,
  scrolled,
  seated,
  startedOver,
} from "../src/scroll.ts"
import type { Act, Told, Track, World } from "../src/scroll.ts"
import type { State } from "../src/pact.ts"

// One step is 360 px; a slip is 28.8 px.
const told = (row: Partial<Told> = {}): Told => ({
  state: "telling",
  index: 2,
  agreed: false,
  stepwise: false,
  tall: false,
  left: 5,
  ...row,
})
const world = (row: Partial<World> = {}): World => ({
  now: 10_000,
  h: 900,
  gliding: false,
  drawing: true,
  fingers: 0,
  ...row,
})
const track = (at: number, row: Partial<Track> = {}): Track => ({ ...fresh(at), ...row })

const nothing: Act = { do: "nothing" }
const push = (by: number): Act => ({ do: "push", by })
const step = (to: number | null, leave = false, end = false): Act => ({
  do: "step",
  leave,
  to,
  end,
})

const near = (actual: number, expected: number, name: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${name}: ${actual}, not ${expected}`)

// The act, with the steps of a push to within a millionth.
function same(actual: Act, expected: Act, name: string) {
  if (actual.do !== "push" || expected.do !== "push")
    return assert.deepEqual(actual, expected, name)
  near(actual.by, expected.by, name)
}

// Only what the row names is compared.
type Want = Partial<Track> & { settle?: boolean; up?: boolean }
function holds(got: ReturnType<typeof scrolled>, { settle, up, ...want }: Want, name: string) {
  if (settle !== undefined) assert.equal(got.settle, settle, `${name}: settle`)
  if (up !== undefined) assert.equal(got.up, up, `${name}: up`)
  if (got.settle) assert.ok(got.track.moving, `${name}: a timer runs, so it is moving`)
  for (const key of Object.keys(want) as (keyof Track)[]) {
    const [actual, expected] = [got.track[key], want[key]]
    if (typeof expected === "number" && typeof actual === "number")
      near(actual, expected, `${name}: ${key}`)
    else assert.equal(actual, expected, `${name}: ${key}`)
  }
}

type Scroll = {
  name: string
  told?: Partial<Told>
  world?: Partial<World>
  track: Track
  to: number
  act: Act
  want: Want
}
function check(rows: Scroll[]) {
  for (const row of rows) {
    const got = scrolled(row.track, row.to, told(row.told), world(row.world))
    same(got.act, row.act, row.name)
    holds(got, row.want, row.name)
  }
}

test("how much further the first screen stays", () => {
  assert.equal(COUNT, STEPS.length, "as many steps as the story has")
  assert.equal(ASK, ASKS, "the story asks at the same step")
  // The page's list is what the buttons go by, so it has to agree too.
  const page = readFileSync(new URL("../public/index.html", import.meta.url), "utf8")
  const items = page.match(/<ol id="steps"[^]*?<\/ol>/)![0].match(/<li[^>]*>/g)!
  assert.equal(items.length, COUNT, "as many steps as the page lists")
  assert.equal(
    items.findIndex(item => item.includes("data-ask")),
    ASK,
    "the page asks at the same step",
  )
  // prettier-ignore
  const rows: { name: string; told: Partial<Told>; owed?: number; expected: number }[] = [
    { name: "intro", told: { state: "intro" }, expected: 4860 },
    { name: "chosen", told: { state: "chosen" }, expected: 4860 },
    { name: "telling, 2 left", told: { left: 2 }, expected: 2700 },
    { name: "telling, agreed, 3 left", told: { agreed: true, left: 3 }, expected: 1980 },
    { name: "one picture at a time", told: { stepwise: true }, owed: 0.5, expected: 3240 },
    { name: "one picture at a time, agreed", told: { stepwise: true, agreed: true, index: 7 }, expected: 1980 },
    { name: "asking", told: { state: "asking" }, expected: 1980 },
    { name: "done", told: { state: "done" }, expected: 0 },
    { name: "plain", told: { state: "plain" }, expected: 0 },
  ]
  for (const state of ["intro", "chosen", "telling", "asking", "done", "plain"] as State[])
    rows.push({ name: `too tall, ${state}`, told: { state, tall: true }, expected: 0 })
  for (const row of rows) assert.equal(room(told(row.told), row.owed ?? 0), row.expected, row.name)
})

test("the first scroll starts a story, a slip doesn't", () => {
  for (const state of ["intro", "chosen"] as State[]) {
    let now = track(0)
    // prettier-ignore
    const rows: { name: string; to: number; act: Act; want: Want }[] = [
      { name: "a slip", to: 20, act: nothing, want: { owed: 20 / 360, run: 4860, settle: true } },
      { name: "still a slip", to: 28, act: nothing, want: { owed: 28 / 360 } },
      { name: "a scroll", to: 29, act: { do: "begin" }, want: { owed: 0, landed: 10_000, run: 4860 } },
    ]
    for (const row of rows) {
      const got = scrolled(now, row.to, told({ state }), world())
      same(got.act, row.act, `${state}, ${row.name}`)
      holds(got, row.want, `${state}, ${row.name}`)
      now = got.track
    }
  }
  // prettier-ignore
  check([
    { name: "no drawing yet", told: { state: "intro" }, world: { drawing: false }, track: track(0), to: 500, act: nothing, want: { owed: 500 / 360 } },
    { name: "chosen, up", told: { state: "chosen" }, track: track(40, { run: 4860, moving: true }), to: 20, act: nothing, want: { owed: 0, up: false } },
    { name: "chosen, scrolled past where it is held", told: { state: "chosen" }, track: track(100, { run: 150, moving: true }), to: 200, act: nothing, want: { owed: 0 } },
    { name: "chosen, further down the page", told: { state: "chosen" }, track: track(300), to: 400, act: nothing, want: { owed: 0, run: 0 } },
  ])
})

test("a scroll moves the story by its length", () => {
  const on = track(1000, { run: 5000, moving: true })
  // prettier-ignore
  check([
    { name: "down", track: on, to: 1036, act: push(0.1), want: { landed: null } },
    { name: "down to where it stops", told: { left: 0.1 }, track: on, to: 1036, act: push(0.1), want: { landed: 10_000 } },
    { name: "up", track: on, to: 964, act: push(-0.1), want: { landed: null, up: true, down: false } },
    { name: "less than a pixel", track: on, to: 1000.5, act: nothing, want: { landed: null, settle: false, at: 1000 } },
    { name: "down at the end", told: { state: "done" }, track: on, to: 1036, act: nothing, want: { landed: null } },
    { name: "up at the end", told: { state: "done" }, track: on, to: 964, act: push(-0.1), want: { landed: null, up: true } },
    { name: "less than a pixel, onto the very top", track: track(0.9), to: 0, act: nothing, want: { at: 0, settle: false, rising: false } },
  ])
})

test("at the question a scroll down says yes, a slip or a scroll up doesn't", () => {
  const on = track(3000, { run: 5000, moving: true })
  const asking: Partial<Told> = { state: "asking" }
  // prettier-ignore
  check([
    { name: "a slip", told: asking, track: on, to: 3028, act: nothing, want: { owed: 28 / 360 } },
    { name: "a scroll down", told: asking, track: on, to: 3040, act: { do: "yes" }, want: { owed: 0, landed: 10_000 } },
    { name: "paused too", told: { ...asking, stepwise: true }, track: on, to: 3040, act: { do: "yes" }, want: { owed: 0, landed: 10_000 } },
    { name: "up", told: asking, track: on, to: 2964, act: push(-0.1), want: { up: true, landed: null } },
    { name: "down after a way up, the way up isn't held against it", told: { ...asking, stepwise: true }, track: track(3000, { run: 5000, moving: true, owed: -0.3 }), to: 3040, act: { do: "yes" }, want: { owed: 0 } },
    { name: "up after a slip forgets the slip", told: asking, track: track(3000, { run: 5000, moving: true, owed: 0.05 }), to: 2964, act: push(-0.1), want: { owed: 0 } },
  ])
})

test("what is left of a flick is let go", () => {
  const flick = (landed: number) => track(1000, { run: 1500, moving: true, landed })
  // prettier-ignore
  check([
    { name: "the rest of it moves only the page", track: flick(9900), to: 1100, act: nothing, want: { run: 2000 } },
    { name: "a wobble back is still the same flick", track: flick(9900), to: 972, act: nothing, want: { against: 28, up: false } },
    { name: "a scroll the other way is a new one", track: flick(9900), to: 971, act: push(-29 / 360), want: { landed: null, up: true, run: 4751 } },
    { name: "after 1.2 seconds it counts again", track: flick(8800), to: 1036, act: push(0.1), want: { landed: null, run: 4816 } },
    { name: "a moment before, not yet", track: flick(8801), to: 1036, act: nothing, want: { landed: 8801 } },
    { name: "a move the flick's way forgets the wobbles", track: track(1000, { run: 1500, moving: true, landed: 9900, against: 20 }), to: 1010, act: nothing, want: { against: 0 } },
    { name: "wobbles back add up", track: track(1000, { run: 1500, moving: true, landed: 9900, against: 20 }), to: 990, act: push(-10 / 360), want: { landed: null } },
    { name: "past where it is held, a flick gets no more room", track: track(2995, { run: 3000, moving: true, landed: 9900, heading: -1 }), to: 3010, act: nothing, want: { run: 3000 } },
  ])
})

test("a leap isn't a scroll", () => {
  const still = (at: number) => track(at, { run: 5000 })
  const rest: Want = { settle: true, moving: true, landed: null }
  const no: Want = { settle: false, moving: false, landed: null }
  // prettier-ignore
  check([
    { name: "a window's height is still a scroll", track: still(1000), to: 1900, act: push(2.5), want: {} },
    { name: "a pixel more is a leap", track: still(1000), to: 1901, act: nothing, want: { at: 1901, ...no } },
    { name: "the page's own glide", world: { gliding: true }, track: still(1000), to: 1036, act: nothing, want: { at: 1036, settle: false } },
    { name: "a leap to the top comes to rest", track: still(2520), to: 0, act: nothing, want: { at: 0, ...rest } },
    { name: "within a slip of it too", track: still(2520), to: 28, act: nothing, want: { at: 28, ...rest } },
    { name: "further down it doesn't", track: still(2520), to: 29, act: nothing, want: { at: 29, ...no } },
    { name: "nor does the page's own glide", world: { gliding: true }, track: still(2520), to: 0, act: nothing, want: { at: 0, settle: false } },
    { name: "a leap up after a flick that arrived going down", track: track(2520, { run: 5000, landed: 9900 }), to: 1000, act: nothing, want: { settle: false } },
    { name: "a leap the other way from a flick that arrived going up", track: track(1000, { run: 5000, landed: 9900, heading: -1 }), to: 2000, act: nothing, want: { settle: false } },
    { name: "a leap leaves a timer running", track: track(1000, { run: 5000, moving: true }), to: 2000, act: nothing, want: { settle: false, moving: true } },
  ])
})

test("coming back up from below stops at the first screen", () => {
  const done: Partial<Told> = { state: "done", index: 9 }
  const below = (at: number) => track(at, { run: 3000 })
  const leapt = scrolled(below(6000), 1000, told(done), world())
  same(leapt.act, nothing, "a leap up into the first screen")
  holds(leapt, { landed: 10_000, heading: -1, down: false, settle: true }, "a leap up")
  // prettier-ignore
  check([
    { name: "what is left of it", told: done, track: leapt.track, to: 950, act: nothing, want: { run: 3000 } },
    { name: "a scroll up across the edge", told: done, track: below(3050), to: 2990, act: nothing, want: { landed: 10_000, heading: -1, run: 3890 } },
    { name: "a scroll down below it", told: done, track: below(6000), to: 6100, act: nothing, want: { settle: true, run: 3000 } },
  ])
})

test("paused or with reduced motion it goes one still picture at a time", () => {
  type Row = {
    name: string
    told: Partial<Told>
    owed?: number
    px: number
    act: Act
    after: number
  }
  // prettier-ignore
  const rows: Row[] = [
    { name: "small scrolls add up, 1", told: { index: 2 }, px: 121, act: nothing, after: 0.336111111 },
    { name: "small scrolls add up, 2", told: { index: 2 }, owed: 0.336111111, px: 121, act: nothing, after: 0.672222222 },
    { name: "small scrolls add up, 3", told: { index: 2 }, owed: 0.672222222, px: 121, act: step(3), after: 0.008333333 },
    { name: "it stops at the question", told: { index: 5 }, px: 900, act: step(6), after: 0 },
    { name: "at the question's step without the question, it shows it", told: { index: 6 }, px: 360, act: step(6), after: 0 },
    { name: "past the last step is the end", told: { index: 9, agreed: true }, px: 360, act: step(null, false, true), after: 0 },
    { name: "back from the end is the last step", told: { state: "done", index: 9, agreed: true }, px: -360, act: step(9, true), after: 0 },
    { name: "up on the first step isn't held against anyone", told: { index: 0 }, px: -720, act: nothing, after: 0 },
  ]
  for (const row of rows) {
    const on = track(4000, { run: 9000, moving: true, owed: row.owed ?? 0 })
    const got = scrolled(
      on,
      4000 + row.px,
      told({ ...row.told, stepwise: true }),
      world({ h: 2000 }),
    )
    same(got.act, row.act, row.name)
    assert.equal(got.up, row.px < 0, `${row.name}: up`)
    // The owed steps above are written to nine places.
    near(got.track.owed, row.after, row.name)
  }
})

test("a scroll that gets to the question or the end stops there", () => {
  // prettier-ignore
  const rows: { name: string; told: Partial<Told>; down: boolean; owed: number; landed: number | null }[] = [
    { name: "asking", told: { state: "asking", index: 6 }, down: true, owed: 0, landed: 10_000 },
    { name: "done", told: { state: "done", index: 9 }, down: true, owed: 0, landed: 10_000 },
    { name: "asking, on the way up", told: { state: "asking", index: 6 }, down: false, owed: 0, landed: null },
    { name: "telling", told: {}, down: true, owed: 0.5, landed: null },
  ]
  for (const row of rows) {
    const on = track(3000, { run: 5000, moving: true, owed: 0.5, down: row.down })
    const got = reached(on, told(row.told), world())
    assert.equal(got.owed, row.owed, `${row.name}: owed`)
    assert.equal(got.landed, row.landed, `${row.name}: landed`)
  }
})

test("there is as much page above as there is story behind, and one step more", () => {
  const stand = (got: Track) => ({
    at: got.at,
    run: got.run,
    moving: got.moving,
    landed: got.landed,
  })
  // prettier-ignore
  const rows: { name: string; told: Partial<Told>; track?: Track; at: number; run: number }[] = [
    { name: "at the question", told: { state: "asking", index: 6 }, at: 2520, run: 4500 },
    { name: "at the end", told: { state: "done", index: 9 }, at: 3960, run: 3960 },
    { name: "on the first step", told: { index: 0 }, at: 360, run: 4140 },
    { name: "at rest", told: { state: "chosen" }, at: 0, run: 4860 },
    { name: "too tall", told: { state: "asking", index: 6, tall: true }, at: 0, run: 0 },
    { name: "reading further down", told: {}, track: track(7000, { run: 3000 }), at: 7000, run: 3000 },
  ]
  for (const row of rows)
    for (const settle of [reached, rested]) {
      const got = settle(row.track ?? track(0), told(row.told), world())
      const expected = { at: row.at, run: row.run, moving: false, landed: null }
      assert.deepEqual(stand(got), expected, `${row.name}, ${settle.name}`)
    }

  const first = told({ index: 0 })
  const stopping = track(20, { run: 4140, moving: true, landed: 9900, rising: true })
  assert.deepEqual(
    stand(rested(stopping, first, world())),
    { at: 360, run: 4140, moving: false, landed: null },
    "within a slip of the top, so home has to be asked first",
  )
  // prettier-ignore
  const up: { name: string; at: number; rising: boolean; want: [at: number, run: number] }[] = [
    { name: "on the way up the page stays where it is", at: 260, rising: true, want: [260, 4040] },
    { name: "not on the way up it is put back", at: 260, rising: false, want: [360, 4140] },
    { name: "at the very top there is room again", at: 0, rising: true, want: [360, 4140] },
  ]
  for (const row of up) {
    const got = rested(track(row.at, { run: 4140, rising: row.rising }), first, world())
    assert.deepEqual([got.at, got.run], row.want, row.name)
  }
  const gliding = rested(track(1000, { run: 1000 }), told(), world({ gliding: true }))
  assert.deepEqual([gliding.at, gliding.run], [1000, 1000], "a glide gets no more room")
  const middle = rested(track(2400, { run: 5000 }), told(), world())
  assert.deepEqual([middle.at, middle.run], [1080, 4860], "in mid-story it moves up too")
  // Where it doesn't move the page, whatever else would.
  const low = track(0, { run: 5000 })
  // prettier-ignore
  const left: { name: string; told?: Partial<Told>; world?: Partial<World>; track: Track }[] = [
    { name: "while moving", track: { ...low, moving: true } },
    { name: "while gliding", world: { gliding: true }, track: low },
    { name: "without a drawing", world: { drawing: false }, track: low },
    { name: "in the plain version", told: { state: "plain" }, track: low },
  ]
  for (const state of ["intro", "chosen", "telling", "asking", "done"] as State[])
    left.push({
      name: `${state}, where the first screen isn't held`,
      told: { state },
      track: track(7000, { run: 3000 }),
    })
  for (const row of left)
    assert.equal(seated(row.track, told(row.told), world(row.world)), row.track, row.name)
})

test("at rest the page sits exactly where the story is, also when it was further down", () => {
  type Row = {
    name: string
    told: Partial<Told>
    track: Track
    want: [at: number, run: number, owed: number]
  }
  const held = (at: number, run: number, more: Partial<Track> = {}) => track(at, { run, ...more })
  // prettier-ignore
  const rows: Row[] = [
    { name: "a flick past the first step", told: { index: 0 }, track: held(1100, 4140), want: [360, 4140, 0] },
    { name: "the same on the way up", told: { index: 0 }, track: held(900, 4140, { rising: true }), want: [360, 4140, 0] },
    { name: "a flick past the end", told: { state: "done", index: 9 }, track: held(5000, 5000), want: [3960, 3960, 0] },
    { name: "a leap left the resting screen far down", told: { state: "chosen" }, track: held(4860, 4860), want: [0, 4860, 0] },
    { name: "a slip on the first screen is kept", told: { state: "intro" }, track: held(20, 4860, { owed: 0.05 }), want: [0, 4860, 0.05] },
  ]
  const wrong: Record<string, number[]> = {}
  for (const row of rows) {
    const got = rested(row.track, told(row.told), world())
    const stands = [got.at, got.run, got.owed]
    if (stands.join() !== row.want.join()) wrong[row.name] = stands
  }
  assert.deepEqual(wrong, {}, "where these rows left the page instead")
})

test("a press that begins a story puts the first screen where it is held", () => {
  type Row = {
    name: string
    told?: Partial<Told>
    world?: Partial<World>
    track: Track
    want: [at: number, run: number]
  }
  // The page is told of the story once it has begun: on its first step, six steps before the question, room 4140.
  const begun: Partial<Told> = { index: 0, left: 6 }
  const tall: Partial<Told> = { ...begun, tall: true }
  const gliding: Partial<World> = { gliding: true }
  // prettier-ignore
  const rows: Row[] = [
    { name: "a pick right after a scroll up", track: track(0, { run: 4860, moving: true, rising: true }), want: [360, 4500] },
    { name: "Play on a half-scrolled home that wasn't held", track: track(300, { run: 0 }), want: [360, 4500] },
    { name: "during the glide to the top", world: gliding, track: track(120, { rising: true }), want: [360, 4500] },
    { name: "from further down the held part, with a flick arriving", track: track(2000, { run: 3000, moving: true, landed: 9900 }), want: [360, 4500] },
    { name: "enlarged text leaves the page alone", told: tall, track: track(300, { moving: true, rising: true }), want: [300, 0] },
    { name: "enlarged text, but a glide lands at the top", told: tall, world: gliding, track: track(120, { rising: true }), want: [0, 0] },
  ]
  const wrong: Record<string, unknown> = {}
  for (const row of rows) {
    const got = pressed(row.track, told({ ...begun, ...row.told }), world(row.world))
    const stands = [got.at, got.run, got.moving, got.landed, got.rising]
    const want = [...row.want, false, null, false]
    if (stands.join() !== want.join()) wrong[row.name] = stands
  }
  assert.deepEqual(
    wrong,
    {},
    "where these rows left the page instead: at, run, moving, landed, rising",
  )
})

test("a press that moves the story forgets the rest that was waiting", () => {
  // Each right after a scroll up to within a slip of the top. The page is told of the press first, then of the step it led to.
  const up = track(20, { run: 4140, moving: true, rising: true, landed: 9900 })
  type Row = {
    name: string
    from: Partial<Told>
    to: Partial<Told>
    want: [at: number, run: number]
  }
  // prettier-ignore
  const rows: Row[] = [
    { name: "Next", from: { index: 0, left: 6 }, to: { index: 1, left: 5 }, want: [720, 4500] },
    { name: "Back", from: { index: 2, left: 4 }, to: { index: 1, left: 5 }, want: [720, 4500] },
    { name: "a step's dot", from: { index: 0, left: 6 }, to: { index: 4, left: 2 }, want: [1800, 4500] },
    { name: "Yes", from: { state: "asking", index: 6 }, to: { index: 7, agreed: true, left: 3 }, want: [2880, 4860] },
  ]
  const wrong: Record<string, unknown> = {}
  for (const row of rows) {
    const got = reached(movedOn(up, told(row.from), world()), told(row.to), world())
    const stands = [got.at, got.run, got.moving, got.landed, got.rising]
    const want = [...row.want, false, null, false]
    if (stands.join() !== want.join()) wrong[row.name] = stands
  }
  assert.deepEqual(
    wrong,
    {},
    "where these rows left the page instead: at, run, moving, landed, rising",
  )
})

test("a rest waits for the finger", () => {
  type Row = {
    name: string
    why: "due" | "lifted"
    fingers: number
    moving: boolean
    want: [what: string, moving: boolean]
  }
  // prettier-ignore
  const rows: Row[] = [
    { name: "the time is up", why: "due", fingers: 0, moving: true, want: ["rest", true] },
    { name: "the time is up under a finger", why: "due", fingers: 1, moving: true, want: ["nothing", true] },
    { name: "a glide ends under a finger, so a rest is owed", why: "due", fingers: 1, moving: false, want: ["nothing", true] },
    { name: "the last finger lifts with a rest owed", why: "lifted", fingers: 0, moving: true, want: ["start", true] },
    { name: "a tap, with nothing owed", why: "lifted", fingers: 0, moving: false, want: ["nothing", false] },
    { name: "one of two fingers lifts", why: "lifted", fingers: 1, moving: true, want: ["nothing", true] },
  ]
  const wrong: Record<string, unknown> = {}
  for (const row of rows) {
    const got = restStep(
      track(100, { moving: row.moving }),
      row.why,
      told(),
      world({ fingers: row.fingers }),
    )
    const stands = [got.do, got.track.moving]
    if (stands.join() !== row.want.join()) wrong[row.name] = stands
  }
  assert.deepEqual(wrong, {}, "what these rows did instead, and whether a rest is owed")
})

test("under a finger a rest does all but move the page or go home", () => {
  type Row = {
    name: string
    told?: Partial<Told>
    track: Track
    want: [at: number, run: number]
  }
  // prettier-ignore
  const rows: Row[] = [
    { name: "a glide has ended on the resting screen", told: { state: "chosen" }, track: track(0), want: [0, 4860] },
    { name: "a flick is caught and held", track: track(900, { run: 4860, moving: true, landed: 9900 }), want: [900, 4680] },
  ]
  const wrong: Record<string, unknown> = {}
  for (const row of rows) {
    const got = restStep(row.track, "due", told(row.told), world({ fingers: 1 }))
    const stands = [got.do, got.track.at, got.track.run, got.track.landed, got.track.moving]
    const want = ["nothing", ...row.want, null, true]
    if (stands.join() !== want.join()) wrong[row.name] = stands
  }
  assert.deepEqual(wrong, {}, "what these rows did: what, at, run, landed, moving")
})

test("the page isn't seated under a finger, and is once the last one lifts", () => {
  const second = told({ index: 1, left: 4 })
  const under = world({ fingers: 1 })
  type Row = {
    name: string
    got: () => Track
    want: [at: number, run: number, unseated: boolean]
  }
  const held = (at: number, more: Partial<Track> = {}) => track(at, { run: 3780, ...more })
  // prettier-ignore
  const rows: Row[] = [
    { name: "a step the story takes by itself", got: () => seated(held(360), second, under), want: [360, 3780, true] },
    { name: "the same with no finger", got: () => seated(held(360), second, world()), want: [720, 4140, false] },
    { name: "where the page is already in its place", got: () => seated(held(720), second, under), want: [720, 4140, false] },
    { name: "on the way up from the first step nothing is owed", got: () => seated(held(260, { rising: true }), told({ index: 0 }), under), want: [260, 3780, false] },
    { name: "the rest after the lift seats it", got: () => rested(held(360, { unseated: true }), second, world()), want: [720, 4140, false] },
    { name: "starting over leaves nothing owed", got: () => startedOver(held(360, { unseated: true })), want: [0, 0, false] },
    { name: "nor does a press that begins a story", got: () => pressed(held(360, { unseated: true }), told({ index: 0, left: 6 }), world()), want: [360, 4500, false] },
  ]
  const wrong: Record<string, unknown> = {}
  for (const row of rows) {
    const got = row.got()
    const stands = [got.at, got.run, got.unseated]
    if (stands.join() !== row.want.join()) wrong[row.name] = stands
  }
  assert.deepEqual(wrong, {}, "where these rows left the page instead: at, run, unseated")
  const lift = restStep(held(360, { unseated: true }), "lifted", second, world())
  assert.equal(lift.do, "start", "a seat that is owed starts the timer at the lift")
})

test("the top is home: within a slip of it the resting screen sits there, held or not", () => {
  const chosen: Partial<Told> = { state: "chosen" }
  type Row = {
    name: string
    at: number
    rising?: boolean
    told?: Partial<Told>
    world?: Partial<World>
    want: [at: number, run: number, unseated: boolean]
  }
  // prettier-ignore
  const rows: Row[] = [
    { name: "stopped just short on the way up", at: 20, rising: true, want: [0, 4860, false] },
    { name: "the same, not on the way up", at: 20, want: [0, 4860, false] },
    { name: "before a pick too", at: 20, told: { state: "intro" }, want: [0, 4860, false] },
    { name: "past the slip it is left", at: 30, want: [30, 0, false] },
    { name: "under a finger it is owed", at: 20, world: { fingers: 1 }, want: [20, 0, true] },
    { name: "not during a glide", at: 20, world: { gliding: true }, want: [20, 0, false] },
    { name: "not with enlarged text", at: 20, told: { ...chosen, tall: true }, want: [20, 0, false] },
  ]
  const wrong: Record<string, unknown> = {}
  for (const row of rows) {
    const on = track(row.at, { run: 0, rising: row.rising ?? false })
    const got = rested(on, told({ ...chosen, ...row.told }), world(row.world))
    const stands = [got.at, got.run, got.unseated]
    if (stands.join() !== row.want.join()) wrong[row.name] = stands
  }
  assert.deepEqual(wrong, {}, "where these rows left the page instead: at, run, unseated")
  // Where the page isn't held, a rest still leaves no seat owed.
  const below = rested(track(700, { run: 360, unseated: true }), told(), world())
  assert.equal(below.unseated, false, "nothing is owed further down")
})

test("starting over, and coming back by a reload", () => {
  // prettier-ignore
  const rows: { name: string; at: number; want: number }[] = [
    { name: "while the first screen is held", at: 1000, want: 0 },
    { name: "further down", at: 5000, want: 2000 },
  ]
  for (const row of rows) {
    const on = track(row.at, { run: 3000, owed: 0.5, landed: 9900, moving: true, rising: true })
    assert.deepEqual(
      startedOver(on),
      { ...on, at: row.want, run: 0, owed: 0, landed: null, moving: false },
      row.name,
    )
  }
  // prettier-ignore
  const reloads: { name: string; at: number; tall?: boolean; expected: "manual" | "auto" | null }[] = [
    { name: "at the very top nothing is said", at: 0, expected: null },
    { name: "where the first screen is held", at: 100, expected: "manual" },
    { name: "at its edge", at: 3000, expected: "manual" },
    { name: "past it", at: 3001, expected: "auto" },
    { name: "too tall to be held", at: 100, tall: true, expected: "auto" },
  ]
  for (const row of reloads)
    assert.equal(restores(track(row.at, { run: 3000 }), row.tall ?? false), row.expected, row.name)
})

test("which way the page last moved", () => {
  // prettier-ignore
  const rows: { name: string; world?: Partial<World>; told?: Partial<Told>; track: Track; to: number; rising: boolean }[] = [
    { name: "a scroll up", track: track(1000, { run: 5000 }), to: 964, rising: true },
    { name: "a scroll down", track: track(1000, { run: 5000, rising: true }), to: 1036, rising: false },
    { name: "less than a pixel changes nothing", track: track(1000, { run: 5000, rising: true }), to: 1000.5, rising: true },
    { name: "the page's own glide", world: { gliding: true }, track: track(1000, { run: 5000 }), to: 964, rising: true },
    { name: "a leap", track: track(2520, { run: 5000 }), to: 0, rising: true },
    { name: "a wobble that is let go", track: track(1000, { run: 1500, moving: true, landed: 9900 }), to: 972, rising: true },
    { name: "below the first screen", track: track(6000, { run: 3000, rising: true }), to: 6100, rising: false },
  ]
  for (const row of rows) {
    const got = scrolled(row.track, row.to, told(row.told), world(row.world))
    assert.equal(got.track.rising, row.rising, row.name)
    if (row.name === "a wobble that is let go")
      assert.equal(got.track.down, true, "down stays as it was")
  }
})
