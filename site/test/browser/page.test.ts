import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import type { Page, Route } from "playwright"
import { seatAt } from "../../src/flight.ts"
import { by, calls, clean, jump, jumpPast, open, start, state, stop, until } from "./open.ts"

declare global {
  interface Window {
    /** A menu's glide, kept back by the test until it asks for it. */
    glide: () => void
  }
}

const LIMIT = { timeout: 20_000 }
const SIZES = {
  small: { width: 320, height: 568 },
  phone: { width: 390, height: 844 },
  large: { width: 440, height: 956 },
  wide: { width: 1440, height: 900 },
}

before(start)
after(stop)

const visible = (page: Page, selector: string) => page.locator(selector).isVisible()
const pick = (page: Page, kind: string) => page.locator(`#picks [data-kind="${kind}"]`).click()
const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const box = (page: Page, selector: string) =>
  page.locator(selector).evaluate(element => element.getBoundingClientRect().toJSON() as DOMRect)
const overTall = (page: Page) =>
  page.evaluate(
    () => document.querySelector("#stage")!.getBoundingClientRect().height - innerHeight,
  )
const filmLit = () => !!document.querySelector("#film .frame.lit")
const circleShows = () => !document.querySelector<HTMLElement>("#round")!.hidden
const landed = () => {
  const flyer = document.querySelector<HTMLElement>("#flyer")!
  return !flyer.hidden && !flyer.classList.contains("flying")
}
const scrolledTo = (page: Page) => page.evaluate(() => scrollY)
const focused = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate(element => element === document.activeElement)
const tooTall = (page: Page) =>
  page.evaluate(() => {
    const stage = document.querySelector<HTMLElement>("#stage")!
    return stage.offsetHeight > parseFloat(getComputedStyle(stage).minHeight) + 1
  })
const lit = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll(".lit")].map(element => element.id || "film"))
/** The logo, pressed where the page is: a click by the pointer would first scroll to it. */
const logo = (page: Page) => page.locator("header .brand").dispatchEvent("click")
/** The circle, then one of its places. */
const go = async (page: Page, place: string) => {
  await page.locator("#circle").click()
  await page.locator(`#places [data-to="${place}"]`).click()
}
/** A Pact picked, and the page just past the first screen with the circle there. */
const past = async (page: Page, kind = "grass") => {
  await pick(page, kind)
  await jumpPast(page)
  await until(page, circleShows)
}

// The box that goes with each place, and the words above it.
// id: what lit() calls the box.
const PLACES = {
  film: { id: "film", on: "#film .frame", words: "#film h2 + p" },
  faqs: { id: "answers", on: "#answers", words: "#facts h2" },
  install: { id: "setup", on: "#setup", words: "#install h2" },
  signup: { id: "email", on: "#email", words: "#soon h2 + p" },
} as const
type Place = keyof typeof PLACES

/** How far the middle of the flying avatar is from its seat on a place's box. */
const offSeat = async (page: Page, place: Place) => {
  const { on, words } = PLACES[place]
  const flyer = await box(page, "#flyer")
  // The part of the window the seat is kept in, as the flight reads it.
  const room = await page.evaluate(() => {
    const round = document.querySelector<HTMLElement>("#round")!
    const circle = document.querySelector<HTMLElement>("#circle")!
    const left = round.offsetLeft + circle.offsetLeft
    const top = round.offsetTop + circle.offsetHeight
    return { h: innerHeight, top, left, right: left + circle.offsetWidth }
  })
  const [x, y] = seatAt(
    place,
    "fire",
    await box(page, on),
    await box(page, words),
    await page.locator("#flyer").evaluate(element => (element as HTMLElement).offsetWidth),
    room,
  )
  return Math.hypot(flyer.x + flyer.width / 2 - x, flyer.y + flyer.height / 2 - y)
}

/** Waits until one box is outlined and the avatar stands on its seat there: that of the place named, or of whichever it is. */
const standsAt = async (page: Page, wanted?: Place) => {
  for (;;) {
    const outlined = await lit(page)
    assert.ok(outlined.length <= 1, `more than one box is outlined: ${outlined.join(", ")}`)
    const names = Object.keys(PLACES) as Place[]
    const place = names.find(name => PLACES[name].id === outlined[0])
    if (place && (!wanted || place === wanted) && (await page.evaluate(landed)))
      if ((await offSeat(page, place)) <= 1) return
    await page.clock.runFor(20)
  }
}

/** The strongest the line is drawn within a few pixels of a point in the window, from 0 to 255. */
const inkNear = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([x, y]) => {
      const line = document.querySelector<HTMLCanvasElement>("#line")!
      const r = line.getBoundingClientRect()
      const sharp = line.width / r.width
      const copy = new OffscreenCanvas(line.width, line.height)
      const pen = copy.getContext("2d", { willReadFrequently: true })!
      pen.drawImage(line, 0, 0)
      const { data } = pen.getImageData((x - r.x) * sharp - 6, (y - r.y) * sharp - 6, 12, 12)
      return Math.max(...data.filter((_, i) => i % 4 === 3))
    },
    [x, y] as const,
  )

/** Runs every row, and names each one that fails, so that one failing row doesn't hide the next. */
const every = async (rows: Record<string, () => Promise<void>>) => {
  const failed: string[] = []
  for (const [name, row] of Object.entries(rows))
    await row().catch((error: Error) => failed.push(`${name}: ${error.message}`))
  assert.deepEqual(failed, [])
}

