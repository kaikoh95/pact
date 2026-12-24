import { describe, test } from "node:test"
import assert from "node:assert/strict"
import { button, open, pick, site, state } from "./helpers.js"

const dot = (page, n) => page.locator("#dots button").nth(n - 1)
const picture = page => page.locator("#stage canvas").screenshot()
const frames = page => page.evaluate(() => window.frames_)
const rest = (page, ms = 400) => page.waitForTimeout(ms)
const current = page => page.evaluate(() => [...document.querySelectorAll("#dots button")].findIndex(dot => dot.ariaCurrent === "step") + 1)
const now = page => page.locator("#stage").getAttribute("data-state")
const lose = (page, back) => page.evaluate(back => {
  const chip = document.querySelector("#stage canvas").getContext("webgl2").getExtension("WEBGL_lose_context")
  chip.loseContext()
  if (back) setTimeout(() => chip.restoreContext(), 200)
}, back)

// Counts how often the canvas is drawn, and notes whether it holds a picture.
async function counted(t, options) {
  const page = await open(t, { width: 900, height: 700, ready: false, ...options, before: () => {
    window.frames_ = 0
    window.full_ = false
    const { clear, drawArrays } = WebGL2RenderingContext.prototype
    WebGL2RenderingContext.prototype.clear = function (...args) { window.frames_++; window.full_ = false; return clear.apply(this, args) }
    WebGL2RenderingContext.prototype.drawArrays = function (...args) { window.full_ = true; return drawArrays.apply(this, args) }
  } })
  await state(page, "intro", { ready: true })
  return page
}

async function toQuestion(page) {
  await pick(page)
  await dot(page, 7).click()
  await state(page, "asking")
}

// How much red, blue and green light the middle of the stage holds.
async function colours(page) {
  const picture = (await page.locator("#stage canvas").screenshot()).toString("base64"), reader = await page.context().browser().newPage()
  const found = await reader.evaluate(async picture => {
    const image = new Image(); image.src = `data:image/png;base64,${picture}`; await image.decode()
    const pen = new OffscreenCanvas(image.width, image.height).getContext("2d"); pen.drawImage(image, 0, 0)
    const { data } = pen.getImageData(0, 0, image.width, image.height), sum = { fire: 0, water: 0, grass: 0 }
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = data.subarray(i, i + 3)
      if (r > 200 && g < 120 && b < 110) sum.fire++
      if (b > 200 && r < 120) sum.water++
      if (g > 170 && r < 170 && b < 130) sum.grass++
    }
    return sum
  }, picture)
  await reader.close()
  return found
}

// The largest difference between two pictures in any colour, out of 255.
async function apart(page, ...shots) {
  const reader = await page.context().browser().newPage()
  const most = await reader.evaluate(async shots => {
    const [a, b] = await Promise.all(shots.map(async shot => {
      const image = new Image(); image.src = `data:image/png;base64,${shot}`; await image.decode()
      const pen = new OffscreenCanvas(image.width, image.height).getContext("2d"); pen.drawImage(image, 0, 0)
      return pen.getImageData(0, 0, image.width, image.height).data
    }))
    return a.reduce((most, value, i) => Math.max(most, Math.abs(value - b[i])), 0)
  }, shots.map(shot => shot.toString("base64")))
  await reader.close()
  return most
}

// How strong the strongest colour is in a part of the page, out of 255. The page itself stays under 20.
async function vivid(page, clip) {
  const picture = (await page.screenshot({ clip })).toString("base64"), reader = await page.context().browser().newPage()
  const most = await reader.evaluate(async picture => {
    const image = new Image(); image.src = `data:image/png;base64,${picture}`; await image.decode()
    const pen = new OffscreenCanvas(image.width, image.height).getContext("2d"); pen.drawImage(image, 0, 0)
    const { data } = pen.getImageData(0, 0, image.width, image.height)
    let most = 0
    for (let i = 0; i < data.length; i += 4) most = Math.max(most, Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]))
    return most
  }, picture)
  await reader.close()
  return most
}

