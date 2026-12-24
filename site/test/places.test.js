import { describe, test } from "node:test"
import assert from "node:assert/strict"
import { button, open, pick, site, state } from "./helpers.js"

const SLOW = { tick: 60000 }
const SIZES = [[1440, 900], [1280, 800], [768, 1024], [440, 956], [844, 390]]

// Whoever is past the first screen has the circle, and with it the places.
async function past(page, name) {
  await pick(page, name)
  await page.evaluate(() => scrollTo({ top: document.querySelector("#after").offsetTop + 2, behavior: "instant" }))
  await page.locator("#round").waitFor()
}
const lit = page => page.evaluate(() => [...document.querySelectorAll(".lit")].map(el => el.id || el.classList[0]))
const placed = (page, selector) => page.waitForFunction(selector => {
  const all = document.querySelectorAll(".lit")
  return selector ? all.length === 1 && all[0].matches(selector) : !all.length
}, selector)
const settled = page => page.locator("#round:not(.gliding)").waitFor()
const frames = (page, n) => page.evaluate(n => new Promise(done => {
  const next = () => (n-- ? requestAnimationFrame(next) : done())
  next()
}), n)
const menu = async (page, name) => {
  await button(page, "Menu").click()
  await page.getByRole("menuitem", { name: new RegExp(`^${name}`) }).click()
}
// Writes down each new place, and whether the page was still gliding when it came.
const note = page => page.evaluate(() => {
  const now = () => { const el = document.querySelector(".lit"); return el ? el.id || el.classList[0] : "home" }
  window.seen = []
  let last = now()
  window.noting?.disconnect()
  window.noting = new MutationObserver(() => {
    const next = now()
    if (next === last) return
    last = next
    window.seen.push([next, document.querySelector("#round").classList.contains("gliding")])
  })
  window.noting.observe(document.body, { subtree: true, attributeFilter: ["class"] })
})

