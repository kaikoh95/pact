// The same line, for a window that isn't on the Mac: a wire that the test holds, and what a paired browser may do.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { askForFile, readFilePiece, FILE_PIECE } from "../../sealed/src/files.ts"
import { openFiles } from "../src/files.ts"
import { openDoor } from "../src/keys.ts"
import { openLine, type Handlers, type Wire } from "../src/line.ts"
import { reachOf } from "../src/reach.ts"
import { openViews } from "../src/views.ts"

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
    home, views, files, wire, heard, pieces, say, change,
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

test("what it may not do is refused in plain words, and never reaches what would do it", async t => {
  const done: string[] = []
  const a = away(t, { async show() { done.push("show") }, async door() { done.push("door"); return { address: "x" } }, async stop() { done.push("stop") } })
  await a.welcomed()
  await a.say({ id: 1, do: "show", with: { job: "j", what: "window" } })
  await a.say({ id: 2, do: "door", with: {} })
  await a.say({ id: 3, do: "stop", with: { job: "j" } })
  assert.deepEqual(done, ["stop"])
  assert.deepEqual(a.heard.slice(1), [
    { id: 1, ok: false, why: "You can do that only on your Mac." },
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

test("the words another browser waits with are cut from the view, also when it changes", async t => {
  const a = away(t)
  let list: string[] = []
  a.views.provide("browsers", () => ({ list, asks: [{ id: "1", name: "x", words: ["a", "b", "c"] }] }))
  await a.welcomed()
  await a.say({ watch: { browsers: 0 } })
  list = ["one"]
  await a.change("browsers")
  assert.equal(a.heard.length, 3)
  for (const told of a.heard.slice(1)) assert.ok("all" in told && !("asks" in told.all), JSON.stringify(told))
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
