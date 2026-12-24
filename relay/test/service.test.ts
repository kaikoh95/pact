// Pact as it runs, a meeting point on this Mac, and a browser that isn't on the Mac: pairing from a window, the line, removal.
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { after, before, type TestContext } from "node:test"
import { WebSocket } from "ws"
import { open, pair, type Paired } from "../../sealed/src/browser.ts"
import { say, type Sealed } from "../../sealed/src/seal.ts"
import type { Hello, Views } from "../../service/src/contract.ts"
import { start } from "../../service/src/main.ts"
import { openWindow } from "../../service/test/scripted.ts"
import { liar } from "./liar.ts"
import { startLocal, type Local } from "./local.ts"
import { socketFor } from "./visit.ts"

const secret = "the-apps-own-secret-32-characters"
let local: Local
before(async () => { local = await startLocal() })
after(async () => { await local.stop(); local.remove() })

async function pact(t: TestContext, portal?: string) {
  const home = mkdtempSync(join(tmpdir(), "pact-service-"))
  const service = await start({ home, port: 0, secret, ...portal && { portal } })
  const window = await openWindow(service.address, service.code)
  t.after(async () => { window.close(); await service.close(); rmSync(home, { recursive: true, force: true }) })
  return { home, service, window }
}

/** A paired browser's window: the same words as any other, over the sealed line. */
function away(t: TestContext, paired: Paired, at: string) {
  const views: Record<string, any> = {}, answers = new Map<number, any>(), states: string[] = []
  const watchers = new Set<() => void>()
  const stir = () => { for (const look of [...watchers]) look() }
  let line: Sealed | undefined, ids = 0
  const patch = (view: any, set: [(string | number)[], unknown?][]) => {
    for (const [path, ...rest] of set) {
      if (!path.length) { view = rest[0]; continue }
      let at = view
      for (const key of path.slice(0, -1)) at = at[key]
      if (rest.length) at[path.at(-1)!] = rest[0]
      else if (Array.isArray(at)) at.splice(path.at(-1) as number, 1)
      else delete at[path.at(-1)!]
    }
    return view
  }
  const port = open(paired, {
    socket: socketFor(at),
    state: s => { states.push(s); stir() },
    ready(it) {
      line = it
      it.onmessage = (_, data) => {
        const told = JSON.parse(say(data))
        if (told.welcome) answers.set(0, told.welcome)
        else if (told.view) views[told.view] = "set" in told ? patch(views[told.view], told.set) : told.all
        else answers.set(told.id, told)
        stir()
      }
      it.send(0, JSON.stringify({ hello: { paired: true } } satisfies Hello))
    },
  })
  t.after(() => port.close())
  const until = (what: () => unknown) => new Promise<void>(done => {
    const look = () => { if (what()) { watchers.delete(look); done() } }
    watchers.add(look)
    look()
  })
  return {
    views, states, until,
    welcomed: () => until(() => answers.has(0)),
    watch: (...names: string[]) => line!.send(0, JSON.stringify({ watch: Object.fromEntries(names.map(name => [name, 0])) })),
    async ask(command: string, details: unknown) {
      const id = ++ids
      line!.send(0, JSON.stringify({ id, do: command, with: details }))
      await until(() => answers.has(id))
      return answers.get(id) as { ok: boolean; got?: any; why?: string }
    },
  }
}

/** A window on the Mac asks for a code, a browser scans it, and the words are compared and answered in that window. */
async function scan(window: Awaited<ReturnType<typeof openWindow>>, at: string, yes = true) {
  const { code } = await window.ask("code", { what: "mine" })
  assert.ok(code.startsWith(`${at}/#pair=`), "the portal's address, with the code after #")
  let words: number[] = []
  const done = pair(at, code.split("#pair=")[1]!, { name: "Safari on iPhone" }, { socket: socketFor(at), words: three => { words = three } })
  done.catch(() => {})
  const asked = (await window.view("browsers", view => view!.asks?.length)).asks![0]!
  await window.ask("pair", { id: asked.id, yes })
  return { done, asked, words: () => words }
}

test("without a portal's address nothing is asked of any, and the page has nothing to offer", async t => {
  const { home, window } = await pact(t)
  await assert.rejects(window.ask("code", { what: "mine" }), /Not in this version yet/)
  assert.ok(!existsSync(join(home, "portal.json")), "no keys are made for a meeting point there isn't")
})

test("a phone is paired from a window on the Mac, sees what it may, and is out the moment it is removed", async t => {
  const { window } = await pact(t, local.at)
  await window.ask("me", { name: "Ana" })
  const { done, asked, words } = await scan(window, local.at)
  const { words: list } = await import("../../sealed/src/words.ts")
  assert.deepEqual(asked.words, words().map(i => list[i]), "both show the same three words")
  assert.equal(asked.name, "Safari on iPhone")
  const phone = away(t, await done, local.at)
  await phone.welcomed()
  const listed = await window.view("browsers", view => view!.list[0]?.here)
  assert.deepEqual([listed!.list.length, listed!.list[0]!.name, listed!.list[0]!.what, listed!.asks], [1, "Safari on iPhone", "mine", []])

  phone.watch("me", "browsers", "settings")
  await phone.until(() => phone.views.me && phone.views.browsers)
  assert.deepEqual([(phone.views.me as Views["me"]).name, phone.views.me.you], ["Ana", "mine"])
  assert.deepEqual(phone.views.browsers.asks, [], "a browser of one's own is shown who waits, as the Mac's window is")
  assert.equal((await phone.ask("door", {})).why, "You can do that only on your Mac.")
  assert.equal((await phone.ask("switch", { which: "see" })).why, "You can do that only on your Mac.")
  assert.equal((await phone.ask("code", { what: "mine" })).ok, true, "another device can be added from a paired browser")
  assert.equal((await phone.ask("settings", { theme: "dark" })).ok, true)
  assert.equal((await window.view("settings", settings => settings.theme === "dark")).theme, "dark")

  await window.ask("browser", { id: listed!.list[0]!.id, end: true })
  await phone.until(() => phone.states.includes("removed"))
  assert.deepEqual((await window.view("browsers", view => !view!.list.length))!.list, [])
})

test("only your own browsers for now, and a no lets nothing in", async t => {
  const { window } = await pact(t, local.at)
  await assert.rejects(window.ask("code", { what: "second", cents: -1, name: "Mia" }), /couldn't use that/)
  await assert.rejects(window.ask("code", { what: "friend", job: "j", may: "control", minutes: 5 }), /That job has ended/) // a friend comes into a job that is going
  await assert.rejects(window.ask("pair", { id: 5, yes: true } as never), /couldn't use that/)
  await assert.rejects(window.ask("browser", { id: "x", end: false } as never), /couldn't use that/)
  const { done } = await scan(window, local.at, false)
  await assert.rejects(done, /said no/)
  assert.deepEqual((await window.view("browsers"))!.list, [])
})

test("when the hands say the Mac is awake again, the line to the meeting point is looked at", async t => {
  const relay = await liar()
  t.after(() => relay.close())
  const { service, window } = await pact(t, relay.at)
  const hands = new WebSocket(`${service.address.replace("http", "ws")}/hand`)
  hands.on("error", () => {})
  t.after(() => hands.terminate())
  await new Promise(done => hands.on("open", done))
  hands.send(JSON.stringify({ hello: { secret, mac: "A Mac", system: "26.0" } }))
  await window.view("me", me => me.mac.hands)
  await relay.until(() => relay.greetings.length)
  const before = relay.pings()
  hands.send(JSON.stringify({ told: "awake", awake: true, locked: false }))
  await relay.until(() => relay.pings() > before)
})