// A drawing of its own on an empty page, 600 by 500, with a small round canvas for the avatar at the top of the page.
async function alone(t, { still = false, kind = "fire" } = {}) {
  const page = await counted(t)
  await page.evaluate(async ({ still, kind }) => {
    const { createJourney } = await import("/journey/journey.js"), [canvas, circle] = [[600, 500], [80, 80]].map(([w, h]) => {
      const made = document.createElement("canvas")
      Object.assign(made.style, { position: "fixed", left: "0", top: "0", width: `${w}px`, height: `${h}px` })
      return made
    })
    document.body.replaceChildren(canvas, circle)
    const box = x => new DOMRect(x, 100, 180, 380), quiet = () => {}
    window.told_ = 0
    window.move_ = top => { canvas.style.top = `${top}px` }
    window.journey_ = await createJourney(canvas, { circle, slots: () => ({ water: box(0), fire: box(200), grass: box(400) }), safe: () => ({ top: 0, right: 0, bottom: 0, left: 0 }), dark: false, still, onStep: quiet, onProgress: () => window.told_++, onAsk: quiet, onEnd: quiet, onFail: quiet })
    // How much of the round canvas is filled, how much of the avatar the round window would cut off, and the most any colour changed since the last look, out of 255.
    let before = null
    window.look_ = () => {
      const all = circle.getContext("2d").getImageData(0, 0, circle.width, circle.height).data, filled = all.filter((value, i) => i % 4 === 3 && value > 200).length / (all.length / 4)
      const moved = before ? all.reduce((most, value, i) => Math.max(most, Math.abs(value - before[i])), 0) : 255
      before = all
      const half = circle.width / 2, cut = all.filter((value, i) => i % 4 === 3 && value > 120 && Math.hypot(((i - 3) / 4) % circle.width + .5 - half, Math.floor((i - 3) / 4 / circle.width) + .5 - half) > half * .97).length / (all.length / 4)
      return { filled, moved, cut }
    }
    window.journey_.start(kind, "Name")
  }, { still, kind })
  await rest(page)
  return page
}
const mood = (page, what, kind = "fire") => page.evaluate(([what, kind]) => window.journey_.mood(what, kind), [what, kind])
const seen = page => page.evaluate(() => window.look_())
const place = (page, top) => page.evaluate(top => window.move_(top), top)