test("the first screen fits the window, and nothing goes sideways", LIMIT, async t => {
  const page = await open(t)
  for (const [name, size] of Object.entries(SIZES)) {
    await page.setViewportSize(size)
    assert.equal(await sideways(page), 0, `${name}: sideways`)
    assert.ok((await overTall(page)) <= 0.5, `${name}: the first screen is taller than the window`)
    for (const button of ['[data-kind="water"]', '[data-kind="fire"]', '[data-kind="grass"]']) {
      const r = await box(page, `#picks ${button}`)
      assert.ok(r.height > 0 && r.left >= 0 && r.right <= size.width, `${name}: ${button} across`)
      assert.ok(r.bottom <= size.height + 0.5, `${name}: ${button} ends below the window`)
    }
    const pause = await box(page, "#pause")
    assert.ok(pause.height > 0 && pause.right <= size.width, `${name}: Pause across`)
    assert.ok(pause.bottom <= size.height + 0.5, `${name}: Pause ends below the window`)
    if (name === "phone" || name === "large") {
      const gap = (await box(page, "#picks legend")).top - (await box(page, "#intro > p")).bottom
      assert.ok(gap >= 8 && gap <= 40.5, `${name}: ${gap} px between the line and the legend`)
    }
  }

  // The same again at rest with one Pact.
  await page.setViewportSize(SIZES.phone)
  await pick(page, "grass")
  await logo(page)
  await page.clock.runFor(300)
  assert.equal(await state(page), "chosen")
  for (const [name, size] of Object.entries({ ...SIZES, side: { width: 844, height: 390 } })) {
    await page.setViewportSize(size)
    const at = `at rest, ${name}`
    assert.equal(await sideways(page), 0, `${at}: sideways`)
    assert.ok((await overTall(page)) <= 0.5, `${at}: the first screen is taller than the window`)
    for (const button of ['#picks [data-kind="grass"]', "#other", "#pause"]) {
      const r = await box(page, button)
      assert.ok(r.height > 0 && r.left >= 0 && r.right <= size.width, `${at}: ${button} across`)
      assert.ok(r.bottom <= size.height + 0.5, `${at}: ${button} ends below the window`)
    }
    if (name === "phone" || name === "large") {
      const gap = (await box(page, "#picks legend")).top - (await box(page, "#intro > p")).bottom
      assert.ok(gap >= 8 && gap <= 40.5, `${at}: ${gap} px between the line and the legend`)
    }
  }
  clean(page)
})

test("the story asks, waits, and ends with room above the buttons", LIMIT, async t => {
  const page = await open(t, { viewport: SIZES.phone })
  const caption = () => page.locator("#now h2").textContent()
  for (const kind of ["water", "fire", "grass"])
    assert.ok(await visible(page, `#picks [data-kind="${kind}"]`), `${kind} shows`)
  assert.equal(await visible(page, "#circle"), false)

  await pick(page, "fire")
  assert.equal(await caption(), "You ask")
  await page.locator("#pause").click()
  await page.clock.runFor(10_000)
  assert.equal(await caption(), "You ask", "paused, it stays")
  assert.equal(await page.locator("#pause").getAttribute("aria-label"), "Play")
  await page.locator("#pause").click()

  await page.clock.runFor(26_000)
  assert.ok(await visible(page, "#ask"), "the question shows")
  await page.clock.runFor(60_000)
  assert.ok(await visible(page, "#ask"), "and waits")
  await page.locator("#yes").click()
  await page.clock.runFor(15_000)
  assert.equal(await state(page), "done")
  assert.ok(await visible(page, "#circle"), "the circle shows")
  assert.equal((await box(page, "#stage")).top, 0)

  for (const [name, room] of [
    ["phone", 30],
    ["large", 30],
    ["small", 16],
  ] as const) {
    await page.setViewportSize(SIZES[name])
    const gap = (await box(page, "#other")).top - (await box(page, "#done p")).bottom
    assert.ok(gap >= room, `${name}: ${gap} px above the buttons`)
    assert.ok((await overTall(page)) <= 0.5, `${name}: the first screen is taller than the window`)
    assert.equal(await sideways(page), 0, `${name}: sideways`)
  }
  clean(page)
})

test("a scroll carries the story, presses Yes, and only then moves the page", LIMIT, async t => {
  const page = await open(t, { viewport: SIZES.wide, random: 0.5 })
  const top = async () => (await box(page, "#stage")).top
  const scrollUntil = async (wanted: string) => {
    for (let i = 0; i < 30 && (await state(page)) !== wanted; i++) {
      await by(page, 300)
      await page.clock.runFor(400)
      assert.equal(await top(), 0, "the first screen stays put")
    }
    assert.equal(await state(page), wanted)
  }

  await by(page, 20)
  assert.equal(await state(page), "intro", "a slip isn't a scroll")
  await by(page, 400)
  assert.equal(await state(page), "telling")
  assert.deepEqual(
    (await calls(page)).filter(([name]) => name === "start").map(([, kind]) => kind),
    ["fire"],
  )
  await page.clock.runFor(200)
  await scrollUntil("asking")

  await page.clock.runFor(200)
  await by(page, 100)
  assert.equal(await page.locator("#yes.pressed").count(), 1, "Yes is pressed")
  assert.equal(await state(page), "asking")
  await page.clock.runFor(299)
  assert.equal(await state(page), "asking", "still held down")
  await page.clock.runFor(1)
  assert.equal(await state(page), "telling")
  assert.equal(await top(), 0)

  await scrollUntil("done")
  await page.clock.runFor(200)
  await by(page, 300)
  assert.equal(await top(), -300, "now the page moves")
  clean(page)

  // With reduced motion, as when paused, a scroll walks the story a step at a time.
  const still = await open(t, { reducedMotion: true })
  await pick(still, "fire")
  const captions = [
    { px: 360, caption: "Your Pact takes it on" },
    { px: 360, caption: "It uses the AI you already have" },
    { px: -360, caption: "Your Pact takes it on" },
  ]
  for (const { px, caption } of captions) {
    await by(still, px)
    await still.clock.runFor(200)
    assert.equal(await still.locator("#now h2").textContent(), caption, `after ${px} px`)
  }
  clean(still)
})

