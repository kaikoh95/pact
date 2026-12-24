import { describe, test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { button, calls, open, origin, pick, site, state, told } from "./helpers.js"

const SLOW = { tick: 60000 }
const QUICK = { tick: 20 }
const TITLES = [
  "You ask", "Your Pact takes it on", "It uses the AI you already have", "It works on your screen", "You enter your card",
  "Friends’ Pacts join in", "It waits for your yes", "It happens in the real world", "A friend’s Pact double-checks", "It all comes back to you",
]

const shown = locator => locator.isVisible()
const focused = page => page.evaluate(() => document.activeElement.id || document.activeElement.textContent.trim() || document.activeElement.tagName)
const dot = (page, n) => page.getByRole("button", { name: `Step ${n} of 10: ${TITLES[n - 1]}`, exact: true })
const appearance = page => page.getByRole("button", { name: /^Appearance/ })
const choice = (page, name) => page.getByRole("menuitemradio", { name, exact: true })
const choose = async (page, name) => { await appearance(page).click(); await choice(page, name).click() }
const chosen = page => page.locator("[role=menuitemradio][aria-checked=true]").evaluate(el => el.textContent.trim())
const mood = async page => (await calls(page, "mood")).at(-1)
const feels = (page, what) => page.waitForFunction(what => window.calls.filter(call => call[0] === "mood").at(-1)?.[1] === what, what)
const round = page => button(page, "Menu")
const place = (page, name) => page.getByRole("menuitem", { name: new RegExp(`^${name}`) })
// How solid the round window is, once any fade is over.
const solid = async page => { await page.waitForTimeout(350); return page.locator("#circle").evaluate(el => Number(getComputedStyle(el).opacity)) }
const top = (page, what) => page.locator(what).evaluate(el => Math.round(el.getBoundingClientRect().top))
const still = page => page.evaluate(() => new Promise(done => {
  let y = scrollY, frames = 0
  const look = () => { frames = scrollY === y ? frames + 1 : 0; y = scrollY; frames < 10 ? requestAnimationFrame(look) : done(y) }
  look()
}))
const PAST = () => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" })
// Turns the wheel by so many pixels, a little at a time, and waits until the page has come to rest.
async function scroll(page, by, { rest = true } = {}) {
  for (let left = Math.abs(by); left > 0; left -= 100) await page.mouse.wheel(0, Math.sign(by) * Math.min(left, 100))
  await still(page)
  if (rest) await page.waitForTimeout(220)
}
// Whether the first screen is where it was, with nothing of the page below it to be seen.
const stays = page => page.evaluate(() => document.querySelector("#stage").getBoundingClientRect().top === 0 && document.querySelector("#after").getBoundingClientRect().top >= innerHeight)
const EACH = 360   // pixels for each step
const scheme = page => page.evaluate(() => [document.documentElement.dataset.theme ?? "system", getComputedStyle(document.body).color])
const light = "rgb(43, 37, 36)"
const dark = "rgb(246, 238, 236)"

async function toQuestion(page, name) {
  await pick(page, name)
  await state(page, "asking")
}

async function toDone(page, name) {
  await toQuestion(page, name)
  await button(page, "Yes").click()
  await state(page, "done")
}

describe("page", { concurrency: 6 }, () => {
  site()

  test("serves the headers and types the way Cloudflare will", async () => {
    const home = await fetch(origin)
    assert.equal(home.status, 200)
    assert.match(home.headers.get("content-type"), /^text\/html/)
    assert.match(home.headers.get("content-security-policy"), /default-src 'none'/)
    assert.match(home.headers.get("content-security-policy"), /frame-ancestors 'none'/)
    assert.match(home.headers.get("content-security-policy"), /form-action 'self'/)
    assert.doesNotMatch(home.headers.get("content-security-policy"), /unsafe|https?:/)
    assert.equal(home.headers.get("x-content-type-options"), "nosniff")
    assert.equal(home.headers.get("referrer-policy"), "no-referrer")
    assert.match(home.headers.get("permissions-policy"), /camera=\(\), microphone=\(\), geolocation=\(\)/)

    // Cloudflare sends a film whole, whatever part is asked for. So its index has to come first, or nothing plays until it has all arrived.
    for (const name of ["pact.mp4", "pact-small.mp4"]) {
      const film = await fetch(`${origin}/assets/${name}`, { headers: { range: "bytes=10-19" } })
      assert.equal(film.status, 200)
      assert.equal(film.headers.get("accept-ranges"), null)
      assert.equal(film.headers.get("content-type"), "video/mp4")
      const bytes = Buffer.from(await film.arrayBuffer())
      assert.equal(bytes.length, Number(film.headers.get("content-length")))
      assert.ok(bytes.indexOf("moov") > 0 && bytes.indexOf("moov") < bytes.indexOf("mdat"), `${name} starts with its index`)
    }
    assert.equal((await fetch(`${origin}/_headers`)).status, 404)
    assert.equal((await fetch(`${origin}/..%2fpackage.json`)).status, 404)
  })

  test("a browser asks for a newer version every time, and gets nothing twice", async () => {
    for (const path of ["/", "/main.js", "/assets/pact.mp4", "/assets/pact.webp"]) {
      const first = await fetch(origin + path)
      await first.arrayBuffer()
      assert.equal(first.headers.get("cache-control"), "public, max-age=0, must-revalidate", path)
      const tag = first.headers.get("etag")
      assert.ok(tag, `${path} has a tag`)
      const again = await fetch(origin + path, { headers: { "if-none-match": tag } })
      assert.equal(again.status, 304, path)
      assert.equal((await again.arrayBuffer()).byteLength, 0)
      assert.equal((await fetch(origin + path, { headers: { "if-none-match": '"older"' } })).status, 200)
    }
  })

  test("without JavaScript it shows the picture and all ten steps", async t => {
    const page = await open(t, { javaScriptEnabled: false })
    assert.ok(await shown(page.getByRole("heading", { level: 1, name: "Ask for anything. Watch it happen." })))
    assert.ok(await shown(page.getByText("Pact works from your portal anywhere, on your own connected machines, with the AI you already have.")))
    assert.ok(await shown(page.getByRole("img", { name: /person.*fire avatar/i })))
    assert.deepEqual(await page.locator("#steps li b").allInnerTexts(), TITLES)
    for (const line of ["It finds what’s on your machine and picks the right one for each part.", "Your Pact looks away until you’re done.", "Ana’s Pact makes sure the lamp really arrived, so yours isn’t marking its own work."]) assert.ok(await shown(page.getByText(line)), line)
    assert.ok(await shown(page.locator("#steps li").nth(9)))
    for (const name of ["Ember", "Pick another Pact", "Pause", "Play the film"]) assert.equal(await shown(button(page, name)), false, name)
    assert.equal(await shown(appearance(page)), false, "a switch that would do nothing")
    assert.ok(await shown(page.getByRole("link", { name: "Play the film" })))
    await page.getByRole("textbox", { name: "Email" }).fill("mum@example.com")
    assert.equal(await shown(page.getByText("Thanks! We’ll tell you when Pact is out.")), false)
    await button(page, "I’m interested!").click()
    await page.getByText("Thanks! We’ll tell you when Pact is out.").waitFor()
    assert.equal(await shown(page.getByRole("textbox", { name: "Email" })), false)
  })

  test("a drawing that fails leaves the plain version", async t => {
    const page = await open(t, { standIn: { fail: true }, ready: false })
    await state(page, "plain")
    await page.locator(":root:not(.loading)").waitFor()
    assert.ok(await shown(page.getByRole("img", { name: /fire avatar/i })))
    assert.ok(await shown(page.locator("#steps li").first()))
    assert.equal(await shown(button(page, "Ember")), false)
    assert.equal(await shown(button(page, "Pause")), false)
  })

  test("while the drawing loads, the plain version never shows, and 8 seconds is the limit", async t => {
    const page = await open(t, { standIn: { hang: true }, ready: false, clock: true })
    await page.waitForFunction(() => window.releaseDrawing)
    assert.ok(await shown(page.getByRole("heading", { level: 1 })))
    assert.equal(await shown(page.locator("#steps li").first()), false)
    assert.equal(await shown(button(page, "Ember")), false)
    await page.clock.runFor(7000)
    assert.equal(await shown(page.locator("#steps li").first()), false)
    await page.clock.runFor(1500)
    await state(page, "plain")
    assert.ok(await shown(page.locator("#steps li").first()))
    await page.evaluate(() => window.releaseDrawing())
    await page.waitForFunction(() => window.calls?.some(call => call[0] === "destroy"))
    await state(page, "plain")
  })

  test("if the page's script never arrives, the plain version still shows", async t => {
    const page = await open(t, { without: "**/main.js", ready: false, clock: true })
    assert.equal(await shown(page.locator("#steps li").first()), false)
    await page.clock.runFor(8100)
    assert.ok(await shown(page.locator("#steps li").first()))
    assert.equal(await shown(appearance(page)), false, "a switch that would do nothing")
    assert.equal(await shown(button(page, "Play the film")), false, "a button that would do nothing")
    assert.ok(await shown(page.getByRole("link", { name: "Play the film" })))
  })

  for (const [name, kind] of [["Dew", "water"], ["Ember", "fire"], ["Fern", "grass"]]) {
    test(`picking ${name} starts its journey`, async t => {
      const page = await open(t, { standIn: SLOW })
      await button(page, name).hover()
      assert.equal((await calls(page, "look")).at(-1), kind)
      await page.mouse.move(2, 2)
      assert.equal((await calls(page, "look")).at(-1), null)
      await button(page, name).focus()
      assert.equal((await calls(page, "look")).at(-1), kind)
      const box = await button(page, name).boundingBox()
      await page.mouse.click(box.x + box.width / 2, box.y + 12)
      await state(page, "telling")
      assert.deepEqual(await page.evaluate(() => window.calls.find(call => call[0] === "start")), ["start", kind, name], "the drawing is told its name")
    })
  }

  test("the logo is in the tab, in the header and at the end, and is read out as Pact", async t => {
    const page = await open(t, { standIn: QUICK })
    const icons = await page.locator("link[rel=icon]").evaluateAll(links => links.map(link => link.href))
    assert.equal(icons.length, 2)
    // The gold full stop sits low, right of the P's stem. In the tab it's part of the picture.
    for (const icon of icons) {
      const [r, g, b] = await page.evaluate(async url => {
        const image = new Image(); image.src = url; await image.decode()
        const pen = new OffscreenCanvas(image.width, image.height).getContext("2d"); pen.drawImage(image, 0, 0)
        return pen.getImageData(Math.round(image.width * .69), Math.round(image.height * .88), 1, 1).data
      }, icon)
      assert.ok(r > 225 && g > 150 && b < 110, `the tab's full stop isn't gold in ${icon}: ${r} ${g} ${b}`)
    }
    const drawn = where => page.locator(where).evaluate(el => {
      const [letter, stop] = [".word img", ".word .stop"].map(one => el.querySelector(one)), p = letter.getBoundingClientRect(), s = stop.getBoundingClientRect()
      return letter.naturalWidth > 0 && stop.naturalWidth > 0 && p.height > 20 && s.left > p.left + p.width / 2 && s.right < p.right && Math.abs(s.bottom - p.bottom) < p.height * .02
    })
    assert.ok(await drawn(".brand"))
    assert.equal(await page.getByRole("link", { name: "Pact, home", exact: true }).getAttribute("href"), "/")
    await toDone(page, "Ember")
    await page.locator("#done").evaluate(el => el.getAnimations({ subtree: true }).forEach(one => one.effect.getTiming().iterations === 1 && one.finish()))
    assert.ok(await drawn("#done"))
    assert.ok(await shown(page.getByRole("heading", { name: "Pact", exact: true })))
  })

  // One Safari version gave the logo the 376 pixels of the picture inside it, which pushed the theme button off a phone.
  test("the logo's width comes from its letters, never from its pictures", async t => {
    const page = await open(t, { width: 440, height: 795 })
    const found = await page.evaluate(() => [...document.querySelectorAll(".p")].map(p => ({
      width: p.computedStyleMap().get("width").toString(),
      loose: [...p.children].filter(picture => getComputedStyle(picture).position !== "absolute").length,
    })))
    assert.equal(found.length, 2)
    for (const { width, loose } of found) assert.ok(width !== "auto" && loose === 0, JSON.stringify(found))
  })

  test("the logo moves a little, and keeps still when asked", async t => {
    const page = await open(t)
    const moving = () => page.locator(".brand").evaluate(el => el.getAnimations({ subtree: true }).filter(one => one.playState === "running").length)
    assert.equal(await moving(), 2, "it blinks, and its full stop hops")
    await button(page, "Pause").click()
    assert.equal(await moving(), 0)
    await button(page, "Play").click()
    assert.equal(await moving(), 2)
    await page.emulateMedia({ reducedMotion: "reduce" })
    assert.equal(await moving(), 0)
  })

  test("at the end the words keep clear of the two buttons on an upright phone", async t => {
    for (const [width, height] of [[440, 956], [390, 844], [360, 640]]) {
      const page = await open(t, { width, height })
      await toDone(page)
      const gap = await page.evaluate(() => document.querySelector("#other").getBoundingClientRect().top - document.querySelector("#done p").getBoundingClientRect().bottom)
      assert.ok(gap >= 30, `${width}x${height}: ${gap} px between the words and the buttons`)
    }
  })

  test("at the end the full stop drops in and act slides out beside the P", async t => {
    const page = await open(t, { standIn: QUICK }), still = await open(t, { standIn: QUICK, reducedMotion: "reduce" })
    const at = (page, seconds) => page.locator("#done").evaluate((el, seconds) => {
      for (const one of el.getAnimations({ subtree: true })) { one.pause(); one.currentTime = seconds * 1000 }
      const [p, stop, act] = [".word img", ".word .stop", ".word > :last-child"].map(one => el.querySelector(one).getBoundingClientRect()), seen = getComputedStyle(el.querySelector(".word > :last-child")).clipPath
      return { p: p.left + p.width / 2, stop: stop.bottom - p.bottom, act: act.left - p.right, seen, middle: innerWidth / 2 }
    }, seconds)
    await toDone(page)
    const first = await at(page, .3), last = await at(page, 3)
    assert.ok(Math.abs(first.p - first.middle) < 8, `the P starts in the middle: ${JSON.stringify(first)}`)
    assert.ok(first.stop < -40, "the full stop is still in the air")
    assert.match(first.seen, /100%/)
    assert.ok(last.p < last.middle - 70 && Math.abs(last.stop) < 4 && last.act > 0, JSON.stringify(last))

    await pick(still)
    for (let n = 2; n <= 7; n++) await button(still, "Next").click()
    await button(still, "Yes").click()
    for (let n = 9; n <= 11; n++) await button(still, "Next").click()
    await state(still, "done")
    const kept = await still.locator("#done").evaluate(el => el.getAnimations({ subtree: true }).length)
    assert.equal(kept, 0)
    const placed = await at(still, 0)
    assert.ok(Math.abs(placed.p - last.p) < 2 && placed.act > 0 && placed.seen === "none", JSON.stringify(placed))
  })

  test("the intro offers three equal boxes in order", async t => {
    const page = await open(t)
    const boxes = await page.getByRole("group", { name: "Pick your Pact" }).getByRole("button").all()
    assert.deepEqual(await Promise.all(boxes.map(box => box.innerText())), ["Dew", "Ember", "Fern"])
    assert.ok(await shown(page.getByText("You can rename it any time.")))
    const sizes = await Promise.all(boxes.map(box => box.boundingBox()))
    assert.ok(sizes.every(size => size.height >= 170 && Math.abs(size.width - sizes[0].width) < 1))
    const stage = await page.locator("#stage").boundingBox()
    assert.equal(stage.height, 900)
    assert.equal(await page.locator("#stage canvas").getAttribute("aria-hidden"), "true")
  })

  test("no straight quote marks in anything a visitor reads", async t => {
    const page = await open(t)
    const words = await page.evaluate(() => [...document.querySelectorAll("title, h1, h2, p, b, span, summary, button, legend, [aria-label], [alt]")].flatMap(el => [el.textContent, el.getAttribute("aria-label"), el.getAttribute("alt")]).filter(text => /['"]/.test(text ?? "")))
    assert.deepEqual(words, [])
  })

  test("the caption, the focus and the step buttons follow the journey", async t => {
    const page = await open(t, { standIn: SLOW })
    await pick(page)
    assert.equal(await focused(page), "words")
    const words = page.locator("[aria-live=polite]#words")
    assert.match(await words.innerText(), /You ask\s+“Get Mum a lamp for her birthday, with Ben and Ana\.”/)
    assert.equal(await dot(page, 1).getAttribute("aria-current"), "step")
    assert.equal(await page.locator("#dots button").count(), 10)
    assert.equal(await dot(page, 1).evaluate(el => el.style.getPropertyValue("--k")), "0.5")

    const tops = new Set()
    for (const n of [3, 4, 2, 1, 5]) {
      await dot(page, n).click()
      assert.match(await words.innerText(), new RegExp(TITLES[n - 1]))
      assert.equal(await dot(page, n).getAttribute("aria-current"), "step")
      assert.equal(await page.locator("#dots [aria-current]").count(), 1)
      tops.add((await dot(page, 1).boundingBox()).y)
    }
    assert.equal(tops.size, 1, "the row of steps moved")
    assert.equal(await dot(page, 4).evaluate(el => el.style.getPropertyValue("--k")), "1")
    assert.equal(await dot(page, 6).evaluate(el => el.style.getPropertyValue("--k")), "0")
  })

  test("the question has one answer, Yes, and nothing is locked", async t => {
    const page = await open(t, { standIn: QUICK })
    assert.equal(await page.locator("#steps li[data-ask] span").textContent(), "Ready to order the lamp for Mum? $18, split three ways.")
    await toQuestion(page)
    assert.ok(await shown(page.getByRole("heading", { name: "Ready to order the lamp for Mum?" })))
    assert.ok(await shown(page.getByText("$18, split three ways", { exact: true })))
    assert.deepEqual(await page.locator("#ask button").allInnerTexts(), ["Yes"])
    assert.equal(await page.locator("#no, #stopped").count(), 0)
    assert.doesNotMatch(await page.locator("body").textContent(), /not now/i)
    assert.equal(await focused(page), "words", "focus must not move by itself")
    assert.equal(await page.locator("#dots button:disabled").count(), 0)
    const gold = await page.locator("#stage button").evaluateAll(all => all.filter(el => getComputedStyle(el).backgroundImage.includes("255, 201, 92")).map(el => el.innerText))
    assert.deepEqual(gold, ["Yes"])
    await button(page, "Yes").click()
    assert.equal(await focused(page), "words")
    assert.equal((await calls(page, "answer")).length, 1)
    await state(page, "done")
  })

  test("a step after the question counts as the yes, and the question or an earlier one takes it back", async t => {
    const page = await open(t, { standIn: SLOW })
    await pick(page)
    await dot(page, 9).click()
    await state(page, "telling")
    assert.equal(await dot(page, 9).getAttribute("aria-current"), "step")
    assert.deepEqual(await calls(page, "answer"), [], "the step itself is the yes")
    for (const n of [7, 2]) {
      await dot(page, n).click()
      if (n !== 7) await dot(page, 7).click()
      await state(page, "asking")
      await dot(page, 10).click()
      await state(page, "telling")
    }
  })

  test("another can be picked at the end, and the same drawing carries on", async t => {
    const page = await open(t, { standIn: QUICK })
    await toDone(page, "Fern")
    assert.ok(await shown(page.getByRole("heading", { name: "Pact", exact: true })))
    assert.ok(await shown(page.getByText("The layer above all")))
    await button(page, "Pick another Pact").click()
    await state(page, "intro", { ready: true })
    await page.waitForFunction(() => document.activeElement.dataset.kind === "grass")
    assert.equal((await calls(page, "intro")).length, 1)
    await toQuestion(page, "Dew")
    assert.deepEqual(await calls(page, "start"), ["grass", "water"])
  })

  test("Pick another Pact stands before Pause, and goes back to the three choices from anywhere", async t => {
    const page = await open(t, { standIn: SLOW })
    const other = button(page, "Pick another Pact"), pause = button(page, "Pause")
    assert.equal(await shown(other), false, "they are choosing already")
    assert.deepEqual(await page.locator("#controls button").evaluateAll(all => all.map(el => el.id)), ["other", "pause"])
    assert.equal(await page.locator("#again, #restart, .preview").count(), 0)
    assert.doesNotMatch(await page.locator("body").textContent(), /preview only/i)
    const back = async kind => {
      await other.click()
      await state(page, "intro", { ready: true })
      await page.waitForFunction(kind => document.activeElement.dataset.kind === kind, kind)
      assert.equal(await shown(other), false)
      assert.ok(await shown(pause), "it moves again")
    }
    await pick(page, "Fern")
    await state(page, "telling")
    await pause.click()
    await back("grass")
    await pick(page, "Dew")
    await dot(page, 7).click()
    await state(page, "asking")
    await back("water")
    assert.equal((await calls(page, "intro")).length, 2)
  })

  // Where the things along the bottom are: the middle of each, top to bottom and side to side.
  const row = (page, ...names) => page.evaluate(names => names.map(name => {
    const el = document.querySelector(`#${name}`)
    const box = el.getBoundingClientRect()
    return { name, seen: el.checkVisibility({ visibilityProperty: true }), left: box.left, right: box.right, top: box.top, bottom: box.bottom, middle: (box.top + box.bottom) / 2 }
  }), names)
  const level = boxes => boxes.every(box => box.seen && Math.abs(box.middle - boxes[0].middle) <= 1)

  for (const [width, height] of [[1440, 900], [1280, 800], [1024, 768], [768, 1024], [440, 956], [956, 374], [667, 331]]) {
    test(`the two buttons stand at the right end, and stay there, at ${width} by ${height}`, async t => {
      const page = await open(t, { width, height, standIn: QUICK })
      const edge = await page.locator(".appearance").evaluate(el => el.getBoundingClientRect().right)
      const look = async label => {
        const [other, pause, dots] = await row(page, "other", "pause", "dots")
        assert.ok(level([other, pause]), `${label} ${JSON.stringify([other, pause])}`)
        assert.ok(Math.abs(pause.right - edge) <= 1 && other.right < pause.left && pause.left - other.right < 16, `${label} ${JSON.stringify([other, pause, edge])}`)
        assert.equal(await page.locator("#other").innerText(), "Pick another Pact")
        if (dots.seen) {
          if (width >= 960 || width > height) assert.ok(level([dots, pause]) && dots.right < other.left, `one row with the steps: ${JSON.stringify([dots, other])}`)
          else assert.ok(dots.bottom <= other.top, `a row of their own under the steps: ${JSON.stringify([dots, other])}`)
        }
        return pause
      }
      await toQuestion(page)
      const before = await look("asking")
      await button(page, "Yes").click()
      await state(page, "done")
      const end = await look("done")
      assert.ok(Math.abs(end.middle - before.middle) <= 1 && Math.abs(end.right - before.right) <= 1, "the pair never moved")
      await page.emulateMedia({ reducedMotion: "reduce" })
      await button(page, "Pick another Pact").click()
      await pick(page)
      await state(page, "telling")
      const [other, pause, back, next, dots] = await row(page, "other", "pause", "back", "next", "dots")
      assert.ok(other.seen && !pause.seen && Math.abs(other.right - edge) <= 1, JSON.stringify([other, pause]))
      const onItsSide = width < 960 && width > height
      if (onItsSide) assert.ok(back.left < 40 && dots.bottom <= back.top && level([back, next, other]), JSON.stringify([back, next, dots, other]))
      else assert.ok(Math.abs((back.left + next.right) / 2 - width / 2) <= 1 && dots.bottom <= back.top, JSON.stringify([back, next, dots]))
      if (onItsSide) return
      if (width >= 960) assert.ok(level([back, next, other]), JSON.stringify([back, other]))
      else assert.ok(back.bottom <= other.top, JSON.stringify([back, other]))
    })
  }

  test("on a phone everything lines up on the same two edges", async t => {
    for (const width of [320, 375, 393, 440]) {
      const page = await open(t, { width, height: 740, standIn: QUICK })
      const box = what => page.locator(what).evaluate(el => { const { left, right, top, bottom } = el.getBoundingClientRect(); return { left, right, top, bottom } })
      const [logo, theme] = [await box(".brand"), await box(".appearance")]
      const same = async (what, side, wanted) => { const found = (await box(what))[side]; assert.ok(Math.abs(found - wanted) <= 1, `${what} ${side} is at ${found}, not ${wanted}, at ${width}`) }
      assert.equal(logo.left, 16)
      assert.equal(width - theme.right, 16)
      await same("#pause", "right", theme.right)
      await pick(page)
      await state(page, "telling")
      await same("#dots button:first-child i", "left", logo.left)
      await same("#dots button:last-child i", "right", theme.right)
      await state(page, "asking")
      await button(page, "Yes").click()
      await state(page, "done")
      await same("#pause", "right", theme.right)
      const word = await box("#done .word")
      assert.ok(Math.abs((word.left + word.right) / 2 - width / 2) <= 1, "so is the logo")
    }
  })

  test("Pause is an icon with its name, and Pick another Pact says its words at every width", async t => {
    for (const width of [320, 390, 1440]) {
      const page = await open(t, { width, standIn: QUICK })
      const look = name => button(page, name).evaluate(el => {
        const box = el.getBoundingClientRect(), icons = [...el.querySelectorAll("svg")].filter(icon => icon.checkVisibility() && icon.getBoundingClientRect().width > 14)
        return { words: el.innerText.trim(), icons: icons.length, round: Math.abs(box.width - box.height) < 1 && box.width >= 44, tip: el.title }
      })
      const icon = tip => ({ words: "", icons: 1, round: true, tip })
      assert.deepEqual(await look("Pause"), icon("Pause"))
      await button(page, "Pause").click()
      assert.deepEqual(await look("Play"), icon("Play"))
      await toDone(page)
      assert.deepEqual(await look("Pause"), icon("Pause"))
      assert.equal(await button(page, "Pick another Pact").innerText(), "Pick another Pact")
    }
  })

  // On a phone the page also shows behind the browser's own bars, up to a hundred pixels of it, so what comes next starts below those too.
  for (const [width, height] of [[320, 454], [375, 553], [375, 629], [393, 659], [440, 795], [820, 1106], [1024, 1292], [1440, 2000], [667, 331], [844, 340], [956, 374], [1280, 720], [1440, 900]]) {
    test(`the journey is all in the first screen and nothing else is, ${width} by ${height}`, async t => {
      const page = await open(t, { width, height, standIn: QUICK })
      const check = async label => {
        const { low, next } = await page.evaluate(() => {
          const bottom = el => el.getBoundingClientRect().bottom
          const things = [...document.querySelectorAll("h1, #intro > p, #picks, #words > *, #stage button, #bar")].filter(el => el.checkVisibility({ visibilityProperty: true }))
          return { low: things.filter(el => bottom(el) > innerHeight + .5).map(el => `${el.id || el.className || el.tagName} by ${Math.round(bottom(el) - innerHeight)}`), next: document.querySelector("#film h2").getBoundingClientRect().top - innerHeight }
        })
        assert.deepEqual(low, [], label)
        assert.ok(next >= 100, `${label}: the next heading starts ${next} below the window`)
      }
      await check("intro")
      await toQuestion(page)
      await check("asking")
      // Held still after the yes, or the quick drawing is at its end before it can be looked at.
      await page.evaluate(() => { window.standIn.tick = 60000 })
      await button(page, "Yes").click()
      await state(page, "telling")
      await check("telling")
      await page.evaluate(() => { window.standIn.tick = 20 })
      await dot(page, 10).click()
      await state(page, "done")
      await check("done")
    })
  }

  test("the two answers stay folded until they are asked for", async t => {
    const page = await open(t)
    const answers = { "No extra charge": "Pact uses the AI you already have.", "Your data stays yours": "What Pact keeps is stored on your own machines, and other Pacts only see what you agree to share." }
    assert.ok(await shown(page.getByRole("heading", { name: "FAQs", exact: true })))
    assert.equal(await page.locator("#facts details").count(), 2)
    for (const [title, words] of Object.entries(answers)) {
      const asked = page.locator("#facts summary", { hasText: title }), answer = page.locator("#facts").getByText(words)
      assert.equal(await shown(answer), false, title)
      await asked.click()
      assert.ok(await shown(answer), title)
    }
    await page.locator("#facts summary").first().press("Enter")
    assert.equal(await shown(page.getByText(answers["No extra charge"])), false, "and fold away again")
    assert.ok(await shown(page.getByText(answers["Your data stays yours"])), "one doesn't close the other")
  })

  test("an email can be left, and only an email is sent", async t => {
    for (const width of [390, 1440]) {
      const page = await open(t, { width })
      const [label, box] = [await page.locator("label[for=email]").boundingBox(), await page.locator("#email").boundingBox()]
      assert.ok(label.x + label.width <= box.x && Math.abs(label.y + label.height / 2 - box.y - box.height / 2) <= 1, `its name is left of the box at ${width}`)
    }
    const page = await open(t)
    const email = page.getByRole("textbox", { name: "Email" }), send = button(page, "I’m interested!"), thanks = page.getByText("Thanks! We’ll tell you when Pact is out.")
    assert.ok(await shown(page.getByText("We’ll only use it to see who’s interested and tell you when Pact is out.")))
    assert.equal(await shown(thanks), false)
    const posts = []
    page.on("request", request => request.method() === "POST" && posts.push([new URL(request.url()).pathname, request.postData()]))
    await email.fill("mum")
    await send.click()
    assert.deepEqual(posts, [], "the browser asks for a whole address first")
    await email.fill("mum@example.com")
    await email.press("Enter")
    await thanks.waitFor()
    assert.deepEqual(posts, [["/interest", "email=mum%40example.com&website="]])
    assert.equal(await shown(email), false)
    assert.equal(await shown(send), false)
    assert.equal(await focused(page), "thanks")
    assert.deepEqual(page.problems, [])
  })

  test("an email that didn't go through stays in its box, and the page says why", async t => {
    const page = await open(t)
    const email = page.getByRole("textbox", { name: "Email" }), send = button(page, "I’m interested!"), said = page.locator("#interest [role=status]")
    const says = words => page.waitForFunction(words => document.querySelector("#interest [role=status]").textContent === words, words)
    await email.fill("mum@example")
    await send.click()
    await says("That email doesn’t look right. Please check it.")
    assert.equal(await email.getAttribute("aria-invalid"), "true")
    await email.fill("mum@example.com")
    assert.equal(await said.innerText(), "")
    assert.equal(await email.getAttribute("aria-invalid"), null)
    await page.route("**/interest", route => route.fulfill({ status: 503 }))
    await send.click()
    await says("That didn’t go through. Please try again.")
    await page.unroute("**/interest")
    await page.route("**/interest", route => route.abort())
    await send.click()
    await says("That didn’t go through. Please try again.")
    assert.equal(await email.inputValue(), "mum@example.com")
    assert.ok(await send.isEnabled())
    await page.unroute("**/interest")
    await send.click()
    await page.getByText("Thanks! We’ll tell you when Pact is out.").waitFor()
  })

  test("the first scroll picks a Pact by chance and starts the journey, and the page stays where it is", async t => {
    for (const [chance, kind, name] of [[0, "water", "Dew"], [.5, "fire", "Ember"], [.99, "grass", "Fern"]]) {
      const page = await open(t, { standIn: SLOW, before: `Math.random = () => ${chance}` })
      await page.mouse.move(700, 500)
      await scroll(page, 10)
      assert.equal(await page.locator("#stage").getAttribute("data-state"), "intro", "a small slip isn't a scroll")
      await scroll(page, 500)
      assert.deepEqual(await page.evaluate(() => window.calls.filter(call => call[0] === "start")), [["start", kind, name]])
      await state(page, "telling")
      assert.ok(await dot(page, 1).getAttribute("aria-current"), "that scroll only picks, so nothing of the journey is missed")
      assert.ok(await stays(page))
      assert.equal(await top(page, ".brand"), await page.evaluate(() => { scrollTo({ top: 0, behavior: "instant" }); return Math.round(document.querySelector(".brand").getBoundingClientRect().top) }), "the logo and the theme button stay too")
      assert.equal(await shown(round(page)), false)
      assert.deepEqual(page.problems, [])
    }
  })

  test("scrolling on moves the journey faster, and scrolling back takes it back", async t => {
    const page = await open(t, { standIn: SLOW, width: 1000, height: 800 })
    await page.mouse.move(500, 400)
    await scroll(page, 200)
    const at = () => page.evaluate(() => [...document.querySelectorAll("#dots button")].findIndex(dot => dot.ariaCurrent === "step") + 1)
    assert.equal(await at(), 1)
    await scroll(page, EACH + 4)
    assert.equal(await at(), 2)
    await scroll(page, EACH * 3)
    assert.equal(await at(), 5)
    await scroll(page, -EACH * 2)
    assert.equal(await at(), 3)
    assert.ok(await stays(page))
    assert.deepEqual(await calls(page, "goTo"), [], "one smooth stretch, not a jump")
  })

  test("it plays on by itself from wherever the scrolling stopped", async t => {
    const page = await open(t, { standIn: { tick: 300 }, width: 1000, height: 800 })
    await page.mouse.move(500, 400)
    await scroll(page, 200)
    await scroll(page, EACH * 2)
    await state(page, "asking")
    assert.ok(await stays(page))
  })

  test("once the journey has ended by itself, the next scroll goes straight on", async t => {
    const page = await open(t, { standIn: QUICK })
    await toDone(page)
    await page.waitForTimeout(250)
    await page.mouse.move(700, 500)
    await scroll(page, 300)
    assert.ok(Math.abs(await top(page, "#stage") + 300) <= 1, `the page is at ${await top(page, "#stage")}`)
  })

  const step = page => page.evaluate(() => [...document.querySelectorAll("#dots button")].findIndex(dot => dot.ariaCurrent === "step") + 1)
  const answers = async page => (await calls(page, "answer")).length
  const now = page => page.locator("#stage").getAttribute("data-state")
  // Notes every moment the Yes button is shown pressed.
  const watchYes = page => page.evaluate(() => {
    window.presses = 0
    let on = false
    new MutationObserver(() => {
      const next = document.querySelector("#yes").classList.contains("pressed")
      if (next && !on) window.presses++
      on = next
    }).observe(document.querySelector("#yes"), { attributes: true, attributeFilter: ["class"] })
  })
  // Scrolls up a step at a time and notes each step that shows, until nothing changes.
  async function climb(page) {
    const seen = [await step(page)]
    for (let i = 0; i < 16; i++) {
      await scroll(page, -EACH)
      assert.ok(await stays(page), `the first screen left on the way up, at step ${await step(page)}`)
      if (await step(page) !== seen.at(-1)) seen.push(await step(page))
    }
    return seen
  }

  for (const [width, height] of [[1440, 900], [440, 956]]) {
    test(`a scroll goes down through it, says yes at the question, back up and down again, ${width} by ${height}`, async t => {
      const page = await open(t, { width, height, standIn: SLOW })
      await watchYes(page)
      await page.mouse.move(width / 2, height / 2)
      for (const round of [1, 2]) {
        await scroll(page, 200)
        await state(page, "telling")
        await scroll(page, EACH * 9)
        await state(page, "asking")
        assert.equal(await step(page), 7)
        assert.equal(await answers(page), round - 1, "the flick that got there says nothing")
        assert.ok(await stays(page))
        await scroll(page, 20)
        assert.equal(await answers(page), round - 1, "a small slip isn't a scroll")
        await scroll(page, 500)
        await state(page, "telling")
        assert.equal(await answers(page), round)
        assert.equal(await step(page), 8, "the rest of that flick is let go")
        assert.equal(await page.evaluate(() => window.presses), round, "the button was seen pressed")
        assert.ok(await stays(page))
        await scroll(page, EACH * 6)
        await state(page, "done")
        assert.ok(await stays(page), "the end is seen before the page moves on")
        await scroll(page, 300)
        assert.equal(await stays(page), false, "then the next scroll moves the page on")
        // Back to the first screen it stops, with the end showing. Further up goes back into the story.
        await scroll(page, -900)
        assert.ok(await stays(page))
        assert.equal(await now(page), "done")
        assert.deepEqual(await climb(page), [10, 9, 8, 7, 6, 5, 4, 3, 2, 1])
        assert.equal(await now(page), "telling", "never back to the three choices")
        assert.equal(await answers(page), round, "going up says nothing")
      }
      assert.deepEqual(page.problems, [])
    })

    test(`the same with a finger, ${width} by ${height}`, async t => {
      const page = await open(t, { width, height, standIn: SLOW, hasTouch: true, isMobile: width < 500 })
      const session = await page.context().newCDPSession(page)
      const drag = async by => {
        await session.send("Input.synthesizeScrollGesture", { x: width / 2, y: height / 2, yDistance: -by, gestureSourceType: "touch", speed: 1500 })
        await still(page)
        await page.waitForTimeout(220)
      }
      // A finger goes no further than the screen is long.
      const far = async by => { for (let left = Math.abs(by); left > 0; left -= 300) await drag(Math.sign(by) * Math.min(left, 300)) }
      await far(300)
      await state(page, "telling")
      for (let i = 0; i < 12 && await now(page) !== "asking"; i++) await drag(300)
      await state(page, "asking")
      assert.equal(await answers(page), 0)
      await drag(300)
      await state(page, "telling")
      assert.equal(await answers(page), 1)
      assert.equal(await step(page), 8)
      for (let i = 0; i < 8 && await now(page) !== "done"; i++) await drag(300)
      await state(page, "done")
      assert.ok(await stays(page))
      for (let i = 0; i < 20 && await step(page) > 1; i++) await drag(-300)
      assert.equal(await step(page), 1)
      await drag(-300)
      assert.equal(await now(page), "telling")
      assert.equal(await answers(page), 1)
      assert.ok(await stays(page))
      for (let i = 0; i < 12 && await now(page) !== "asking"; i++) await drag(300)
      await state(page, "asking")
      await drag(300)
      await state(page, "telling")
      assert.equal(await answers(page), 2)
      assert.deepEqual(page.problems, [])
    })

    test(`one steady scroll that never rests sees the question, says yes once, sees the end and moves on, ${width} by ${height}`, async t => {
      const page = await open(t, { width, height, standIn: SLOW })
      await page.mouse.move(width / 2, height / 2)
      await page.evaluate(() => {
        window.seen = []
        const look = () => {
          const stage = document.querySelector("#stage"), box = stage.getBoundingClientRect()
          const one = `${stage.dataset.state} ${box.top === 0 ? "stays" : "gone"}`
          if (one !== window.seen.at(-1)) window.seen.push(one)
          requestAnimationFrame(look)
        }
        look()
      })
      for (let i = 0; i < 600 && await stays(page); i++) { await page.mouse.wheel(0, 40); await page.waitForTimeout(16) }
      const seen = await page.evaluate(() => window.seen)
      assert.deepEqual(seen, ["intro stays", "telling stays", "asking stays", "telling stays", "done stays", "done gone"])
      assert.equal(await answers(page), 1)
    })

    test(`a hard fling stops at the question and says nothing, ${width} by ${height}`, async t => {
      const page = await open(t, { width, height, standIn: SLOW })
      await page.mouse.move(width / 2, height / 2)
      await scroll(page, 200)
      await scroll(page, EACH * 4)
      for (let i = 0; i < 25; i++) { await page.mouse.wheel(0, 100); await page.waitForTimeout(16) }
      await still(page)
      await page.waitForTimeout(500)
      assert.equal(await now(page), "asking")
      assert.equal(await answers(page), 0)
      assert.ok(await stays(page))
    })
  }

  test("what has played by itself can still be scrolled back through", async t => {
    const page = await open(t, { standIn: QUICK })
    await toDone(page)
    await page.evaluate(() => { window.standIn.tick = 60000 })   // from here on, only the scrolling moves it
    await page.waitForTimeout(250)
    await page.mouse.move(700, 500)
    assert.deepEqual(await climb(page), [10, 9, 8, 7, 6, 5, 4, 3, 2, 1])
    assert.equal((await calls(page, "answer")).length, 1)
  })

  for (const [width, height] of [[1440, 900], [440, 956]]) {
    for (const reducedMotion of ["no-preference", "reduce"]) {
      const how = reducedMotion === "reduce" ? "with reduced motion" : "while it is paused"
      test(`${how}, scrolling goes one still picture at a time, and says yes too, ${width} by ${height}`, async t => {
        const page = await open(t, { standIn: SLOW, width, height, reducedMotion })
        if (reducedMotion !== "reduce") await button(page, "Pause").click()
        await watchYes(page)
        await page.mouse.move(width / 2, height / 2)
        await scroll(page, 200)
        await state(page, "telling")
        if (reducedMotion !== "reduce") assert.ok(await shown(button(page, "Play")), "a scroll doesn't undo the pause")
        for (let i = 0; i < 3; i++) await scroll(page, EACH / 3 + 1)
        assert.equal(await step(page), 2, "small scrolls add up")
        await scroll(page, EACH * 6)
        await state(page, "asking")
        await scroll(page, -EACH - 4)
        assert.equal(await step(page), 6)
        assert.deepEqual(await calls(page, "push"), [])
        for (const round of [1, 2]) {
          await scroll(page, EACH + 8)
          await state(page, "asking")
          await scroll(page, 500)
          await state(page, "telling")
          assert.equal(await step(page), 8, "the next still picture")
          assert.equal(await answers(page), round)
          if (reducedMotion !== "reduce") assert.ok(await shown(button(page, "Play")), "still paused")
          await scroll(page, EACH * 3 + 4)
          await state(page, "done")
          assert.ok(await stays(page))
          assert.deepEqual(await climb(page), [10, 9, 8, 7, 6, 5, 4, 3, 2, 1])
          await scroll(page, EACH * 5 + 4)
        }
        // By Back too, the question's picture takes the yes back.
        if (reducedMotion === "reduce") {
          await scroll(page, EACH + 8)
          await state(page, "asking")
          await button(page, "Yes").click()
          await button(page, "Back").click()
          await state(page, "asking")
          assert.equal(await shown(button(page, "Next")), false)
        }
        assert.equal(await page.evaluate(() => window.presses), 2)
        assert.deepEqual(page.problems, [])
      })
    }
  }

  test("scrolling back on the first still picture isn't held against anyone", async t => {
    const page = await open(t, { standIn: SLOW, width: 1000, height: 800, reducedMotion: "reduce" })
    await page.mouse.move(500, 400)
    await scroll(page, 200)
    await scroll(page, EACH * 3 + 4)
    await dot(page, 1).click()
    await scroll(page, -EACH * 2.7)
    await scroll(page, EACH + 4)
    assert.ok(await dot(page, 2).getAttribute("aria-current"))
  })

  test("a leap to somewhere else on the page picks nothing and moves nothing", async t => {
    const page = await open(t, { standIn: SLOW })
    await page.evaluate(PAST)
    await round(page).waitFor()
    assert.equal(await page.locator("#stage").getAttribute("data-state"), "intro")
    assert.deepEqual(await calls(page, "start"), [])
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
    await pick(page)
    await page.evaluate(PAST)
    await page.waitForTimeout(250)
    assert.deepEqual(await calls(page, "push"), [])
    // The same with the keyboard, and with the circle's list.
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
    await round(page).click()
    await place(page, "FAQs").click()
    await still(page)
    assert.ok(await dot(page, 1).evaluate(el => el.ariaCurrent === "step"))
    assert.deepEqual(await calls(page, "push"), [])
  })

  test("the page below never moves under someone who is reading it", async t => {
    const page = await open(t, { standIn: { tick: 120 }, width: 1000, height: 800 })
    await pick(page)
    await page.evaluate(() => { const film = document.querySelector("#film"); scrollTo({ top: film.getBoundingClientRect().top + scrollY - 500, behavior: "instant" }) })
    const before = await top(page, "#film h2")
    await state(page, "asking")
    await page.waitForTimeout(300)
    assert.equal(await top(page, "#film h2"), before)
  })

  test("someone who scrolls before the drawing is there gets their Pact as soon as it is", async t => {
    const page = await open(t, { standIn: { hang: true, ...SLOW }, ready: false })
    await page.waitForFunction(() => window.releaseDrawing)
    await page.mouse.move(700, 500)
    await scroll(page, 600)
    assert.ok(await stays(page))
    await page.evaluate(() => window.releaseDrawing())
    await state(page, "telling", { ready: true })
    assert.equal((await calls(page, "start")).length, 1)
    // If it never comes, the plain version starts at its beginning.
    const plain = await open(t, { standIn: { hang: true }, ready: false, clock: true })
    await plain.waitForFunction(() => window.releaseDrawing)
    await plain.mouse.move(700, 500)
    await plain.mouse.wheel(0, 600)
    await plain.waitForFunction(() => scrollY > 500)
    await plain.clock.runFor(9000)
    await state(plain, "plain", { ready: true })
    assert.equal(await plain.evaluate(() => scrollY), 0)
  })

  test("a first screen that doesn't fit, such as with very large text, scrolls as usual", async t => {
    const page = await open(t, { standIn: SLOW, width: 360, height: 520, before: () => document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "32px" }) })
    await page.mouse.move(180, 260)
    await scroll(page, 300)
    assert.equal(await top(page, "#stage"), -300)
    assert.equal(await page.locator("#stage").getAttribute("data-state"), "intro")
  })

  test("starting over starts at the top of the page again, wherever the scrolling had got to", async t => {
    const page = await open(t, { standIn: SLOW, width: 1000, height: 800 })
    await page.mouse.move(500, 400)
    for (const yes of [false, true]) {
      await scroll(page, 200)
      await scroll(page, EACH * 5)
      if (yes) {
        await scroll(page, EACH + 4)
        await button(page, "Yes").click()
        await scroll(page, EACH * 3 + 4)
        await state(page, "done")
      }
      assert.ok(await page.evaluate(() => scrollY) > 1000)
      await button(page, "Pick another Pact").click()
      await state(page, "intro")
      assert.equal(await page.evaluate(() => scrollY), 0)
      assert.ok(await stays(page))
    }
  })

  test("Home from further down the page glides up without a jump first", async t => {
    const page = await open(t, { standIn: SLOW, width: 1000, height: 800 })
    await page.mouse.move(500, 400)
    await scroll(page, 200)
    await scroll(page, EACH * 6)
    await page.evaluate(PAST)
    await round(page).waitFor()
    await page.waitForTimeout(700)
    await page.evaluate(() => {
      window.seen = []
      const look = () => { window.seen.push(document.querySelector("#film").getBoundingClientRect().top); requestAnimationFrame(look) }
      look()
    })
    await round(page).click()
    await place(page, "Home").click()
    await state(page, "telling")
    await page.waitForFunction(() => scrollY === 0)
    const seen = await page.evaluate(() => window.seen), most = Math.max(...seen.slice(1).map((y, i) => y - seen[i]))
    assert.ok(seen.every((y, i) => !i || y >= seen[i - 1] - 1), "only ever upwards")
    assert.ok(most < 400, `the largest step was ${most}`)
  })

  test("a phone scrolls far enough for the avatar to appear too", async t => {
    for (const [width, height] of [[390, 844], [430, 932], [820, 1180]]) {
      const page = await open(t, { standIn: SLOW, width, height })
      await pick(page, "Dew")
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
      await page.waitForTimeout(300)
      assert.ok(await shown(round(page)), `it never appears at ${width} by ${height}`)
    }
  })

  test("once the journey has gone past, the avatar floats near the top, and from then on it stays", async t => {
    const page = await open(t, { standIn: SLOW })
    const tall = () => page.evaluate(() => document.documentElement.scrollHeight)
    await pick(page, "Fern")
    assert.equal(await shown(round(page)), false)
    const before = await tall()
    const past = extra => page.evaluate(extra => {
      const line = document.querySelector("#bar").getBoundingClientRect().bottom - document.querySelector("#stage").getBoundingClientRect().top
      scrollTo({ top: document.querySelector("#after").getBoundingClientRect().top + scrollY - document.querySelector("#stage").offsetHeight + line + extra, behavior: "instant" })
    }, extra)
    await past(-4)
    await page.waitForTimeout(150)
    assert.equal(await shown(round(page)), false, "it never covers the journey's own words")
    await past(1)
    await round(page).waitFor()
    await page.waitForTimeout(700)
    const box = await round(page).boundingBox()
    assert.equal(box.y, 12, "a small gap above it")
    assert.ok(Math.abs(box.x + box.width / 2 - 720) < 1 && Math.abs(box.width - box.height) < 1 && box.width >= 44, JSON.stringify(box))
    assert.equal(await tall(), before, "the page makes no room for it")
    assert.ok(await page.evaluate(() => window.circle === document.querySelector("#circle canvas")), "the drawing fills it")
    assert.equal(await page.locator("#circle canvas").getAttribute("aria-hidden"), "true")
    assert.deepEqual(await page.evaluate(() => window.calls.filter(call => call[0] === "mood").at(-1)), ["mood", "calm", "grass"], "the one that was picked")
    for (const y of [99999, 300, 0]) {
      await page.evaluate(y => scrollTo({ top: y, behavior: "instant" }), y)
      await page.waitForTimeout(150)
      assert.ok(await shown(round(page)), `still there at ${y}`)
    }
  })

  test("someone who leaps past without picking meets one of the three by chance", async t => {
    for (const [chance, kind] of [[0, "water"], [.5, "fire"], [.99, "grass"]]) {
      const page = await open(t, { standIn: SLOW, before: `Math.random = () => ${chance}` })
      await page.evaluate(PAST)
      await round(page).waitFor()
      assert.deepEqual(await page.evaluate(() => window.calls.filter(call => call[0] === "mood")), [["mood", "calm", kind]])
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
      await pick(page, "Dew")
      await page.waitForFunction(() => window.calls.filter(call => call[0] === "mood").at(-1)[2] === "water")
    }
  })

  test("nobody floats there before the drawing has loaded, or without one", async t => {
    const page = await open(t, { standIn: { hang: true }, ready: false })
    await page.waitForFunction(() => window.releaseDrawing)
    await page.evaluate(PAST)
    await page.waitForTimeout(200)
    assert.equal(await shown(round(page)), false)
    await page.evaluate(() => window.releaseDrawing())
    await round(page).waitFor()
    const plain = await open(t, { standIn: { fail: true }, ready: false })
    await state(plain, "plain", { ready: true })
    await plain.evaluate(PAST)
    await plain.waitForTimeout(200)
    assert.equal(await shown(round(plain)), false)
  })

  test("whatever is being used is in front: the avatar's circle, or the page", async t => {
    const page = await open(t, { standIn: SLOW })
    await page.mouse.move(700, 500)
    await page.evaluate(PAST)
    await round(page).waitFor()
    await page.mouse.move(705, 505)
    assert.equal(await solid(page), 1, "solid when it first shows, even if the pointer moves a little")
    await page.waitForTimeout(1500)
    assert.equal(await solid(page), 1, "and nothing changes by itself")
    const through = async why => { const found = await solid(page); assert.ok(found > .2 && found < .5, `${why}: ${found}`) }
    await page.mouse.move(600, 500)
    await through("pointing at the page")
    await round(page).hover()
    assert.equal(await solid(page), 1, "pointing at the circle")
    await page.mouse.move(600, 500)
    await through("back on the page")
    await page.locator("#facts summary").first().focus()
    await page.keyboard.press("Tab")
    await through("the keyboard is on the page")
    await appearance(page).evaluate(el => el.focus({ preventScroll: true }))
    await page.keyboard.press("Tab")
    assert.equal(await focused(page), "circle")
    assert.equal(await solid(page), 1, "the keyboard is on the circle")
    await page.locator("#facts summary").first().click()
    await through("something on the page was pressed")
    await round(page).click()
    await page.mouse.move(600, 700)
    assert.equal(await solid(page), 1, "its list is open")
  })

  test("a page that only moves under the pointer isn't being pointed at", async t => {
    const page = await open(t, { standIn: SLOW })
    await page.mouse.move(700, 500)
    await page.evaluate(PAST)
    await round(page).waitFor()
    await page.waitForTimeout(1600)
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, i % 2 ? 160 : -160); await page.waitForTimeout(120) }
    assert.equal(await solid(page), 1)
  })

  test("on a touch screen it turns see-through once something on the page is pressed", async t => {
    const page = await open(t, { standIn: SLOW, width: 393, height: 740, hasTouch: true, isMobile: true })
    await page.evaluate(PAST)
    await round(page).waitFor()
    await page.waitForTimeout(1600)
    await page.evaluate(() => document.querySelector("#facts").scrollIntoView({ behavior: "instant" }))
    assert.equal(await solid(page), 1, "scrolling isn't pressing")
    await page.locator("#facts summary").first().tap()
    assert.ok(await solid(page) < .5)
    await round(page).tap()
    assert.equal(await solid(page), 1)
  })

  test("the circle opens a list of the page's four places", async t => {
    for (const [width, height] of [[320, 454], [393, 659], [844, 340], [1440, 900]]) {
      const page = await open(t, { standIn: SLOW, width, height })
      await page.evaluate(PAST)
      await round(page).waitFor()
      assert.equal(await round(page).getAttribute("aria-expanded"), "false")
      await round(page).click()
      assert.equal(await round(page).getAttribute("aria-expanded"), "true")
      await page.waitForTimeout(250)
      const found = await page.getByRole("menuitem").evaluateAll(items => items.map(item => {
        const box = item.getBoundingClientRect(), [name, what] = item.children
        return {
          words: [name.textContent, what.textContent], row: box.height,
          seen: item.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) && box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight,
          apart: name.getBoundingClientRect().right < what.getBoundingClientRect().left,
        }
      }))
      assert.deepEqual(found.map(one => one.words), [["Home", "From the start"], ["Journey", "Play the film"], ["FAQs", "Cost and data"], ["Sign up", "Leave your email"]])
      assert.ok(found.every(one => one.seen && one.apart && one.row >= 44), `${width} by ${height}: ${JSON.stringify(found)}`)
      const [circle, list] = [await round(page).boundingBox(), await page.locator("#places").boundingBox()]
      assert.ok(list.y > circle.y + circle.height && Math.abs(list.x + list.width / 2 - width / 2) <= 1, "it hangs under the circle, in the middle")
      await page.mouse.click(5, height - 5)
      assert.equal(await page.getByRole("menuitem").count(), 0, "a press elsewhere closes it")
    }
  })

  test("the list works by keyboard", async t => {
    const page = await open(t, { standIn: SLOW, reducedMotion: "reduce" })
    await page.evaluate(PAST)
    await round(page).waitFor()
    await appearance(page).evaluate(el => el.focus({ preventScroll: true }))
    await page.keyboard.press("Tab")
    await page.keyboard.press("Enter")
    const at = () => page.evaluate(() => document.activeElement.querySelector("b")?.textContent)
    assert.equal(await at(), "Home")
    await page.keyboard.press("ArrowUp")
    assert.equal(await at(), "Sign up")
    await page.keyboard.press("f")
    assert.equal(await at(), "FAQs")
    await page.keyboard.press("Escape")
    assert.equal(await focused(page), "circle")
    assert.equal(await page.getByRole("menuitem").count(), 0)
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("j")
    await page.keyboard.press("Enter")
    await page.waitForFunction(() => document.querySelector("video").currentTime > 0)
    assert.equal(await page.evaluate(() => document.activeElement.tagName), "VIDEO")
  })

  const logo = page => page.getByRole("link", { name: "Pact, home", exact: true })
  const home = async (page, by) => {
    if (by === "the logo") return logo(page).click()
    await round(page).click()
    await place(page, "Home").click()
  }

  test("asking for another Pact forgets the Pact, so Home only goes to the top", async t => {
    const page = await open(t, { standIn: SLOW, width: 1000, height: 800 })
    await pick(page)
    await state(page, "telling")
    await button(page, "Pick another Pact").click()
    await state(page, "intro")
    await logo(page).click()
    await still(page)
    assert.equal(await page.locator("#stage").getAttribute("data-state"), "intro")
    assert.equal((await calls(page, "start")).length, 1)
    await page.evaluate(PAST)
    await round(page).waitFor()
    // The circle still shows whoever was there, and still looks up.
    await page.mouse.move(2, 300)
    await round(page).hover()
    assert.equal(await mood(page), "surprised")
    await round(page).click()
    await place(page, "Home").click()
    await still(page)
    assert.equal(await page.locator("#stage").getAttribute("data-state"), "intro")
    assert.equal((await calls(page, "start")).length, 1)
    assert.deepEqual(page.problems, [])
  })

  test("someone who only watched and then reloads is at the top with the three choices", async t => {
    const page = await open(t, { standIn: QUICK })
    await toDone(page)
    assert.ok(await page.evaluate(() => scrollY) > 1000, "the page moved itself")
    await page.reload()
    await state(page, "intro", { ready: true })
    await page.waitForTimeout(300)
    assert.equal(await page.evaluate(() => scrollY), 0)
  })

  test("someone who reloads while reading further down stays down there", async t => {
    const page = await open(t, { standIn: SLOW })
    await page.evaluate(PAST)
    await round(page).waitFor()
    await page.waitForTimeout(300)
    await page.reload()
    await state(page, "intro", { ready: true })
    await page.waitForFunction(() => scrollY > 500)
  })

  for (const [width, height] of [[1440, 900], [440, 956]]) {
    test(`a scroll back up while Yes looks pressed takes the yes back, ${width} by ${height}`, async t => {
      const page = await open(t, { width, height, standIn: SLOW })
      await page.mouse.move(width / 2, height / 2)
      await scroll(page, 200)
      await scroll(page, EACH * 9)
      await state(page, "asking")
      await page.mouse.wheel(0, 200)
      await page.waitForFunction(() => document.querySelector("#yes").classList.contains("pressed"))
      await page.waitForTimeout(80)
      await scroll(page, -900)
      await page.waitForTimeout(400)
      assert.equal(await answers(page), 0)
      assert.equal(await now(page), "telling")
      assert.ok(await step(page) < 7, `at step ${await step(page)}`)
      assert.ok(await stays(page))
    })

    test(`a scroll back up right after the yes is not thrown away, ${width} by ${height}`, async t => {
      const page = await open(t, { width, height, standIn: SLOW })
      await page.mouse.move(width / 2, height / 2)
      await scroll(page, 200)
      await scroll(page, EACH * 9)
      await state(page, "asking")
      await page.mouse.wheel(0, 200)
      await state(page, "telling")
      await scroll(page, -900)
      assert.ok(await step(page) < 7, `at step ${await step(page)}`)
    })
  }

  test("the Home key in the email field doesn't take the story back", async t => {
    const page = await open(t, { standIn: SLOW })
    await pick(page)
    await dot(page, 5).click()
    await page.getByRole("textbox", { name: "Email" }).fill("mum@example.com")
    await page.keyboard.press("Home")
    await still(page)
    assert.deepEqual(await calls(page, "goTo"), [4])
  })

  // The story at its end and the page far down, at Sign up.
  const atSignUp = async page => {
    await toDone(page, "Ember")
    await page.locator("#soon").evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }))
    await page.waitForTimeout(220)
    await page.mouse.move(100, 300)
    return (await calls(page, "push")).length
  }
  const endStillShows = async (page, pushed) => {
    assert.deepEqual((await calls(page, "push")).slice(pushed), [], "nothing of the story is taken back")
    await state(page, "done")
    assert.equal(await step(page), 10)
    assert.ok(await stays(page))
    await scroll(page, -EACH)
    assert.ok((await calls(page, "push")).slice(pushed).some(by => by < 0), "and scrolling up from there still goes back into it")
  }

  for (const [width, height] of [[1440, 900], [440, 956]]) {
    // The browser's own glide to the top, here by the Home key in a field, is partly fast enough to read as a leap. Its slow end mustn't read as a scroll.
    test(`the browser's own glide back from the email field stops at the first screen, with the end showing, ${width} by ${height}`, async t => {
      const page = await open(t, { width, height, standIn: QUICK })
      const pushed = await atSignUp(page)
      await page.getByRole("textbox", { name: "Email" }).fill("mum@example.com")
      await page.keyboard.press("Home")
      await still(page)
      await page.waitForTimeout(400)
      await endStillShows(page, pushed)
    })

    // The same glide made by script, so that its leap and its slow end are the same every time.
    test(`a glide up that leaps into the story and then slows leaves the end showing, ${width} by ${height}`, async t => {
      const page = await open(t, { width, height, standIn: QUICK })
      const pushed = await atSignUp(page)
      await page.evaluate(async () => {
        scrollTo({ top: 600, behavior: "instant" })
        for (let i = 0; i < 12; i++) {
          await new Promise(requestAnimationFrame)
          scrollBy({ top: -50, behavior: "instant" })
        }
      })
      await page.waitForTimeout(400)
      await endStillShows(page, pushed)
    })

    test(`a leap to the very top, with no slow end, leaves the story ready to be scrolled back into, ${width} by ${height}`, async t => {
      const page = await open(t, { width, height, standIn: QUICK })
      const pushed = await atSignUp(page)
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
      await page.waitForTimeout(400)
      await endStillShows(page, pushed)
    })
  }

  // The same glide, made by script, with the question arriving in the middle of it, as when the story is playing.
  test("a glide back up stays let go when the story reaches the question during it", async t => {
    const page = await open(t, { standIn: SLOW })
    await pick(page)
    await page.mouse.move(100, 300)
    await scroll(page, 200)
    await scroll(page, EACH)   // the last scroll went down
    await page.locator("#soon").evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }))
    await page.waitForTimeout(220)
    const pushed = (await calls(page, "push")).length
    await page.evaluate(async () => {
      const frame = () => new Promise(requestAnimationFrame)
      scrollTo({ top: 600, behavior: "instant" })
      await frame()
      await frame()
      document.querySelectorAll("#dots button")[6].click()
      for (let i = 0; i < 8; i++) {
        scrollBy({ top: -40, behavior: "instant" })
        await frame()
      }
    })
    await page.waitForTimeout(300)
    assert.equal((await calls(page, "push")).length, pushed)
    await state(page, "asking")
  })

  // Steady scrolling is never swallowed, even where a frame or two of it is larger than the window.
  const arrives = async page => {
    await still(page)
    await page.waitForTimeout(500)
    assert.ok(await page.evaluate(() => window.big > innerHeight), "one frame was larger than the window")
    assert.equal(await answers(page), 1)
    assert.ok(await step(page) >= 8, `at step ${await step(page)}`)
    assert.ok(await stays(page))
  }
  const measure = page => page.evaluate(() => {
    window.big = 0
    let y = scrollY
    addEventListener("scroll", () => { window.big = Math.max(window.big, Math.abs(scrollY - y)); y = scrollY })
  })
  const steady = async (page, ticks) => {
    for (const by of ticks) {
      await page.mouse.wheel(0, by)
      await page.waitForTimeout(16)
    }
  }

  test("a steady wheel goes on counting after the page was busy for a moment, 844 by 390", async t => {
    const page = await open(t, { standIn: SLOW, width: 844, height: 390 })
    await pick(page)
    await page.mouse.move(400, 200)
    await measure(page)
    // Busy for 120 ms is eight ticks of 60 pixels in one frame.
    await steady(page, [...Array(11).fill(60), 480])
    for (let i = 0; i < 400 && await step(page) < 8 && await stays(page); i++) await steady(page, [60])
    await arrives(page)
  })

  test("a scroll bar pulled fast and then slowly goes on counting, 1440 by 900", async t => {
    const page = await open(t, { standIn: SLOW })
    await pick(page)
    await measure(page)
    await page.evaluate(async () => {
      scrollBy({ top: 1000, behavior: "instant" })
      for (let i = 0; i < 220; i++) {
        await new Promise(requestAnimationFrame)
        scrollBy({ top: 24, behavior: "instant" })
      }
    })
    await arrives(page)
  })

  for (const [width, height] of [[844, 390], [1440, 900], [440, 956]]) {
    test(`a wheel tick larger than the window, then small ones, goes on counting, ${width} by ${height}`, async t => {
      const page = await open(t, { standIn: SLOW, width, height })
      await pick(page)
      await page.mouse.move(width / 2, height / 2)
      await measure(page)
      await steady(page, [height + 40, ...Array(60).fill(100)])
      await arrives(page)
    })
  }

  // A player can only rewind a film that answers for parts of itself, as Cloudflare does.
  const inParts = page => page.route("**/*.mp4", route => {
    const film = readFileSync(new URL(`../public${new URL(route.request().url()).pathname}`, import.meta.url))
    const [, from, to] = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range ?? "bytes=0-")
    const last = to ? Number(to) : film.length - 1
    route.fulfill({ status: 206, headers: { "content-type": "video/mp4", "accept-ranges": "bytes", "content-range": `bytes ${from}-${last}/${film.length}` }, body: film.subarray(Number(from), last + 1) })
  })

  test("the Home key on the film stays with the film's player", async t => {
    const page = await open(t, { standIn: SLOW })
    await inParts(page)
    await pick(page)
    await dot(page, 5).click()
    await page.locator(".frame").evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }))
    await button(page, "Play the film").click()
    await page.waitForFunction(() => document.querySelector("video").currentTime > 1.5)
    const before = await page.evaluate(() => scrollY)
    await page.keyboard.press("Home")
    await page.waitForFunction(() => document.querySelector("video").currentTime < 1)
    await still(page)
    assert.equal(await page.evaluate(() => scrollY), before, "the page stays where it is")
    assert.deepEqual(await calls(page, "goTo"), [4])
    assert.equal(await page.locator("video").evaluate(video => video.paused), false, "and the film plays on")
  })

  // A phone on its side: wider than tall, and under 60em wide.
  for (const [width, height] of [[844, 390], [667, 331], [932, 430]]) {
    for (const reducedMotion of ["no-preference", "reduce"]) {
      test(`on a phone on its side everything ends on the page's edges, ${width} by ${height}, ${reducedMotion}`, async t => {
        const page = await open(t, { width, height, standIn: SLOW, reducedMotion })
        const box = what => page.locator(what).evaluate(el => { const { left, right, top, bottom } = el.getBoundingClientRect(); return { left, right, top, bottom } })
        const near = (found, wanted, what) => assert.ok(Math.abs(found - wanted) <= 1, `${what} is at ${found}, not ${wanted}`)
        const [brand, theme] = [await box(".brand"), await box(".appearance")]
        await pick(page)
        await state(page, "telling")
        const [first, lastOne, other] = [await box("#dots button:first-child i"), await box("#dots button:last-child i"), await box("#other")]
        near(first.left, brand.left, "the first step")
        if (reducedMotion === "reduce") {
          near(lastOne.right, theme.right, "the last step")
          near((await box("#back")).left, brand.left, "Back")
          near(other.right, theme.right, "Pick another Pact")
          assert.ok(first.bottom <= (await box("#back")).top)
        } else {
          near((await box("#pause")).right, theme.right, "Pause")
          assert.ok(lastOne.right < other.left && other.left - lastOne.right < 24, `the steps take the room up to the buttons: ${lastOne.right} ${other.left}`)
        }
        await dot(page, 7).click()
        await state(page, "asking")
        near((await box("#yes")).left, (await box("#ask h2")).left, "Yes")
        assert.ok((await box("#yes")).right - (await box("#yes")).left <= 14 * 16 + 1)
      })
    }
  }

  // As low as the first screen could be before the two buttons, with the question showing.
  for (const [width, height, reducedMotion] of [
    [568, 400, "no-preference"], [667, 272, "no-preference"], [740, 272, "no-preference"], [750, 272, "no-preference"], [844, 272, "no-preference"], [932, 272, "no-preference"],
    [568, 368, "reduce"], [667, 272, "reduce"], [740, 272, "reduce"], [750, 272, "reduce"], [844, 272, "reduce"], [932, 272, "reduce"],
  ]) {
    test(`a low window on its side holds the question, ${width} by ${height}, ${reducedMotion}`, async t => {
      const page = await open(t, { width, height, standIn: SLOW, reducedMotion })
      await pick(page)
      await dot(page, 7).click()
      await state(page, "asking")
      await page.waitForTimeout(300)
      const found = await page.evaluate(() => ({
        stage: document.querySelector("#stage").offsetHeight,
        cut: [...document.querySelectorAll("#ask, #stage button, header .brand")].filter(el => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().bottom > innerHeight + .5).map(el => el.id),
      }))
      assert.deepEqual(found, { stage: height, cut: [] })
      await page.mouse.move(width / 2, height / 2)
      await scroll(page, 120)
      await state(page, "telling")
      assert.equal((await calls(page, "answer")).length, 1)
      assert.ok(await stays(page))
    })
  }

  for (const [width, text] of [[440, 32], [320, 32], [320, 24], [440, 24], [320, 16], [440, 16]]) {
    test(`no name breaks inside the word, ${width} wide, text ${text}`, async t => {
      const page = await open(t, { width, height: 956, standIn: SLOW, ready: false })
      const session = await page.context().newCDPSession(page)
      await session.send("Page.enable")
      await session.send("Page.setFontSizes", { fontSizes: { standard: text, fixed: text } })
      await state(page, "intro", { ready: true })
      const names = await page.locator("#picks span").evaluateAll(spans => spans.map(span => {
        const range = document.createRange()
        range.selectNodeContents(span)
        const [words, box] = [range.getClientRects(), span.getBoundingClientRect()]
        return { name: span.textContent, lines: words.length, inside: words[0].left >= box.left && words[0].right <= box.right, top: Math.round(box.top) }
      }))
      assert.deepEqual(names.filter(one => one.lines !== 1 || !one.inside), [])
      if (text === 16) assert.equal(new Set(names.map(one => one.top)).size, 1, "side by side")
    })
  }

  for (const by of ["the logo", "the menu"]) {
    test(`Home by ${by} goes to the top and starts the story again with the same Pact`, async t => {
      const page = await open(t, { standIn: SLOW, width: 1000, height: 800 })
      await pick(page, "Fern")
      await dot(page, 9).click()
      await button(page, "Pause").click()
      await page.evaluate(PAST)
      await round(page).waitFor()
      if (by === "the logo") await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
      await home(page, by)
      await state(page, "telling")
      await page.waitForFunction(() => scrollY === 0)
      assert.equal(await dot(page, 1).getAttribute("aria-current"), "step")
      assert.ok(await shown(button(page, "Pause")), "it plays")
      assert.equal(await focused(page), "words")
      assert.deepEqual(await calls(page, "start"), ["grass", "grass"])
      assert.deepEqual(await calls(page, "intro"), [], "never the three choices")
      // And from the question, or the end.
      await dot(page, 7).click()
      await state(page, "asking")
      await home(page, by)
      await state(page, "telling")
      assert.equal(await dot(page, 1).getAttribute("aria-current"), "step")
      assert.equal(await page.evaluate(() => scrollY), 0)
      await dot(page, 10).click()
      assert.deepEqual(page.problems, [])
    })

    test(`Home by ${by}, with a Pact given by chance, starts its story`, async t => {
      const page = await open(t, { standIn: SLOW, before: "Math.random = () => 0" })
      await page.evaluate(PAST)
      await round(page).waitFor()
      if (by === "the logo") await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
      await home(page, by)
      await state(page, "telling")
      await page.waitForFunction(() => scrollY === 0)
      assert.deepEqual(await page.evaluate(() => window.calls.filter(call => call[0] === "start")), [["start", "water", "Dew"]])
    })
  }

  test("with reduced motion, Home shows the first still picture", async t => {
    const page = await open(t, { standIn: SLOW, reducedMotion: "reduce" })
    await pick(page)
    await dot(page, 5).click()
    await logo(page).click()
    assert.equal(await dot(page, 1).getAttribute("aria-current"), "step")
    assert.equal(await focused(page), "words")
    assert.equal((await calls(page, "start")).length, 2)
  })

  test("Home before there is a Pact only goes to the top", async t => {
    const page = await open(t, { standIn: SLOW, width: 1000, height: 500 })
    await page.evaluate(() => scrollTo({ top: 600, behavior: "instant" }))   // a leap, which picks nothing
    await logo(page).click()
    await page.waitForFunction(() => scrollY === 0)
    assert.equal(await page.locator("#stage").getAttribute("data-state"), "intro")
    assert.deepEqual(await calls(page, "start"), [])
    assert.equal(page.url(), `${origin}/`)
  })

  test("Journey glides to the film and plays it from the start, all of it in view", async t => {
    for (const [width, height] of [[393, 659], [1280, 720], [1440, 900]]) {
      const page = await open(t, { standIn: SLOW, width, height })
      await page.evaluate(PAST)
      await round(page).waitFor()
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
      await page.evaluate(() => document.querySelector("video").addEventListener("playing", event => { window.from = event.target.currentTime }, { once: true }))
      await round(page).click()
      await place(page, "Journey").click()
      await still(page)
      await page.waitForFunction(() => document.querySelector("video").currentTime > .2)
      assert.ok(await page.evaluate(() => window.from) < .2, "nothing is missed on the way there")
      const [circle, frame] = [await round(page).boundingBox(), await page.locator(".frame").boundingBox()]
      assert.ok(frame.y >= circle.y + circle.height && frame.y + frame.height <= height, `${width} by ${height}: ${JSON.stringify([circle, frame])}`)
      if (width < 500) assert.ok(await top(page, "#film h2") >= circle.y + circle.height, "with its heading, where there's room")
      assert.ok(await solid(page) < .5, "the film is in front now")
      assert.equal(await shown(button(page, "Play the film")), false)
      assert.deepEqual(page.problems, [])
      // Pressed again later, it carries on.
      await page.locator("video").evaluate(video => video.pause())
      await round(page).click()
      await place(page, "Journey").click()
      await page.waitForFunction(() => !document.querySelector("video").paused)
    }
  })

  test("FAQs and Sign up bring their headings up under the circle", async t => {
    for (const [name, where, focus] of [["FAQs", "#facts h2", "No extra charge"], ["Sign up", "#soon h2", "email"]]) {
      const page = await open(t, { standIn: SLOW, width: 1280, height: 720 })
      await page.evaluate(PAST)
      await round(page).waitFor()
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
      await round(page).click()
      await place(page, name).click()
      await still(page)
      const circle = await round(page).boundingBox(), found = await top(page, where)
      const end = await page.evaluate(() => Math.abs(scrollY + innerHeight - document.documentElement.scrollHeight) < 2)
      assert.ok(found >= circle.y + circle.height && (end || found < circle.y + circle.height + 60), `${name} is at ${found}`)
      assert.equal(await focused(page), focus)
      await page.mouse.move(300, 600)
      await feels(page, "calm")
    }
    // On a touch screen the keyboard would jump up over what they came to see.
    const page = await open(t, { standIn: SLOW, width: 393, height: 740, hasTouch: true, isMobile: true })
    await page.evaluate(PAST)
    await round(page).tap()
    await place(page, "Sign up").tap()
    await still(page)
    assert.equal(await focused(page), "soon")
    assert.ok(await shown(page.getByRole("textbox", { name: "Email" })))
  })

  test("with the circle at the top, nothing on the first screen lies under it", async t => {
    for (const [width, height] of [[320, 454], [375, 553], [440, 795], [844, 340], [1024, 1292], [1440, 900]]) {
      const page = await open(t, { standIn: QUICK, width, height })
      await page.evaluate(PAST)
      await round(page).waitFor()
      await page.waitForTimeout(700)
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
      const check = async label => {
        const { under, room } = await page.evaluate(() => {
          const box = document.querySelector("#circle").getBoundingClientRect(), hit = el => { const one = el.getBoundingClientRect(); return one.left < box.right && one.right > box.left && one.top < box.bottom && one.bottom > box.top }
          const words = [...document.querySelectorAll(".brand, .appearance, h1, #intro > p, #picks legend, #picks button, #caption, #ask, #done, #dots, #mid, #controls")]
          return { under: words.filter(el => el.checkVisibility({ visibilityProperty: true }) && hit(el)).map(el => el.id || el.className || el.tagName), room: window.calls.filter(call => call[0] === "resize").at(-1)[1].top - box.bottom }
        })
        assert.deepEqual(under, [], `${label} at ${width} by ${height}`)
        assert.ok(room >= 0, `${label} at ${width} by ${height}: the drawing starts ${room} below it`)
      }
      await check("intro")
      await toQuestion(page)
      await check("asking")
      await button(page, "Yes").click()
      await state(page, "done")
      await check("done")
    }
  })

  test("the theme menu opens over the circle", async t => {
    const page = await open(t, { standIn: SLOW, width: 320, height: 568 })
    await page.evaluate(PAST)
    await round(page).waitFor()
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
    await appearance(page).click()
    await page.waitForTimeout(250)
    const covered = await page.locator("[role=menuitemradio]").evaluateAll(items => items.filter(item => {
      const box = item.getBoundingClientRect()
      return ![.05, .5, .95].every(x => item.contains(document.elementFromPoint(box.x + box.width * x, box.y + box.height / 2)))
    }).map(item => item.textContent.trim()))
    assert.deepEqual(covered, [])
  })

  test("on a short window, one jump past the journey still brings the avatar along", async t => {
    const page = await open(t, { width: 844, height: 390, standIn: SLOW })
    await pick(page)
    await page.evaluate(() => scrollTo(0, 0))
    await page.waitForTimeout(150)
    assert.equal(await shown(round(page)), false)
    await page.evaluate(PAST)
    await round(page).waitFor()
  })

  test("the keyboard keeps its place when a button goes away", async t => {
    const page = await open(t, { standIn: SLOW, reducedMotion: "reduce" })
    await pick(page)
    await button(page, "Next").click()
    await button(page, "Back").focus()
    await page.keyboard.press("Enter")
    assert.ok(await button(page, "Back").isDisabled())
    assert.equal(await focused(page), "words")
    await button(page, "Next").focus()
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await page.waitForFunction(() => document.activeElement.id === "words")
    await button(page, "Pause").focus()
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.waitForFunction(() => document.activeElement.id === "words")
  })

  test("in forced colours, buttons, steps and the chosen theme still have edges", async t => {
    const page = await open(t, { standIn: SLOW, forcedColors: "active", reducedMotion: "reduce" })
    const edgeless = wanted => page.evaluate(wanted => wanted.filter(one => {
      const style = getComputedStyle(document.querySelector(one))
      return !(parseFloat(style.borderTopWidth) > 0 || parseFloat(style.outlineWidth) > 0 && style.outlineStyle !== "none")
    }), wanted)
    assert.deepEqual(await edgeless(["#picks span", ".appearance-trigger", "#roll"]), [])
    await page.evaluate(PAST)
    await round(page).click()
    assert.deepEqual(await edgeless(["#circle", "#places"]), [])
    await page.keyboard.press("Escape")
    await appearance(page).click()
    await page.keyboard.press("ArrowUp")
    assert.deepEqual(await edgeless(["#appearance-menu [aria-checked=true]"]), [], "the chosen row, without the focus on it")
    await page.keyboard.press("Escape")
    await pick(page)
    await dot(page, 7).click()
    await state(page, "asking")
    assert.deepEqual(await edgeless(["#ask", "#yes", "#back", "#dots i"]), [])
    const [done, behind] = await page.evaluate(() => [getComputedStyle(document.querySelector("#dots i"), "::after").backgroundColor, getComputedStyle(document.body).backgroundColor])
    assert.notEqual(done, behind, "the steps already seen are filled in")
  })

  test("a film that won't load says so, and can be tried again", async t => {
    const page = await open(t)
    await page.route("**/*.mp4", route => route.abort())
    await button(page, "Play the film").click()
    const said = page.locator("#film [role=status]")
    await page.waitForFunction(() => document.querySelector("#film [role=status]").textContent)
    assert.equal(await said.innerText(), "The film didn’t load. Press play to try again.")
    assert.ok(await shown(button(page, "Play the film")))
    assert.equal(await focused(page), "roll")
    assert.equal(await page.locator("video").evaluate(video => video.controls), false)
    await page.unroute("**/*.mp4")
    await button(page, "Play the film").click()
    await page.waitForFunction(() => document.querySelector("video").readyState > 1)
    assert.equal(await said.innerText(), "")
  })

  test("pause and play", async t => {
    const page = await open(t, { standIn: { tick: 250 } })
    assert.ok(await shown(button(page, "Pause")), "there from the intro")
    await pick(page)
    await button(page, "Pause").click()
    assert.ok(await shown(button(page, "Play")))
    assert.equal(await page.locator("#said").innerText(), "Paused")
    const title = await page.locator("#words h2:visible").innerText()
    await page.waitForTimeout(600)
    assert.equal(await page.locator("#words h2:visible").innerText(), title)
    await button(page, "Play").click()
    assert.equal(await page.locator("#said").innerText(), "Playing")
    await state(page, "asking")
    assert.ok((await calls(page, "pause")).length === 1)
  })

  test("a pick after pausing plays", async t => {
    const page = await open(t, { standIn: QUICK })
    await button(page, "Pause").click()
    await toQuestion(page)
    assert.ok(await shown(button(page, "Pause")))
  })

  test("reduced motion moves only when asked", async t => {
    const page = await open(t, { standIn: QUICK, reducedMotion: "reduce" })
    for (const name of ["Pick another Pact", "Pause", "Back", "Next"]) assert.equal(await shown(button(page, name)), false, name)
    await pick(page)
    await page.waitForTimeout(300)
    assert.equal(await dot(page, 1).getAttribute("aria-current"), "step")
    assert.equal(await shown(button(page, "Pause")), false)
    assert.ok(await button(page, "Back").isDisabled())
    await button(page, "Next").click()
    assert.equal(await dot(page, 2).getAttribute("aria-current"), "step")
    await button(page, "Back").click()
    assert.equal(await dot(page, 1).getAttribute("aria-current"), "step")
    for (let n = 2; n <= 7; n++) await button(page, "Next").click()
    await state(page, "asking")
    assert.equal(await shown(button(page, "Next")), false)
    assert.ok(await shown(button(page, "Back")))
    await button(page, "Yes").click()
    for (let n = 9; n <= 10; n++) await button(page, "Next").click()
    assert.equal(await dot(page, 10).getAttribute("aria-current"), "step")
    await button(page, "Next").click()
    await state(page, "done")
    assert.equal(await focused(page), "words")
  })

  test("the system's motion setting is followed while the page is open", async t => {
    const page = await open(t, { standIn: SLOW })
    await pick(page)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await button(page, "Next").waitFor()
    await told(page, "setStill", true)
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await button(page, "Pause").waitFor()
    await told(page, "setStill", false)
    assert.equal(await shown(button(page, "Next")), false)
  })

  test("system, light and dark themes, with nothing stored", async t => {
    const page = await open(t, { colorScheme: "dark" })
    const icon = () => page.locator(".appearance-trigger span:visible").getAttribute("class")
    assert.equal(await chosen(page), "System")
    assert.deepEqual(await scheme(page), ["system", dark])
    await page.emulateMedia({ colorScheme: "light" })
    assert.deepEqual(await scheme(page), ["system", light])
    await told(page, "setDark", false)
    await choose(page, "Dark")
    assert.deepEqual(await scheme(page), ["dark", dark])
    assert.equal(await icon(), "mode-dark")
    await told(page, "setDark", true)
    await page.emulateMedia({ colorScheme: "dark" })
    await choose(page, "Light")
    assert.deepEqual(await scheme(page), ["light", light])
    assert.equal(await icon(), "mode-light")
    await told(page, "setDark", false)
    await choose(page, "System")
    assert.deepEqual(await scheme(page), ["system", dark])

    await choose(page, "Light")
    const stored = await page.evaluate(async () => [localStorage.length, sessionStorage.length, document.cookie, (await indexedDB.databases()).length])
    assert.deepEqual(stored, [0, 0, "", 0])
    assert.deepEqual(await page.context().cookies(), [])
    await page.reload()
    assert.equal(await chosen(page), "System")
  })

  test("the round button shows what is on screen, and says the choice", async t => {
    const page = await open(t, { colorScheme: "dark" })
    const icons = () => page.locator(".appearance-trigger span:visible").evaluateAll(all => all.map(el => el.className))
    const says = async (name, icon) => {
      await page.waitForFunction(name => document.querySelector(".appearance-trigger").getAttribute("aria-label") === name, name)
      assert.equal(await appearance(page).getAttribute("title"), name)
      assert.deepEqual(await icons(), [icon], name)
    }
    await says("Appearance: System, dark now", "mode-dark")
    await page.emulateMedia({ colorScheme: "light" })
    await says("Appearance: System, light now", "mode-light")
    await page.emulateMedia({ colorScheme: "dark" })
    await says("Appearance: System, dark now", "mode-dark")
    await choose(page, "Light")
    await says("Appearance: Light", "mode-light")
    await page.emulateMedia({ colorScheme: "light" })
    await choose(page, "Dark")
    await says("Appearance: Dark", "mode-dark")
    await appearance(page).click()
    assert.equal(await choice(page, "System").locator("svg").count(), 2, "the computer stays in the menu, with its tick")
  })

  test("one round button opens a small menu under it", async t => {
    const page = await open(t)
    const trigger = appearance(page), menu = page.getByRole("menu", { name: "Appearance" })
    const box = await trigger.boundingBox()
    assert.deepEqual([box.width, box.height], [44, 44])
    assert.deepEqual(await trigger.evaluate(el => [getComputedStyle(el).borderTopWidth, getComputedStyle(el).borderTopLeftRadius]), ["1px", "50%"])
    assert.equal(await trigger.getAttribute("aria-expanded"), "false")
    assert.equal(await shown(menu), false)
    await trigger.click()
    await page.waitForTimeout(250)
    assert.equal(await trigger.getAttribute("aria-expanded"), "true")
    const under = await menu.boundingBox()
    assert.ok(Math.abs(under.x + under.width - box.x - box.width) < .5 && under.y - box.y - box.height === 9 && under.width === 158, JSON.stringify([box, under]))
    assert.deepEqual(await page.getByRole("menuitemradio").allInnerTexts(), ["Light", "Dark", "System"])
    const ticks = await page.locator("#appearance-menu svg:last-child").evaluateAll(all => all.map(el => getComputedStyle(el).visibility))
    assert.deepEqual(ticks, ["hidden", "hidden", "visible"])
    await page.mouse.click(400, 500)
    assert.equal(await shown(menu), false, "a press elsewhere closes it")
    await trigger.click()
    await trigger.click()
    assert.equal(await shown(menu), false)
  })

  test("the menu answers the keyboard", async t => {
    const page = await open(t)
    const trigger = appearance(page), menu = page.getByRole("menu", { name: "Appearance" })
    const on = async (key, name) => {
      await page.keyboard.press(key)
      assert.equal(await focused(page), name, key)
    }
    await trigger.focus()
    await on("Enter", "System")
    await on("ArrowDown", "Light")
    await on("ArrowUp", "System")
    await on("Home", "Light")
    await on("End", "System")
    await on("d", "Dark")
    await on("Escape", await trigger.evaluate(el => el.textContent.trim() || el.tagName))
    assert.equal(await shown(menu), false)
    await on("ArrowDown", "Light")
    await page.keyboard.press("Escape")
    await on("ArrowUp", "System")
    await page.keyboard.press("Tab")
    assert.equal(await shown(menu), false)
    await trigger.focus()
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("Enter")
    assert.equal(await chosen(page), "Light")
    assert.equal(await shown(menu), false)
    assert.ok(await trigger.evaluate(el => el === document.activeElement))
  })

  test("the menu stays on screen and over the stage at 320 wide with large text", async t => {
    const page = await open(t, { width: 320, height: 640, ready: false })
    const session = await page.context().newCDPSession(page)
    await session.send("Page.enable")
    await session.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 32 } })
    await state(page, "intro", { ready: true })
    await appearance(page).click()
    await page.waitForTimeout(250)
    const found = await page.locator("[role=menuitemradio]").evaluateAll(items => items.map(item => {
      const box = item.getBoundingClientRect()
      return box.left >= 0 && box.right <= innerWidth && item.scrollWidth <= item.clientWidth && item.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
    }))
    assert.deepEqual(found, [true, true, true])
  })

  test("the film rests while nobody can see it, and carries on from the same place", async t => {
    const page = await open(t)
    const video = page.locator("video")
    const time = () => video.evaluate(el => el.currentTime)
    const plays = wanted => page.waitForFunction(wanted => document.querySelector("video").paused !== wanted, wanted)
    const away = () => page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
    const back = () => video.evaluate(el => el.scrollIntoView({ behavior: "instant", block: "center" }))
    const tab = hidden => page.evaluate(hidden => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })
      document.dispatchEvent(new Event("visibilitychange"))
    }, hidden)

    await button(page, "Play the film").click()
    await page.waitForFunction(() => document.querySelector("video").currentTime > 0.3)
    await away()
    await plays(false)
    const rested = await time()
    await back()
    await plays(true)
    assert.ok(await time() >= rested && await time() < rested + 1, "from the same place")

    await tab(true)
    await plays(false)
    await tab(false)
    await plays(true)

    await video.evaluate(el => el.pause())
    await away()
    await page.waitForTimeout(200)
    await back()
    await tab(true)
    await tab(false)
    await page.waitForTimeout(300)
    assert.ok(await video.evaluate(el => el.paused), "the visitor paused it, so it stays paused")

    await video.evaluate(el => el.play())
    await page.evaluate(() => Object.defineProperty(document, "pictureInPictureElement", { configurable: true, get: () => document.querySelector("video") }))
    await away()
    await tab(true)
    await page.waitForTimeout(300)
    assert.ok(await video.evaluate(el => !el.paused), "a film in its own window keeps playing")
  })

  test("the avatar in the circle is surprised when pointed at or reached, then calms down", async t => {
    const page = await open(t, { standIn: SLOW })
    await pick(page)
    await page.evaluate(PAST)
    await round(page).waitFor()
    await feels(page, "calm")
    for (const [come, go] of [[() => round(page).hover(), () => page.mouse.move(5, 400)], [async () => { await appearance(page).evaluate(el => el.focus({ preventScroll: true })); await page.keyboard.press("Tab") }, () => round(page).evaluate(el => el.blur())]]) {
      await come()
      assert.equal(await mood(page), "surprised")
      await go()
      await page.waitForTimeout(500)
      assert.equal(await mood(page), "surprised", "it takes a moment to get over it")
      await feels(page, "calm")
    }
  })

  // Some browsers never say when scrolling ends, so the page can't rely on it.
  test("it stays surprised and solid while the page glides, then calms down", async t => {
    const page = await open(t, { standIn: SLOW, before: () => {
      const listen = EventTarget.prototype.addEventListener
      EventTarget.prototype.addEventListener = function (name, ...rest) { if (name !== "scrollend") listen.call(this, name, ...rest) }
      delete window.onscrollend
    } })
    await pick(page)
    await page.evaluate(PAST)
    await round(page).waitFor()
    await page.waitForTimeout(700)
    await page.evaluate(() => {
      window.seen = []
      let y = scrollY
      const look = () => {
        if (scrollY !== y) window.seen.push([window.calls.filter(call => call[0] === "mood").at(-1)[1], Number(getComputedStyle(document.querySelector("#circle")).opacity)])
        y = scrollY
        requestAnimationFrame(look)
      }
      look()
    })
    await round(page).click()
    await place(page, "Home").click()
    await page.mouse.move(5, 400)
    await page.waitForFunction(() => scrollY === 0)
    const way = await page.evaluate(() => window.seen)
    assert.ok(way.length > 5, "it glides")
    assert.deepEqual(way.filter(([feeling, seen]) => feeling !== "surprised" || seen < 1), [])
    await feels(page, "calm")
    await page.mouse.move(20, 420)
    assert.ok(await solid(page) < .5)
  })

  test("with reduced motion the page jumps there and the circle keeps still", async t => {
    const page = await open(t, { standIn: SLOW, reducedMotion: "reduce" })
    await pick(page)
    await page.evaluate(PAST)
    await round(page).waitFor()
    await round(page).click()
    await place(page, "Home").click()
    assert.equal(await page.evaluate(() => scrollY), 0)
    assert.equal(await mood(page), "surprised")
    assert.equal(await page.locator("#round").evaluate(el => el.getAnimations({ subtree: true }).length), 0)
    await feels(page, "calm")
  })

  test("the whole path works by keyboard alone", async t => {
    const page = await open(t, { standIn: QUICK })
    const tabTo = async (name, key = "Tab") => {
      for (let i = 0; i < 30; i++) {
        await page.keyboard.press(key)
        if (await button(page, name).evaluate(el => el === document.activeElement).catch(() => false)) return
      }
      assert.fail(`cannot reach ${name}`)
    }
    await page.keyboard.press("Tab")
    assert.ok(await page.locator("header .brand").evaluate(el => el === document.activeElement))
    await page.keyboard.press("Tab")
    assert.ok(await appearance(page).evaluate(el => el === document.activeElement))
    for (const key of ["ArrowDown", "ArrowDown", "Enter"]) await page.keyboard.press(key)
    assert.equal(await chosen(page), "Dark")
    await tabTo("Ember")
    const outline = await button(page, "Ember").evaluate(el => getComputedStyle(el).outlineStyle)
    assert.equal(outline, "solid")
    await page.keyboard.press("Enter")
    await state(page, "asking")
    await tabTo("Yes")
    await page.keyboard.press("Enter")
    await state(page, "done")
    await tabTo("Pick another Pact")
    await page.keyboard.press("Enter")
    await state(page, "intro", { ready: true })
    await page.waitForFunction(() => document.activeElement.dataset.kind === "fire")
    await tabTo("Pause")
    await tabTo("Play the film")
    await page.keyboard.press("Enter")
    await page.waitForFunction(() => document.querySelector("video").currentTime > 0)
  })

  test("the drawing is told what the words cover", async t => {
    const page = await open(t, { standIn: SLOW })
    const safe = async () => (await calls(page, "resize")).at(-1)
    const box = selector => page.locator(selector).boundingBox()
    await page.waitForFunction(() => window.calls.some(call => call[0] === "resize"))
    let last = await safe()
    const subtitle = await box("#intro > p")
    assert.ok(Math.abs(last.top - (subtitle.y + subtitle.height)) <= 1, JSON.stringify(last))
    assert.ok(last.bottom > 40 && last.left === 0 && last.right === 0)
    await pick(page)
    await page.waitForFunction(top => window.calls.filter(call => call[0] === "resize").at(-1)[1].top !== top, last.top)
    last = await safe()
    const caption = await box("#caption")
    assert.ok(Math.abs(900 - last.bottom - caption.y) <= 1, JSON.stringify(last))
    assert.ok(last.top >= 44 && last.top < 120)
  })

  for (const [width, height] of [[320, 640], [390, 844], [820, 1180], [1440, 900], [1920, 1080]]) {
    for (const text of [16, 32]) {
      test(`nothing scrolls sideways or overlaps at ${width} wide, text ${text}`, async t => {
        const page = await open(t, { width, height, standIn: QUICK, ready: false })
        const session = await page.context().newCDPSession(page)
        await session.send("Page.enable")
        await session.send("Page.setFontSizes", { fontSizes: { standard: text, fixed: text } })
        await state(page, "intro", { ready: true })
        const check = async label => {
          const found = await page.evaluate(() => {
            const wide = document.documentElement.scrollWidth - document.documentElement.clientWidth
            const seen = el => el.checkVisibility({ visibilityProperty: true })
            const rect = el => el.getBoundingClientRect()
            const words = [...document.querySelectorAll("header .brand, header .appearance, h1, #intro > p, #picks, #caption, #ask, #done, #dots, #mid, #controls")]
              .filter(el => seen(el) && rect(el).height > 0)
            const clashes = []
            words.forEach((a, i) => words.slice(i + 1).forEach(b => {
              const x = Math.min(rect(a).right, rect(b).right) - Math.max(rect(a).left, rect(b).left)
              const y = Math.min(rect(a).bottom, rect(b).bottom) - Math.max(rect(a).top, rect(b).top)
              if (x > 1 && y > 1) clashes.push(`${a.id || a.className || a.tagName} on ${b.id || b.className || b.tagName}`)
            }))
            const outside = words.filter(el => rect(el).left < -1 || rect(el).right > innerWidth + 1).map(el => el.id || el.tagName)
            return { wide, clashes, outside }
          })
          assert.deepEqual(found, { wide: 0, clashes: [], outside: [] }, label)
        }
        await check("intro")
        await pick(page)
        await check("telling")
        await state(page, "asking")
        await check("asking")
        await button(page, "Yes").click()
        await state(page, "done")
        await check("done")
        await page.evaluate(() => { document.querySelector("#stage").dataset.state = "plain" })
        await check("plain")
      })
    }
  }

  for (const width of [390, 1440]) {
    test(`hit areas are at least 44px at ${width} wide`, async t => {
      const page = await open(t, { width, standIn: QUICK })
      const small = () => page.evaluate(() => [...document.querySelectorAll("button, input, summary, a[href]")]
        // The box that traps robots is one nobody can reach.
        .filter(el => el.checkVisibility({ visibilityProperty: true }) && !el.matches("[aria-hidden=true]"))
        .map(el => ({ name: el.textContent.trim() || el.value || el.getAttribute("aria-label"), dot: !!el.closest("#dots"), ...el.getBoundingClientRect().toJSON() }))
        // Ten steps cannot each be 44px wide on a phone, so only their height is held to it there.
        .filter(el => el.height < 43.5 || el.width < (el.dot && innerWidth < 480 ? 28 : 43.5))
        .map(el => `${el.name} ${el.width}x${el.height}`))
      assert.deepEqual(await small(), [], "intro")
      await appearance(page).click()
      await page.waitForTimeout(250)
      assert.deepEqual(await small(), [], "menu")
      await page.keyboard.press("Escape")
      await page.evaluate(PAST)
      await round(page).click()
      assert.deepEqual(await small(), [], "the circle and its list")
      await page.keyboard.press("Escape")
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
      await toQuestion(page)
      assert.deepEqual(await small(), [], "asking")
      await button(page, "Yes").click()
      await state(page, "done")
      assert.deepEqual(await small(), [], "done")
      await page.emulateMedia({ reducedMotion: "reduce" })
      await button(page, "Pick another Pact").click()
      await pick(page)
      await state(page, "telling")
      assert.deepEqual(await small(), [], "reduced")
    })
  }

  // Hides the words, photographs what is behind each line, and compares it with the words' own colour.
  async function weakText(page, within = "body") {
    // A picture of the whole page is taken from its top.
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
    // The page answers a change of size a frame later.
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
    const lines = await page.evaluate(within => {
      const found = []
      const walk = document.createTreeWalker(document.querySelector(within), NodeFilter.SHOW_TEXT)
      while (walk.nextNode()) {
        const el = walk.currentNode.parentElement
        if (!walk.currentNode.textContent.trim() || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
        if (el.closest(".hidden, [disabled], noscript")) continue
        const range = document.createRange()
        range.selectNodeContents(walk.currentNode)
        for (const box of range.getClientRects()) {
          if (box.width < 3) continue
          found.push({ text: walk.currentNode.textContent.trim(), color: getComputedStyle(el).color, x: box.x + scrollX, y: box.y + scrollY, width: box.width, height: box.height })
        }
      }
      return found
    }, within)
    // The drawing is left out: keeping it clear of words is its own job, through safe().
    await page.evaluate(() => document.querySelectorAll("body *").forEach(el => {
      if (el.tagName === "CANVAS") el.style.setProperty("opacity", "0")
      el.style.setProperty("color", "transparent", "important")
      el.style.setProperty("transition", "none", "important")
    }))
    const picture = (await page.screenshot({ fullPage: true, animations: "disabled" })).toString("base64")
    await page.evaluate(() => document.querySelectorAll("body *").forEach(el => ["color", "opacity"].forEach(name => el.style.removeProperty(name))))
    const reader = await page.context().browser().newPage()
    const weak = await reader.evaluate(async ({ picture, lines }) => {
      const bytes = Uint8Array.from(atob(picture), c => c.charCodeAt(0))
      const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
      const pen = new OffscreenCanvas(image.width, image.height).getContext("2d", { willReadFrequently: true })
      pen.drawImage(image, 0, 0)
      const luminance = ([r, g, b]) => [r, g, b].map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
      return lines.flatMap(line => {
        const front = luminance(line.color.match(/[\d.]+/g).map(Number))
        const data = pen.getImageData(line.x, line.y, Math.ceil(line.width), Math.ceil(line.height)).data
        let worst = 21
        for (let i = 0; i < data.length; i += 4) {
          const back = luminance(data.subarray(i, i + 3))
          worst = Math.min(worst, (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05))
        }
        return worst < 4.5 ? [`${line.text}: ${worst.toFixed(2)}`] : []
      })
    }, { picture, lines })
    await reader.close()
    return weak
  }

  for (const colorScheme of ["light", "dark"]) {
    test(`text contrast is at least 4.5 to 1, ${colorScheme}`, async t => {
      const page = await open(t, { colorScheme, standIn: SLOW, reducedMotion: "reduce" })
      for (const more of await page.locator("summary").all()) await more.click()
      await page.evaluate(PAST)
      await round(page).waitFor()
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
      await round(page).click()
      assert.deepEqual(await weakText(page, "#places"), [], "the circle's list")
      await page.keyboard.press("Escape")
      await page.evaluate(() => document.activeElement.blur())
      assert.deepEqual(await weakText(page), [], "intro")
      await appearance(page).click()
      await page.waitForTimeout(250)
      assert.deepEqual(await weakText(page), [], "menu")
      await page.keyboard.press("Escape")
      await pick(page)
      assert.deepEqual(await weakText(page), [], "telling")
      await dot(page, 7).click()
      await state(page, "asking")
      assert.deepEqual(await weakText(page), [], "asking")
      await page.evaluate(() => { document.querySelector("#stage").dataset.state = "done" })
      assert.deepEqual(await weakText(page), [], "done")
      await page.evaluate(() => { document.querySelector("#stage").dataset.state = "plain" })
      assert.deepEqual(await weakText(page), [], "plain")
    })
  }

  test("asks only its own site, breaks no rule, and loads the film only when pressed", async t => {
    const page = await open(t, { standIn: QUICK })
    await toDone(page)
    const film = () => page.requests.filter(url => url.endsWith(".mp4"))
    await page.locator("#film").scrollIntoViewIfNeeded()
    assert.ok(await shown(page.getByRole("heading", { name: "See it on a real screen" })))
    assert.deepEqual(film(), [])
    await button(page, "Play the film").click()
    await page.waitForFunction(() => document.querySelector("video").currentTime > 0.2)
    assert.ok(await page.evaluate(() => document.querySelector("video").controls))
    assert.ok(film().every(url => url.endsWith("/assets/pact-small.mp4")))
    assert.equal(await shown(button(page, "Play the film")), false)
    assert.ok(await shown(page.getByText("A short film of Pact ordering a lamp: autonomy with verification.")))
    assert.ok(await shown(page.getByRole("heading", { name: "Coming soon" })))
    assert.ok(await shown(page.getByText("Pact isn’t out yet. It will be open source and support Mac first.")))
    assert.deepEqual(page.requests.filter(url => !url.startsWith(origin)), [])
    assert.deepEqual(await page.evaluate(() => window.violations), [])
    assert.deepEqual(page.problems, [])
  })

  test("what happens in the film is kept for those who can't see it, and not shown", async t => {
    const page = await open(t)
    assert.equal(await page.locator("#film details, #film summary").count(), 0)
    const words = page.locator("#film .frame + p.hidden")
    assert.match(await words.textContent(), /^Someone asks Pact for a desk lamp under \$30\. .+they type in their card themselves while Ember covers its eyes\. .+ a red, a blue and a green avatar fold into the P of Pact\.$/)
    const box = await words.boundingBox()
    assert.ok(box.width <= 1 && box.height <= 1, JSON.stringify(box))
    assert.match(await page.locator("#film").ariaSnapshot(), /paragraph: Someone asks Pact for a desk lamp under/)
    assert.equal(await page.locator("#film [aria-describedby]").count(), 0, "too long to hear with every focus")
  })

  test("I’m interested! is the gold button, in both themes and in forced colours", async t => {
    for (const colorScheme of ["light", "dark"]) {
      const page = await open(t, { colorScheme })
      const found = await button(page, "I’m interested!").evaluate(el => [el.className, getComputedStyle(el).backgroundImage, getComputedStyle(el).color])
      assert.equal(found[0], "btn go")
      assert.match(found[1], /rgb\(255, 201, 92\)/, colorScheme)
      assert.equal(found[2], "rgb(43, 37, 36)", colorScheme)
    }
    const forced = await open(t, { forcedColors: "active" })
    assert.equal(await button(forced, "I’m interested!").evaluate(el => getComputedStyle(el).borderTopWidth), "3px")
  })

  test("a large frame gets the large film", async t => {
    const page = await open(t, { deviceScaleFactor: 2 })
    await button(page, "Play the film").click()
    await page.waitForFunction(() => document.querySelector("video").currentSrc.endsWith("/assets/pact.mp4"))
  })
})
