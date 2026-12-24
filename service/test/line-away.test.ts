// The same line, for a window that isn't on the Mac: a wire that the test holds, and what a paired browser may do.
import assert from "node:assert/strict"
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { test, type TestContext } from "node:test"
import { askForFile, readFilePiece, FILE_PIECE } from "../../sealed/src/files.ts"
import { openFiles } from "../src/files.ts"
import { openDoor } from "../src/keys.ts"
import { openLine, type Handlers, type Wire } from "../src/line.ts"
import { reachOf } from "../src/reach.ts"
import { openViews } from "../src/views.ts"
import { FILM, inside, remake } from "./films.ts"

const FILM_SMALL = fileURLToPath(new URL("film-small.mp4", import.meta.url))
const settled = () => new Promise(done => setImmediate(done))

function away(t: TestContext, commands: Partial<Handlers> = {}) {
  const home = mkdtempSync(join(tmpdir(), "pact-away-"))
  const views = openViews(), files = openFiles()
  const line = openLine({ server: createServer(), door: openDoor(home, { now: Date.now }), views, files, commands })
  t.after(() => { views.close(); rmSync(home, { recursive: true, force: true }) })
  const heard: any[] = [], pieces: Uint8Array[] = []
  let behind = false, closed: number | undefined
  const wire: Wire = {
    send: text => { heard.push(JSON.parse(text)) },
    file: data => { pieces.push(data) },
    get behind() { return behind },
    close: code => { closed = code },
    enter: hello => (hello as { paired?: unknown } | null)?.paired === true ? { key: "" } : null,
    onmessage: () => {}, onfile: () => {}, ondrain: () => {}, onclose: () => {},
  }
  line.serve(wire, reachOf("mine"))
  const say = async (message: unknown) => { wire.onmessage(typeof message === "string" ? message : JSON.stringify(message)); await settled() }
  const change = async (name: string) => { views.changed(name); await settled() }
  return {
    home, views, files, line, wire, heard, pieces, say, change,
    closed: () => closed,
    fallBehind: () => { behind = true },
    catchUp: async () => { behind = false; wire.ondrain(); await settled() },
    welcomed: () => say({ hello: { paired: true } }),
  }
}

test("a paired browser is welcomed for being on a sealed line, and for nothing else", async t => {
  const a = away(t)
  await a.welcomed()
  assert.deepEqual(a.heard, [{ welcome: { key: "" } }])
  const b = away(t)
  await b.say({ hello: { code: "x" } })
  assert.deepEqual([b.heard, b.closed()], [[], 4401])
})

test("what stays at the Mac is refused in plain words, and never reaches what would do it", async t => {
  const done: string[] = []
  const a = away(t, { async show() { done.push("show") }, async door() { done.push("door"); return { address: "x" } }, async stop() { done.push("stop") } })
  await a.welcomed()
  await a.say({ id: 1, do: "show", with: { job: "j", what: "window" } })
  await a.say({ id: 2, do: "door", with: {} })
  await a.say({ id: 3, do: "stop", with: { job: "j" } })
  assert.deepEqual(done, ["show", "stop"])
  assert.deepEqual(a.heard.slice(1), [
    { id: 1, ok: true, got: null },
    { id: 2, ok: false, why: "You can do that only on your Mac." },
    { id: 3, ok: true, got: null },
  ])
})

test("a view that isn't in the table is as if there were no such thing", async t => {
  const a = away(t)
  a.views.provide("secrets", () => ({ all: "of them" }))
  await a.welcomed()
  await a.say({ watch: { secrets: 0 } })
  assert.deepEqual(a.heard.slice(1), [{ view: "secrets", v: 1, all: null }])
})

test("the words another browser waits with are in the view as at the Mac, also when it changes", async t => {
  const a = away(t)
  let list: string[] = []
  a.views.provide("browsers", () => ({ list, asks: [{ id: "1", name: "x", words: ["a", "b", "c"] }] }))
  await a.welcomed()
  await a.say({ watch: { browsers: 0 } })
  list = ["one"]
  await a.change("browsers")
  assert.equal(a.heard.length, 3)
  assert.ok("all" in a.heard[1] && "asks" in a.heard[1].all, JSON.stringify(a.heard[1]))
  assert.ok("set" in a.heard[2], "nothing is cut, so a change is told as a change")
})