test("the top of the page is home: their one Pact, never the three again", LIMIT, async t => {
  // At rest the page is at its top, except where a row says it is further down.
  const resting = async (page: Page, kind: string, when: string, atTop = true) => {
    assert.equal(await state(page), "chosen", when)
    for (const selector of ["#intro h1", "#intro > p", "#other", "#pause"])
      assert.ok(await visible(page, selector), `${when}: ${selector} shows`)
    for (const other of ["water", "fire", "grass"])
      assert.equal(
        await visible(page, `#picks [data-kind="${other}"]`),
        other === kind,
        `${when}: ${other}`,
      )
    assert.equal(await page.locator("#pause").getAttribute("aria-label"), "Play", when)
    assert.equal(await visible(page, "#dots"), false, when)
    if (!atTop) return
    assert.equal(await scrolledTo(page), 0, `${when}: the page is at the top`)
    assert.equal((await box(page, "#stage")).top, 0, `${when}: the first screen is in place`)
  }
  const fernFocused = (page: Page) =>
    page.locator('#picks [data-kind="grass"]').evaluate(e => e === document.activeElement)
  const starts = async (page: Page) =>
    (await calls(page)).filter(([name]) => name === "start").map(([, kind]) => kind)

  const page = await open(t, { reducedMotion: true })
  await pick(page, "grass")
  assert.deepEqual(await starts(page), ["grass"])
  await jump(page, 0)
  await page.clock.runFor(200)
  await resting(page, "grass", "after a jump to the top")
  assert.ok((await calls(page)).some(([name]) => name === "intro"))

  const play = async (times: number) => {
    await page.locator("#pause").click()
    assert.equal(await state(page), "telling")
    assert.deepEqual(await starts(page), Array(times).fill("grass"))
  }
  await play(2)
  for (let i = 0; i < 4; i++) {
    await by(page, -100)
    await page.clock.runFor(200)
  }
  await resting(page, "grass", "after a scroll up in small moves")
  await play(3)

  await page.locator("#other").click()
  for (const kind of ["water", "fire", "grass"])
    assert.ok(await visible(page, `#picks [data-kind="${kind}"]`), `${kind} shows`)
  assert.ok(await fernFocused(page), "Fern has the focus")

  await page.locator("header .brand").click()
  await resting(page, "grass", "after the logo")
  await page.clock.runFor(300) // the glide to the top has to be over before a scroll counts
  await by(page, 400)
  assert.equal(await state(page), "telling")
  assert.deepEqual(await starts(page), Array(4).fill("grass"))

  await page.keyboard.press("Home")
  await resting(page, "grass", "after the Home key")
  assert.ok(await fernFocused(page), "Fern has the focus after the Home key")
  const hop = (await calls(page)).findLast(([name]) => name === "look")
  assert.equal(hop?.[1], "grass", "a focus from the keyboard makes it hop")
  clean(page)

  const leapt = await open(t, { reducedMotion: true, random: 0 })
  await jumpPast(leapt)
  await until(leapt, () => !document.querySelector<HTMLElement>("#round")!.hidden)
  // The page stays where the leap took it, past the first screen.
  await resting(leapt, "water", "past the first screen", false)
  await jump(leapt, 0)
  await resting(leapt, "water", "back from a leap")
  clean(leapt)

  // In full motion. Home moves nothing here, as the way scrolled is taken back first, so no glide runs.
  const moving = await open(t)
  await pick(moving, "grass")
  await moving.clock.runFor(26_000)
  assert.equal(await state(moving), "asking")
  await moving.locator("header .brand").click()
  await resting(moving, "grass", "home from the question")
  await moving.clock.runFor(300)
  await pick(moving, "grass")
  assert.equal(await state(moving), "telling", "their Pact starts the story")
  assert.deepEqual(await starts(moving), ["grass", "grass"])
  await moving.clock.runFor(26_000)
  await moving.locator("#yes").click()
  await moving.clock.runFor(15_000)
  assert.equal(await state(moving), "done")
  await go(moving, "home")
  await resting(moving, "grass", "the menu's Home from the end")
  clean(moving)
})

