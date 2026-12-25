import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import fs from "node:fs/promises"
import { syncBuiltinESMExports } from "node:module"
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, join, relative } from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { build } from "../build.ts"
import { STAND_IN } from "../serve.ts"
import { ART } from "../src/journey/light.ts"

// A made-up address for the built pages: the real one is the deployment's PORTAL setting.
const HOME = "https://pact.example/"
const PAGES = ["index.html", "privacy.html", "404.html"]
let out: string

before(async () => {
  out = await mkdtemp(join(tmpdir(), "pact-site-"))
  await build(out, undefined, STAND_IN, HOME.slice(0, -1))
})

after(() => rm(out, { recursive: true, force: true }))

const read = (name: string) => readFile(join(out, name), "utf8")

/** The file behind an address. As on Cloudflare, a page's address leaves out its .html. */
function file(address: string): string {
  const path = address
    .replace(HOME, "")
    .replace(/[?#].*$/, "")
    .replace(/^\.?\//, "")
  if (!path) return "index.html"
  return /\.[^/]+$/.test(path) ? path : `${path}.html`
}

/** Every first group the pattern finds. */
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map(one => one[1] ?? "")
const tags = (html: string) => html.match(/<[a-z][^>]*>/gi) ?? []
const tag = (html: string, name: string) =>
  html.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`))?.[1]
const attribute = (element: string, name: string) =>
  element.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]

type Manifest = {
  name: string
  start_url: string
  icons: { src: string; sizes: string }[]
}
const manifest = async () => JSON.parse(await read("manifest.webmanifest")) as Manifest

test("every file the pages name is there", async () => {
  const named: string[] = []
  for (const page of PAGES) named.push(...all(await read(page), /\s(?:href|src|poster)="([^"]*)"/g))
  named.push(...all(await read("style.css"), /url\(\s*["']?([^"')]+)["']?\s*\)/g))
  named.push(...(await manifest()).icons.map(icon => icon.src))
  // The drawing puts these names together as it loads them.
  named.push(...ART.map(name => `assets/${name}.webp`))
  for (const name of await readdir(out)) {
    if (!name.endsWith(".js")) continue
    const script = await read(name)
    named.push(...all(script, /(assets\/[\w.-]+\.(?:mp4|webp))/g))
    named.push(...all(script, /["'`](\.\/[\w.-]+\.js)["'`]/g))
  }
  // An address on another site, such as the portal's, has no file here.
  const looked = named.filter(
    address =>
      !/^(mailto:|#)/.test(address) &&
      address !== "/portal" &&
      (address.startsWith(HOME) || !/^https?:/.test(address)),
  )
  const missing = looked.filter(address => !existsSync(join(out, file(address))))
  assert.deepEqual(missing, [])
  assert.ok(looked.length >= 20, `only ${looked.length} were looked at`)
})

test("nothing is inline, because the rules allow none", async () => {
  for (const page of PAGES) {
    const elements = tags(await read(page))
    const inline = elements.filter(
      element => /^<style\b/i.test(element) || /\s(style|on\w+)\s*=/i.test(element),
    )
    assert.deepEqual(inline, [], page)
    const written = elements.filter(
      element => /^<script\b/i.test(element) && !attribute(element, "src"),
    )
    for (const element of written)
      assert.equal(attribute(element, "type"), "application/ld+json", page)
  }
  const headers = await read("_headers")
  for (const rule of ["default-src 'none'", "script-src 'self'", "style-src 'self'"])
    assert.ok(headers.includes(rule), rule)
  assert.ok(!headers.includes("unsafe-"), "nothing unsafe is allowed")
})

// What a first visit doesn't load before the film. A new file counts unless someone adds it here.
const LATER = new Set([
  "assets/pact.mp4",
  "assets/pact-small.mp4",
  "assets/install.mp4", // fetched when the clip comes into view
  "assets/journey.webp", // lazy, and only in the plain version
  "assets/figtree-OFL.txt",
  "favicon.ico",
  "icon.png",
  "icon-192.png",
  "icon-512.png",
  "apple-touch-icon.png",
  "social.jpg",
  "manifest.webmanifest",
  "privacy.html",
  "404.html",
  "robots.txt",
  "sitemap.xml",
  "_headers",
])

test("what loads before the film weighs less than 900 KB", async t => {
  const sizes: { name: string; size: number }[] = []
  for (const entry of await readdir(out, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const path = join(entry.parentPath, entry.name)
    const name = relative(out, path)
    if (!LATER.has(name)) sizes.push({ name, size: (await stat(path)).size })
  }
  sizes.sort((a, b) => b.size - a.size)
  const sum = sizes.reduce((total, one) => total + one.size, 0)
  const largest = sizes.slice(0, 5).map(one => `${one.name} ${one.size}`)
  const said = `${sum} bytes; the largest: ${largest.join(", ")}`
  t.diagnostic(said)
  assert.ok(sum < 921_600, said)
})

/** Width and height as the JPEG's own frame header gives them (SOF0 or SOF2). */
function jpegSize(bytes: Buffer): [number, number] | null {
  let at = 2
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]
    if (marker === 0xc0 || marker === 0xc2)
      return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)]
    at += marker === 0xff ? 1 : 2 + bytes.readUInt16BE(at + 2)
  }
  return null
}