test("changes don't pile up for a browser that is behind: it gets the whole view again when it is ready", async t => {
  const a = away(t)
  let n = 0
  a.views.provide("history", () => ({ n, long: "x".repeat(1000) }))
  await a.welcomed()
  await a.say({ watch: { history: 0 } })
  a.fallBehind()
  for (n = 1; n <= 50; n++) await a.change("history")
  assert.equal(a.heard.length, 2, "nothing is sent while it is behind")
  n = 50
  await a.catchUp()
  assert.equal(a.heard.length, 3)
  assert.equal(a.heard[2].all.n, 50)
  n = 51
  await a.change("history")
  assert.deepEqual(a.heard[3].set, [[["n"], 51]], "and after that only what changed")
})

test("a file's address works only for a browser that got it in a view, in the pieces it asks for", async t => {
  const a = away(t)
  const bytes = Uint8Array.from({ length: FILE_PIECE + 100 }, (_, i) => i % 251)
  writeFileSync(join(a.home, "shown.png"), bytes)
  writeFileSync(join(a.home, "other.png"), "not for it")
  const shown = a.files.address(join(a.home, "shown.png")), other = a.files.address(join(a.home, "other.png"))
  let picture: string | undefined
  a.views.provide("now", () => ({ jobs: picture ? [{ id: "j", picture }] : [], asks: [] }))
  await a.welcomed()
  await a.say({ watch: { now: 0 } })
  const get = async (address: string, piece: number) => {
    a.wire.onfile(askForFile(7, address, piece))
    await settled()
    return readFilePiece(a.pieces.at(-1)!)
  }
  assert.equal((await get(shown, 0)).total, undefined, "not before it was shown")
  picture = shown
  await a.change("now") // by a change, not only by a whole view
  const first = await get(shown, 0), second = await get(shown, 1)
  assert.deepEqual([first.id, first.total, first.type, first.bytes.length, second.bytes.length], [7, bytes.length, "image/png", FILE_PIECE, 100])
  assert.deepEqual(Buffer.concat([first.bytes, second.bytes]), Buffer.from(bytes))
  assert.equal((await get(shown, 2)).total, undefined)
  assert.equal((await get(other, 0)).total, undefined)
  assert.equal((await get("/file/../../etc/passwd", 0)).total, undefined)
  assert.equal(a.pieces.length, 6, "one answer to each, and nothing unasked")
})

test("nothing a browser sends makes the line's handler throw, and what was said is in no log", async t => {
  const a = away(t)
  const logged: string[] = []
  t.mock.method(console, "error", (...all: unknown[]) => void logged.push(all.join(" ")))
  a.views.provide("now", () => ({}))
  await a.welcomed()
  a.wire.send = () => { throw new TypeError("the card is 4242") }
  assert.doesNotThrow(() => a.wire.onmessage(JSON.stringify({ id: 1, do: "nothing", with: {} })))
  assert.doesNotThrow(() => a.wire.onmessage(JSON.stringify({ watch: { now: 0 } })))
  await settled()
  for (const junk of ["{", "null", '{"watch":{"__proto__":1}}', '{"id":1}']) assert.doesNotThrow(() => a.wire.onmessage(junk))
  assert.doesNotThrow(() => a.wire.onfile(new TextEncoder().encode("{")))
  await settled()
  assert.ok(logged.length >= 1 && logged.every(line => !line.includes("4242")), logged.join("\n"))
})

// ---------- Films, which a browser takes in pieces ----------