test(
  "the avatar flies to the film, and its line lies between the boxes and the circle",
  LIMIT,
  async t => {
    const page = await open(t, { viewport: SIZES.wide })
    // The circle grows in by a CSS animation, which runs on real time, and the line starts at its middle.
    await page.locator("#circle").evaluate(circle => (circle.style.transition = "none"))
    await pick(page, "fire")
    await jumpPast(page)
    // Once it has left the circle's middle, and before it lands.
    await until(page, () => {
      const middle = (selector: string) => {
        const r = document.querySelector(selector)!.getBoundingClientRect()
        return [r.x + r.width / 2, r.y + r.height / 2] as const
      }
      const [a, b] = [middle("#flyer"), middle("#circle")]
      return !!document.querySelector("#flyer.flying") && Math.hypot(a[0] - b[0], a[1] - b[1]) > 20
    })
    const middle = async (selector: string) => {
      const r = await box(page, selector)
      return [r.x + r.width / 2, r.y + r.height / 2] as const
    }
    const flying = await middle("#flyer")
    const circle = await middle("#circle")
    await standsAt(page, "film")
    const seat = await middle("#flyer")
    // How far along the straight way from the circle to the seat it was: 0 at the one, 1 at the other.
    const [dx, dy] = [seat[0] - circle[0], seat[1] - circle[1]]
    const along =
      ((flying[0] - circle[0]) * dx + (flying[1] - circle[1]) * dy) / (dx * dx + dy * dy)
    assert.ok(along > 0 && along < 1, `in flight it was ${along} of the way`)

    // The line is faint where it leaves the circle and solid where it reaches the avatar.
    assert.ok((await inkNear(page, ...circle)) > 0, "the line reaches the circle")
    assert.ok((await inkNear(page, ...seat)) > 128, "the line reaches the avatar")

    // Which of two lies over the other, in the middle of the first.
    const over = await page.evaluate(() => {
      const find = (selector: string) => document.querySelector<HTMLElement>(selector)!
      for (const selector of ["#line", "#flyer"]) find(selector).style.pointerEvents = "auto"
      return [
        ["#circle", "#circle", "#line"],
        ["#flyer", "#flyer", "#line"],
        ["#film .frame", "#line", "#film .frame"],
      ].map(([middle, upper, lower]) => {
        const r = find(middle!).getBoundingClientRect()
        const stack = document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        const [a, b] = [stack.indexOf(find(upper!)), stack.indexOf(find(lower!))]
        return { pair: `${upper} over ${lower}`, holds: a >= 0 && b >= 0 && a < b }
      })
    })
    for (const { pair, holds } of over) assert.ok(holds, pair)

    // While it slides down its box's side, the browser holds it still: the page moves, and it doesn't wait for a script.
    const filmAt = async (top: number) => {
      await by(page, (await box(page, "#film .frame")).top - top)
      await page.clock.runFor(100)
      await standsAt(page, "film")
      return (await box(page, "#flyer")).top
    }
    const held = await filmAt(20)
    await by(page, 50)
    assert.equal((await box(page, "#flyer")).top, held, "it slides standing still in the window")
    // Back on the box's top edge it moves with the page again.
    const standing = await filmAt(200)
    await by(page, 50)
    assert.equal((await box(page, "#flyer")).top, standing - 50, "and with the page when it stands")

    await jump(page, 0)
    await until(page, () => {
      const hidden = (selector: string) => document.querySelector<HTMLElement>(selector)!.hidden
      return hidden("#flyer") && hidden("#line") && !document.querySelector(".lit")
    })
    clean(page)
  },
)

test("both menus work by keyboard, and with reduced motion nothing flies", LIMIT, async t => {
  // The film never arrives and is never played, so that what this browser can play doesn't matter.
  const page = await open(t, {
    viewport: SIZES.wide,
    reducedMotion: true,
    init: () => {
      HTMLMediaElement.prototype.play = async () => {}
    },
  })
  await page.route("**/*.mp4", () => {})
  const choose = async (letter: string) => {
    await page.locator("#circle").focus()
    for (const key of ["Enter", letter, "Enter"]) await page.keyboard.press(key)
  }
  await pick(page, "fire")
  await jumpPast(page)
  await until(page, filmLit)

  await choose("f")
  await until(page, () => !!document.querySelector("#answers.lit"))
  assert.ok(await focused(page, "#facts summary"), "the focus is on the first question")
  assert.equal(await visible(page, "#flyer"), false)
  assert.equal(await visible(page, "#line"), false)
  assert.equal((await calls(page)).filter(([name]) => name === "out").length, 0)

  await page.locator("#circle").focus()
  for (const key of ["Enter", "Escape"]) await page.keyboard.press(key)
  assert.equal(await visible(page, "#places"), false)
  assert.ok(await focused(page, "#circle"), "Escape puts the focus back on the circle")

  await choose("j")
  await until(page, filmLit)
  assert.ok(await focused(page, "#film video"), "the focus is on the film")
  await choose("i")
  await until(page, () => !!document.querySelector("#setup.lit"))
  assert.ok(await focused(page, "#setup a"), "the focus is on the download")
  await choose("o")
  await until(page, () => !!document.querySelector("#email.lit"))
  assert.ok(await focused(page, "#email"), "the focus is in the email field")
  await choose("h")
  await until(page, () => !document.querySelector(".lit"))
  assert.equal(await state(page), "chosen")
  assert.ok(await focused(page, '#picks [data-kind="fire"]'), "the focus is on their Pact")

  await page.locator(".appearance-trigger").focus()
  await page.keyboard.press("Enter")
  assert.ok(await focused(page, '[data-mode="system"]'), "the focus is on System")
  for (const key of ["d", "Enter"]) await page.keyboard.press(key)
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark")
  assert.equal(await visible(page, "#appearance-menu"), false)
  assert.ok(await focused(page, ".appearance-trigger"), "the focus is back on the button")
  clean(page)
})

