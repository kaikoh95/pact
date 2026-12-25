import assert from "node:assert/strict"
import { test } from "node:test"
import { onBox, seatAt } from "../src/flight.ts"
import { currentPlace, decide, moved } from "../src/places.ts"
import type { Avatar } from "../src/journey/light.ts"
import type { Box, Boxed, Choice, Now, Spot, View } from "../src/places.ts"

// A box as where its top is in the window and how high it is; null: not shown.
type At = [top: number, height: number] | null
type Stand = {
  h: number
  bottom: number
  rest?: number
  tall?: number
  film?: At
  faqs?: At
  install?: At
  signup?: At
}

const box = (at: At): Box | null => at && { top: at[0], bottom: at[0] + at[1], height: at[1] }

const view = ({
  h,
  bottom,
  rest = 5000,
  tall = h,
  film = null,
  faqs = null,
  install = null,
  signup = null,
}: Stand): View => ({
  h,
  bottom,
  rest,
  tall,
  rects: { film: box(film), faqs: box(faqs), install: box(install), signup: box(signup) },
})

type Row = Stand & { name: string; current: Spot; place: Spot }

function check(rows: Row[]) {
  for (const row of rows) assert.equal(currentPlace(view(row), row.current), row.place, row.name)
}

test("the current place, by where the boxes stand", () => {
  const h = 900
  // prettier-ignore
  check([
    { name: "home holds while most of the first screen is there", h, current: "home", bottom: 400, film: [556, 630], place: "home" },
    { name: "home is left at 44%", h, current: "home", bottom: 396, film: [556, 630], place: "film" },
    { name: "and taken back only above half", h, current: "film", bottom: 440, film: [600, 630], place: "film" },
    { name: "above half it is home", h, current: "film", bottom: 451, film: [611, 630], place: "home" },
    { name: "nearest to the line", h, current: "home", bottom: -100, film: [-310, 630], faqs: [440, 132], place: "film" },
    { name: "the current one has slack", h, current: "faqs", bottom: -100, film: [-310, 630], faqs: [440, 132], place: "faqs" },
    { name: "but no more than that", h, current: "faqs", bottom: -100, film: [-300, 630], faqs: [450, 132], place: "film" },
    { name: "the current one needs only half as much", h, current: "film", bottom: -500, film: [-480, 630], faqs: [520, 132], place: "film" },
    { name: "less than half is not enough", h, current: "film", bottom: -500, film: [-481, 630], faqs: [519, 132], place: "faqs" },
    { name: "not at the end yet: the line is at 360", h, current: "home", bottom: -900, rest: 360, faqs: [100, 132], signup: [500, 48], place: "faqs" },
    { name: "at the end the line has come down", h, current: "faqs", bottom: -900, rest: 0, faqs: [100, 132], signup: [500, 48], place: "signup" },
    { name: "a form that has gone is no place", h, current: "faqs", bottom: -900, rest: 0, faqs: [100, 132], place: "faqs" },
  ])
})

test("where no box is enough in view", () => {
  // prettier-ignore
  check([
    { name: "a sliver of the film is no place while the first screen shows", current: "home", h: 390, bottom: 20, film: [360, 286], place: "home" },
    { name: "once the first screen has gone, it is", current: "home", h: 390, bottom: 0, film: [340, 286], place: "film" },
    { name: "ten pixels back it still is", current: "film", h: 390, bottom: 10, film: [350, 286], place: "film" },
    { name: "also when the film has just left the window", current: "film", h: 390, bottom: 10, film: [395, 286], place: "film" },
    { name: "further back it is home", current: "film", h: 390, bottom: 30, film: [370, 286], place: "home" },
    { name: "the current one stays while any of it is in the window", current: "faqs", h: 320, bottom: -2000, rest: 32, faqs: [-263, 264], signup: [311, 73], place: "faqs" },
    { name: "and ten pixels after it has left", current: "signup", h: 320, bottom: -2000, faqs: [-254, 264], signup: [320, 73], place: "signup" },
    { name: "further than the slack it has gone", current: "faqs", h: 320, bottom: -2000, faqs: [-284, 264], signup: [290, 73], place: "signup" },
    { name: "nothing at all in the window keeps the place they had", current: "faqs", h: 390, bottom: -2000, faqs: [-500, 264], signup: [800, 73], place: "faqs" },
    { name: "and home stays home until a box shows", current: "home", h: 390, bottom: -2000, faqs: [-500, 264], signup: [800, 73], place: "home" },
    { name: "a place whose box has gone isn't kept", current: "signup", h: 390, bottom: -2000, faqs: [-500, 264], place: "home" },
  ])
})

