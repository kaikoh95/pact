import { describe, test } from "node:test"
import assert from "node:assert/strict"
import { button, open, pick, site, state } from "./helpers.js"

const dot = (page, n) => page.locator("#dots button").nth(n - 1)
const picture = page => page.locator("canvas").screenshot()
const frames = page => page.evaluate(() => window.frames_)
const rest = (page, ms = 400) => page.waitForTimeout(ms)
const current = page => page.evaluate(() => [...document.querySelectorAll("#dots button")].findIndex(dot => dot.ariaCurrent === "step") + 1)
const now = page => page.locator("#stage").getAttribute("data-state")
const lose = (page, back) => page.evaluate(back => {
  const chip = document.querySelector("canvas").getContext("webgl2").getExtension("WEBGL_lose_context")
  chip.loseContext()
  if (back) setTimeout(() => chip.restoreContext(), 200)
}, back)

// Counts how often the canvas is drawn.
async function counted(t, options) {
  const page = await open(t, { width: 900, height: 700, ready: false, ...options, before: () => {
    window.frames_ = 0
    const clear = WebGL2RenderingContext.prototype.clear
    WebGL2RenderingContext.prototype.clear = function (...args) { window.frames_++; return clear.apply(this, args) }
  } })
  await state(page, "intro", { ready: true })
  return page
}

async function toQuestion(page) {
  await pick(page)
  await dot(page, 6).click()
  await state(page, "asking")
}

// How much red, blue and green light the middle of the stage holds.
async function colours(page) {
  const picture = (await page.locator("canvas").screenshot()).toString("base64"), reader = await page.context().browser().newPage()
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

describe("the real drawing", { concurrency: 5 }, () => {
  site({ standIn: false })

  test("waits at the question, and a yes carries it to the end", async t => {
    const page = await counted(t)
    await pick(page)
    await state(page, "telling")
    await dot(page, 6).click()
    await state(page, "asking")
    await rest(page)
    await state(page, "asking")
    await button(page, "Yes, order it").click()
    await state(page, "telling")
    assert.equal(await dot(page, 7).getAttribute("aria-current"), "step")
    await dot(page, 9).click()
    await page.locator('#stage[data-state="done"]').waitFor({ timeout: 12000 })
    await button(page, "Pick another Pact").click()
    await state(page, "intro")
    await pick(page, "Water")
    await state(page, "telling")
    await rest(page)
    assert.equal(await dot(page, 1).getAttribute("aria-current"), "step")
    assert.deepEqual(page.problems, [])
  })

  test("a no stops it where it is", async t => {
    const page = await counted(t)
    await pick(page)
    await dot(page, 6).click()
    await state(page, "asking")
    await button(page, "Not now").click()
    await state(page, "stopped")
    await button(page, "Play it again").click()
    await state(page, "telling")
    await rest(page)
    await state(page, "telling")
    assert.deepEqual(page.problems, [])
  })

  test("it draws only while someone can see it move", async t => {
    const page = await counted(t)
    const moves = async () => { const before = await frames(page); await rest(page); return (await frames(page)) - before }
    assert.ok(await moves() > 5, "moving on the pick screen")
    await button(page, "Pause").click()
    await rest(page, 100)
    assert.equal(await moves(), 0, "paused")
    await button(page, "Play").click()
    assert.ok(await moves() > 5, "playing again")
    await page.locator("#soon").scrollIntoViewIfNeeded()
    await rest(page, 200)
    assert.equal(await moves(), 0, "scrolled away")
    await page.locator("header").scrollIntoViewIfNeeded()
    await rest(page, 200)
    assert.ok(await moves() > 5, "back in view")
  })

  test("with reduced motion each step is one still picture", async t => {
    const page = await counted(t, { reducedMotion: "reduce" })
    await pick(page)
    await rest(page)
    const seen = [await picture(page)]
    for (let n = 2; n <= 6; n++) {
      await button(page, "Next").click()
      await rest(page)
      seen.push(await picture(page))
      const before = await frames(page)
      await rest(page, 200)
      assert.equal(await frames(page), before, `step ${n} keeps still`)
    }
    assert.equal(new Set(seen.map(shot => shot.toString("base64"))).size, 6, "every step looks different")
    await state(page, "asking")
    await button(page, "Not now").click()
    await state(page, "stopped")
    assert.deepEqual(page.problems, [])
  })

  for (const [name, kind] of [["Fire", "fire"], ["Water", "water"], ["Grass", "grass"]]) {
    test(`${name.toLowerCase()} fills the journey with its own colour`, async t => {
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

  test("after a yes, going back to the question stays there and doesn't ask twice", async t => {
    const page = await counted(t, { reducedMotion: "reduce" })
    await toQuestion(page)
    await button(page, "Yes, order it").click()
    await rest(page)
    assert.equal(await current(page), 7)
    for (const n of [6, 5]) {
      await button(page, "Back").click()
      await rest(page)
      assert.equal(await current(page), n)
      assert.equal(await now(page), "telling")
    }
  })

  test("while it is paused every step can be looked at, the last one too", async t => {
    const page = await counted(t)
    await toQuestion(page)
    await button(page, "Yes, order it").click()
    await button(page, "Pause").click()
    for (const n of [6, 9]) {
      await dot(page, n).click()
      await rest(page)
      assert.equal(await current(page), n)
      assert.equal(await now(page), "telling")
    }
    await button(page, "Play").click()
    await state(page, "done")
  })

  test("a press during a fade counts", async t => {
    const page = await counted(t, { reducedMotion: "reduce" }), step = n => `#dots button:nth-child(${n})`
    const press = async (...buttons) => { await page.evaluate(all => all.forEach(one => document.querySelector(one).click()), buttons); await rest(page) }
    await press('#picks [data-kind="fire"]', step(3))
    assert.equal(await current(page), 3)
    await press(step(6), "#yes")
    assert.equal(await current(page), 7)
    assert.equal(await now(page), "telling")
    await press(step(9))
    await press("#next")
    assert.equal(await now(page), "done")
    await press("#again", step(5), "#next")
    assert.equal(await current(page), 6)
    assert.equal(await now(page), "asking", "a new run asks again")
  })

  test("not now stays not now when motion is turned off or on", async t => {
    const page = await counted(t)
    await toQuestion(page)
    await button(page, "Not now").click()
    for (const reducedMotion of ["reduce", "no-preference"]) {
      await page.emulateMedia({ reducedMotion })
      await state(page, "stopped")
      await rest(page, 300)
      assert.equal(await now(page), "stopped")
    }
  })

  test("with reduced motion a new picture fades in", async t => {
    const page = await counted(t, { reducedMotion: "reduce" })
    await pick(page)
    await rest(page)
    const seen = await page.evaluate(() => new Promise(done => {
      const canvas = document.querySelector("canvas"), seen = [], end = performance.now() + 450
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
      const canvas = document.querySelector("canvas"), gl = canvas.getContext("webgl2")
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
})
