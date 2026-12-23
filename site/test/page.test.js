import { describe, test } from "node:test"
import assert from "node:assert/strict"
import { button, calls, open, origin, pick, site, state, told } from "./helpers.js"

const SLOW = { tick: 60000 }
const QUICK = { tick: 20 }
const TITLES = [
  "You ask", "Your Pact takes it on", "It uses the AI you already have", "It works on your screen", "Friends’ Pacts join in",
  "It waits for your yes", "It happens in the real world", "Someone else’s AI checks it", "It all comes back to you",
]

const shown = locator => locator.isVisible()
const focused = page => page.evaluate(() => document.activeElement.id || document.activeElement.textContent.trim() || document.activeElement.tagName)
const dot = (page, n) => page.getByRole("button", { name: `Step ${n} of 9: ${TITLES[n - 1]}`, exact: true })
const radio = (page, name) => page.getByRole("radio", { name, exact: true })
const scheme = page => page.evaluate(() => [document.documentElement.dataset.theme ?? "system", getComputedStyle(document.body).color])
const light = "rgb(43, 37, 36)"
const dark = "rgb(246, 238, 236)"

async function toQuestion(page, name) {
  await pick(page, name)
  await state(page, "asking")
}

async function toDone(page, name) {
  await toQuestion(page, name)
  await button(page, "Yes, order it").click()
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
    assert.doesNotMatch(home.headers.get("content-security-policy"), /unsafe|https?:/)
    assert.equal(home.headers.get("x-content-type-options"), "nosniff")
    assert.equal(home.headers.get("referrer-policy"), "no-referrer")
    assert.match(home.headers.get("permissions-policy"), /camera=\(\), microphone=\(\), geolocation=\(\)/)
    assert.equal(home.headers.get("cache-control"), null)

    // Cloudflare sends a film whole, whatever part is asked for. So its index has to come first, or nothing plays until it has all arrived.
    for (const name of ["film.mp4", "film-small.mp4"]) {
      const film = await fetch(`${origin}/assets/${name}`, { headers: { range: "bytes=10-19" } })
      assert.equal(film.status, 200)
      assert.equal(film.headers.get("accept-ranges"), null)
      assert.equal(film.headers.get("content-type"), "video/mp4")
      assert.equal(film.headers.get("cache-control"), "public, max-age=86400")
      const bytes = Buffer.from(await film.arrayBuffer())
      assert.equal(bytes.length, Number(film.headers.get("content-length")))
      assert.ok(bytes.indexOf("moov") > 0 && bytes.indexOf("moov") < bytes.indexOf("mdat"), `${name} starts with its index`)
    }
    assert.equal((await fetch(`${origin}/_headers`)).status, 404)
    assert.equal((await fetch(`${origin}/..%2fpackage.json`)).status, 404)
  })

  test("without JavaScript it shows the picture and all nine steps", async t => {
    const page = await open(t, { javaScriptEnabled: false })
    assert.ok(await shown(page.getByRole("heading", { level: 1, name: "Ask for anything. Watch it happen." })))
    assert.ok(await shown(page.getByText("Pact works on your own Mac, in front of you, with the AI you already have.")))
    assert.ok(await shown(page.getByRole("img", { name: /person.*fire avatar/i })))
    assert.deepEqual(await page.locator("#steps li b").allInnerTexts(), TITLES)
    assert.ok(await shown(page.locator("#steps li").nth(8)))
    assert.ok(await shown(page.getByText("Preview only. Still a work in progress.")))
    for (const name of ["Fire", "Pause", "Play the film"]) assert.equal(await shown(button(page, name)), false, name)
    assert.equal(await shown(radio(page, "Dark")), false)
    assert.ok(await shown(page.getByRole("link", { name: "Play the film" })))
  })

  test("a drawing that fails leaves the plain version", async t => {
    const page = await open(t, { standIn: { fail: true }, ready: false })
    await state(page, "plain")
    await page.locator(":root:not(.loading)").waitFor()
    assert.ok(await shown(page.getByRole("img", { name: /fire avatar/i })))
    assert.ok(await shown(page.locator("#steps li").first()))
    assert.equal(await shown(button(page, "Fire")), false)
    assert.equal(await shown(button(page, "Pause")), false)
  })

  test("while the drawing loads, the plain version never shows, and 8 seconds is the limit", async t => {
    const page = await open(t, { standIn: { hang: true }, ready: false, clock: true })
    await page.waitForFunction(() => window.releaseDrawing)
    assert.ok(await shown(page.getByRole("heading", { level: 1 })))
    assert.equal(await shown(page.locator("#steps li").first()), false)
    assert.equal(await shown(button(page, "Fire")), false)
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
    assert.equal(await shown(page.getByRole("group", { name: "Theme" })), false, "a switch that would do nothing")
    assert.equal(await shown(button(page, "Play the film")), false, "a button that would do nothing")
    assert.ok(await shown(page.getByRole("link", { name: "Play the film" })))
  })

  for (const kind of ["water", "fire", "grass"]) {
    test(`picking ${kind} starts its journey`, async t => {
      const page = await open(t, { standIn: SLOW })
      const name = kind[0].toUpperCase() + kind.slice(1)
      await button(page, name).hover()
      assert.equal((await calls(page, "look")).at(-1), kind)
      await page.mouse.move(2, 2)
      assert.equal((await calls(page, "look")).at(-1), null)
      await button(page, name).focus()
      assert.equal((await calls(page, "look")).at(-1), kind)
      const box = await button(page, name).boundingBox()
      await page.mouse.click(box.x + box.width / 2, box.y + 12)
      await state(page, "telling")
      assert.deepEqual(await calls(page, "start"), [kind])
    })
  }

  test("the logo is in the tab, in the header and at the end, and is read out as Pact", async t => {
    const page = await open(t, { standIn: QUICK })
    const icons = await page.locator("link[rel=icon], link[rel=apple-touch-icon]").evaluateAll(links => links.map(link => link.href))
    assert.equal(icons.length, 2)
    for (const url of icons) assert.equal((await fetch(url)).headers.get("content-type"), "image/png", url)
    const drawn = where => page.locator(`${where} img`).evaluate(img => img.naturalWidth > 0 && img.getBoundingClientRect().height > 20)
    assert.ok(await drawn(".brand"))
    assert.match(await page.locator("header").ariaSnapshot(), /text: Pact\n/)
    await toDone(page, "Fire")
    assert.ok(await drawn("#done"))
    assert.ok(await shown(page.getByRole("heading", { name: "Pact", exact: true })))
  })

  test("the intro offers three equal boxes in order", async t => {
    const page = await open(t)
    const boxes = await page.getByRole("group", { name: "Pick your Pact" }).getByRole("button").all()
    assert.deepEqual(await Promise.all(boxes.map(box => box.innerText())), ["Water", "Fire", "Grass"])
    const sizes = await Promise.all(boxes.map(box => box.boundingBox()))
    assert.ok(sizes.every(size => size.height >= 170 && Math.abs(size.width - sizes[0].width) < 1))
    const stage = await page.locator("#stage").boundingBox()
    assert.equal(stage.height, 900)
    assert.equal(await page.locator("canvas").getAttribute("aria-hidden"), "true")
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
    assert.equal(await page.locator("#dots button").count(), 9)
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

  test("the question waits, locks what follows, and yes carries on", async t => {
    const page = await open(t, { standIn: QUICK })
    await toQuestion(page)
    assert.ok(await shown(page.getByRole("heading", { name: "Order the lamp for Mum?" })))
    assert.ok(await shown(page.getByText("$18, split three ways", { exact: true })))
    assert.equal(await focused(page), "words", "focus must not move by itself")
    for (const n of [7, 8, 9]) assert.ok(await dot(page, n).isDisabled(), `step ${n}`)
    assert.ok(await dot(page, 5).isEnabled())
    const yes = await button(page, "Yes, order it").evaluate(el => getComputedStyle(el).backgroundImage)
    assert.match(yes, /rgb\(255, 201, 92\)/)
    const gold = await page.locator("button").evaluateAll(all => all.filter(el => getComputedStyle(el).backgroundImage.includes("255, 201, 92")).map(el => el.innerText))
    assert.deepEqual(gold, ["Yes, order it"])

    await dot(page, 2).click()
    await state(page, "telling")
    await state(page, "asking")
    await button(page, "Yes, order it").click()
    assert.equal(await focused(page), "words")
    assert.deepEqual(await calls(page, "answer"), [true])
    for (const n of [7, 8, 9]) assert.ok(await dot(page, n).isEnabled(), `step ${n}`)
    await state(page, "done")
  })

  test("not now stops it and orders nothing", async t => {
    const page = await open(t, { standIn: QUICK })
    await toQuestion(page)
    await button(page, "Not now").click()
    await state(page, "stopped")
    assert.deepEqual(await calls(page, "answer"), [false])
    assert.equal(await focused(page), "words")
    assert.ok(await shown(page.getByRole("heading", { name: "Nothing was ordered" })))
    assert.ok(await shown(page.getByText("You said not now, so it stopped there.")))
    assert.equal(await shown(page.getByText("The layer above all")), false)
    await button(page, "Play it again").click()
    await state(page, "asking")
    for (const n of [7, 8, 9]) assert.ok(await dot(page, n).isDisabled(), `step ${n}`)
  })

  test("play it again keeps the avatar, and another can be picked", async t => {
    const page = await open(t, { standIn: QUICK })
    await toDone(page, "Grass")
    assert.ok(await shown(page.getByRole("heading", { name: "Pact", exact: true })))
    assert.ok(await shown(page.getByText("The layer above all")))
    await button(page, "Play it again").click()
    assert.equal(await focused(page), "words")
    await state(page, "asking")
    assert.deepEqual(await calls(page, "start"), ["grass", "grass"])
    await button(page, "Yes, order it").click()
    await state(page, "done")

    await button(page, "Pick another Pact").click()
    await state(page, "intro", { ready: true })
    await page.waitForFunction(() => document.activeElement.dataset.kind === "grass")
    assert.equal((await calls(page, "intro")).length, 1)
    await toQuestion(page, "Water")
    assert.deepEqual(await calls(page, "start"), ["grass", "grass", "water"], "the same drawing carries on")
  })

  test("a phone scrolls far enough for the avatar to appear too", async t => {
    for (const [width, height] of [[390, 844], [430, 932], [820, 1180]]) {
      const page = await open(t, { standIn: SLOW, width, height })
      await pick(page, "Water")
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
      await page.waitForTimeout(300)
      assert.ok(await shown(button(page, "Back to the journey")), `it never appears at ${width} by ${height}`)
    }
  })

  test("once the journey is out of view, the avatar floats near the top, lets the words through and leads back", async t => {
    const page = await open(t, { standIn: SLOW })
    const home = button(page, "Back to the journey"), tall = () => page.evaluate(() => document.documentElement.scrollHeight)
    await page.locator("#soon").scrollIntoViewIfNeeded()
    await page.waitForTimeout(150)
    assert.equal(await shown(home), false, "nobody has been picked yet")
    await page.locator("header").scrollIntoViewIfNeeded()
    await pick(page, "Grass")
    assert.equal(await shown(home), false)
    const before = await tall()
    const past = extra => page.evaluate(extra => scrollTo(0, scrollY + document.querySelector(".preview").getBoundingClientRect().bottom + extra), extra)
    await past(-4)
    await page.waitForTimeout(150)
    assert.equal(await shown(home), false, "it never covers the journey's own words")
    await past(1)
    await home.waitFor()
    await page.waitForTimeout(700)
    const box = await home.boundingBox(), solid = async () => { await page.waitForTimeout(400); return home.evaluate(el => Number(getComputedStyle(el).opacity)) }
    assert.equal(box.y, 12, "a small gap above it")
    assert.ok(Math.abs(box.x + box.width / 2 - 720) < 1 && Math.abs(box.width - box.height) < 1 && box.width >= 44, JSON.stringify(box))
    assert.equal(await tall(), before, "the page makes no room for it")
    assert.match(await home.locator("img").getAttribute("src"), /grass/)
    assert.ok(await solid() <= 0.6, "see-through, so the words behind it can be read")
    await home.hover()
    assert.equal(await solid(), 1, "solid under the pointer")
    await page.mouse.move(5, 400)
    assert.ok(await solid() <= 0.6)
    await page.evaluate(() => document.querySelector("#theme :checked").focus({ preventScroll: true }))
    await page.keyboard.press("Tab")
    assert.equal(await focused(page), "home")
    assert.equal(await solid(), 1, "solid when the keyboard reaches it")
    await home.click()
    await page.waitForFunction(() => scrollY === 0)
    await home.waitFor({ state: "hidden" })
    assert.equal(await focused(page), "words")
  })

  test("on a short window, one jump past the journey still brings the avatar along", async t => {
    const page = await open(t, { width: 844, height: 390, standIn: SLOW })
    await pick(page)
    await page.evaluate(() => scrollTo(0, 0))
    await page.waitForTimeout(150)
    assert.equal(await shown(button(page, "Back to the journey")), false)
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }))
    await button(page, "Back to the journey").waitFor()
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
    assert.deepEqual(await edgeless(["#picks span", "#theme label:has(:checked)", "#roll"]), [])
    await pick(page)
    await dot(page, 6).click()
    await state(page, "asking")
    assert.deepEqual(await edgeless(["#ask", "#yes", "#no", "#back", "#dots i"]), [])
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
    for (const name of ["Pause", "Back", "Next"]) assert.equal(await shown(button(page, name)), false, name)
    await pick(page)
    await page.waitForTimeout(300)
    assert.equal(await dot(page, 1).getAttribute("aria-current"), "step")
    assert.equal(await shown(button(page, "Pause")), false)
    assert.ok(await button(page, "Back").isDisabled())
    await button(page, "Next").click()
    assert.equal(await dot(page, 2).getAttribute("aria-current"), "step")
    await button(page, "Back").click()
    assert.equal(await dot(page, 1).getAttribute("aria-current"), "step")
    for (let n = 2; n <= 6; n++) await button(page, "Next").click()
    await state(page, "asking")
    assert.equal(await shown(button(page, "Next")), false)
    assert.ok(await shown(button(page, "Back")))
    await button(page, "Yes, order it").click()
    for (let n = 8; n <= 9; n++) await button(page, "Next").click()
    assert.equal(await dot(page, 9).getAttribute("aria-current"), "step")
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
    assert.ok(await radio(page, "System").isChecked())
    assert.deepEqual(await scheme(page), ["system", dark])
    await page.emulateMedia({ colorScheme: "light" })
    assert.deepEqual(await scheme(page), ["system", light])
    await told(page, "setDark", false)
    await radio(page, "Dark").check()
    assert.deepEqual(await scheme(page), ["dark", dark])
    await told(page, "setDark", true)
    await page.emulateMedia({ colorScheme: "dark" })
    await radio(page, "Light").check()
    assert.deepEqual(await scheme(page), ["light", light])
    await told(page, "setDark", false)
    await radio(page, "System").check()
    assert.deepEqual(await scheme(page), ["system", dark])

    await radio(page, "Light").check()
    const stored = await page.evaluate(async () => [localStorage.length, sessionStorage.length, document.cookie, (await indexedDB.databases()).length])
    assert.deepEqual(stored, [0, 0, "", 0])
    assert.deepEqual(await page.context().cookies(), [])
    await page.reload()
    assert.ok(await radio(page, "System").isChecked())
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
    assert.ok(await radio(page, "System").evaluate(el => el === document.activeElement))
    await page.keyboard.press("ArrowLeft")
    assert.ok(await radio(page, "Dark").isChecked())
    await tabTo("Fire")
    const outline = await button(page, "Fire").evaluate(el => getComputedStyle(el).outlineStyle)
    assert.equal(outline, "solid")
    await page.keyboard.press("Enter")
    await state(page, "asking")
    await tabTo("Not now")
    await page.keyboard.press("Enter")
    await state(page, "stopped")
    await tabTo("Play it again")
    await page.keyboard.press("Space")
    await state(page, "asking")
    await tabTo("Yes, order it")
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
            const words = [...document.querySelectorAll("header .brand, header fieldset, h1, #intro > p, #picks, #caption, #ask, #done, #stopped, #dots, #controls, .preview")]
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
        await button(page, "Yes, order it").click()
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
        .filter(el => el.checkVisibility({ visibilityProperty: true }))
        .map(el => ({ name: el.textContent.trim() || el.value || el.getAttribute("aria-label"), dot: !!el.closest("#dots"), ...el.getBoundingClientRect().toJSON() }))
        // Nine steps cannot each be 44px wide on a phone, so only their height is held to it there.
        .filter(el => el.height < 43.5 || el.width < (el.dot && innerWidth < 480 ? 28 : 43.5))
        .map(el => `${el.name} ${el.width}x${el.height}`))
      assert.deepEqual(await small(), [], "intro")
      await toQuestion(page)
      assert.deepEqual(await small(), [], "asking")
      await button(page, "Yes, order it").click()
      await state(page, "done")
      assert.deepEqual(await small(), [], "done")
      await page.emulateMedia({ reducedMotion: "reduce" })
      await button(page, "Play it again").click()
      assert.deepEqual(await small(), [], "reduced")
    })
  }

  // Hides the words, photographs what is behind each line, and compares it with the words' own colour.
  async function weakText(page) {
    const lines = await page.evaluate(() => {
      const found = []
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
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
    })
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
      await page.locator("summary").click()
      assert.deepEqual(await weakText(page), [], "intro")
      await pick(page)
      assert.deepEqual(await weakText(page), [], "telling")
      await dot(page, 6).click()
      await state(page, "asking")
      assert.deepEqual(await weakText(page), [], "asking")
      await button(page, "Not now").click()
      assert.deepEqual(await weakText(page), [], "stopped")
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
    assert.ok(film().every(url => url.endsWith("/assets/film-small.mp4")))
    assert.equal(await shown(button(page, "Play the film")), false)
    await page.getByText("What happens in the film").click()
    assert.ok(await shown(page.getByText(/A list then shows who did each step\./)))
    assert.ok(await shown(page.getByRole("heading", { name: "Coming to Mac" })))
    assert.deepEqual(page.requests.filter(url => !url.startsWith(origin)), [])
    assert.deepEqual(await page.evaluate(() => window.violations), [])
    assert.deepEqual(page.problems, [])
  })

  test("a large frame gets the large film", async t => {
    const page = await open(t, { deviceScaleFactor: 2 })
    await button(page, "Play the film").click()
    await page.waitForFunction(() => document.querySelector("video").currentSrc.endsWith("/assets/film.mp4"))
  })
})
