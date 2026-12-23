import { describe, test } from "node:test"
import assert from "node:assert/strict"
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
const PAST = () => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" })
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
    assert.ok(await shown(page.getByText("Preview only. Still a work in progress.")))
    for (const name of ["Ember", "Home", "Pause", "Play the film"]) assert.equal(await shown(button(page, name)), false, name)
    assert.equal(await shown(appearance(page)), false, "a switch that would do nothing")
    assert.ok(await shown(page.getByRole("link", { name: "Play the film" })))
    await page.getByRole("textbox", { name: "Email" }).fill("mum@example.com")
    assert.equal(await shown(page.getByText("Thanks! We’ll tell you when Pact is out.")), false)
    await button(page, "Keep me posted").click()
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
    const icons = await page.locator("link[rel=icon], link[rel=apple-touch-icon]").evaluateAll(links => links.map(link => link.href))
    assert.equal(icons.length, 2)
    for (const url of icons) assert.equal((await fetch(url)).headers.get("content-type"), "image/png", url)
    // The gold full stop sits low, right of the P's stem. In the tab it's part of the picture.
    const [r, g, b] = await page.evaluate(async url => {
      const image = new Image(); image.src = url; await image.decode()
      const pen = new OffscreenCanvas(image.width, image.height).getContext("2d"); pen.drawImage(image, 0, 0)
      return pen.getImageData(Math.round(image.width * .69), Math.round(image.height * .88), 1, 1).data
    }, icons[0])
    assert.ok(r > 225 && g > 150 && b < 110, `the tab's full stop isn't gold: ${r} ${g} ${b}`)
    const drawn = where => page.locator(where).evaluate(el => {
      const [letter, stop] = [".word img", ".word .stop"].map(one => el.querySelector(one)), p = letter.getBoundingClientRect(), s = stop.getBoundingClientRect()
      return letter.naturalWidth > 0 && stop.naturalWidth > 0 && p.height > 20 && s.left > p.left + p.width / 2 && s.right < p.right && Math.abs(s.bottom - p.bottom) < p.height * .02
    })
    assert.ok(await drawn(".brand"))
    assert.match(await page.locator("header").ariaSnapshot(), /text: Pact\n/)
    await toDone(page, "Ember")
    await page.locator("#done").evaluate(el => el.getAnimations({ subtree: true }).forEach(one => one.effect.getTiming().iterations === 1 && one.finish()))
    assert.ok(await drawn("#done"))
    assert.ok(await shown(page.getByRole("heading", { name: "Pact", exact: true })))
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
    await button(still, "Yes, order it").click()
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

  test("the question waits, locks what follows, and yes carries on", async t => {
    const page = await open(t, { standIn: QUICK })
    await toQuestion(page)
    assert.ok(await shown(page.getByRole("heading", { name: "Order the lamp for Mum?" })))
    assert.ok(await shown(page.getByText("$18, split three ways", { exact: true })))
    assert.equal(await focused(page), "words", "focus must not move by itself")
    for (const n of [8, 9, 10]) assert.ok(await dot(page, n).isDisabled(), `step ${n}`)
    assert.ok(await dot(page, 6).isEnabled())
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
    for (const n of [8, 9, 10]) assert.ok(await dot(page, n).isEnabled(), `step ${n}`)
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
    for (const n of [8, 9, 10]) assert.ok(await dot(page, n).isDisabled(), `step ${n}`)
  })

  test("play it again keeps the avatar, and another can be picked", async t => {
    const page = await open(t, { standIn: QUICK })
    await toDone(page, "Fern")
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
    await toQuestion(page, "Dew")
    assert.deepEqual(await calls(page, "start"), ["grass", "grass", "water"], "the same drawing carries on")
  })

  test("home, beside pause, goes back to the first screen from anywhere in the journey", async t => {
    const page = await open(t, { standIn: SLOW })
    const home = button(page, "Home"), pause = button(page, "Pause")
    assert.equal(await shown(home), false, "they are already there")
    const begun = async name => { await pick(page, name); await state(page, "telling") }
    const back = async kind => {
      await home.click()
      await state(page, "intro", { ready: true })
      await page.waitForFunction(kind => document.activeElement.dataset.kind === kind, kind)
      assert.equal(await shown(home), false)
      assert.ok(await shown(pause), "it moves again")
    }
    await begun("Fern")
    const [left, right] = [await home.boundingBox(), await pause.boundingBox()]
    assert.ok(right.x - left.x - left.width > 0 && right.x - left.x - left.width < 16 && Math.abs(left.y - right.y) < 1, JSON.stringify([left, right]))
    await pause.click()
    await back("grass")
    await begun("Dew")
    await dot(page, 7).click()
    await state(page, "asking")
    await back("water")
    assert.equal((await calls(page, "intro")).length, 2)
  })

  // Where the things along the bottom are: the middle of each, top to bottom and side to side.
  const row = (page, ...names) => page.evaluate(names => names.map(name => {
    const el = name === "preview" ? document.querySelector(".preview") : document.querySelector(`#${name}`)
    const box = el.getBoundingClientRect()
    return { name, seen: el.checkVisibility({ visibilityProperty: true }), left: box.left, right: box.right, top: box.top, bottom: box.bottom, middle: (box.top + box.bottom) / 2 }
  }), names)
  const level = boxes => boxes.every(box => box.seen && Math.abs(box.middle - boxes[0].middle) <= 1)

  for (const [width, height] of [[1440, 900], [1024, 768]]) {
    test(`everything along the bottom shares one row at ${width} by ${height}`, async t => {
      const page = await open(t, { width, height, standIn: QUICK })
      const [before] = await row(page, "pause")
      await toDone(page)
      for (const end of ["done", "stopped"]) {
        if (end === "stopped") {
          await button(page, "Play it again").click()
          await state(page, "asking")
          await button(page, "Not now").click()
          await state(page, "stopped")
        }
        const found = await row(page, "preview", "again", "other", "pause")
        const [preview, again, other, pause] = found
        assert.ok(level(found), `${end} ${JSON.stringify(found)}`)
        assert.ok(Math.abs((again.left + other.right) / 2 - width / 2) <= 1, "the two buttons are in the middle of the page")
        assert.ok(preview.right < again.left && pause.left > other.right && preview.left < 60 && pause.right > width - 60, JSON.stringify(found))
        assert.ok(Math.abs(pause.middle - before.middle) <= 1, "it never moved")
        assert.equal(await shown(button(page, "Home")), false, "Pick another Pact does the same, right there")
      }
      await page.emulateMedia({ reducedMotion: "reduce" })
      await button(page, "Play it again").click()
      await state(page, "telling")
      const found = await row(page, "preview", "back", "next", "restart")
      assert.ok(level(found) && Math.abs(found[0].middle - before.middle) <= 1, JSON.stringify(found))
      assert.ok(Math.abs((found[1].left + found[2].right) / 2 - width / 2) <= 1, JSON.stringify(found))
      const [dots] = await row(page, "dots")
      assert.ok(dots.seen && dots.bottom <= found[1].top, "the steps sit above the row")
    })
  }

  test("on a phone the two buttons sit above the preview line and pause", async t => {
    const page = await open(t, { width: 390, height: 844, standIn: QUICK })
    await toDone(page)
    const found = await row(page, "again", "other", "preview", "pause")
    const [again, other, preview, pause] = found
    assert.ok(level([again, other]) && level([preview, pause]), JSON.stringify(found))
    assert.ok(again.bottom <= Math.min(preview.top, pause.top) && preview.right <= pause.left, JSON.stringify(found))
  })

  test("an email can be left, and only an email is sent", async t => {
    const page = await open(t)
    const email = page.getByRole("textbox", { name: "Email" }), send = button(page, "Keep me posted"), thanks = page.getByText("Thanks! We’ll tell you when Pact is out.")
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
    const email = page.getByRole("textbox", { name: "Email" }), send = button(page, "Keep me posted"), said = page.locator("#interest [role=status]")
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

  test("a phone scrolls far enough for the avatar to appear too", async t => {
    for (const [width, height] of [[390, 844], [430, 932], [820, 1180]]) {
      const page = await open(t, { standIn: SLOW, width, height })
      await pick(page, "Dew")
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
    await pick(page, "Fern")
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
    assert.ok(await page.evaluate(() => window.circle === document.querySelector("#home canvas")), "the drawing fills it")
    assert.equal(await home.locator("canvas").getAttribute("aria-hidden"), "true")
    assert.equal(await mood(page), "calm")
    assert.ok(await solid() <= 0.6, "see-through, so the words behind it can be read")
    await home.hover()
    assert.equal(await solid(), 1, "solid under the pointer")
    await page.mouse.move(5, 400)
    assert.ok(await solid() <= 0.6)
    await page.evaluate(() => document.querySelector(".appearance-trigger").focus({ preventScroll: true }))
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
    assert.deepEqual(await edgeless(["#picks span", ".appearance-trigger", "#roll"]), [])
    await appearance(page).click()
    await page.keyboard.press("ArrowUp")
    assert.deepEqual(await edgeless(["#appearance-menu [aria-checked=true]"]), [], "the chosen row, without the focus on it")
    await page.keyboard.press("Escape")
    await pick(page)
    await dot(page, 7).click()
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
    for (const name of ["Home", "Pause", "Back", "Next"]) assert.equal(await shown(button(page, name)), false, name)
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
    await button(page, "Yes, order it").click()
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

  test("the round window is surprised when pointed at or reached, then calms down", async t => {
    const page = await open(t, { standIn: SLOW })
    const home = button(page, "Back to the journey")
    await pick(page)
    await page.evaluate(PAST)
    await home.waitFor()
    await feels(page, "calm")
    for (const [come, go] of [[() => home.hover(), () => page.mouse.move(5, 400)], [async () => { await appearance(page).evaluate(el => el.focus({ preventScroll: true })); await page.keyboard.press("Tab") }, () => home.evaluate(el => el.blur())]]) {
      await come()
      assert.equal(await mood(page), "surprised")
      await go()
      await page.waitForTimeout(500)
      assert.equal(await mood(page), "surprised", "it takes a moment to get over it")
      await feels(page, "calm")
    }
  })

  test("pressed, the round window stays surprised all the way up, holds it and leaves", async t => {
    const page = await open(t, { standIn: SLOW })
    const home = button(page, "Back to the journey")
    await pick(page)
    await page.evaluate(PAST)
    await home.waitFor()
    await page.evaluate(() => {
      window.seen = []
      const circle = document.querySelector("#home")
      const look = () => {
        window.seen.push([scrollY, circle.checkVisibility(), window.calls.filter(call => call[0] === "mood").at(-1)[1], Number(getComputedStyle(circle).opacity)])
        requestAnimationFrame(look)
      }
      circle.addEventListener("click", () => requestAnimationFrame(look))
    })
    await home.click()
    await page.mouse.move(5, 400)
    await page.waitForFunction(() => scrollY === 0)
    await page.waitForTimeout(500)
    assert.ok(await shown(home), "it holds the face")
    assert.equal(await mood(page), "surprised")
    await home.waitFor({ state: "hidden" })
    await feels(page, null)
    const way = await page.evaluate(() => window.seen.filter(([y]) => y > 0))
    assert.ok(way.length > 3, "it scrolled smoothly")
    assert.ok(way.every(([, there, feeling]) => there && feeling === "surprised"), JSON.stringify(way))
    assert.ok(way.at(-1)[3] === 1, "solid while surprised")
    assert.ok(await page.evaluate(() => window.seen.some(([, there, feeling, seen]) => there && feeling === "surprised" && seen > 0 && seen < 1 && scrollY === 0)), "it fades out")
  })

  test("a browser that never says when scrolling ends gets the same way up", async t => {
    const page = await open(t, { standIn: SLOW, before: () => {
      const listen = EventTarget.prototype.addEventListener
      EventTarget.prototype.addEventListener = function (name, ...rest) { if (name !== "scrollend") listen.call(this, name, ...rest) }
      delete window.onscrollend
    } })
    const home = button(page, "Back to the journey")
    await pick(page)
    await page.evaluate(PAST)
    await home.waitFor()
    await home.click()
    await page.mouse.move(5, 400)
    await page.waitForFunction(() => scrollY === 0)
    const held = await page.evaluate(() => new Promise(done => {
      const start = performance.now(), look = () => (document.querySelector("#home").hidden ? done(performance.now() - start) : requestAnimationFrame(look))
      look()
    }))
    assert.ok(held > 600 && held < 1200, `it leaves ${Math.round(held)} ms after the page is up`)
  })

  test("stopped half way, the round window stays and calms down", async t => {
    for (const nudge of [4, 0]) {
      const page = await open(t, { standIn: SLOW })
      const home = button(page, "Back to the journey")
      await pick(page)
      await page.evaluate(PAST)
      await home.waitFor()
      const from = await page.evaluate(() => scrollY)
      await home.click()
      await page.mouse.move(5, 400)
      await page.waitForFunction(from => scrollY < from - 20, from)
      await page.evaluate(nudge => scrollTo({ top: scrollY - nudge, behavior: "instant" }), nudge)
      assert.ok(await page.evaluate(() => document.querySelector(".preview").getBoundingClientRect().bottom < 0), "still past it")
      await feels(page, "calm")
      assert.ok(await shown(home))
    }
  })

  test("on a phone the preview line keeps room for itself beside Home and Pause", async t => {
    for (const width of [360, 375, 390, 412]) {
      const page = await open(t, { width, height: 800, standIn: SLOW })
      await pick(page)
      const room = await page.locator(".preview").evaluate(el => el.clientWidth)
      assert.ok(room >= 132, `${room} pixels at ${width}`)
    }
  })

  test("with reduced motion the round window goes without moving", async t => {
    const page = await open(t, { standIn: SLOW, reducedMotion: "reduce" })
    const home = button(page, "Back to the journey")
    await pick(page)
    await page.evaluate(PAST)
    await home.waitFor()
    await home.click()
    assert.equal(await page.evaluate(() => scrollY), 0)
    assert.equal(await mood(page), "surprised")
    assert.equal(await page.locator("#home").evaluate(el => el.getAnimations().length), 0)
    await home.waitFor({ state: "hidden" })
    await feels(page, null)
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
    assert.ok(await appearance(page).evaluate(el => el === document.activeElement))
    for (const key of ["ArrowDown", "ArrowDown", "Enter"]) await page.keyboard.press(key)
    assert.equal(await chosen(page), "Dark")
    await tabTo("Ember")
    const outline = await button(page, "Ember").evaluate(el => getComputedStyle(el).outlineStyle)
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
            const words = [...document.querySelectorAll("header .brand, header .appearance, h1, #intro > p, #picks, #caption, #ask, #done, #stopped, #dots, #mid, #controls, .preview")]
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
      await appearance(page).click()
      await page.waitForTimeout(250)
      assert.deepEqual(await weakText(page), [], "menu")
      await page.keyboard.press("Escape")
      await pick(page)
      assert.deepEqual(await weakText(page), [], "telling")
      await dot(page, 7).click()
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
    assert.ok(film().every(url => url.endsWith("/assets/pact-small.mp4")))
    assert.equal(await shown(button(page, "Play the film")), false)
    await page.getByText("What happens in the film").click()
    assert.ok(await shown(page.getByText(/A list then shows who did each step\./)))
    assert.ok(await shown(page.getByText("A short film of Pact ordering a lamp: autonomy with verification.")))
    assert.ok(await shown(page.getByRole("heading", { name: "No extra charge" })))
    assert.ok(await shown(page.getByText("Pact uses the AI you already have.")))
    assert.ok(await shown(page.getByRole("heading", { name: "Your data stays yours" })))
    assert.ok(await shown(page.getByText("What Pact keeps is stored on your own machines, and other Pacts only see what you agree to share.")))
    assert.ok(await shown(page.getByRole("heading", { name: "Coming soon" })))
    assert.ok(await shown(page.getByText("Pact isn’t out yet. It will be open source and support Mac first.")))
    assert.deepEqual(page.requests.filter(url => !url.startsWith(origin)), [])
    assert.deepEqual(await page.evaluate(() => window.violations), [])
    assert.deepEqual(page.problems, [])
  })

  test("a large frame gets the large film", async t => {
    const page = await open(t, { deviceScaleFactor: 2 })
    await button(page, "Play the film").click()
    await page.waitForFunction(() => document.querySelector("video").currentSrc.endsWith("/assets/pact.mp4"))
  })
})