test("a shared link shows a title, a sentence and a picture", async () => {
  const html = await read("index.html")
  const title = html.match(/<title>(.*?)<\/title>/)?.[1] ?? ""
  const words = tag(html, "description") ?? ""
  assert.ok(/^Pact\b/.test(title) && title.length <= 60, title)
  assert.ok(words.length >= 70 && words.length <= 160, `the sentence has ${words.length} letters`)
  assert.match(words, /on Mac today/i, "it says where it runs now")
  for (const kind of ["og", "twitter"]) {
    assert.equal(tag(html, `${kind}:title`), title, kind)
    assert.equal(tag(html, `${kind}:description`), words, kind)
    assert.equal(tag(html, `${kind}:image`), tag(html, "og:image"), kind)
    assert.ok((tag(html, `${kind}:image:alt`) ?? "").length > 30, kind)
  }
  assert.equal(tag(html, "og:site_name"), "Pact")
  assert.equal(tag(html, "og:url"), HOME)
  assert.equal(html.match(/<link rel="canonical" href="([^"]*)"/)?.[1], HOME)
  assert.equal(tag(html, "twitter:card"), "summary_large_image")

  const address = tag(html, "og:image") ?? ""
  assert.ok(address.startsWith(HOME), `${address} isn't on the site`)
  const picture = await readFile(join(out, file(address)))
  assert.equal(tag(html, "og:image:type"), "image/jpeg")
  assert.equal(picture.readUInt16BE(0), 0xffd8, "it is a JPEG")
  assert.ok(picture.length < 300_000, "some chat apps drop a larger one")
  assert.deepEqual(jpegSize(picture), [1200, 630])
  assert.deepEqual([tag(html, "og:image:width"), tag(html, "og:image:height")], ["1200", "630"])
})

test("every icon has the size it says", async () => {
  const html = await read("index.html")
  const app = await manifest()
  assert.equal(app.name, "Pact")
  assert.equal(new URL(app.start_url, HOME).href, HOME)
  const linked = tags(html)
    .filter(element => /\srel="(icon|apple-touch-icon)"/.test(element))
    .map(element => ({
      src: attribute(element, "href") ?? "",
      sizes: attribute(element, "sizes"),
    }))
  const icons = [...linked, ...app.icons]
  assert.ok(icons.length >= 5, `only ${icons.length} icons`)
  for (const { src, sizes } of icons) {
    const bytes = await readFile(join(out, file(src)))
    // The .ico holds several sizes and says "any"; it only has to be there.
    if (!src.endsWith(".png")) continue
    assert.equal(bytes.toString("latin1", 1, 4), "PNG", src)
    const width = bytes.readUInt32BE(16)
    const height = bytes.readUInt32BE(20)
    assert.equal(width, height, src)
    if (sizes) assert.equal(`${width}x${height}`, sizes, src)
  }
  for (const wanted of ["192x192", "512x512"])
    assert.ok(
      app.icons.some(icon => icon.sizes === wanted),
      wanted,
    )
  // Browsers and chat apps also ask for this one without being told about it.
  assert.ok(existsSync(join(out, "favicon.ico")))
})

