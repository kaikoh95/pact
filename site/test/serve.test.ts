import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises"
import { createServer, request, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, test, type TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { headerRules, preview, serve } from "../serve.ts"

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

test("a file that can't be opened doesn't stop the server", async () => {
  const file = join(folder, "site/shut.txt")
  await writeFile(file, "shut")
  await chmod(file, 0o000)
  const shut = await raw("/shut.txt")
  assert.equal(shut.status, 404)
  assert.ok(shut.words.includes("lost"), "answered as a missing file")
  assert.equal((await raw("/")).status, 200)
})

/** A promise, and the way to keep it. */
function held() {
  let release = () => {}
  const kept = new Promise<void>(done => (release = done))
  return { kept, release }
}

/** Stands in for the build: writes a small site that says `words`, and stops half-way while held. */
function maker() {
  const made = {
    words: "first",
    broken: false,
    hold: null as ReturnType<typeof held> | null,
    started: held(),
    outs: [] as string[],
    running: 0,
    most: 0,
    async make(out: string) {
      made.outs.push(out)
      made.most = Math.max(made.most, ++made.running)
      try {
        await mkdir(join(out, "assets"), { recursive: true })
        await writeFile(join(out, "_headers"), "/*\n  X-Everywhere: yes\n")
        await writeFile(join(out, "index.html"), `<h1>${made.words}</h1>`)
        made.started.release()
        await made.hold?.kept
        if (made.broken) throw new Error("the sources are broken")
        await writeFile(join(out, "style.css"), `/* ${made.words} */`)
        await writeFile(join(out, "assets/picture.webp"), `picture ${made.words}`)
      } finally {
        made.running--
      }
    },
  }
  return made
}

/** What the server answers for the page, its style sheet and a picture. */
async function look(server: Server) {
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const seen = []
  for (const path of ["/", "/style.css", "/assets/picture.webp"]) {
    const answer = await fetch(at + path)
    seen.push({
      path,
      status: answer.status,
      tag: answer.headers.get("etag"),
      words: await answer.text(),
    })
  }
  return seen
}

test("a page is whole while the site is made again", async t => {
  const logged = t.mock.method(console, "error", () => {})
  const made = maker()
  const site = await preview({ port: 0, make: out => made.make(out) })
  t.after(() => site.close())
  const first = await look(site.server)
  assert.deepEqual(
    first.map(one => [one.status, one.words]),
    [
      [200, "<h1>first</h1>"],
      [200, "/* first */"],
      [200, "picture first"],
    ],
  )

  made.words = "the second"
  made.hold = held()
  made.started = held()
  const moving = site.again()
  await made.started.kept
  assert.deepEqual(await look(site.server), first, "while the next is half made")
  made.hold.release()
  assert.equal(await moving, true)
  const second = await look(site.server)
  assert.deepEqual(
    second.map(one => [one.status, one.words]),
    [
      [200, "<h1>the second</h1>"],
      [200, "/* the second */"],
      [200, "picture the second"],
    ],
  )

  made.words = "never served"
  made.broken = true
  made.hold = null
  assert.equal(await site.again(), false)
  assert.deepEqual(await look(site.server), second, "after a build that fails")
  assert.equal(logged.mock.callCount(), 1)
  assert.equal(existsSync(made.outs[2] as string), false, "the failed folder is gone")

  await site.close()
  assert.equal(site.server.listening, false)
  assert.deepEqual(made.outs.filter(existsSync), [], "no folder is left")
})

test("changes during a build lead to one more, never two at once", async t => {
  const made = maker()
  const site = await preview({ port: 0, make: out => made.make(out) })
  t.after(() => site.close())
  made.hold = held()
  made.started = held()
  const running = site.again()
  await made.started.kept
  const after = [site.again(), site.again(), site.again()]
  made.hold.release()
  assert.deepEqual(await Promise.all([running, ...after]), [true, true, true, true])
  assert.equal(made.outs.length, 3, "the first, the one running and one more")
  assert.equal(made.most, 1)
})

test("one build behind is kept, never more", async t => {
  const made = maker()
  const site = await preview({ port: 0, make: out => made.make(out) })
  t.after(() => site.close())
  const there = () => made.outs.map(out => existsSync(out))
  await site.again()
  assert.deepEqual(there(), [true, true], "after the second build")
  await site.again()
  assert.deepEqual(there(), [false, true, true], "after the third")
  await site.close()
  assert.deepEqual(there(), [false, false, false], "after closing")
})

/** Starts serve.ts as the preview does, with a temporary folder of its own. */
async function run(t: TestContext, port: number) {
  const temp = await mkdtemp(join(tmpdir(), "pact-run-"))
  const child = spawn(process.execPath, [fileURLToPath(new URL("../serve.ts", import.meta.url))], {
    env: { ...process.env, PORT: String(port), TMPDIR: temp },
    stdio: ["ignore", "pipe", "pipe"],
  })
  const ended = new Promise<number | null>(done => child.once("close", done))
  t.after(async () => {
    child.kill("SIGKILL")
    await ended
    await rm(temp, { recursive: true, force: true })
  })
  let said = "",
    wrong = ""
  child.stderr.on("data", part => (wrong += part))
  // Where it says it is, or nothing if it ends without saying.
  const at = new Promise<string | null>(done => {
    child.stdout.on("data", part => {
      said += part
      const found = said.match(/Pact is at (http:\/\/127\.0\.0\.1:\d+)\n/)
      if (found) done(found[1] as string)
    })
    void ended.then(() => done(null))
  })
  return { child, at, ended, temp, wrong: () => wrong }
}

test(
  "run directly, it serves the site and cleans up when stopped",
  { timeout: 20_000 },
  async t => {
    for (const signal of ["SIGTERM", "SIGINT"] as const) {
      const { child, at, ended, temp, wrong } = await run(t, 0)
      const address = await at
      assert.ok(address, wrong())
      assert.notEqual(new URL(address).port, "4173")
      for (const path of ["/", "/main.js"]) {
        const answer: Response = await fetch(address + path)
        await answer.text()
        assert.equal(answer.status, 200, path)
      }
      child.kill(signal)
      assert.equal(await ended, 0, signal)
      assert.deepEqual(await readdir(temp), [], signal)
    }
  },
)

test("run directly, it listens where PORT says", { timeout: 20_000 }, async t => {
  const holder = createServer()
  await new Promise<void>(done => holder.listen(0, "127.0.0.1", done))
  t.after(() => void holder.close())
  const taken = (holder.address() as AddressInfo).port
  const { at, ended, temp, wrong } = await run(t, taken)
  const address = await at
  assert.equal(address, null, "it can't start on a port that is taken")
  assert.equal(await ended, 1)
  assert.ok(wrong().includes(`EADDRINUSE: address already in use 127.0.0.1:${taken}`), wrong())
  assert.deepEqual(await readdir(temp), [], "and it leaves nothing behind")
})