// Whole pages in page coordinates, built from the sizes in style.css. C to E are like enlarged text on a low window.
// free is how much of the window's top the circle takes, circle where its sides are, size what the flying avatar's canvas measures, and across where the boxes stand sideways.
type Page = {
  name: string
  h: number
  stage: number
  film: [number, number]
  faqs: [number, number]
  install?: [number, number]
  signup: [number, number]
  length: number
  free: number
  circle: [left: number, right: number]
  size: number
  across: [left: number, right: number]
}
// prettier-ignore
const PAGES: Page[] = [
  { name: "A 1440x900", h: 900, stage: 900, film: [1207, 630], faqs: [2113, 132], signup: [2578, 48], length: 2906, free: 111, circle: [670.5, 769.5], size: 72, across: [160, 1280] },
  { name: "B 440x956", h: 956, stage: 956, film: [1207, 230], faqs: [1594, 132], signup: [1961, 48], length: 2256, free: 90, circle: [181, 259], size: 48, across: [16, 424] },
  { name: "C low, very large text", h: 320, stage: 1000, film: [1462, 216], faqs: [1883, 138], signup: [2336, 73], length: 2700, free: 72, circle: [190, 250], size: 48, across: [16, 424] },
  { name: "D low, large text", h: 390, stage: 1200, film: [1540, 286], faqs: [2046, 138], signup: [2474, 73], length: 2900, free: 72, circle: [190, 250], size: 48, across: [16, 424] },
  { name: "E more than a window of nothing before the email", h: 320, stage: 1000, film: [1462, 216], faqs: [1883, 138], signup: [2420, 73], length: 2784, free: 72, circle: [190, 250], size: 48, across: [16, 424] },
  { name: "G 1440x900 with the steps to install", h: 900, stage: 900, film: [1207, 630], install: [2102, 523], faqs: [2946, 210], signup: [3489, 48], length: 3862, free: 111, circle: [670.5, 769.5], size: 72, across: [192, 1248] },
  { name: "F like A, its film under the circle", h: 900, stage: 900, film: [1207, 630], faqs: [2113, 132], signup: [2578, 48], length: 2906, free: 111, circle: [670.5, 769.5], size: 72, across: [700, 1280] },
]

// tall is the window at its largest, when the browser's bars are away.
function scrolledTo(page: Page, y: number, tall = page.h): View {
  const at = ([top, height]: [number, number]): At => [top - y, height]
  return view({
    h: page.h,
    tall,
    bottom: page.stage - y,
    rest: Math.max(0, page.length - page.h - y),
    film: at(page.film),
    faqs: at(page.faqs),
    install: page.install ? at(page.install) : null,
    signup: at(page.signup),
  })
}

// Down by ten from the offset to the end of the page, and back up over the same positions to the top.
function walk(page: Page, offset: number) {
  const end = page.length - page.h
  const grid: number[] = []
  for (let y = offset; y < end; y += 10) grid.push(y)
  const down = [...grid, end]
  const up = grid.toReversed()
  if (offset > 0) up.push(0)
  return { down, up }
}

test("a to-and-fro of ten pixels never changes the place twice", () => {
  const flickered = new Set<string>()
  for (const page of PAGES)
    for (let offset = 0; offset < 10; offset++) {
      const { down, up } = walk(page, offset)
      let place: Spot = "home"
      for (const [ys, way] of [
        [down, 1],
        [up, -1],
      ] as const)
        for (const y of ys) {
          const next = currentPlace(scrolledTo(page, y), place)
          if (next !== place) {
            const back = Math.min(Math.max(y - 10 * way, 0), page.length - page.h)
            const there = currentPlace(scrolledTo(page, back), next)
            const again = currentPlace(scrolledTo(page, y), there)
            if (there !== next || again !== next) flickered.add(page.name)
          }
          place = next
        }
    }
  assert.deepEqual([...flickered], [], "pages on which the place flickered")
})

test("each place comes once on the way down and once on the way up", () => {
  const wrong = new Map<string, { down: Spot[]; up: Spot[] }>()
  for (const page of PAGES)
    for (let offset = 0; offset < 10; offset++) {
      let place: Spot = "home"
      const changes = (ys: number[]) => {
        const seen: Spot[] = []
        for (const y of ys) {
          const next = currentPlace(scrolledTo(page, y), place)
          if (next !== place) seen.push(next)
          place = next
        }
        return seen
      }
      const { down, up } = walk(page, offset)
      const got = { down: changes(down), up: changes(up) }
      const boxes = page.install ? "film,install,faqs,signup" : "film,faqs,signup"
      const back = page.install ? "faqs,install,film,home" : "faqs,film,home"
      const right = got.down.join() === boxes && got.up.join() === back
      if (!right && !wrong.has(page.name)) wrong.set(page.name, got)
    }
  assert.deepEqual(Object.fromEntries(wrong), {}, "pages with other places than one each")
})