type Fact = Record<"@type" | "name" | "url" | "operatingSystem" | "description", string> & {
  offers?: unknown
}

test("search engines are let in, and told what this is", async () => {
  const html = await read("index.html")
  const robots = await read("robots.txt")
  assert.match(robots, /^User-agent: \*\nAllow: \/$/m)
  assert.ok(robots.includes(`Sitemap: ${HOME}sitemap.xml`))
  const listed = all(await read("sitemap.xml"), /<loc>(.*?)<\/loc>/g)
  assert.deepEqual(listed, [HOME, `${HOME}privacy`])
  for (const address of listed) assert.ok(existsSync(join(out, file(address))), address)
  const json = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1] ?? ""
  const { "@graph": facts } = JSON.parse(json) as { "@graph": Fact[] }
  const [site, app] = ["WebSite", "SoftwareApplication"].map(type =>
    facts.find(one => one["@type"] === type),
  )
  assert.deepEqual(
    [site?.name, site?.url, app?.name, app?.operatingSystem],
    ["Pact", HOME, "Pact", "macOS"],
  )
  assert.equal(app?.description, tag(html, "description"))
  assert.equal(app?.offers, undefined, "nothing can be bought or downloaded yet")
})

test("the browser's bars take the page's colour", async () => {
  // The source says light-dark(); the built sheet may spell it another way.
  const style = await readFile(fileURLToPath(new URL("../src/style.css", import.meta.url)), "utf8")
  const rows = [
    { name: "the home page has the top's colours", page: "index.html", colour: "--top" },
    { name: "the privacy page has the bottom's", page: "privacy.html", colour: "--bottom" },
    { name: "so has the page for a wrong address", page: "404.html", colour: "--bottom" },
  ]
  for (const row of rows) {
    const pair = style.match(new RegExp(`${row.colour}:\\s*light-dark\\((#\\w+),\\s*(#\\w+)\\)`))
    assert.ok(pair, `${row.colour} is in the style sheet`)
    const bars = [
      ...(await read(row.page)).matchAll(
        /<meta name="theme-color" media="\(prefers-color-scheme: (\w+)\)" content="([^"]*)"/g,
      ),
    ].map(one => [one[1], one[2]])
    assert.deepEqual(
      bars,
      [
        ["light", pair[1]],
        ["dark", pair[2]],
      ],
      row.name,
    )
  }
})

test("the note says what happens to an email", async () => {
  const note = (await read("privacy.html")).match(/<main[^>]*>(.*?)<\/main>/s)?.[1] ?? ""
  const words = note.replace(/<[^>]*>/g, "").replace(/\s+/g, " ")
  for (const about of [
    /email address and the day/,
    /Supabase/,
    /Cloudflare/,
    /send you news of Pact/,
    /@kaikoh\.io/,
  ])
    assert.match(words, about)
  const form = (await read("index.html")).match(/<form id="interest".*?<\/form>/s)?.[0] ?? ""
  assert.match(form, /<p>[^<]*<a href="privacy">Privacy<\/a><\/p>/)
})

