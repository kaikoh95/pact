import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { request, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, test } from "node:test"
import { headerRules, serve } from "../serve.ts"

const SECRET = "kept out of reach"
let folder: string, server: Server, port: number, origin: string

before(async () => {
  folder = await mkdtemp(join(tmpdir(), "pact-serve-"))
  const files = {
    "site/_headers": "/*\n  X-Everywhere: yes\n",
    "site/index.html": "<h1>home</h1>",
    "site/404.html": "<h1>lost</h1>",
    "site/note.html": "<h1>note</h1>",
    "site/a/one.txt": "one",
    "secret.txt": SECRET,
    "site-other/secret.txt": SECRET,
  }
  await mkdir(join(folder, "site/a"), { recursive: true })
  await mkdir(join(folder, "site-other"))
  for (const [name, words] of Object.entries(files)) await writeFile(join(folder, name), words)
  server = await serve({ port: 0, root: join(folder, "site") })
  port = (server.address() as AddressInfo).port
  origin = `http://127.0.0.1:${port}`
})

after(async () => {
  server?.closeAllConnections()
  server?.close()
  await rm(folder, { recursive: true, force: true })
})

const get = (path: string, init: RequestInit = {}) =>
  fetch(origin + path, { redirect: "manual", ...init })

/** Asks for a path exactly as written, because fetch tidies paths. */
const raw = (path: string) =>
  new Promise<{ status: number; words: string }>((done, fail) => {
    request({ host: "127.0.0.1", port, path, timeout: 2000 }, response => {
      let words = ""
      response.setEncoding("utf8")
      response.on("data", part => (words += part))
      response.on("end", () => done({ status: response.statusCode ?? 0, words }))
    })
      .on("error", fail)
      .end()
  })

test("the headers file is read the way Cloudflare does", () => {
  const rules = headerRules("/*\n  A: b\n  C: d: e 'f'\n\n/a/*\n\tG: h\n")
  assert.equal(rules.length, 2)
  assert.deepEqual(
    rules.map(rule => rule.headers),
    [
      [
        ["A", "b"],
        ["C", "d: e 'f'"],
      ],
      [["G", "h"]],
    ],
  )
  const matches = [
    { name: "everything has /", rule: 0, path: "/", match: true },
    { name: "everything has /a/b", rule: 0, path: "/a/b", match: true },
    { name: "/a/* has /a/b", rule: 1, path: "/a/b", match: true },
    { name: "/a/* hasn't /", rule: 1, path: "/", match: false },
    { name: "/a/* hasn't /b/a/c", rule: 1, path: "/b/a/c", match: false },
  ]
  for (const row of matches)
    assert.equal(rules[row.rule]?.match.test(row.path), row.match, row.name)
  assert.deepEqual(
    headerRules("  A: b\n/x\n  C: d").map(rule => rule.headers),
    [[["C", "d"]]],
    "an indented line before any path",
  )
  assert.deepEqual(headerRules(""), [], "an empty text")
})

test("an address leaves out its .html", async () => {
  const rows = [
    { name: "the home page", path: "/", status: 200, type: "text/html", words: "home" },
    { name: "a page", path: "/note", status: 200, type: "text/html", words: "note" },
    { name: "a page by its file", path: "/note.html", status: 307, location: "/note" },
    { name: "the home page by its file", path: "/index.html", status: 307, location: "/" },
    { name: "a text file", path: "/a/one.txt", status: 200, type: "text/plain", words: "one" },
    { name: "no such page", path: "/nope", status: 404, type: "text/html", words: "lost" },
    { name: "a folder without a page", path: "/a/", status: 404, type: "text/html", words: "lost" },
  ]
  for (const row of rows) {
    const answer = await get(row.path)
    assert.equal(answer.status, row.status, row.name)
    assert.equal(answer.headers.get("location"), row.location ?? null, row.name)
    if (row.type) assert.ok(answer.headers.get("content-type")?.startsWith(row.type), row.name)
    const words = await answer.text()
    if (row.words) assert.ok(words.includes(row.words), row.name)
  }
})

test("nothing outside the folder is served", async () => {
  const paths = [
    "/../secret.txt",
    "/%2e%2e/secret.txt",
    "/..%2fsecret.txt",
    "/..%2fsite-other%2fsecret.txt",
    "/a/..%2f..%2fsecret.txt",
    "/_headers",
    "/%",
  ]
  for (const path of paths) {
    const { status, words } = await raw(path)
    assert.notEqual(status, 200, path)
    assert.ok(!words.includes(SECRET) && !words.includes("X-Everywhere"), path)
  }
})

test("a browser gets nothing twice", async () => {
  const first = await get("/a/one.txt")
  const tag = first.headers.get("etag") ?? ""
  await first.text()
  assert.ok(tag, "there is an etag")
  assert.equal(first.headers.get("cache-control"), "public, max-age=0, must-revalidate")
  const again = await get("/a/one.txt", { headers: { "if-none-match": tag } })
  assert.equal(again.status, 304)
  assert.equal(await again.text(), "")
})

test("the headers go on every page, and the form reaches the Worker", async () => {
  for (const path of ["/", "/nope"]) {
    const answer = await get(path)
    await answer.text()
    assert.equal(answer.headers.get("x-everywhere"), "yes", path)
  }
  const read = await get("/interest")
  await read.text()
  assert.equal(read.status, 405)
  const sent = await get("/interest", {
    method: "POST",
    body: new URLSearchParams({ email: "mum@example.com" }),
  })
  assert.equal(sent.status, 204)
})
