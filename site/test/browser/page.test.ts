import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import type { Page } from "playwright"
import { seatAt } from "../../src/flight.ts"
import { by, calls, clean, jump, jumpPast, open, start, state, stop, until } from "./open.ts"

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
})

test("the top of the page is home: their one Pact, never the three again", LIMIT, async t => {
  const resting = async (page: Page, kind: string, when: string) => {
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
  clean(page)

  const leapt = await open(t, { reducedMotion: true, random: 0 })
  await jumpPast(leapt)
  await until(leapt, () => !document.querySelector<HTMLElement>("#round")!.hidden)
  assert.equal(await state(leapt), "chosen")
  await jump(leapt, 0)
  await resting(leapt, "water", "back from a leap")
  clean(leapt)
})

test(
  "the avatar flies to the film, and its line lies between the boxes and the circle",
  LIMIT,
  async t => {
    const page = await open(t, { viewport: SIZES.wide })
    await pick(page, "fire")
    await jumpPast(page)
    await until(page, () => {
      const flyer = document.querySelector<HTMLElement>("#flyer")!
      return (
        !!document.querySelector("#film .frame.lit") &&
        !flyer.hidden &&
        !flyer.classList.contains("flying")
      )
    })

    const flyer = await box(page, "#flyer")
    const [x, y] = seatAt(
      "film",
      "fire",
      await box(page, "#film .frame"),
      await box(page, "#film h2 + p"),
      await page.locator("#flyer").evaluate(element => (element as HTMLElement).offsetWidth),
    )
    const off = Math.hypot(flyer.x + flyer.width / 2 - x, flyer.y + flyer.height / 2 - y)
    assert.ok(off <= 1, `the avatar is ${off} px from its seat`)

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

    await jump(page, 0)
    await until(page, () => {
      const hidden = (selector: string) => document.querySelector<HTMLElement>(selector)!.hidden
      return hidden("#flyer") && hidden("#line") && !document.querySelector(".lit")
    })
    clean(page)
  },
)

test("both menus work by keyboard, and with reduced motion nothing flies", LIMIT, async t => {
  const page = await open(t, { viewport: SIZES.wide, reducedMotion: true })
  const focused = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate(element => element === document.activeElement)
  await pick(page, "fire")
  await jumpPast(page)
  await until(page, filmLit)

  await page.locator("#circle").focus()
  for (const key of ["Enter", "f", "Enter"]) await page.keyboard.press(key)
  await until(page, () => !!document.querySelector("#answers.lit"))
  assert.ok(await focused("#facts summary"), "the focus is on the first question")
  assert.equal(await visible(page, "#flyer"), false)
  assert.equal(await visible(page, "#line"), false)
  assert.equal((await calls(page)).filter(([name]) => name === "out").length, 0)

  await page.locator(".appearance-trigger").focus()
  await page.keyboard.press("Enter")
  assert.ok(await focused('[data-mode="system"]'), "the focus is on System")
  for (const key of ["d", "Enter"]) await page.keyboard.press(key)
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark")
  assert.equal(await visible(page, "#appearance-menu"), false)
  assert.ok(await focused(".appearance-trigger"), "the focus is back on the button")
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
  },
)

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
  clean(page)
})