test(
  "the avatar keeps its place through a change of motion, size, place or drawing",
  LIMIT,
  async t => {
    const page = await open(t, { viewport: SIZES.wide })
    await past(page, "fire")
    await standsAt(page, "film")

    await page.emulateMedia({ reducedMotion: "reduce" })
    await until(page, () =>
      ["#flyer", "#line"].every(id => document.querySelector<HTMLElement>(id)!.hidden),
    )
    assert.deepEqual(await lit(page), ["film"], "with reduced motion the outline stays")
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await standsAt(page, "film")

    // The narrower window keeps the film as the current place, so only the avatar has to move with its box.
    for (const size of [{ width: 844, height: 390 }, SIZES.wide, { width: 1100, height: 900 }]) {
      await page.setViewportSize(size)
      await page.clock.runFor(1000)
      // The page keeps its scroll in pixels, so at another size another box may be the current one.
      await standsAt(page)
    }
    await page.setViewportSize(SIZES.wide)
    await standsAt(page, "film")

    const stops = [
      { px: 100, place: "faqs" },
      { px: 100, place: "signup" },
      { px: -100, place: "faqs" },
      { px: -100, place: "film" },
      { px: 100, place: "signup" },
    ] as const
    for (const { px, place } of stops) {
      while ((await lit(page))[0] !== PLACES[place].id) {
        await by(page, px)
        await page.clock.runFor(100)
      }
      await standsAt(page, place)
    }

    await page.locator("#email").fill("mum@example.com")
    await page.locator('#interest [type="submit"]').click()
    await page.locator("#thanks.shown").waitFor()
    await until(page, () => {
      const flyer = document.querySelector<HTMLElement>("#flyer")!
      return flyer.hidden && !document.querySelector(".lit")
    })

    while ((await lit(page))[0] !== "film") {
      await by(page, -100)
      await page.clock.runFor(100)
    }
    await standsAt(page, "film")
    await page.evaluate(() => window.fail())
    await page.clock.runFor(1000)
    for (const selector of ["#flyer", "#line", "#round"])
      assert.equal(await visible(page, selector), false, `${selector} goes with the drawing`)
    assert.deepEqual(await lit(page), [])
    clean(page, /^warning: The drawing stopped/)
  },
)

test("an avatar whose box is out of the window is in the circle", LIMIT, async t => {
  // So low a window that the answers can leave it before the email field is enough in view to take over.
  const page = await open(t, { viewport: { width: 320, height: 260 } })
  await past(page, "fire")
  while ((await lit(page))[0] !== "answers") {
    await by(page, 20)
    await page.clock.runFor(100)
  }
  await standsAt(page, "faqs")
  // Beside the circle the whole window is free, down to its top edge. Half the avatar, to bring it out again.
  const half = (await box(page, "#flyer")).width / 2
  assert.ok(
    (await box(page, "#flyer")).right < (await box(page, "#circle")).left,
    "it is beside the circle",
  )
  /** Scrolls until the answers' box ends so far below the window's top, and lets any flight land. */
  const showing = async (px: number) => {
    await by(page, (await box(page, "#answers")).bottom - px)
    await page.clock.runFor(2000)
    assert.deepEqual(await lit(page), ["answers"], `${px} px showing: the outline`)
  }
  const inCircle = async (when: string) => {
    assert.equal(await visible(page, "#flyer"), false, `${when}: the flying avatar`)
    assert.equal(await visible(page, "#line"), false, `${when}: the line`)
    const last = (await calls(page)).findLast(([name]) => name === "out")
    assert.equal(last?.[1], false, `${when}: the drawing draws it in the circle`)
  }

  await showing(-4)
  await inCircle("its box gone")
  await showing(Math.round(half / 2))
  await inCircle("less than half an avatar back")
  await showing(Math.round(half) + 4)
  assert.ok(await page.evaluate(landed), "half an avatar back, it is out again")
  assert.ok((await offSeat(page, "faqs")) <= 1, "and on its seat")
  clean(page)
})

test("an email can be left", LIMIT, async t => {
  const page = await open(t)
  const email = page.locator("#email")
  const said = page.locator('#interest [role="status"]')
  const send = page.locator('#interest [type="submit"]')

  await email.fill("mum@example.c")
  await send.click()
  await said.filter({ hasText: "doesn’t look right" }).waitFor()
  assert.equal(await email.getAttribute("aria-invalid"), "true")
  await email.pressSequentially("o")
  assert.equal(await said.textContent(), "")
  assert.equal(await email.getAttribute("aria-invalid"), null)

  await email.fill("mum@example.com")
  await send.click()
  await page.locator("#thanks.shown").waitFor()
  assert.ok(await page.locator("#thanks").evaluate(e => e === document.activeElement))
  assert.equal(await visible(page, "#interest"), false)
  clean(page, /^error: .*status of 400/)
})

test(
  "without the drawing, or without scripts, the story is a picture and a list",
  LIMIT,
  async t => {
    const tenSteps = async (page: Page) => {
      const items = await page.locator("#steps li").all()
      assert.equal(items.length, 10)
      for (const [i, item] of items.entries()) assert.ok(await item.isVisible(), `step ${i + 1}`)
    }
    const loading = (page: Page) =>
      page.evaluate(() => document.documentElement.classList.contains("loading"))

    const late = await open(t, { drawing: "never" })
    await late.clock.runFor(7900)
    assert.ok(await loading(late), "still waiting for the drawing")
    await late.clock.runFor(200)
    assert.equal(await loading(late), false)
    assert.equal(await state(late), "plain")
    await tenSteps(late)
    clean(late, /^warning: The drawing could not start/)

    const bare = await open(t, { scripts: false })
    await tenSteps(bare)
    for (const kind of ["water", "fire", "grass"])
      assert.equal(await visible(bare, `#picks [data-kind="${kind}"]`), false, kind)
    assert.equal(await sideways(bare), 0)
    clean(bare)
    assert.throws(() => clean(bare, /never said/), /never came/, "a complaint that was due")

    // The outline does without the flight's file.
    const grounded = await open(t)
    await grounded.route("**/flight-*.js", route => route.abort())
    const refused = grounded.waitForEvent("console", message =>
      message.text().startsWith("The flight didn’t load."),
    )
    await past(grounded, "fire")
    await refused
    await grounded.clock.runFor(2000)
    assert.deepEqual(await lit(grounded), ["film"], "F3: the outline shows without the flight")
    assert.equal(await visible(grounded, "#flyer"), false)
    clean(grounded, /^error: Failed to load resource/, /^warning: The flight didn’t load/)
  },
)