describe("the real drawing", { concurrency: 5 }, () => {
  site({ standIn: false })

  test("the page goes on answering while the graphics chip gets ready", async t => {
    const page = await open(t, { ready: false, before: () => {
      // Every program takes three looks to be ready. Asking for its result before that makes the whole page wait.
      window.waits = 0
      window.looks = new Map()
      const { getProgramParameter } = WebGL2RenderingContext.prototype, READY = 0x91B1
      WebGL2RenderingContext.prototype.getProgramParameter = function (program, name) {
        const seen = window.looks.get(program) ?? 0
        if (name === READY) { window.looks.set(program, seen + 1); return seen >= 2 }
        if (name === this.LINK_STATUS && seen < 3) window.waits++
        return getProgramParameter.call(this, program, name)
      }
    } })
    await state(page, "intro", { ready: true })
    assert.ok(await page.evaluate(() => window.looks.size) >= 5)
    assert.equal(await page.evaluate(() => window.waits), 0)
  })

  test("the avatar in the page's circle is alive for as long as it shows", async t => {
    const page = await alone(t)
    await place(page, -2000)
    await rest(page, 200)
    const moves = async () => { const before = await frames(page); await rest(page); return (await frames(page)) - before }
    assert.equal(await moves(), 0, "nothing shows, nothing is drawn")
    await mood(page, "calm")
    await rest(page, 200)
    const { filled } = await seen(page)
    assert.ok(filled > .15 && filled < .9, `it fills ${filled}`)
    await rest(page, 300)
    assert.ok((await seen(page)).moved > 20, "it moves")
    assert.ok(await moves() > 5)
    await page.evaluate(() => window.journey_.pause())
    await rest(page, 100)
    assert.equal(await moves(), 0, "Pause stops it")
    await page.evaluate(() => window.journey_.play())
    await mood(page, null)
    await rest(page, 100)
    assert.equal(await moves(), 0, "gone again")
  })

  test("each of the three fits inside its round window", async t => {
    for (const kind of ["water", "fire", "grass"]) {
      const page = await alone(t, { still: true, kind })
      for (const what of ["calm", "surprised"]) {
        await mood(page, what, kind)
        await rest(page, 100)
        const { filled, cut } = await seen(page)
        assert.ok(filled > .15, `${kind} ${what} fills ${filled}`)
        assert.ok(cut < .004, `${kind} ${what} loses ${(cut * 100).toFixed(1)}% at the edge`)
      }
    }
  })

  test("the avatar in the circle can be someone else than the journey's, or be there without one", async t => {
    const page = await alone(t, { still: true, kind: "fire" })
    const strongest = () => page.evaluate(() => {
      const circle = document.querySelectorAll("canvas")[1], { data } = circle.getContext("2d").getImageData(0, 0, circle.width, circle.height), sum = [0, 0, 0]
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) sum.forEach((_, j) => { sum[j] += data[i + j] })
      return sum.indexOf(Math.max(...sum))
    })
    for (const [kind, channel] of [["water", 2], ["grass", 1], ["fire", 0]]) {
      await mood(page, "calm", kind)
      await rest(page, 100)
      assert.equal(await strongest(), channel, kind)
    }
    await page.evaluate(() => window.journey_.intro())
    await mood(page, "calm", "water")
    await rest(page, 300)
    assert.equal(await strongest(), 2, "before anyone is picked")
  })

  test("the three keep clear of the sides of a narrow screen", async t => {
    for (const [width, height] of [[320, 640], [390, 844], [820, 1180]]) {
      const page = await counted(t, { width, height, reducedMotion: "reduce" }), { y, height: tall } = await page.locator("#picks > div").boundingBox()
      for (const x of [0, width - 8]) {
        const strong = await vivid(page, { x, y, width: 8, height: tall })
        assert.ok(strong < 60, `an avatar reaches the ${x ? "right" : "left"} side at ${width}: ${strong}`)
      }
    }
  })

  test("it is drawn beside the journey without disturbing it", async t => {
    const page = await alone(t, { still: true })
    const picture = () => page.screenshot({ clip: { x: 100, y: 100, width: 480, height: 380 } })
    const before = await picture()
    await mood(page, "calm")
    await rest(page, 200)
    assert.ok(await apart(page, before, await picture()) <= 2, "the journey looks the same")
    await seen(page)
    await rest(page, 300)
    assert.ok((await seen(page)).moved <= 2, "it keeps still with reduced motion")
    await mood(page, "surprised")
    await rest(page, 200)
    assert.ok((await seen(page)).moved > 60, "but it still looks up")
    assert.ok(await apart(page, before, await picture()) <= 2, "and the same again")
  })

  test("the journey waits while most of it is scrolled away", async t => {
    const page = await alone(t), told = async () => { const before = await page.evaluate(() => window.told_); await rest(page); return (await page.evaluate(() => window.told_)) - before }
    assert.ok(await told() > 5, "playing")
    await place(page, -400)
    await rest(page, 100)
    assert.equal(await told(), 0, "a fifth of it is left in view")
    await mood(page, "calm")
    assert.equal(await told(), 0, "the circle doesn't carry it on")
    await place(page, 0)
    await rest(page, 100)
    assert.ok(await told() > 5, "carries on")
  })

  test("waits at the question, and a yes carries it to the end", async t => {
    const page = await counted(t)
    await pick(page)
    await state(page, "telling")
    await dot(page, 7).click()
    await state(page, "asking")
    await rest(page)
    await state(page, "asking")
    await button(page, "Yes").click()
    await state(page, "telling")
    assert.equal(await dot(page, 8).getAttribute("aria-current"), "step")
    await dot(page, 10).click()
    await page.locator('#stage[data-state="done"]').waitFor({ timeout: 12000 })
    await button(page, "Pick another Pact").click()
    await state(page, "intro")
    await pick(page, "Dew")
    await state(page, "telling")
    await rest(page)
    assert.equal(await dot(page, 1).getAttribute("aria-current"), "step")
    assert.deepEqual(page.problems, [])
  })

  test("a scroll carries it along in one smooth stretch, stops it at the question, says yes there, and can take it back", async t => {
    const page = await open(t, { width: 900, height: 700 })
    await page.evaluate(() => {
      window.passed = [1]
      new MutationObserver(() => {
        const at = [...document.querySelectorAll("#dots button")].findIndex(dot => dot.ariaCurrent === "step") + 1
        if (at && at !== window.passed.at(-1)) window.passed.push(at)
      }).observe(document.querySelector("#dots"), { subtree: true, attributes: true, attributeFilter: ["aria-current"] })
    })
    await page.mouse.move(450, 350)
    await page.mouse.wheel(0, 200)
    await state(page, "telling")
    await rest(page, 500)
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 100)
    await rest(page, 1000)
    assert.equal(await current(page), 4)
    for (let i = 0; i < 14; i++) await page.mouse.wheel(0, 100)
    await state(page, "asking")
    assert.deepEqual(await page.evaluate(() => window.passed), [1, 2, 3, 4, 5, 6, 7], "it passes through every step")
    await rest(page, 700)
    for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 100)
    await state(page, "telling")
    await rest(page, 900)
    assert.equal(await current(page), 8, "the yes, and no further")
    for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -100)
    await rest(page, 900)
    assert.equal(await now(page), "telling")
    assert.ok(await current(page) < 7, `back past the question, at ${await current(page)}`)
    for (let i = 0; i < 10; i++) await page.mouse.wheel(0, 100)
    await state(page, "asking")
    assert.equal(await page.locator("#stage").evaluate(el => el.getBoundingClientRect().top), 0)
    assert.deepEqual(page.problems, [])
  })

  test("it draws only while someone can see it move", async t => {
    const page = await counted(t)
    const moves = async () => { const before = await frames(page); await rest(page); return (await frames(page)) - before }
    const full = () => page.evaluate(() => window.full_)
    const tab = hidden => page.evaluate(hidden => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })
      document.dispatchEvent(new Event("visibilitychange"))
    }, hidden)
    assert.ok(await moves() > 5, "moving on the pick screen")
    await button(page, "Pause").click()
    await rest(page, 100)
    assert.equal(await moves(), 0, "paused")
    await button(page, "Play").click()
    assert.ok(await moves() > 5, "playing again")
    assert.equal(await full(), true)
    await page.locator("#soon").scrollIntoViewIfNeeded()
    await rest(page, 200)
    assert.ok(await moves() > 5, "the avatar in the circle")
    assert.equal(await full(), false, "but not the journey, which is out of sight")
    await tab(true)
    await rest(page, 100)
    assert.equal(await moves(), 0, "in another tab")
    await tab(false)
    assert.ok(await moves() > 5, "back in this one")
    await page.locator("header").scrollIntoViewIfNeeded()
    await rest(page, 200)
    assert.ok(await moves() > 5, "back in view")
    assert.equal(await full(), true)
  })

  test("with reduced motion each step is one still picture", async t => {
    const page = await counted(t, { reducedMotion: "reduce" })
    await pick(page)
    await rest(page)
    const seen = [await picture(page)]
    for (let n = 2; n <= 7; n++) {
      await button(page, "Next").click()
      await rest(page)
      seen.push(await picture(page))
      const before = await frames(page)
      await rest(page, 200)
      assert.equal(await frames(page), before, `step ${n} keeps still`)
    }
    assert.equal(new Set(seen.map(shot => shot.toString("base64"))).size, 7, "every step looks different")
    await state(page, "asking")
    await button(page, "Yes").click()
    await rest(page)
    assert.equal(await current(page), 8)
    assert.equal(await now(page), "telling")
    assert.deepEqual(page.problems, [])
  })

  for (const [name, kind] of [["Ember", "fire"], ["Dew", "water"], ["Fern", "grass"]]) {
    test(`${name} fills the journey with its own colour`, async t => {
      const page = await counted(t, { reducedMotion: "reduce" })
      await pick(page, name)
      await dot(page, 3).click()
      await rest(page, 500)
      const found = await colours(page), most = Object.entries(found).sort((a, b) => b[1] - a[1])
      assert.equal(most[0][0], kind, JSON.stringify(found))
      assert.ok(most[0][1] > 5 * most[1][1], JSON.stringify(found))
    })
  }

  test("it comes back after the graphics chip drops it", async t => {
    const page = await counted(t)
    await pick(page)
    await lose(page, true)
    await rest(page, 1200)
    const before = await frames(page)
    await rest(page)
    assert.ok(await frames(page) > before + 5, "drawing again")
    await state(page, "telling")
    assert.deepEqual(page.problems, [])
  })

  test("if it can't come back, the plain version takes over", async t => {
    const gone = await counted(t), broken = await counted(t)
    await Promise.all([pick(gone), pick(broken)])
    await broken.evaluate(() => { HTMLImageElement.prototype.decode = () => Promise.reject(new Error("no picture")) })
    await Promise.all([lose(gone), lose(broken, true)])
    for (const page of [gone, broken]) {
      await page.locator('#stage[data-state="plain"]').waitFor({ state: "attached", timeout: 7000 })
      assert.ok(await page.locator("#steps").isVisible())
      assert.ok(page.problems.every(problem => problem.startsWith("The drawing")), String(page.problems))
    }
  })

  test("if the chip drops out while the pictures load, the plain version shows", async t => {
    const page = await open(t, { ready: false, before: () => {
      const decode = HTMLImageElement.prototype.decode, get = HTMLCanvasElement.prototype.getContext
      HTMLImageElement.prototype.decode = async function () { await decode.call(this); await new Promise(done => setTimeout(done, 500)) }
      HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
        const made = get.call(this, kind, ...rest)
        if (kind === "webgl2") setTimeout(() => made.getExtension("WEBGL_lose_context")?.loseContext(), 250)
        return made
      }
    } })
    await state(page, "plain", { ready: true })
  })

  test("a drawing nobody needs any more lets go of the graphics chip", async t => {
    const page = await counted(t)
    assert.equal(await page.evaluate(async () => {
      const { createJourney } = await import("/journey/journey.js"), canvas = document.createElement("canvas"), quiet = () => {}
      const journey = await createJourney(canvas, { slots: () => ({}), safe: () => ({ top: 0, right: 0, bottom: 0, left: 0 }), dark: false, still: true, onStep: quiet, onProgress: quiet, onAsk: quiet, onEnd: quiet, onFail: quiet })
      journey.destroy()
      return canvas.getContext("webgl2").isContextLost()
    }), true)
  })

  test("after a yes, going back to the question takes it back and asks again", async t => {
    const page = await counted(t, { reducedMotion: "reduce" })
    await toQuestion(page)
    await button(page, "Yes").click()
    await rest(page)
    assert.equal(await current(page), 8)
    for (const [n, state] of [[7, "asking"], [6, "telling"]]) {
      await button(page, "Back").click()
      await rest(page)
      assert.equal(await current(page), n)
      assert.equal(await now(page), state)
    }
  })

  test("while it is paused every step can be looked at, the last one too", async t => {
    const page = await counted(t)
    await toQuestion(page)
    await button(page, "Yes").click()
    await button(page, "Pause").click()
    for (const [n, state] of [[7, "asking"], [10, "telling"]]) {
      await dot(page, n).click()
      await rest(page)
      assert.equal(await current(page), n)
      assert.equal(await now(page), state)
    }
    await button(page, "Play").click()
    await state(page, "done")
  })

  test("a press during a fade counts", async t => {
    const page = await counted(t, { reducedMotion: "reduce" }), step = n => `#dots button:nth-child(${n})`
    const press = async (...buttons) => { await page.evaluate(all => all.forEach(one => document.querySelector(one).click()), buttons); await rest(page) }
    await press('#picks [data-kind="fire"]', step(3))
    assert.equal(await current(page), 3)
    await press(step(7), "#yes")
    assert.equal(await current(page), 8)
    assert.equal(await now(page), "telling")
    await press(step(10))
    await press("#next")
    assert.equal(await now(page), "done")
    await press("#other", '#picks [data-kind="fire"]', step(6), "#next")
    assert.equal(await current(page), 7)
    assert.equal(await now(page), "asking", "a new run asks again")
  })

  test("with reduced motion a new picture fades in", async t => {
    const page = await counted(t, { reducedMotion: "reduce" })
    await pick(page)
    await rest(page)
    const seen = await page.evaluate(() => new Promise(done => {
      const canvas = document.querySelector("#stage canvas"), seen = [], end = performance.now() + 450
      const look = () => { seen.push(Number(getComputedStyle(canvas).opacity)); if (performance.now() < end) requestAnimationFrame(look); else done(seen) }
      document.querySelector("#next").click()
      look()
    }))
    assert.ok(seen.filter(opacity => opacity > .05 && opacity < .95).length >= 4, seen.join(" "))
  })

  test("a change of size is drawn before anyone sees it", async t => {
    const page = await counted(t)
    await pick(page)
    await rest(page)
    // This watcher is told of the new size after the drawing's own, in the same frame.
    const drawn = page.evaluate(() => new Promise(done => {
      const canvas = document.querySelector("#stage canvas"), gl = canvas.getContext("webgl2")
      let told = 0
      new ResizeObserver(() => {
        if (!told++) return
        const all = new Uint8Array(canvas.width * canvas.height * 4)
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, all)
        done(all.some(value => value > 0))
      }).observe(canvas)
    }))
    await rest(page, 100)
    await page.setViewportSize({ width: 840, height: 700 })
    assert.equal(await drawn, true)
  })

  test("without WebGL2 the plain version shows", async t => {
    const page = await open(t, { ready: false, before: () => {
      const get = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return kind === "webgl2" ? null : get.call(this, kind, ...rest) }
    } })
    await state(page, "plain", { ready: true })
    assert.ok(await page.locator("#steps").isVisible())
  })

  test("everything before the film weighs less than 900 KB", async t => {
    const page = await open(t, { ready: false, before: () => {} })
    await state(page, "intro", { ready: true })
    const sizes = await page.evaluate(() => performance.getEntriesByType("resource").concat(performance.getEntriesByType("navigation")).map(r => [new URL(r.name).pathname, r.encodedBodySize]))
    const total = sizes.reduce((sum, [, size]) => sum + size, 0)
    assert.ok(total < 900 * 1024, `${Math.round(total / 1024)} KB: ${JSON.stringify(sizes)}`)
  })

  test("the logo before a Pact is picked leaves the drawing running", async t => {
    const page = await open(t, { width: 900, height: 700 })
    await page.getByRole("link", { name: "Pact, home", exact: true }).click()
    await rest(page, 600)
    assert.deepEqual(page.problems, [])
    await pick(page)
    await state(page, "telling")
    await page.waitForFunction(() => document.querySelector("#dots [aria-current]") !== document.querySelector("#dots button"), null, { timeout: 9000 })
    assert.deepEqual(page.problems, [])
  })

  // Turns the wheel hard, many times a second, the way one fast flick does.
  const flick = async (page, px, turns = 36) => { for (let i = 0; i < turns; i++) { await page.mouse.wheel(0, px / turns); await page.waitForTimeout(10) } }
  const holds = page => page.locator("#stage").evaluate(el => el.getBoundingClientRect().top === 0)

  for (const [width, height] of [[1440, 900], [440, 956]]) {
    test(`a flick faster than the story stops at the question and at the end, ${width} by ${height}`, async t => {
      const page = await open(t, { width, height })
      await page.mouse.move(width / 2, height / 2)
      await pick(page)
      await rest(page, 600)
      await flick(page, 6000)
      await rest(page, 1800)
      assert.ok(await holds(page), "the first screen left on the way to the question")
      assert.equal(await now(page), "asking")
      await button(page, "Yes").click()
      await rest(page, 700)
      await flick(page, 3000, 30)
      await rest(page, 1800)
      assert.ok(await holds(page), "the first screen left on the way to the end")
      assert.equal(await now(page), "done")
      assert.deepEqual(page.problems, [])
    })
  }

  for (const [from, reducedMotion] of [[8, "no-preference"], [10, "no-preference"], [8, "reduce"]]) {
    test(`one press of the Home key from step ${from} reaches the top and the first step, ${reducedMotion}`, async t => {
      const page = await open(t, { width: 1440, height: 900, reducedMotion })
      await pick(page)
      await rest(page, 400)
      await dot(page, from).click()
      await rest(page, 700)
      if (from === 10) {
        await page.mouse.move(700, 450)
        await flick(page, 1080, 12)
        await state(page, "done")
        await rest(page, 700)
      }
      await page.keyboard.press("Home")
      await rest(page, 2000)
      assert.equal(await page.evaluate(() => scrollY), 0)
      assert.equal(await current(page), 1)
      assert.equal(await now(page), "telling")
      assert.deepEqual(page.problems, [])
    })
  }
})
