import { describe, test } from "node:test"
import assert from "node:assert/strict"
import { button, open, origin, site } from "./helpers.js"

const HOME = "https://pact-landing.kaikoh.io/"
const get = path => fetch(new URL(path, origin))
const read = async path => (await get(path)).text()
const tag = (html, name) => html.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`))?.[1]
const link = (html, rel) => [...html.matchAll(new RegExp(`<link rel="${rel}"[^>]*>`, "g"))].map(([one]) => ({ href: one.match(/href="([^"]*)"/)[1], sizes: one.match(/sizes="([^"]*)"/)?.[1] }))
const own = address => { assert.ok(address.startsWith(HOME), `${address} isn't on the site`); return `/${address.slice(HOME.length)}` }
// How large a picture really is, read by a browser on the page itself, so the page's own rules apply.
const size = (page, src) => page.evaluate(async src => { const image = new Image(); image.src = src; await image.decode(); return [image.naturalWidth, image.naturalHeight] }, src)

describe("how it is found and shared", { concurrency: 4 }, () => {
  site()

  test("a shared link shows a title, a sentence and a picture", async t => {
    const html = await read("/")
    const title = html.match(/<title>(.*?)<\/title>/)[1], words = tag(html, "description")
    assert.ok(/^Pact\b/.test(title) && title.length <= 60, title)
    assert.ok(words.length >= 70 && words.length <= 160, `the sentence has ${words.length} letters`)
    assert.match(words, /coming soon/i, "it doesn't pretend to be out")
    for (const kind of ["og", "twitter"]) {
      assert.equal(tag(html, `${kind}:title`), title)
      assert.equal(tag(html, `${kind}:description`), words)
      assert.equal(tag(html, `${kind}:image`), tag(html, "og:image"))
      assert.ok(tag(html, `${kind}:image:alt`).length > 30)
    }
    assert.equal(tag(html, "og:site_name"), "Pact")
    assert.equal(tag(html, "og:url"), HOME)
    assert.equal(link(html, "canonical")[0].href, HOME)
    assert.equal(tag(html, "twitter:card"), "summary_large_image")

    const path = own(tag(html, "og:image")), picture = await get(path)
    assert.equal(picture.headers.get("content-type"), tag(html, "og:image:type"))
    assert.ok((await picture.arrayBuffer()).byteLength < 300_000, "some chat apps drop a larger one")
    const page = await open(t)
    assert.deepEqual(await size(page, path), [1200, 630])
    assert.deepEqual([tag(html, "og:image:width"), tag(html, "og:image:height")], ["1200", "630"])
  })

  test("every icon is there, in the size it says", async t => {
    const page = await open(t), html = await read("/")
    const manifest = await get(link(html, "manifest")[0].href), app = await manifest.json()
    assert.match(manifest.headers.get("content-type"), /^application\/manifest\+json/)
    assert.equal(app.name, "Pact")
    assert.equal(new URL(app.start_url, HOME).href, HOME)
    const icons = [...link(html, "icon"), ...link(html, "apple-touch-icon"), ...app.icons.map(({ src, sizes }) => ({ href: src, sizes }))]
    assert.ok(icons.length >= 5)
    for (const { href, sizes } of icons) {
      const [width, height] = await size(page, new URL(href, origin).pathname)
      assert.equal(width, height, href)
      if (sizes && sizes !== "any") assert.equal(`${width}x${height}`, sizes, href)
    }
    assert.ok(app.icons.some(({ sizes }) => sizes === "192x192") && app.icons.some(({ sizes }) => sizes === "512x512"))
    // Browsers and chat apps also ask for this one without being told about it.
    assert.match((await get("/favicon.ico")).headers.get("content-type"), /^image\//)
    // The page's own rules let it be read.
    assert.deepEqual(await page.evaluate(async () => { await new Promise(done => setTimeout(done, 200)); return window.violations }), [])
  })

  test("search engines are let in, and told what this is", async () => {
    const html = await read("/"), robots = await read("/robots.txt"), map = await read("/sitemap.xml")
    assert.match(robots, /^User-agent: \*\nAllow: \/$/m)
    assert.ok(robots.includes(`Sitemap: ${HOME}sitemap.xml`))
    const listed = [...map.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, address]) => address)
    assert.deepEqual(listed, [HOME, `${HOME}privacy`])
    for (const address of listed) assert.equal((await get(own(address))).status, 200, address)
    const { "@graph": facts } = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1])
    const [here, app] = ["WebSite", "SoftwareApplication"].map(type => facts.find(one => one["@type"] === type))
    assert.deepEqual([here.name, here.url, app.name, app.operatingSystem], ["Pact", HOME, "Pact", "macOS"])
    assert.equal(app.description, tag(html, "description"))
    assert.equal(app.offers, undefined, "nothing can be bought or downloaded yet")
  })

  test("the browser's own bars take the page's colour, in whichever theme is chosen", async t => {
    const page = await open(t, { colorScheme: "light" })
    const bars = () => page.evaluate(() => [...document.querySelectorAll("meta[name=theme-color]")].filter(meta => matchMedia(meta.media || "all").matches)[0].content)
    const top = () => page.evaluate(() => { const probe = document.createElement("i"); probe.style.color = "var(--top)"; document.body.append(probe); const { color } = getComputedStyle(probe); probe.remove(); const [r, g, b] = color.match(/\d+/g).map(Number); return `#${[r, g, b].map(n => n.toString(16).padStart(2, "0")).join("")}` })
    assert.equal(await bars(), await top())
    const light = await bars()
    await page.getByRole("button", { name: /^Appearance/ }).click()
    await page.getByRole("menuitemradio", { name: "Dark", exact: true }).click()
    assert.notEqual(await bars(), light)
    assert.equal(await bars(), await top())
  })

  test("a mistyped address gets a friendly page with a way back", async t => {
    for (const path of ["/nope", "/assets/nope.webp", "/a/b/c"]) {
      const answer = await get(path)
      assert.equal(answer.status, 404, path)
      assert.match(answer.headers.get("content-type"), /^text\/html/, path)
    }
    const page = await open(t, { path: "/a/b/c", ready: false })
    assert.equal(tag(await page.content(), "robots"), "noindex")
    assert.ok(await page.getByRole("heading", { level: 1 }).isVisible())
    assert.ok(await page.evaluate(() => [...document.images].every(image => image.naturalWidth > 0)), "its pictures are found from any depth")
    assert.deepEqual(await page.evaluate(() => window.violations), [])
    await page.getByRole("link", { name: "Go to Pact" }).click()
    await page.waitForURL(`${origin}/`)
  })

  test("beside the form is a note on what happens to an email", async t => {
    const page = await open(t)
    await page.locator("#soon").getByRole("link", { name: "Privacy" }).click()
    await page.waitForURL(`${origin}/privacy`)
    const words = await page.locator("main").innerText()
    for (const about of [/email address and the day/, /Supabase/, /Cloudflare/, /tell you when Pact is out/, /@kaikoh\.io/]) assert.match(words, about)
    for (const [width, height] of [[320, 568], [440, 795], [1440, 900]]) {
      await page.setViewportSize({ width, height })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `too wide at ${width}`)
    }
    assert.deepEqual(await page.evaluate(() => window.violations), [])
    await page.getByRole("link", { name: "Pact", exact: true }).click()
    await page.waitForURL(`${origin}/`)
    await button(page, "Ember").waitFor()
  })
})