test("R1: at rest the page sits where the story is", LIMIT, async t => {
  await every({
    "after a flick down, home is one step above the first slide": async () => {
      const page = await open(t, { random: 0.5 })
      await by(page, 400)
      await by(page, 700)
      await page.clock.runFor(200)
      await by(page, -400)
      await page.clock.runFor(200)
      assert.equal(await state(page), "chosen")
      assert.equal(await scrolledTo(page), 0)
    },
    "a story started from a home far down the page sits one step down": async () => {
      const page = await open(t, { random: 0 })
      await jumpPast(page)
      await until(page, circleShows)
      const run = () => parseFloat(document.body.style.getPropertyValue("--run"))
      await jump(page, await page.evaluate(run))
      assert.equal((await box(page, "#stage")).top, 0)
      assert.equal(await state(page), "chosen")
      await page.clock.runFor(200)
      assert.equal(await scrolledTo(page), 0, "at rest it is at the top")
      assert.equal((await box(page, "#stage")).top, 0)
      await page.locator("#pause").click()
      await page.clock.runFor(200)
      assert.equal(await scrolledTo(page), 360)
    },
  })
})

test("R2: Play on a half-scrolled home isn't undone", LIMIT, async t => {
  const page = await open(t, { reducedMotion: true })
  await past(page)
  await logo(page)
  await page.clock.runFor(300)
  await go(page, "faqs")
  await page.clock.runFor(400)
  await jump(page, 300)
  await page.locator("#pause").click()
  assert.equal(await state(page), "telling", "Play starts the story")
  await by(page, -300)
  await page.clock.runFor(200)
  assert.equal(await state(page), "telling")
})

test("R3: a pick right after a scroll up starts the story", LIMIT, async t => {
  const page = await open(t)
  await by(page, 20)
  await by(page, -20)
  await pick(page, "grass")
  assert.equal(await state(page), "telling", "the pick starts the story")
  await page.clock.runFor(200)
  assert.equal(await state(page), "telling")
})

test("R4: the end of a glide knows where the page is", LIMIT, async t => {
  await every({
    "a glide interrupted to the top ends at home": async () => {
      const page = await open(t, { reducedMotion: true })
      await past(page)
      await go(page, "faqs")
      await jump(page, 0)
      await page.clock.runFor(400)
      assert.equal(await state(page), "chosen")
    },
    "Play right after the logo gets its room above": async () => {
      const page = await open(t, { reducedMotion: true })
      await past(page)
      await logo(page)
      await page.locator("#pause").click()
      await page.clock.runFor(400)
      assert.equal(await state(page), "telling")
      assert.equal(await scrolledTo(page), 360)
    },
  })
})

test("R7: going home by tap doesn't make the Pact hop", LIMIT, async t => {
  const page = await open(t, { reducedMotion: true })
  await pick(page, "grass")
  await jump(page, 0)
  await page.clock.runFor(200)
  assert.equal(await state(page), "chosen")
  const look = (await calls(page)).findLast(([name]) => name === "look")
  assert.notEqual(look?.[1], "grass", "the last Pact the drawing was told to look at")
})

test("R9: with enlarged text the Home key still goes home", LIMIT, async t => {
  const page = await open(t)
  await page.evaluate(() => (document.documentElement.style.fontSize = "40px"))
  await pick(page, "grass")
  assert.ok(await tooTall(page), "the first screen is too tall for the window")
  await page.keyboard.press("Home")
  await page.clock.runFor(200)
  assert.equal(await state(page), "chosen")
})

test("a press right after a scroll up isn't undone", LIMIT, async t => {
  // Back and Next show only with reduced motion.
  const page = await open(t, { reducedMotion: true })
  await pick(page, "grass")
  await page.clock.runFor(200)
  assert.equal(await scrolledTo(page), 360, "on the first step")
  const dot = (step: number) =>
    page
      .locator("#dots button")
      .nth(step - 1)
      .click()
  // Each press comes with no clock run after the scroll up, so the rest is still waiting.
  const rows = [
    { name: "Next", from: null, up: () => by(page, -340), press: "#next", at: 720 },
    { name: "Back", from: 3, up: () => jump(page, 0), press: "#back", at: 720 },
    { name: "a dot", from: 3, up: () => jump(page, 0), press: 5, at: 1800 },
    { name: "Yes", from: 7, up: () => jump(page, 0), press: "#yes", at: 2880 },
  ]
  for (const { name, from, up, press, at } of rows) {
    if (from) {
      await dot(from)
      await page.clock.runFor(200)
    }
    await up()
    if (typeof press === "number") await dot(press)
    else await page.locator(press).click()
    await page.clock.runFor(200)
    assert.equal(await state(page), "telling", name)
    assert.equal(await scrolledTo(page), at, name)
  }
  clean(page)
})

// One finger down, or none.
const touch = (page: Page, type: string, fingers: number) =>
  page.evaluate(
    ([type, fingers]) => {
      const target = document.body
      const touches = fingers ? [new Touch({ identifier: 1, target })] : []
      target.dispatchEvent(new TouchEvent(type, { bubbles: true, touches }))
    },
    [type, fingers] as const,
  )