test("a choice from the menu holds until the visitor moves the page", () => {
  const stand: Stand = { h: 900, bottom: -500, rest: 0, faqs: [100, 132], signup: [500, 48] }
  const looking = () => view(stand)
  const faqsAt = (at: At) => () => view({ ...stand, faqs: at })
  const unread = (): View => assert.fail("the view was read")
  const still: Now = { gliding: false, moved: false, gone: false }
  const picked: Choice = { held: "faqs", check: false }
  const due: Choice = { held: "faqs", check: true }
  type Case = {
    name: string
    choice: Choice
    now: Now
    current?: Spot
    view: () => View
    place: Spot
    held: Spot | null
    check: boolean
  }
  // prettier-ignore
  const rows: Case[] = [
    { name: "held during its own glide", choice: due, now: { ...still, gliding: true, moved: true }, view: unread, place: "faqs", held: "faqs", check: true },
    { name: "kept at rest while its box is in view", choice: due, now: still, view: looking, place: "faqs", held: "faqs", check: false },
    { name: "let go at rest if its box starts above the window", choice: due, now: still, view: faqsAt([-1, 132]), place: "signup", held: null, check: false },
    { name: "let go at rest if too little of it shows", choice: due, now: still, view: faqsAt([850, 132]), place: "signup", held: null, check: false },
    { name: "kept without a check, wherever it is", choice: picked, now: still, view: faqsAt([850, 132]), place: "faqs", held: "faqs", check: false },
    { name: "the visitor's own move ends it", choice: picked, now: { ...still, moved: true }, view: looking, place: "signup", held: null, check: false },
    { name: "home is never checked", choice: { held: "home", check: true }, now: still, view: looking, place: "home", held: "home", check: false },
    { name: "a box that has gone leaves no place", choice: { held: null, check: false }, now: { ...still, gone: true }, current: "signup", view: unread, place: "home", held: "home", check: false },
  ]
  for (const row of rows)
    assert.deepEqual(
      decide(row.choice, row.now, row.current ?? "faqs", row.view),
      { choice: { held: row.held, check: row.check }, place: row.place },
      row.name,
    )
})

test("the field being typed in is the current place while it is in view", () => {
  // The answers are nearest to the line. The email field is in the window too, far below it.
  const stand: Stand = { h: 900, bottom: -500, faqs: [300, 132], signup: [700, 48] }
  const still: Now = { gliding: false, moved: false, gone: false, typed: "signup" }
  const rows: {
    name: string
    choice: Choice
    now: Now
    signup?: At
    place: Spot
    held: Spot | null
  }[] = [
    { name: "it beats the nearest box", choice: { held: null, check: false }, now: still, place: "signup", held: "signup" }, // prettier-ignore
    { name: "and a choice from the menu", choice: { held: "faqs", check: true }, now: still, place: "signup", held: "signup" }, // prettier-ignore
    { name: "also while the browser scrolls it into view", choice: { held: null, check: false }, now: { ...still, moved: true }, place: "signup", held: "signup" }, // prettier-ignore
    { name: "a glide is seen through first", choice: { held: "faqs", check: false }, now: { ...still, gliding: true }, place: "faqs", held: "faqs" }, // prettier-ignore
    { name: "scrolled out of view, the page decides", choice: { held: "signup", check: false }, now: { ...still, moved: true }, signup: [1400, 48], place: "faqs", held: null }, // prettier-ignore
    { name: "left, it stays until the page moves", choice: { held: "signup", check: false }, now: { ...still, typed: null }, place: "signup", held: "signup" }, // prettier-ignore
  ]
  for (const row of rows) {
    const looking = () => view({ ...stand, signup: row.signup ?? stand.signup! })
    assert.deepEqual(
      decide(row.choice, row.now, "faqs", looking),
      { choice: { held: row.held, check: false }, place: row.place },
      row.name,
    )
  }
})

