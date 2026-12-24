// A browser that stops reading, a Mac that does, and a slow network: nothing piles up, and it all catches up.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { after, before, type TestContext } from "node:test"
import { open, pair } from "../../sealed/src/browser.ts"
import { askForFile, readFilePiece } from "../../sealed/src/files.ts"
import { WINDOW, say, type Sealed } from "../../sealed/src/seal.ts"
import { openBrowsers } from "../../service/src/browsers.ts"
import { openFiles } from "../../service/src/files.ts"
import type { Hands } from "../../service/src/hands.ts"
import { openDoor } from "../../service/src/keys.ts"
import { openLine } from "../../service/src/line.ts"
import { openViews } from "../../service/src/views.ts"
import { startLocal, type Local } from "./local.ts"
import { nobody } from "./nobody.ts"
import { narrow } from "./narrow.ts"
import { socketFor } from "./visit.ts"

let local: Local, network: Awaited<ReturnType<typeof narrow>>
before(async () => {
  network = await narrow()
  local = await startLocal({ portal: network.at })
  network.lead(local.at)
})
after(async () => { network.close(); await local.stop(); local.remove() })

const FRAMING = 1.15 // the seal, the WebSocket and the line's number add a little to what was said

/** The Mac's side as the service puts it together, and one paired browser with its line open. */
async function world(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pact-narrow-"))
  const views = openViews(), files = openFiles(), said: number[] = []
  const hands = { onTold: () => () => {} } as unknown as Hands
  const browsers = openBrowsers({ ...nobody, home, at: network.at, now: Date.now, views, hands })
  const line = openLine({ server: createServer(), door: openDoor(home, { now: Date.now }), views, files, commands: { ...browsers.handlers, async say({ words }) { said.push(words.length) } } })
  browsers.join(line)
  let history = { n: 0, long: "", picture: "" }
  views.provide("history", () => history)

  const { code } = await browsers.handlers.code!({ what: "mine" })
  const done = pair(network.at, code.split("#pair=")[1]!, { name: "Phone" }, { socket: socketFor(network.at), words: () => {} })
  const watch = views.watch("browsers", 0, (_, view) => {
    const ask = (view as { asks: { id: string }[] }).asks[0]
    if (ask) void browsers.handlers.pair!({ id: ask.id, yes: true })
  })
  const paired = await done
  watch()

  const got: any[] = [], pieces: Uint8Array[] = [], states: string[] = [], watchers = new Set<() => void>()
  const stir = () => { for (const look of [...watchers]) look() }
  let sealed: Sealed | undefined
  const port = open(paired, {
    socket: socketFor(network.at),
    state: s => { states.push(s); stir() },
    ready(it) {
      sealed = it
      it.onmessage = (kind, data) => {
        if (kind === 1) pieces.push(data.slice())
        else got.push(JSON.parse(say(data)))
        stir()
      }
      it.send(0, JSON.stringify({ hello: { paired: true } }))
    },
  })
  t.after(() => { port.close(); browsers.close(); line.close(); views.close(); network.slow(Infinity); rmSync(home, { recursive: true, force: true }) })
  const until = (what: () => unknown) => new Promise<void>(resolve => {
    const look = () => { if (what()) { watchers.delete(look); resolve() } }
    watchers.add(look)
    look()
  })
  await until(() => got.length)
  return {
    home, views, files, got, pieces, states, said, until, port,
    line: () => sealed!,
    set(next: Partial<typeof history>) { history = { ...history, ...next }; views.changed("history") },
    watch: () => sealed!.send(0, JSON.stringify({ watch: { history: 0 } })),
    /** The number in the view as the browser has it, after applying what it was sent. */
    number: () => got.filter(m => m.view === "history").reduce((n, m) => "all" in m ? m.all.n : (m.set.find((s: any) => s[0][0] === "n")?.[1] ?? n), -1),
  }
}
const turn = () => new Promise(done => setImmediate(done))

test("a browser that stops reading: no more than the set amount is sent its way, and then it gets the view as it is", async t => {
  const w = await world(t)
  writeFileSync(join(w.home, "big.bin"), new Uint8Array(3 * 1024 * 1024))
  const picture = w.files.address(join(w.home, "big.bin"))
  w.set({ picture })
  w.watch()
  await w.until(() => w.number() === 0)
  network.stop("browser", "them", true)
  const before = network.passed.mac.meeting
  for (let n = 1; n <= 100; n++) {
    w.set({ n, long: String(n).repeat(100_000) }) // 200 to 300 KB each time
    await turn()
  }
  const sent = network.passed.mac.meeting - before
  assert.ok(sent < (WINDOW + 400_000) * FRAMING, `${sent} bytes went towards a browser that takes nothing`)
  const had = w.got.length
  network.stop("browser", "them", false)
  await w.until(() => w.number() === 100)
  assert.ok(w.got.length - had < 12, `${w.got.length - had} messages for 100 changes`)
  assert.deepEqual(w.states, ["here"])
})

test("a Mac that stops reading: the browser sends no more than the set amount, and then all of it arrives", async t => {
  const w = await world(t)
  w.line().piece = 4096 // in small pieces, as during a call: the meeting point and the Mac need to be told nothing
  network.stop("mac", "them", true)
  const before = network.passed.browser.meeting
  for (let id = 1; id <= 30; id++) w.line().send(0, JSON.stringify({ id, do: "say", with: { job: "j", words: "w".repeat(200_000) } }))
  await new Promise(done => setTimeout(done, 300)) // silence is what is measured
  const sent = network.passed.browser.meeting - before
  assert.ok(sent < (WINDOW + 100_000) * FRAMING, `${sent} bytes went towards a Mac that takes nothing`)
  network.stop("mac", "them", false)
  await w.until(() => w.got.filter(m => m.id).length === 30)
  assert.equal(w.said.length, 30)
})

test("at 1 Mbit the views stay current, a file arrives beside them, and the line isn't taken for dead", async t => {
  const w = await world(t)
  writeFileSync(join(w.home, "shot.png"), new Uint8Array(100_000))
  const picture = w.files.address(join(w.home, "shot.png"))
  w.set({ picture, long: "x".repeat(150_000) })
  network.slow(125_000)
  w.watch()
  await w.until(() => w.number() === 0)
  const started = Date.now()
  let n = 0
  for (; n < 20; n++) {
    w.set({ n: n + 1, long: String(n % 10).repeat(150_000) }) // far more than the network can carry
    w.port.check()
    await new Promise(done => setTimeout(done, 100))
  }
  w.line().send(1, askForFile(1, picture, 0))
  await w.until(() => w.pieces.length && w.number() === n)
  assert.equal(readFilePiece(w.pieces[0]!).bytes.length, 100_000)
  assert.deepEqual(w.states, ["here"])
  t.diagnostic(`caught up ${((Date.now() - started) / 1000).toFixed(1)} s after the first of 20 changes, with ${w.got.filter(m => m.view === "history").length} views sent`)
})