async function filming(t: TestContext) {
  const a = away(t)
  const film = join(a.home, "film.mp4")
  copyFileSync(FILM, film)
  const address = a.files.address(film)
  let url: string | undefined = address
  a.views.provide("now", () => ({ url }))
  await a.welcomed()
  /** One answer to one question about the film. */
  const ask = async (i: number, size: "about" | "full" | "small", o: { part?: number; stamp?: string; of?: string } = {}) => {
    const had = a.pieces.length
    a.wire.onfile(askForFile(9, o.of ?? address, i, { size, ...(o.part !== undefined && { part: o.part }), ...(o.stamp && { stamp: o.stamp }) }))
    while (a.pieces.length === had) await new Promise(done => setTimeout(done, 2))
    return readFilePiece(a.pieces.at(-1)!)
  }
  const whole = async (i: number, size: "full" | "small", stamp?: string) => {
    const parts = [(await ask(i, size, { stamp })).bytes]
    let total = (await ask(i, size, { stamp })).total!
    for (let part = 1, had = parts[0]!.length; had < total; part++) {
      const next = await ask(i, size, { part, stamp })
      parts.push(next.bytes)
      had += next.bytes.length
    }
    return Buffer.concat(parts)
  }
  const about = async () => {
    const found = await ask(0, "about")
    return JSON.parse(new TextDecoder().decode(found.bytes)) as { type: string; seconds: number; keys: number[]; stamp: string }
  }
  const show = async () => { await a.say({ watch: { now: 0 } }) }
  return { a, film, address, ask, whole, about, show, forget: () => (url = undefined) }
}

test("a film is told about, and cut into pieces, only for a browser that got its address in a view", async t => {
  const f = await filming(t)
  assert.equal((await f.ask(0, "about")).total, undefined, "not before it was shown")
  await f.show()
  const about = await f.about()
  assert.equal(about.keys.length, 20)
  assert.match(about.type, /^video\/mp4; codecs=/)
  const piece = await inside(await f.whole(4, "full", about.stamp))
  assert.equal(piece.pictures.length, 20)
  const first = await f.ask(4, "small", { stamp: about.stamp })
  assert.deepEqual([...first.bytes.subarray(0, 5)], [0, 0, 0, 1, 0x67])
  assert.equal((await f.ask(0, "about", { of: "/file/../../etc/passwd" })).total, undefined)
})

test("a long piece comes in parts, so that a tap doesn't wait behind it", async t => {
  const f = await filming(t)
  await f.show()
  const found = await f.ask(0, "about")
  for (const i of [0, 1]) assert.ok((await f.ask(i, "full")).bytes.length <= 32 * 1024)
  assert.ok(found.total! <= 32 * 1024)
  assert.equal((await f.ask(0, "full", { part: 1000 })).total, 0)
})

test("a film that was moved, replaced or isn't one is said plainly", async t => {
  const f = await filming(t)
  await f.show()
  const { stamp } = await f.about()
  const reason = async (i: number, size: "about" | "full", o: { stamp?: string } = {}) => {
    const found = await f.ask(i, size, o)
    return [found.total, found.type]
  }
  assert.deepEqual(await reason(99, "full"), [0, "broken"])
  await remake(f.film, { seconds: 4 })
  assert.deepEqual(await reason(2, "full", { stamp }), [0, "changed"])
  writeFileSync(f.film, "words")
  assert.deepEqual(await reason(0, "about"), [0, "broken"])
  rmSync(f.film)
  assert.deepEqual(await reason(0, "about"), [0, "gone"])
})

test("the small copy gives the first pictures when it is there and belongs, else the film does", async t => {
  const f = await filming(t)
  await f.show()
  const full = (await f.ask(1, "small")).bytes.length
  const small = join(f.a.home, "film small.mp4")
  await remake(small, { seconds: 2 }) // another film's: its fresh pictures are elsewhere
  assert.equal((await f.ask(1, "small")).bytes.length, full)
  copyFileSync(FILM_SMALL, small)
  assert.ok((await f.ask(1, "small")).bytes.length < full)
})

test("a window that comes back and missed nothing is still given its files", async t => {
  const a = away(t)
  writeFileSync(join(a.home, "shown.png"), "a picture")
  const shown = a.files.address(join(a.home, "shown.png"))
  a.views.provide("now", () => ({ picture: shown }))
  await a.welcomed()
  await a.say({ watch: { now: 0 } })
  const had = (a.heard[1] as { v: number }).v

  const pieces: Uint8Array[] = []
  const next: Wire = { ...a.wire, send: () => {}, file: data => void pieces.push(data), onmessage: () => {}, onfile: () => {}, ondrain: () => {}, onclose: () => {} }
  a.line.serve(next, reachOf("mine"))
  next.onmessage(JSON.stringify({ hello: { paired: true } }))
  next.onmessage(JSON.stringify({ watch: { now: had } }))
  next.onfile(askForFile(1, shown, 0))
  await settled()
  assert.equal(readFilePiece(pieces[0]!).total, 9)
})