/** An event of the mouse or its wheel. */
const mouse = (page: Page, type: "wheel" | "mouse" | "touch") =>
  page.evaluate(type => {
    const event =
      type === "wheel"
        ? new WheelEvent("wheel", { bubbles: true })
        : new PointerEvent("pointerdown", { bubbles: true, pointerType: type })
    document.body.dispatchEvent(event)
  }, type)

test("a rest waits for the finger", LIMIT, async t => {
  // With reduced motion a step is a still picture, so where a rest seats the page is known.
  const page = await open(t, { reducedMotion: true })
  await pick(page, "grass")
  // Each round starts on the third step: from the second, the same drag would end on the first, where the page may stay.
  for (const [end, nexts] of [
    ["touchend", 2],
    ["touchcancel", 1],
  ] as const) {
    for (let i = 0; i < nexts; i++) await page.locator("#next").click()
    await page.clock.runFor(200)
    assert.equal(await scrolledTo(page), 1080, `${end}: on the third step`)
    await touch(page, "touchstart", 1)
    await by(page, -460)
    const dragged = await scrolledTo(page)
    await page.clock.runFor(400)
    assert.equal(await scrolledTo(page), dragged, `${end}: nothing moves under the finger`)
    await touch(page, end, 0)
    await page.clock.runFor(100)
    assert.equal(await scrolledTo(page), dragged, `${end}: nor right after it has lifted`)
    await page.clock.runFor(100)
    assert.notEqual(await scrolledTo(page), dragged, `${end}: then it is seated`)
  }
  // A tap with nothing owed leaves the page alone.
  const at = await scrolledTo(page)
  await touch(page, "touchstart", 1)
  await touch(page, "touchend", 0)
  await page.clock.runFor(400)
  assert.equal(await scrolledTo(page), at)

  await every({
    "a glide that ends under a finger leaves the first screen held": async () => {
      const page = await open(t, { reducedMotion: true })
      await past(page)
      // The glide ends by frames of the held clock, which mustn't get ahead of the scroll the browser has yet to tell of.
      await page.evaluate(() =>
        addEventListener("scroll", () => (document.body.dataset.heard = ""), { once: true }),
      )
      await logo(page)
      await page.locator("body[data-heard]").waitFor()
      await touch(page, "touchstart", 1)
      await page.clock.runFor(400)
      await by(page, 100)
      assert.equal(await state(page), "telling")
      assert.equal((await box(page, "#stage")).top, 0, "and the first screen is still held")
    },
    "a step the story takes by itself doesn't move the page under a finger": async () => {
      const page = await open(t)
      await pick(page, "grass")
      await page.clock.runFor(200)
      assert.equal(await scrolledTo(page), 360)
      await touch(page, "touchstart", 1)
      await page.clock.runFor(4500)
      assert.equal(await page.locator("#now h2").textContent(), "Your Pact takes it on")
      assert.equal(await scrolledTo(page), 360, "under the finger")
      await touch(page, "touchend", 0)
      await page.clock.runFor(200)
      assert.equal(await scrolledTo(page), 720, "after it has lifted")
      clean(page)
    },
  })
  // A touch whose end never comes: the wheel or the mouse shows that no finger is left.
  for (const by of ["wheel", "mouse"] as const) {
    await touch(page, "touchstart", 1)
    await jump(page, 0)
    await page.clock.runFor(400)
    await mouse(page, "touch")
    await page.clock.runFor(200)
    assert.equal(await state(page), "telling", `${by}: the finger is still counted`)
    await mouse(page, by)
    await page.clock.runFor(200)
    assert.equal(await state(page), "chosen", `${by}: and then it isn't`)
    await page.locator("#pause").click()
    await page.clock.runFor(200)
  }
  clean(page)
})

test("F3: the outline shows while the flight is still on its way", LIMIT, async t => {
  const page = await open(t)
  // The request reaches the test in real time, so it is waited for.
  let take!: (route: Route) => void
  const asked = new Promise<Route>(resolve => (take = resolve))
  await page.route("**/flight-*.js", route => take(route))
  await past(page, "fire")
  const flight = await asked
  await page.clock.runFor(2000)
  assert.deepEqual(await lit(page), ["film"])
  assert.equal(await visible(page, "#flyer"), false)

  // It arrives late, and is told the place there already is.
  await flight.continue()
  await standsAt(page, "film")

  // A press in the menu flies ahead of the page, to a seat that isn't in the window yet. The glide is the browser's, on
  // real time, so it is kept back here and made when the flight has been seen.
  await page.evaluate(() => {
    // oxlint-disable-next-line typescript/unbound-method -- called below with its own `this`
    const glide = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function () {
      window.glide = () => glide.call(this, { block: "start", behavior: "instant" })
    }
  })
  const onFilm = (await box(page, "#flyer")).top
  await go(page, "signup")
  // Less than the twelve still frames after which the page takes a glide to be over.
  await page.clock.runFor(150)
  assert.ok((await box(page, "#email")).top > 844, "the email field isn't in the window yet")
  assert.equal(await visible(page, "#flyer"), true, "out of the circle")
  assert.ok((await box(page, "#flyer")).top > onFilm, "and on its way down to it, not home")
  await page.evaluate(() => window.glide())
  await standsAt(page, "signup")
  clean(page)
})