test("the download is always the newest, and the portal is this deployment's", async () => {
  const html = await read("index.html")
  const links = [...html.matchAll(/<a\s[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gs)].map(one => ({
    to: one[1]!,
    words: one[2]!.replace(/<[^>]*>/g, "").trim(),
  }))
  const to = (words: string) => links.filter(link => link.words === words).map(link => link.to)
  // GitHub sends this address on to the newest release, so no version is written here.
  assert.deepEqual(to("Download for Mac"), ["https://github.com/kaikoh95/pact/releases/latest"])
  for (const link of links.filter(one => one.to.includes("github.com")))
    assert.doesNotMatch(link.to, /\d\.\d/, `${link.to} names a version`)
  // The portal is at /portal of wherever the site is served: the header's link and the step's are the same.
  assert.deepEqual(to("Portal"), ["/portal"])
  assert.deepEqual(to("Open the portal"), to("Portal"))
  assert.equal(to("Source on GitHub").length, 2, "in the Install section and at the foot")
})

const listed = async (folder: string) => (await readdir(folder, { recursive: true })).toSorted()
/** What a build left beside the folder it was asked for. */
const beside = async () =>
  (await readdir(tmpdir())).filter(name => name.startsWith(`${basename(out)}.`))

test("nothing from an earlier build stays", async () => {
  const whole = await listed(out)
  await writeFile(join(out, "old.html"), "old")
  await writeFile(join(out, "assets/old.webp"), "old")
  await build(out, undefined, STAND_IN)
  assert.deepEqual(await listed(out), whole)
  assert.deepEqual(await beside(), [])
  // A picture keeps its time, so a browser that has it isn't sent it again.
  const source = await stat(fileURLToPath(new URL("../public/assets/fire.webp", import.meta.url)))
  const copy = await stat(join(out, "assets/fire.webp"))
  assert.ok(Math.abs(copy.mtimeMs - source.mtimeMs) < 1, `${copy.mtimeMs} ${source.mtimeMs}`)
})

test("a build that fails leaves the one before", async t => {
  const from = await mkdtemp(join(tmpdir(), "pact-broken-"))
  t.after(() => rm(from, { recursive: true, force: true }))
  await mkdir(join(from, "public"))
  await mkdir(join(from, "src"))
  await writeFile(join(from, "public/new.txt"), "new")
  await writeFile(join(from, "src/main.ts"), "export const =")
  await writeFile(join(from, "src/early.ts"), "")
  await writeFile(join(from, "src/style.css"), "")
  const whole = await listed(out)
  const page = await read("index.html")
  await assert.rejects(build(out, from))
  assert.deepEqual(await listed(out), whole)
  assert.equal(await read("index.html"), page)
  assert.deepEqual(await beside(), [])
})

test("a build that can't be put in place keeps the old site", async t => {
  const rows = [
    { name: "the new one can't be moved in", failures: 1, kept: "in its place" },
    { name: "nor the old one put back", failures: 2, kept: "beside it" },
  ]
  for (const row of rows) {
    const home = await mkdtemp(join(tmpdir(), "pact-swap-"))
    t.after(() => rm(home, { recursive: true, force: true }))
    const to = join(home, "site")
    await mkdir(to)
    await writeFile(join(to, "index.html"), "the old one")
    // Only the move into place fails; everything else is the real file system.
    const real = fs.rename
    let left = row.failures
    const moves = t.mock.method(fs, "rename", async (from: string, into: string) => {
      if (into === to && left-- > 0) throw new Error("it wouldn't move")
      await real(from, into)
    })
    syncBuiltinESMExports()
    try {
      await assert.rejects(build(to), /it wouldn't move/, row.name)
    } finally {
      moves.mock.restore()
      syncBuiltinESMExports()
    }
    // The pages that still say what the old one said.
    const where: string[] = []
    for (const one of await fs.readdir(home, { recursive: true }))
      if (
        one.endsWith("index.html") &&
        (await fs.readFile(join(home, one), "utf8")) === "the old one"
      )
        where.push(one)
    assert.equal(where.length, 1, row.name)
    assert.equal(where[0] === join("site", "index.html"), row.kept === "in its place", row.name)
    if (row.kept === "in its place") assert.deepEqual(await fs.readdir(home), ["site"], row.name)
  }
})

test("what an interrupted build leaves is ignored by git", () => {
  const root = fileURLToPath(new URL("../..", import.meta.url))
  const left = "site/dist.build-Ab12Cd/next/main.js"
  const { status } = spawnSync("git", ["check-ignore", "--quiet", left], { cwd: root })
  assert.equal(status, 0, left)
})

test("every browser test file is run", async () => {
  const given = await readFile(new URL("../package.json", import.meta.url), "utf8")
  const { scripts } = JSON.parse(given) as { scripts: Record<string, string> }
  const named = scripts["test:browser"]?.split(" ") ?? []
  const files = (await readdir(new URL("browser", import.meta.url))).filter(name =>
    name.endsWith(".test.ts"),
  )
  assert.ok(files.length, "there are browser tests")
  assert.deepEqual(
    files.map(name => `test/browser/${name}`).filter(path => !named.includes(path)),
    [],
  )
})