describe("places", { concurrency: 4 }, () => {
  site()

  test("the menu's three places are outlined, one at a time, and Home none", async t => {
    for (const [width, height] of [[1440, 900], [440, 956]]) {
      const page = await open(t, { standIn: SLOW, width, height })
      await past(page, "Ember")
      await page.locator(".lit").waitFor()
      for (const [name, id] of [["FAQs", "answers"], ["Sign up", "email"], ["Journey", "frame"]]) {
        await note(page)
        await menu(page, name)
        await page.waitForFunction(id => window.seen.some(one => one[0] === id), id)
        await settled(page)
        // It goes straight there, while the page is still on its way.
        assert.deepEqual(await page.evaluate(() => window.seen), [[id, true]], `${name} at ${width}`)
        assert.deepEqual(await lit(page), [id])
      }
      // Home takes the outline at the press too, not when the glide is over.
      await note(page)
      await menu(page, "Home")
      await placed(page, null)
      assert.deepEqual(await page.evaluate(() => window.seen), [["home", true]], `Home at ${width}`)
      await settled(page)
      assert.deepEqual(await lit(page), [])
      // From the top the film lies on the way to the FAQs, and is passed without being outlined.
      await note(page)
      await menu(page, "FAQs")
      await page.waitForFunction(() => window.seen.some(one => one[0] === "answers"))
      await settled(page)
      assert.deepEqual(await page.evaluate(() => window.seen), [["answers", true]], `FAQs from the top at ${width}`)
    }
  })

  test("the outline is the Pact\u2019s colour, closed, with room around the box", async t => {
    const PLACES = [["film", "Journey", ".frame"], ["faqs", "FAQs", "#answers"], ["signup", "Sign up", "#email"]]
    const faded = page => page.evaluate(() => Promise.all(document.querySelector(".lit").getAnimations().map(one => one.finished)))
    for (const [name, kind, colour] of [["Ember", "fire", "rgb(255, 92, 56)"], ["Dew", "water", "rgb(41, 148, 255)"], ["Fern", "grass", "rgb(115, 199, 51)"]]) {
      for (const colorScheme of ["light", "dark"]) {
        const page = await open(t, { standIn: SLOW, colorScheme })
        await past(page, name)
        await placed(page, ".frame")
        await faded(page)
        const drawn = await page.locator(".frame").evaluate(el => {
          const style = getComputedStyle(el)
          return { width: style.outlineWidth, line: style.outlineStyle, offset: style.outlineOffset, colour: style.outlineColor, shadows: style.boxShadow.split(/,(?![^(]*\))/).length }
        })
        assert.deepEqual(drawn, { width: "2px", line: "solid", offset: "4px", colour, shadows: 3 }, `${name}, ${colorScheme}`)
        const hue = await page.evaluate(async kind => (await import("/journey/light.js")).HUE[kind].map(v => Math.round(v * 255)), kind)
        assert.equal(colour, `rgb(${hue.join(", ")})`)
      }
    }
    for (const [width, height] of SIZES) {
      // The geometry is the same without the glides, and much quicker to reach.
      const page = await open(t, { standIn: SLOW, width, height, reducedMotion: "reduce" })
      await past(page, "Ember")
      await page.locator(".lit").waitFor()
      for (const [place, menuName, selector] of PLACES) {
        await menu(page, menuName)
        await placed(page, selector)
        await settled(page)
        await faded(page)
        const found = await page.locator(selector).evaluate(el => {
          const box = el.getBoundingClientRect(), root = document.documentElement
          return { left: box.left - 6, right: innerWidth - box.right - 6, sideways: root.scrollWidth - root.clientWidth }
        })
        if (place === "faqs") assert.equal(await page.locator(selector).evaluate(el => getComputedStyle(el).borderRadius), "26px", `the outline\u2019s corners at ${width}`)
        assert.ok(found.left >= 0 && found.right >= 0 && found.sideways === 0, `${place} at ${width}: ${JSON.stringify(found)}`)
      }
      const gap = await page.locator("#answers details").evaluateAll(([first, second]) => second.getBoundingClientRect().top - first.getBoundingClientRect().bottom)
      assert.ok(Math.abs(gap - 12) < .1, `the answers are ${gap} apart at ${width}`)
    }
  })

  // Fifty pixels at a time: up until nothing is outlined, down to the end, and up again.
  const travel = (page, by = 50) => page.evaluate(async by => {
    const now = () => { const el = document.querySelector(".lit"); return el ? el.id || el.classList[0] : "home" }
    const frames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    let seen = [], last = now(), answers = 0
    new MutationObserver(() => {
      const next = now()
      if (next !== last) seen.push((last = next))
    }).observe(document.body, { subtree: true, attributeFilter: ["class"] })
    const go = async (by, until) => {
      seen = []
      answers = 0
      for (let step = 0; step < 600 && !until(); step++) {
        scrollBy({ top: by, behavior: "instant" })
        await frames()
        if (now() === "answers") answers++
      }
      return { seen, answers }
    }
    const end = () => scrollY >= document.documentElement.scrollHeight - innerHeight - 1
    await go(-by, () => now() === "home")
    const down = await go(by, end)
    const up = await go(-by, () => now() === "home")
    return { down, up }
  }, by)

  for (const [width, height, opened] of [[1440, 900], [1280, 800], [768, 1024], [440, 956], [844, 390], [844, 390, true], [1440, 1400]]) {
    test(`scrolling changes the place once each way at ${width}\u00d7${height}${opened ? ", both answers open" : ""}`, async t => {
      const page = await open(t, { standIn: SLOW, width, height })
      await past(page, "Ember")
      if (opened) await page.evaluate(() => document.querySelectorAll("#answers details").forEach(one => (one.open = true)))
      await page.locator(".lit").waitFor()
      const { down, up } = await travel(page)
      assert.deepEqual(down.seen, ["frame", "answers", "email"])
      assert.deepEqual(up.seen, ["answers", "frame", "home"])
      assert.ok(down.answers >= 2 && up.answers >= 2, `the FAQs had ${down.answers} steps down and ${up.answers} up`)
    })
  }

  // With enlarged text on a low window there are stretches where no box is enough in view: the place doesn't go home there.
  for (const [width, height, size] of [[844, 390, "200%"], [667, 375, "200%"], [932, 430, "200%"], [667, 375, "150%"]]) {
    test(`no home between two places at ${width}\u00d7${height} with text at ${size}`, async t => {
      const page = await open(t, { standIn: SLOW, width, height })
      await page.evaluate(size => { document.documentElement.style.fontSize = size }, size)
      await past(page, "Ember")
      // With text this large the film may start too low to be in view yet.
      await page.locator(".frame").evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }))
      await placed(page, ".frame")
      const { down, up } = await travel(page, 10)
      assert.deepEqual(down.seen, ["frame", "answers", "email"])
      assert.deepEqual(up.seen, ["answers", "frame", "home"])
    })
  }

  // No scroll comes when an answer opens, and the boxes under it move all the same.
  test("an answer that opens by itself moves the place", async t => {
    const page = await open(t, { standIn: SLOW, width: 440, height: 956 })
    await past(page, "Ember")
    await page.locator(".lit").waitFor()
    // Just past where the email field takes over, wherever the page's layout puts that.
    for (let step = 0; step < 80 && !(await lit(page)).includes("email"); step++) {
      await page.evaluate(() => scrollBy({ top: 10, behavior: "instant" }))
      await frames(page, 2)
    }
    await placed(page, "#email")
    await frames(page, 3)
    await page.evaluate(() => document.querySelectorAll("#answers details").forEach(one => (one.open = true)))
    await placed(page, "#answers")
  })

  test("it doesn\u2019t flicker at a border", async t => {
    const page = await open(t, { standIn: SLOW })
    await past(page, "Ember")
    await placed(page, ".frame")
    for (const id of ["answers", "email"]) {
      for (let step = 0; step < 200 && !(await lit(page)).includes(id); step++) {
        await page.evaluate(() => scrollBy({ top: 10, behavior: "instant" }))
        await frames(page, 2)
      }
      assert.deepEqual(await lit(page), [id])
      await page.evaluate(() => scrollBy({ top: -10, behavior: "instant" }))
      await frames(page, 3)
      assert.deepEqual(await lit(page), [id], `ten pixels back from ${id}`)
    }
  })

  // The home page's last screen and the film share a border, which has slack like the others.
  for (const [width, height] of [[768, 1024], [440, 956], [390, 844], [360, 640], [1440, 1400]]) {
    test(`it doesn\u2019t flicker between home and the film at ${width}\u00d7${height}`, async t => {
      const page = await open(t, { standIn: SLOW, width, height })
      await past(page, "Ember")
      await placed(page, ".frame")
      // Both ways over it: going down the outline comes, going up it goes. Then ten pixels back and forth.
      const changes = await page.evaluate(async () => {
        const frames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
        const by = async top => (scrollBy({ top, behavior: "instant" }), await frames())
        const lit = () => !!document.querySelector(".lit")
        const found = []
        for (const [way, before] of [[1, false], [-1, true]]) {
          while (lit() !== before) await by(-10 * way)
          while (lit() === before) await by(2 * way)
          let count = 0, last = lit()
          for (let i = 0; i < 10; i++) {
            await by((i % 2 ? 10 : -10) * way)
            if (lit() !== last) [count, last] = [count + 1, lit()]
          }
          found.push(count)
        }
        return found
      })
      assert.deepEqual(changes, [0, 0], "changes going down and going up")
    })
  }

  test("a leap to the film: the circle arrives first, the outline after", async t => {
    const page = await open(t, { standIn: SLOW })
    assert.deepEqual(await lit(page), [])
    await page.evaluate(() => {
      window.when = {}
      new MutationObserver(() => {
        if (!document.querySelector("#round").hidden) window.when.circle ??= performance.now()
        if (document.querySelector(".lit")) window.when.outline ??= performance.now()
      }).observe(document.body, { subtree: true, attributeFilter: ["class", "hidden"] })
    })
    await past(page, "Ember")
    await placed(page, ".frame")
    const { circle, outline } = await page.evaluate(() => window.when)
    assert.ok(outline - circle >= 590, `the outline came ${outline - circle} ms after the circle`)
  })

  // FAQs from the menu on a tall window, where the email is in view as well and would otherwise be the place.
  async function toAnswers(page) {
    await menu(page, "FAQs")
    await settled(page)
    await placed(page, "#answers")
  }

  test("the menu\u2019s choice holds until the visitor scrolls", async t => {
    const page = await open(t, { standIn: SLOW, width: 1440, height: 1400 })
    await past(page, "Ember")
    await page.locator(".lit").waitFor()
    await toAnswers(page)
    assert.ok(await page.locator("#email").evaluate(el => el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().bottom <= innerHeight))
    const tall = () => page.locator("#answers").evaluate(el => el.getBoundingClientRect().height)
    const before = await tall()
    await page.locator("#answers summary").first().click()
    assert.ok(await tall() > before)
    await frames(page, 20)
    assert.deepEqual(await lit(page), ["answers"])
    await page.mouse.wheel(0, 2000)
    await placed(page, "#email")
    await toAnswers(page)
    await page.evaluate(() => document.querySelector("#soon").focus({ preventScroll: true }))
    await page.keyboard.press("ArrowUp")
    await placed(page, "#email")
  })

  // A wheel or a finger in the middle of the menu\u2019s glide: what is outlined follows the page again, at once.
  const finger = async page => {
    const touch = await page.context().newCDPSession(page)
    const at = (type, y) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: y ? [{ x: 700, y }] : [] })
    await at("touchStart", 800)
    for (const y of [780, 760, 740]) await at("touchMove", y)
    await at("touchEnd")
  }
  const wheel = async page => {
    await page.mouse.move(700, 800)
    await page.mouse.wheel(0, 60)
  }
  for (const [hand, move, options] of [["wheel", wheel, {}], ["finger", finger, { hasTouch: true }]]) {
    test(`the visitor\u2019s ${hand} during the glide ends the choice at once`, async t => {
      const page = await open(t, { standIn: SLOW, width: 1440, height: 1400, ...options })
      await past(page, "Ember")
      await placed(page, ".frame")
      await note(page)
      await menu(page, "FAQs")
      await page.waitForFunction(() => window.seen.length)
      assert.equal(await page.locator("#round.gliding").count(), 1)
      await move(page)
      await settled(page)
      await frames(page, 2)
      // Held, it would have stayed on the FAQs. On a window this tall the page\u2019s end is the email\u2019s place.
      assert.deepEqual(await lit(page), ["email"])
      const [first, next] = await page.evaluate(() => window.seen)
      assert.deepEqual([first, next[1]], [["answers", true], true], "it let go while the page was still on its way")
    })
  }

  test("a key during the glide lets go of the choice", async t => {
    for (const [width, height] of [[1440, 900], [440, 956]]) {
      const page = await open(t, { standIn: SLOW, width, height })
      await past(page, "Ember")
      await placed(page, ".frame")
      const press = async (name, key) => {
        await menu(page, name)
        await page.evaluate(() => document.activeElement.blur())
        assert.equal(await page.locator("#round.gliding").count(), 1)
        await page.keyboard.press(key)
        await settled(page)
      }
      await press("Sign up", "Home")
      await placed(page, null)
      await frames(page, 20)
      assert.deepEqual(await lit(page), [], `Home at ${width}`)
      await press("Journey", "End")
      await placed(page, "#email")
      assert.deepEqual(await lit(page), ["email"], `End at ${width}`)
    }
  })

  test("a phone turned on its side", async t => {
    const page = await open(t, { standIn: SLOW, width: 440, height: 956 })
    await past(page, "Ember")
    await page.locator(".lit").waitFor()
    await menu(page, "Journey")
    await settled(page)
    await placed(page, ".frame")
    await page.setViewportSize({ width: 956, height: 440 })
    await placed(page, "#answers")

    // On a phone the address bar coming and going changes the height, and the choice stays.
    const phone = await open(t, { standIn: SLOW, width: 440, height: 860 })
    await past(phone, "Ember")
    await phone.locator(".lit").waitFor()
    await menu(phone, "FAQs")
    await settled(phone)
    await placed(phone, "#answers")
    await phone.setViewportSize({ width: 440, height: 956 })
    await frames(phone, 20)
    assert.deepEqual(await lit(phone), ["answers"])
  })

  test("once the email is sent there is no such place", async t => {
    const page = await open(t, { standIn: SLOW })
    await past(page, "Ember")
    await page.locator(".lit").waitFor()
    await menu(page, "Sign up")
    await settled(page)
    await placed(page, "#email")
    await page.locator("#email").fill("mum@example.com")
    await page.locator("#email").press("Enter")
    await placed(page, null)
    await frames(page, 20)
    assert.deepEqual(await lit(page), [])
    await menu(page, "Sign up")
    await settled(page)
    await frames(page, 20)
    assert.deepEqual(await lit(page), [])
  })

  test("once the email is sent, Sign up from the menu is home at once", async t => {
    const page = await open(t, { standIn: SLOW })
    await past(page, "Ember")
    await page.locator(".lit").waitFor()
    await menu(page, "Sign up")
    await settled(page)
    await placed(page, "#email")
    await page.locator("#email").fill("mum@example.com")
    await page.locator("#email").press("Enter")
    await placed(page, null)
    // Every new place is written down, so an outline on the hidden field for any frame would be too.
    const signUp = async () => {
      await note(page)
      await menu(page, "Sign up")
      await settled(page)
      await frames(page, 20)
      return page.evaluate(() => window.seen.map(one => one[0]))
    }
    await menu(page, "Home")
    await settled(page)
    await placed(page, null)
    assert.deepEqual(await signUp(), [], "from home")
    await menu(page, "FAQs")
    await settled(page)
    await placed(page, "#answers")
    assert.deepEqual(await signUp(), ["home"], "from the FAQs")
  })

  // Counts each box's measurements, and the frames the finder asks for.
  const counting = () => {
    window.count = { reads: { ".frame": 0, "#answers": 0, "#email": 0 }, asked: 0, last: 0 }
    const measure = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function () {
      for (const box in window.count.reads) if (this.matches(box)) window.count.reads[box]++
      return measure.call(this)
    }
    const next = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = callback => {
      window.count.last = performance.now()
      if (new Error().stack.includes("/places.js")) window.count.asked++
      return next(callback)
    }
  }

  test("one measurement for each frame, and none at rest", async t => {
    const page = await open(t, { standIn: SLOW, before: counting })
    await past(page, "Ember")
    await placed(page, ".frame")
    await settled(page)
    await frames(page, 2)
    const found = await page.evaluate(async () => {
      const frame = () => new Promise(done => requestAnimationFrame(done))
      const now = () => ({ ...window.count.reads, asked: window.count.asked })
      const each = new Set()
      let frames = 0
      await frame()
      for (let before = now(); scrollY < document.documentElement.scrollHeight - innerHeight - 1; frames++) {
        scrollBy({ top: 25, behavior: "instant" })
        for (let i = 0; i < 5; i++) dispatchEvent(new Event("scroll"))
        await frame()
        const after = now()
        // The first frame only asks.
        if (frames) each.add(Object.keys(after).map(name => `${name} ${after[name] - before[name]}`).join(", "))
        before = after
      }
      return { frames, each: [...each] }
    })
    assert.ok(found.frames > 20, `only ${found.frames} frames`)
    assert.deepEqual(found.each, [".frame 1, #answers 1, #email 1, asked 1"])
    await page.waitForFunction(() => performance.now() - window.count.last > 1000, null, { polling: 100 })
    const rest = await page.evaluate(() => structuredClone(window.count))
    await page.waitForTimeout(500)
    assert.deepEqual(await page.evaluate(() => window.count), rest)
  })

  test("the focus ring stays beside the outline, also in forced colours", async t => {
    const faded = page => page.evaluate(() => Promise.all(document.querySelector(".lit").getAnimations().map(one => one.finished)))
    const page = await open(t, { standIn: SLOW })
    await past(page, "Dew")
    await page.locator(".lit").waitFor()
    await menu(page, "Sign up")
    await settled(page)
    await placed(page, "#email")
    await faded(page)
    const ring = await page.locator("#email").evaluate(el => {
      const style = getComputedStyle(el)
      return { focused: el === document.activeElement, width: style.outlineWidth, offset: style.outlineOffset, colour: style.outlineColor, shadow: style.boxShadow }
    })
    assert.deepEqual([ring.focused, ring.width, ring.offset, ring.colour], [true, "3px", "3px", "rgb(43, 37, 36)"])
    assert.match(ring.shadow, /rgb\(41, 148, 255\)/, "the Pact\u2019s ring goes around it")

    const forced = await open(t, { standIn: SLOW, forcedColors: "active" })
    await past(forced, "Dew")
    await placed(forced, ".frame")
    await faded(forced)
    const [line, colour, highlight] = await forced.locator(".frame").evaluate(el => {
      const probe = document.createElement("i")
      probe.style.color = "Highlight"
      document.body.append(probe)
      return [getComputedStyle(el).outlineStyle, getComputedStyle(el).outlineColor, getComputedStyle(probe).color]
    })
    assert.deepEqual([line, colour], ["solid", highlight])
    await menu(forced, "Sign up")
    await settled(forced)
    await placed(forced, "#email")
    const field = await forced.locator("#email").evaluate(el => {
      const probe = document.createElement("i")
      document.body.append(probe)
      const system = name => (probe.style.color = name, getComputedStyle(probe).color)
      const style = getComputedStyle(el)
      return { focused: el === document.activeElement, width: style.outlineWidth, ring: style.outlineColor === system("CanvasText"), border: style.borderTopColor === system("Highlight") }
    })
    assert.deepEqual(field, { focused: true, width: "3px", ring: true, border: true })
  })

  test("no outline without the drawing", async t => {
    const page = await open(t, { standIn: { fail: true }, ready: false, clock: true })
    await state(page, "plain")
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }))
    await page.clock.runFor(800)   // longer than the circle's arrival takes to be seen
    await frames(page, 30)
    assert.deepEqual(await lit(page), [])
  })

  // The page calls this when the drawing fails for good.
  test("closed, there is no place, now or later", async t => {
    const page = await open(t, { standIn: SLOW, clock: true })
    await page.evaluate(async () => {
      const { createPlaces } = await import("/places.js")
      const box = document.createElement("div")
      box.id = "own"
      box.style.cssText = "position: fixed; top: 100px; width: 100px; height: 100px"
      document.body.append(box)
      window.told = []
      window.own = createPlaces({ stage: document.querySelector("#stage"), after: document.querySelector("#after"), boxes: { faqs: box }, gliding: () => false, onPlace: name => window.told.push(name) })
      window.own.choose("faqs")
      window.own.open()
    })
    await placed(page, "#own")
    await page.evaluate(() => window.own.close())
    assert.deepEqual(await lit(page), [])
    await page.evaluate(() => {
      window.own.open()
      window.own.choose("faqs")
      window.own.arrived()
    })
    await page.clock.runFor(800)
    await frames(page, 2)
    assert.deepEqual(await lit(page), [])
    assert.deepEqual(await page.evaluate(() => [window.told, window.own.now]), [["faqs", "home"], "home"])
  })

  // With reduced motion the glide is over well inside the 600 ms.
  test("a choice made as the circle arrives is kept", async t => {
    const page = await open(t, { standIn: SLOW, width: 1440, height: 1400, reducedMotion: "reduce" })
    await past(page, "Ember")
    await menu(page, "FAQs")
    await settled(page)
    assert.deepEqual(await lit(page), [], "the glide was over before anything was outlined")
    await page.locator(".lit").waitFor()
    assert.deepEqual(await lit(page), ["answers"])
  })
})
