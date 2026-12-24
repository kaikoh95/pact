import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { EventEmitter, once } from "node:events"
import fs, { existsSync } from "node:fs"
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, rmdir, writeFile } from "node:fs/promises"
import { createServer, request, type Server } from "node:http"
import { syncBuiltinESMExports } from "node:module"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { basename, join, sep } from "node:path"
import { after, before, test, type TestContext } from "node:test"
import { setImmediate, setTimeout as pause } from "node:timers/promises"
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
    "site/film.mp4": "0123456789",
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

/** A folder for one test's builds. */
const scratch = () => mkdtemp(join(tmpdir(), "pact-builds-"))

/** A preview that builds in a folder of its own, closed and cleared when the test ends. */
async function start(t: TestContext, make: (out: string) => Promise<void>) {
  const builds = await scratch()
  const site = await preview({ port: 0, make, builds, watching: [] })
  t.after(async () => {
    await site.close()
    await rm(builds, { recursive: true, force: true })
  })
  return site
}

test("a page is whole while the site is made again", async t => {
  const logged = t.mock.method(console, "error", () => {})
  const made = maker()
  const site = await start(t, out => made.make(out))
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
  const site = await start(t, out => made.make(out))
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
  const site = await start(t, out => made.make(out))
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
  const builds = await scratch()
  const child = spawn(process.execPath, [fileURLToPath(new URL("../serve.ts", import.meta.url))], {
    env: { ...process.env, PORT: String(port), PACT_PREVIEW: builds },
    stdio: ["ignore", "pipe", "pipe"],
  })
  const ended = new Promise<number | null>(done => child.once("close", done))
  t.after(async () => {
    child.kill("SIGKILL")
    await ended
    await rm(builds, { recursive: true, force: true })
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
  return { child, at, ended, builds, wrong: () => wrong }
}

test(
  "run directly, it serves the site and cleans up when stopped",
  { timeout: 20_000 },
  async t => {
    for (const signal of ["SIGTERM", "SIGINT"] as const) {
      const { child, at, ended, builds, wrong } = await run(t, 0)
      const address = await at
      assert.ok(address, wrong())
      assert.notEqual(new URL(address).port, "4173")
      for (const path of ["/", "/main.js"]) {
        const answer: Response = await fetch(address + path)
        await answer.text()
        assert.equal(answer.status, 200, path)
      }
      // A save in the checkout while this runs adds a build, so there may be more than one.
      assert.ok((await readdir(builds)).length >= 1, "its build is in the folder it was given")
      child.kill(signal)
      assert.equal(await ended, 0, signal)
      assert.deepEqual(await readdir(builds), [], signal)
    }
  },
)

test("run directly, it listens where PORT says", { timeout: 20_000 }, async t => {
  const holder = createServer()
  await new Promise<void>(done => holder.listen(0, "127.0.0.1", done))
  t.after(() => void holder.close())
  const taken = (holder.address() as AddressInfo).port
  const { at, ended, builds, wrong } = await run(t, taken)
  const address = await at
  assert.equal(address, null, "it can't start on a port that is taken")
  assert.equal(await ended, 1)
  assert.ok(wrong().includes(`EADDRINUSE: address already in use 127.0.0.1:${taken}`), wrong())
  assert.deepEqual(await readdir(builds), [], "and it leaves nothing behind")
})

test("a folder that can't be removed doesn't stop the server", async t => {
  const logged = t.mock.method(console, "error", () => {})
  const made = maker()
  const builds = await scratch()
  let locked = ""
  const site = await preview({
    port: 0,
    builds,
    watching: [],
    make: async out => {
      await made.make(out)
      if (locked) return
      locked = join(out, "locked")
      await mkdir(locked)
      await writeFile(join(locked, "file"), "held")
      await chmod(locked, 0o500)
    },
  })
  t.after(async () => {
    await site.close()
    await chmod(locked, 0o700).catch(() => {})
    await rm(builds, { recursive: true, force: true })
  })
  assert.equal(await site.again(), true)
  assert.equal(await site.again(), true, "the move that removes the first folder")
  assert.equal((await look(site.server))[0]?.status, 200)
  assert.equal(logged.mock.callCount(), 1, "and it says so")
})

test("the preview's builds aren't kept in the system's temporary folder", async t => {
  const usual = fileURLToPath(new URL("../.preview", import.meta.url))
  const had = existsSync(usual)
  // Only an empty folder is taken away, so a running preview's is left alone.
  t.after(() => (had ? undefined : rmdir(usual).catch(() => {})))
  let given = ""
  // It writes nothing, so there is no site and the preview doesn't start.
  const make = async (out: string) => void (given = out)
  await assert.rejects(preview({ port: 0, make, watching: [] }))
  assert.ok(given.startsWith(usual + sep), given)
  assert.equal(existsSync(given), false)
})

test("starting clears what a preview that is gone left, and nothing else", async t => {
  const gone = spawn(process.execPath, ["--version"], { stdio: "ignore" })
  await new Promise(done => gone.once("close", done))
  const builds = await scratch()
  const made = maker()
  const running = `build-${process.pid}-inUse1`
  // Someone's own folder, which only starts like a build's.
  const notes = `build-${gone.pid}-my-notes`
  for (const name of [
    `build-${gone.pid}-old123`,
    `build-${gone.pid}-old123.build-half12`,
    running,
    notes,
  ])
    await mkdir(join(builds, name))
  await writeFile(join(builds, "notes.txt"), "not a build")
  const site = await preview({ port: 0, builds, watching: [], make: out => made.make(out) })
  t.after(async () => {
    await site.close()
    await rm(builds, { recursive: true, force: true })
  })
  const own = basename(made.outs[0] as string)
  const others = [running, notes, "notes.txt"]
  assert.deepEqual((await readdir(builds)).toSorted(), [own, ...others].toSorted())
  await site.close()
  assert.deepEqual((await readdir(builds)).toSorted(), others.toSorted())
})

test("a part of a file can be asked for", async () => {
  const whole = "0123456789"
  const tag = (await get("/film.mp4", { method: "HEAD" })).headers.get("etag") ?? ""
  type Row = {
    name: string
    headers: Record<string, string>
    status: number
    words: string
    range: string | null
  }
  const part = (name: string, range: string, words: string, at: string): Row => ({
    name,
    headers: { range },
    status: 206,
    words,
    range: `bytes ${at}/10`,
  })
  const all = (name: string, headers: Record<string, string>): Row => ({
    name,
    headers,
    status: 200,
    words: whole,
    range: null,
  })
  const never = (name: string, range: string): Row => ({
    name,
    headers: { range },
    status: 416,
    words: "",
    range: "bytes */10",
  })
  const rows: Row[] = [
    part("the first two", "bytes=0-1", "01", "0-1"),
    part("from the sixth on", "bytes=5-", "56789", "5-9"),
    part("the last three", "bytes=-3", "789", "7-9"),
    part("an end past the end", "bytes=8-99", "89", "8-9"),
    part("more from the end than there is", "bytes=-99", whole, "0-9"),
    never("a start past the end", "bytes=10-"),
    never("none from the end", "bytes=-0"),
    all("no Range", {}),
    all("several ranges", { range: "bytes=0-1,3-4" }),
    all("not a range", { range: "bytes=abc" }),
    all("no numbers", { range: "bytes=-" }),
    all("an end before the start", { range: "bytes=5-2" }),
    all("another unit", { range: "lines=0-1" }),
    all("If-Range with another ETag", { range: "bytes=0-1", "if-range": '"other"' }),
    {
      ...part("If-Range with this ETag", "bytes=0-1", "01", "0-1"),
      headers: { range: "bytes=0-1", "if-range": tag },
    },
  ]
  for (const row of rows)
    for (const method of ["GET", "HEAD"]) {
      const answer = await get("/film.mp4", { method, headers: row.headers })
      const name = `${method}, ${row.name}`
      // A range is for GET alone: a HEAD is told about the whole file.
      const want = method === "GET" ? row : all(row.name, row.headers)
      assert.equal(answer.status, want.status, name)
      assert.equal(answer.headers.get("content-range"), want.range, name)
      assert.equal(answer.headers.get("accept-ranges"), "bytes", name)
      assert.equal(answer.headers.get("content-length"), String(want.words.length), name)
      if (want.status === 206) assert.equal(answer.headers.get("content-type"), "video/mp4", name)
      assert.equal(await answer.text(), method === "GET" ? want.words : "", name)
    }
})

test("a part of a page that isn't there is the whole answer", async () => {
  const answer = await get("/nope", { headers: { range: "bytes=0-1" } })
  assert.equal(answer.status, 404)
  assert.equal(answer.headers.get("content-range"), null)
  assert.equal(await answer.text(), "<h1>lost</h1>")
})

test("a client that goes away closes the file", { timeout: 10_000 }, async t => {
  await writeFile(join(folder, "site/big.mp4"), Buffer.alloc(20 * 1024 * 1024))
  // Only watches: each file is still opened for real.
  const real = fs.createReadStream
  const opened: fs.ReadStream[] = []
  const reads = t.mock.method(fs, "createReadStream", (...given: Parameters<typeof real>) => {
    const stream = real(...given)
    opened.push(stream)
    return stream
  })
  syncBuiltinESMExports()
  t.after(() => {
    reads.mock.restore()
    syncBuiltinESMExports()
    for (const stream of opened) stream.destroy()
  })
  const rows: { name: string; headers: Record<string, string> }[] = [
    { name: "the whole film", headers: {} },
    { name: "a part, as Safari asks", headers: { range: "bytes=0-" } },
  ]
  for (const { name, headers } of rows) {
    opened.length = 0
    let gone: Promise<unknown> | undefined
    server.once("request", (_, response) => (gone = once(response, "close")))
    await new Promise<void>((done, fail) => {
      const asked = request({ host: "127.0.0.1", port, path: "/big.mp4", headers }, answer => {
        answer.once("data", () => {
          asked.destroy()
          done()
        })
      })
      asked.on("error", fail).end()
    })
    await gone
    assert.equal(opened.length, 1, name)
    assert.equal(opened[0]?.destroyed, true, `${name}: the file is let go`)
  }
  assert.equal((await raw("/")).status, 200)
})

test("a save while it is stopping starts no build", async t => {
  const made = maker()
  const builds = await scratch()
  const site = await preview({ port: 0, builds, watching: [], make: out => made.make(out) })
  t.after(async () => {
    await site.close()
    await rm(builds, { recursive: true, force: true })
  })
  made.hold = held()
  made.started = held()
  const moving = site.again()
  await made.started.kept
  const closing = site.close()
  // By now it has stopped listening and waits for the build.
  await new Promise(done => site.server.once("close", done))
  await setImmediate()
  const late = site.again()
  made.hold.release()
  await Promise.all([moving, closing])
  assert.equal(await late, false)
  assert.equal(made.outs.length, 2, "nothing more was built")
  assert.deepEqual(await readdir(builds), [])
})

test("stopped during the first build, it takes it along", { timeout: 20_000 }, async t => {
  const { child, ended, builds, wrong } = await run(t, 0)
  while (child.exitCode === null && !(await readdir(builds)).length) await setImmediate()
  child.kill("SIGTERM")
  assert.equal(await ended, 0, wrong())
  assert.deepEqual(await readdir(builds), [])
})

test("a build already waiting when it starts to close is skipped", async t => {
  const made = maker()
  const builds = await scratch()
  const site = await preview({ port: 0, builds, watching: [], make: out => made.make(out) })
  t.after(async () => {
    await site.close()
    await rm(builds, { recursive: true, force: true })
  })
  made.hold = held()
  made.started = held()
  const moving = site.again()
  await made.started.kept
  const queued = site.again()
  const closing = site.close()
  made.hold.release()
  await Promise.all([moving, closing])
  assert.equal(await queued, false)
  assert.equal(made.outs.length, 2, "two builds in all")
  assert.deepEqual(await readdir(builds), [])
})

test("a saved file leads to one more build", { timeout: 5000 }, async t => {
  const builds = await scratch()
  const sources = await scratch()
  const words = join(sources, "deeper/words.txt")
  await mkdir(join(sources, "deeper"))
  await writeFile(words, "as it was")
  // Only watches: each watcher is real, and its closing is noted.
  const real = fs.watch
  const closed: { mock: { callCount(): number } }[] = []
  const watches = t.mock.method(fs, "watch", (...given: Parameters<typeof real>) => {
    const watcher = real(...given)
    closed.push(t.mock.method(watcher, "close"))
    return watcher
  })
  syncBuiltinESMExports()
  const made = maker()
  const site = await preview({
    port: 0,
    builds,
    watching: [sources],
    make: async out => {
      made.words = await readFile(words, "utf8")
      await made.make(out)
    },
  })
  t.after(async () => {
    watches.mock.restore()
    syncBuiltinESMExports()
    await site.close()
    await rm(builds, { recursive: true, force: true })
    await rm(sources, { recursive: true, force: true })
  })
  const served = async () => (await look(site.server))[0]?.words
  assert.equal(await served(), "<h1>as it was</h1>")

  await writeFile(words, "saved once")
  await writeFile(words, "saved twice")
  // macOS may start reporting only after those two, so it is saved again every 200 ms or so.
  // Ends when the new words are served, or when the test's time is up.
  for (let look = 1; !t.signal.aborted && (await served()) !== "<h1>saved twice</h1>"; look++) {
    await pause(20)
    if (look % 10 === 0) await writeFile(words, "saved twice")
  }
  assert.equal(await served(), "<h1>saved twice</h1>")

  await site.close()
  assert.deepEqual(
    closed.map(one => one.mock.callCount()),
    [1],
    "it stops watching",
  )
})

/** Stands in for fs.watch: nothing is watched, and what was asked for is noted. */
function standIn(t: TestContext) {
  const asked: { folder: string; options: unknown; watcher: EventEmitter }[] = []
  const watches = t.mock.method(fs, "watch", (folder: string, options: unknown) => {
    const watcher = Object.assign(new EventEmitter(), { close() {} })
    asked.push({ folder, options, watcher })
    return watcher as unknown as fs.FSWatcher
  })
  syncBuiltinESMExports()
  t.after(() => {
    watches.mock.restore()
    syncBuiltinESMExports()
  })
  return asked
}

test("it watches the sources unless told otherwise", async t => {
  const asked = standIn(t)
  const made = maker()
  const builds = await scratch()
  const site = await preview({ port: 0, builds, make: out => made.make(out) })
  t.after(async () => {
    await site.close()
    await rm(builds, { recursive: true, force: true })
  })
  assert.deepEqual(
    asked.map(one => [one.folder, one.options]),
    ["../src", "../public"].map(folder => [
      fileURLToPath(new URL(folder, import.meta.url)),
      { recursive: true },
    ]),
  )
})

test("a watcher that fails is said, and the server carries on", async t => {
  const logged = t.mock.method(console, "error", () => {})
  const asked = standIn(t)
  const made = maker()
  const builds = await scratch()
  const site = await preview({
    port: 0,
    builds,
    watching: [builds],
    make: out => made.make(out),
  })
  t.after(async () => {
    await site.close()
    await rm(builds, { recursive: true, force: true })
  })
  asked[0]?.watcher.emit("error", new Error("the folder went"))
  assert.equal(logged.mock.callCount(), 1)
  const line = logged.mock.calls[0]?.arguments.join(" ") ?? ""
  for (const words of ["the folder went", "no longer seen", "start the preview again"])
    assert.ok(line.includes(words), line)
  assert.ok(!line.includes("\n"), line)
  assert.equal((await look(site.server))[0]?.status, 200)
})

test("a save during the first build isn't missed", { timeout: 5000 }, async t => {
  const builds = await scratch()
  const sources = await scratch()
  const words = join(sources, "words.txt")
  await writeFile(words, "as it was")
  // Only listens in: each watcher is real, and what it hears is noted.
  const real = fs.watch
  const watcherHas = { heard: false }
  const watches = t.mock.method(fs, "watch", (...given: Parameters<typeof real>) => {
    const watcher = real(...given)
    watcher.on("change", () => (watcherHas.heard = true))
    return watcher
  })
  syncBuiltinESMExports()
  const made = maker()
  made.hold = held()
  const starting = preview({
    port: 0,
    builds,
    watching: [sources],
    make: async out => {
      made.words = await readFile(words, "utf8")
      await made.make(out)
    },
  })
  t.after(async () => {
    watches.mock.restore()
    syncBuiltinESMExports()
    made.hold?.release()
    await (await starting).close()
    await rm(builds, { recursive: true, force: true })
    await rm(sources, { recursive: true, force: true })
  })
  await made.started.kept // the first build has read the words
  // Saved while the first build is held, and again until the watcher has heard something. It is
  // always saved first: macOS can report the writing from before the watch began.
  await writeFile(words, "saved meanwhile")
  for (let look = 1; !t.signal.aborted && !watcherHas.heard; look++) {
    await pause(20)
    if (look % 10 === 0) await writeFile(words, "saved meanwhile")
  }
  // Long enough for the rebuild to have been asked for (60 ms), with the first build still held.
  await pause(150)
  made.hold.release()
  made.hold = null
  const site = await starting
  const served = async () => (await look(site.server))[0]?.words
  while (!t.signal.aborted && (await served()) !== "<h1>saved meanwhile</h1>") await pause(20)
  assert.equal(await served(), "<h1>saved meanwhile</h1>")
  assert.equal(made.most, 1, "never two builds at once")
})

test("a folder that can't be watched fails the start, with nothing left open", async t => {
  const builds = await scratch()
  t.after(() => rm(builds, { recursive: true, force: true }))
  const real = fs.watch
  const closed: { mock: { callCount(): number } }[] = []
  const watches = t.mock.method(fs, "watch", (...given: Parameters<typeof real>) => {
    const watcher = real(...given)
    closed.push(t.mock.method(watcher, "close"))
    return watcher
  })
  syncBuiltinESMExports()
  t.after(() => {
    watches.mock.restore()
    syncBuiltinESMExports()
  })
  const made = maker()
  const watching = [builds, "/no/such/folder"]
  await assert.rejects(
    preview({ port: 0, builds, watching, make: out => made.make(out) }),
    /ENOENT/,
  )
  assert.deepEqual(
    closed.map(one => one.mock.callCount()),
    [1],
    "the one that had started is closed",
  )
  assert.deepEqual(await readdir(builds), [])
})