test("a page that got shorter isn't the visitor moving it", () => {
  const rows = [
    { name: "less than a pixel", from: 100, to: 100.5, furthest: 900, moved: false },
    { name: "a pixel", from: 100, to: 101, furthest: 900, moved: true },
    { name: "up from the furthest", from: 900, to: 700, furthest: 900, moved: true },
    { name: "within a pixel of the furthest", from: 901, to: 700, furthest: 900, moved: true },
    { name: "the page got shorter", from: 902, to: 700, furthest: 700, moved: false },
  ]
  for (const row of rows) assert.equal(moved(row.from, row.to, row.furthest), row.moved, row.name)
})

// A box of a page as it stands in the window at y, with its words above it, and the seat on it.
function sitting(page: Page, place: Boxed, kind: Avatar, y: number) {
  const [at, height] = page[place]!
  const [left, right] = page.across
  const box = { left, right, top: at - y, bottom: at - y + height }
  const text = { left: left + 90, right: right - 90, top: box.top - 70, bottom: box.top - 40 }
  const room = { h: page.h, top: page.free, left: page.circle[0], right: page.circle[1] }
  const [x, middle, size] = seatAt(place, kind, box, text, page.size, room)
  return { box, room, x, middle, size }
}

test("the avatar's seat is in the window at every place", () => {
  const wrong = new Map<string, string>()
  for (const page of PAGES)
    for (const kind of ["fire", "water"] as const)
      for (let offset = 0; offset < 10; offset++) {
        const { down, up } = walk(page, offset)
        let place: Spot = "home",
          on = false
        for (const y of [...down, ...up]) {
          place = currentPlace(scrolledTo(page, y), place)
          if (place === "home") {
            on = false
            continue
          }
          const { box, room, x, middle, size } = sitting(page, place, kind, y)
          const was = on
          on = onBox(box, room, [x, middle, size, 1], was, false)
          // What is free for an avatar there: below the circle if it would pass under it, the whole window beside it.
          const under = x - size / 2 < room.right && x + size / 2 > room.left
          const free = under ? page.free : 0
          const shows = Math.min(box.bottom, page.h) - Math.max(box.top, free)
          // Across the left side of the outline, which stands 6 px around the box, and nowhere past it at either end.
          const onOutline =
            x - size / 2 <= box.left &&
            x + size / 2 >= box.left &&
            middle + size / 2 >= box.top - 6 &&
            middle - size / 2 <= box.bottom
          const right = on
            ? (middle - size / 2 >= free || middle === box.bottom) && middle <= page.h && onOutline
            : shows <= 0 || (!was && shows < size / 2)
          if (!right && !wrong.has(page.name))
            wrong.set(page.name, `${kind} at ${place}, y ${y}, ${on ? "out" : "home"}: middle ${middle}, shows ${shows}`) // prettier-ignore
        }
      }
  assert.deepEqual(Object.fromEntries(wrong), {}, "pages with the avatar where it can't be seen")
})

test("the seat moves no faster than the page where it starts to slide", () => {
  const page = PAGES[0]!
  let before = sitting(page, "film", "fire", 900)
  for (let y = 901; y <= 1800; y++) {
    const after = sitting(page, "film", "fire", y)
    assert.ok(Math.abs(after.middle - before.middle) <= 2, `the middle jumps at y ${y}`)
    assert.equal(after.x, before.x, `x changes at y ${y}`)
    before = after
  }
})

// Safari's bars come back as the page goes up, so the window is lower that way than on the way down. The page itself is
// sized by its largest and smallest window, and doesn't move. Turning back brings the other height with it.
test("Safari's bars coming and going never make the place flicker", () => {
  const BARS = 80
  const flickered = new Map<string, string>()
  for (const page of PAGES)
    for (let offset = 0; offset < 10; offset++) {
      const { down, up } = walk(page, offset)
      const low: Page = { ...page, h: page.h - BARS }
      let place: Spot = "home"
      for (const [ys, way, here, turned] of [
        [down, 1, page, low],
        [up, -1, low, page],
      ] as const)
        for (const y of ys) {
          const next = currentPlace(scrolledTo(here, y, page.h), place)
          if (next !== place) {
            const back = Math.min(Math.max(y - 10 * way, 0), page.length - page.h)
            const there = currentPlace(scrolledTo(turned, back, page.h), next)
            const again = currentPlace(scrolledTo(here, y, page.h), there)
            if ((there !== next || again !== next) && !flickered.has(page.name))
              flickered.set(page.name, `${place} to ${next} at y ${y}, going ${way > 0 ? "down" : "up"}: back ${there}, on again ${again}`) // prettier-ignore
          }
          place = next
        }
    }
  assert.deepEqual(Object.fromEntries(flickered), {}, "pages on which the place flickered")
})
