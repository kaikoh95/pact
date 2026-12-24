import assert from "node:assert/strict"
import { test } from "node:test"
import { currentPlace, decide, moved } from "../src/places.ts"
import type { Box, Choice, Now, Spot, View } from "../src/places.ts"

// A box as where its top is in the window and how high it is; null: not shown.
type At = [top: number, height: number] | null
type Stand = { h: number; bottom: number; rest?: number; film?: At; faqs?: At; signup?: At }

const box = (at: At): Box | null => at && { top: at[0], bottom: at[0] + at[1], height: at[1] }

const view = ({
  h,
  bottom,
  rest = 5000,
  film = null,
  faqs = null,
  signup = null,
}: Stand): View => ({
  h,
  bottom,
  rest,
  rects: { film: box(film), faqs: box(faqs), signup: box(signup) },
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
    { name: "further back it is home", current: "film", h: 390, bottom: 30, film: [370, 286], place: "home" },
    { name: "the current one stays while any of it is in the window", current: "faqs", h: 320, bottom: -2000, rest: 32, faqs: [-263, 264], signup: [311, 73], place: "faqs" },
    { name: "further than the slack it has gone", current: "faqs", h: 320, bottom: -2000, faqs: [-284, 264], signup: [290, 73], place: "signup" },
  ])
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