test("F7: the field being typed in is the current place", LIMIT, async t => {
  const page = await open(t, { viewport: SIZES.large })
  await past(page)
  await until(page, filmLit)
  const reached = () => {
    const r = document.querySelector("#email")!.getBoundingClientRect()
    return !!document.querySelector("#answers.lit") && r.top >= 0 && r.bottom <= innerHeight
  }
  while (!(await page.evaluate(reached))) {
    await by(page, 50)
    await page.clock.runFor(100)
  }
  const email = page.locator("#email")
  await email.evaluate(email => email.focus({ preventScroll: true }))
  await page.clock.runFor(200)
  assert.deepEqual(await lit(page), ["email"])

  // Once left, the field has no more say: the next move of the page is judged by where the boxes stand.
  await email.evaluate(email => email.blur())
  await by(page, 10)
  await page.clock.runFor(200)
  assert.deepEqual(await lit(page), ["answers"], "left, and the page has moved")

  // The line the places are measured by goes by the largest window, which the stage's min-height says. Here it is said to
  // be far larger than this one, as a phone's is while its bars show: the line is below every box, and the lowest wins.
  const before = (await box(page, "#email")).top
  // The browser scrolls by itself, to keep what is in view where it was, and says so in real time: the clock is only
  // run once the page has heard it.
  await page.locator("#stage").evaluate(
    stage =>
      new Promise<void>(heard => {
        addEventListener("scroll", () => heard(), { once: true })
        stage.style.minHeight = "2000px"
      }),
  )
  assert.equal((await box(page, "#email")).top, before, "the boxes stand where they did")
  await page.clock.runFor(200)
  assert.deepEqual(await lit(page), ["email"], "judged by the largest window")
})

test("F9: the focus is kept when the drawing fails under it", LIMIT, async t => {
  const page = await open(t)
  await past(page)
  await page.locator("#circle").focus()
  await page.evaluate(() => window.fail())
  await page.clock.runFor(200)
  const kept = () =>
    document.activeElement !== document.body && !!document.activeElement?.checkVisibility()
  assert.ok(await page.evaluate(kept), "the focus is on something that shows")
  clean(page, /^warning: The drawing stopped/)
})

test("F10: the list says which place is current", LIMIT, async t => {
  const page = await open(t, { reducedMotion: true })
  await past(page)
  const current = () =>
    page
      .locator("#places [aria-current]")
      .evaluateAll(items => items.map(item => (item as HTMLElement).dataset.to))
  await go(page, "journey")
  await until(page, filmLit)
  assert.deepEqual(await current(), ["journey"])
  await go(page, "faqs")
  await until(page, () => !!document.querySelector("#answers.lit"))
  assert.deepEqual(await current(), ["faqs"], "and no other")
})

test("the real drawing starts", LIMIT, async t => {
  const page = await open(t, {
    drawing: "real",
    // With this the drawing asks the page's clock to wait while the graphics chip gets ready, and that clock stands still.
    init: () => {
      const context = WebGL2RenderingContext.prototype as { getExtension(name: string): unknown }
      // oxlint-disable-next-line typescript/unbound-method -- called below with its own `this`
      const given = context.getExtension
      context.getExtension = function (name) {
        return name === "KHR_parallel_shader_compile" ? null : given.call(this, name)
      }
    },
  })
  await pick(page, "fire")
  await jumpPast(page)
  await until(page, () => {
    if (document.querySelector<HTMLElement>("#round")!.hidden) return false
    return ["#circle canvas", "#flyer"].some(selector => {
      const canvas = document.querySelector<HTMLCanvasElement>(selector)!
      if (!canvas.width || !canvas.height) return false
      // Read from a copy: reading the page's own canvas again and again makes the browser complain.
      const copy = new OffscreenCanvas(canvas.width, canvas.height)
      const pen = copy.getContext("2d", { willReadFrequently: true })!
      pen.drawImage(canvas, 0, 0)
      const { data } = pen.getImageData(0, 0, canvas.width, canvas.height)
      // The drawing is soft: little of it is wholly solid, so what is more solid than not counts.
      let opaque = 0
      for (let i = 3; i < data.length; i += 4) if (data[i]! > 128) opaque++
      return opaque >= 100
    })
  })

  // While the film has the whole screen the drawing rests. The film is asked, so an end that is never said, as an
  // iPhone's player may leave it, is put right by the next thing that wakes the drawing.
  await standsAt(page, "film")
  const picture = () =>
    page.locator("#flyer").evaluate(element => {
      const canvas = element as HTMLCanvasElement
      const copy = new OffscreenCanvas(canvas.width, canvas.height)
      const pen = copy.getContext("2d", { willReadFrequently: true })!
      pen.drawImage(canvas, 0, 0)
      return pen.getImageData(0, 0, canvas.width, canvas.height).data.join()
    })
  const moves = async () => {
    await page.clock.runFor(100)
    const before = await picture()
    await page.clock.runFor(700)
    return (await picture()) !== before
  }
  const film = (full: boolean, event?: string) =>
    page.evaluate(
      ([full, event]) => {
        const video = document.querySelector("video")!
        Object.defineProperty(video, "webkitDisplayingFullscreen", {
          configurable: true,
          value: full,
        })
        if (event) video.dispatchEvent(new Event(event))
      },
      [full, event] as const,
    )
  assert.ok(await moves(), "the avatar moves")
  await film(true, "webkitbeginfullscreen")
  assert.equal(await moves(), false, "it rests under the film")
  await film(false, "webkitendfullscreen")
  assert.ok(await moves(), "and goes on when the film has left")
  await film(true, "webkitbeginfullscreen")
  assert.equal(await moves(), false, "it rests again")
  await film(false)
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
  assert.ok(await moves(), "no end was said, and the film is asked")
  clean(page)
})
