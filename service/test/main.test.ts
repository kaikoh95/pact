import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createServer, request } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { WebSocket } from "ws"
import { Sorry } from "../src/line.ts"
import { forPerson, start } from "../src/main.ts"

const secret = "the-apps-own-secret-32-characters"

function folder(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pact-main-"))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  return home
}
async function starting(t: TestContext, o: Partial<Parameters<typeof start>[0]> = {}) {
  const home = o.home ?? folder(t)
  const pages = join(folder(t), "dist")
  mkdirSync(join(pages, "assets"), { recursive: true })
  writeFileSync(join(pages, "index.html"), "<p>app")
  writeFileSync(join(pages, "stage.html"), "<p>stage")
  writeFileSync(join(pages, "assets", "a-1.js"), "1")
  writeFileSync(join(pages, "secret.txt"), "not an asset")
  const service = await start({ port: 0, pages, secret, ...o, home })
  t.after(() => service.close())
  return { ...service, home, pages }
}

function get(address: string, path: string, headers: Record<string, string> = {}, method = "GET") {
  return new Promise<{ status: number; headers: Record<string, unknown>; text: string }>((done, fail) => {
    const to = new URL(address)
    request({ host: to.hostname, port: to.port, path, method, headers }, response => {
      let text = ""
      response.on("data", data => { text += data }).on("end", () => done({ status: response.statusCode!, headers: response.headers, text }))
    }).on("error", fail).end()
  })
}

async function window_(t: TestContext, address: string, hello: unknown) {
  const socket = new WebSocket(address.replace("http", "ws") + "/line", { headers: { origin: address } })
  t.after(() => socket.terminate())
  const heard: any[] = []
  let next: (() => void) | undefined
  socket.on("message", data => { heard.push(JSON.parse(String(data))); next?.() })
  const closed = new Promise<number>(done => { socket.on("close", done) })
  await new Promise<void>((done, fail) => { socket.on("open", () => done()); socket.on("error", fail) })
  socket.send(JSON.stringify({ hello }))
  const hear = async () => { while (!heard.length) await new Promise<void>(done => { next = done }); return heard.shift() }
  return { socket, closed, heard, hear, say: (message: unknown) => socket.send(JSON.stringify(message)) }
}

test("every page address opens, the layer at /stage, and every answer has strict headers", async t => {
  const { address } = await starting(t)
  assert.match(address, /^http:\/\/127\.0\.0\.1:\d+$/)
  for (const [path, text] of [["/", "<p>app"], ["/history", "<p>app"], ["/job/abc?x=1", "<p>app"], ["/stage", "<p>stage"], ["/assets/a-1.js", "1"]]) {
    const got = await get(address, path!)
    assert.deepEqual([got.status, got.text], [200, text], path)
  }
  for (const path of ["/", "/assets/a-1.js", "/assets/none.js", "/file/none"]) {
    const { headers } = await get(address, path)
    const rules = String(headers["content-security-policy"])
    assert.match(rules, /default-src 'none'/)
    assert.ok(rules.includes(`connect-src 'self' ws://127.0.0.1:${new URL(address).port}`), rules)
    assert.doesNotMatch(rules, /unsafe|\*/)
    assert.equal(headers["x-content-type-options"], "nosniff")
    assert.equal(headers["referrer-policy"], "no-referrer")
    assert.equal(headers["permissions-policy"], "camera=(), microphone=(self), geolocation=()") // for a call, and for Pact's own pages only
    assert.equal(headers["set-cookie"], undefined)
  }
  for (const path of ["/assets/..%2fsecret.txt", "/assets/../secret.txt", "/assets/%2e%2e%2fsecret.txt", "/assets/", "/assets/none.js", "/assets/%"]) {
    const got = await get(address, path)
    assert.ok(!got.text.includes("not an asset"), path)
    assert.ok([200, 404].includes(got.status), path)
  }
  assert.equal((await get(address, "/", {}, "POST")).status, 405)
  assert.equal((await get(address, "/", { host: "evil.example" })).status, 403)
  assert.equal((await get(address, "/", { origin: "http://evil.example" })).status, 403)
})

test("pages that aren't built are said in plain words", async t => {
  const { address } = await starting(t, { pages: join(folder(t), "none") })
  const got = await get(address, "/")
  assert.equal(got.status, 503)
  assert.match(got.text, /haven't been built/)
})

test("the code from start lets one window in, which sees the person and can change them", async t => {
  const { address, code } = await starting(t)
  const a = await window_(t, address, { code })
  const { welcome } = await a.hear()
  assert.equal(await (await window_(t, address, { code })).closed, 4401)
  const b = await window_(t, address, { code: secret })
  await b.hear()
  a.say({ watch: { me: 0, limits: 0, settings: 0, likes: 0, now: 0, history: 0, recipes: 0, ais: 0, stage: 0 } })
  const views: Record<string, any> = {}
  for (let i = 0; i < 9; i++) { const told = await a.hear(); views[told.view] = told.all }
  assert.equal(views.me.setUp, "avatar")
  assert.deepEqual(views.now, { jobs: [], asks: [] })
  b.say({ watch: { me: 0 } })
  await b.hear()
  b.say({ id: 1, do: "me", with: { name: "Ana" } })
  const patch = await a.hear()
  assert.deepEqual([patch.view, patch.set], ["me", [[["name"], "Ana"]]])
  a.say({ id: 2, do: "forget", with: { job: "x" } })
  assert.deepEqual(await a.hear(), { id: 2, ok: false, why: "Pact doesn't know that job." })
  a.say({ id: 3, do: "door", with: {} })
  const { got } = await a.hear()
  assert.ok(got.address.startsWith(address + "/#code="))
  const c = await window_(t, address, { code: got.address.split("#code=")[1] })
  assert.ok((await c.hear()).welcome)
  assert.equal(await (await window_(t, address, { key: "made-up" })).closed, 4401)
  assert.ok(welcome.key)
})

test("after a restart a window's key still works, its code doesn't, and it gets the views whole", async t => {
  const first = await starting(t)
  const a = await window_(t, first.address, { code: first.code })
  const { welcome } = await a.hear()
  a.say({ watch: { me: 0 } })
  const { v } = await a.hear()
  await first.close()
  await first.close()
  await a.closed
  const again = await starting(t, { home: first.home })
  assert.equal(await (await window_(t, again.address, { code: first.code })).closed, 4401)
  const b = await window_(t, again.address, { key: welcome.key })
  await b.hear()
  b.say({ watch: { me: v } })
  assert.ok((await b.hear()).all)
})

test("This Mac is measured while it is looked at, and its folders are the owner's only", async t => {
  const { address, code, home } = await starting(t)
  const a = await window_(t, address, { code })
  await a.hear()
  a.say({ watch: { machine: 0 } })
  const told = await a.hear()
  assert.ok(told.all.memory.total > 0)
  for (const dir of [home, join(home, "recordings"), join(home, "files")]) assert.equal(statSync(dir).mode & 0o777, 0o700, dir)
  for (const file of ["keys.json", "record.sqlite", "private.sqlite", "kept.json", "running.lock"]) assert.equal(statSync(join(home, file)).mode & 0o777, 0o600, file)
  const next = await a.hear()
  assert.equal(next.view, "machine")
  assert.ok(next.set)
})

test("a taken port gets a free one, and a second service on the same folder is refused", async t => {
  const other = createServer()
  await new Promise<void>(done => other.listen(0, "127.0.0.1", done))
  t.after(() => other.close())
  const taken = (other.address() as AddressInfo).port
  const { address, home, pages } = await starting(t, { port: taken })
  assert.notEqual(new URL(address).port, String(taken))
  await assert.rejects(start({ home, pages, port: 0 }).then(second => second.close()), /already running/)
})

function run(t: TestContext, args: string[], home: string) {
  const child = spawn(process.execPath, [fileURLToPath(new URL("../src/main.ts", import.meta.url)), ...args], { env: { ...process.env, PACT_HOME: home }, timeout: 20_000 })
  t.after(() => child.kill("SIGKILL"))
  let out = "", errors = ""
  child.stderr.on("data", data => { errors += data })
  const ready = new Promise<{ address: string; code: string }>((done, fail) => {
    child.stdout.on("data", data => { out += data; if (out.includes("\n")) done(JSON.parse(out.split("\n")[0]!).ready) })
    child.on("close", () => fail(new Error(errors)))
  })
  const ended = new Promise<number | null>(done => child.on("close", done))
  return { child, ready, ended, said: () => out + errors }
}

test("run by hand it says where it is in one line, and ends cleanly when told to", async t => {
  const { child, ready, ended, said } = run(t, [], folder(t))
  const { address, code } = await ready
  assert.ok(code.length > 20)
  assert.ok([200, 503].includes((await get(address, "/")).status))
  child.kill("SIGTERM")
  assert.equal(await ended, 0)
  assert.equal(said().trim().split("\n").length, 1, said())
})

test("run by the app it takes the app's secret, and never outlives it", async t => {
  const { child, ready, ended, said } = run(t, ["--app"], folder(t))
  child.stdin.write(JSON.stringify({ secret }) + "\n")
  const { address } = await ready
  const hands = new WebSocket(address.replace("http", "ws") + "/hand")
  t.after(() => hands.terminate())
  await new Promise<void>(done => hands.on("open", () => done()))
  const asked = new Promise<any>(done => hands.on("message", data => done(JSON.parse(String(data)))))
  hands.send(JSON.stringify({ hello: { secret, mac: "A Mac", system: "26.0" } }))
  assert.equal((await asked).do, "switches")
  child.stdin.end()
  assert.equal(await ended, 0)
  assert.ok(!said().includes(secret))
})

test("run by the app without a secret it stops and says why", async t => {
  const { child, ready, ended } = run(t, ["--app"], folder(t))
  child.stdin.end("not json\n")
  await assert.rejects(ready, /secret/)
  assert.equal(await ended, 1)
})

test("closing doesn't wait for a window that has stopped answering", async t => {
  const service = await starting(t)
  const silent = await window_(t, service.address, { code: service.code })
  await silent.hear()
  silent.socket.pause()
  const began = Date.now()
  await service.close()
  assert.ok(Date.now() - began < 3000, `${Date.now() - began} ms`)
})

test("a second Pact run on the same folder says one is running, and nothing else", async t => {
  const home = folder(t)
  await run(t, [], home).ready
  const second = run(t, [], home)
  await assert.rejects(second.ready, /^Error: Pact is already running on this Mac\.\n$/)
})

// The app shows the person what this says on its output, and nothing else that goes wrong.
test("run by the app, a start that fails says why to the person only when the sentence is meant for them", async t => {
  const told = async (home: string) => {
    const { child, ready, ended, said } = run(t, ["--app"], home)
    ready.catch(() => {})
    child.stdin.write(JSON.stringify({ secret }) + "\n")
    assert.equal(await ended, 1, said())
    let out = ""
    for (const line of said().split("\n")) if (line.startsWith("{")) out = (JSON.parse(line) as { sorry: string }).sorry
    return out
  }
  const damaged = folder(t)
  writeFileSync(join(damaged, "keys.json"), "half a fi")
  assert.equal(await told(damaged), "Pact's keys can't be read. Restore keys.json in Pact's folder from a backup.")

  const kept = folder(t)
  writeFileSync(join(kept, "kept.json"), "{}")
  assert.equal(await told(kept), "Pact's kept copy, kept.json in its folder, can't be read. Restore it from a backup.")

  const taken = folder(t)
  await run(t, [], taken).ready
  assert.equal(await told(taken), "Pact is already running on this Mac.")

  const other = folder(t)
  writeFileSync(join(other, "record.sqlite"), "x")
  assert.match(await told(other), /^Pact's keys are missing/)
})

test("a full disk is said to the person, and what else goes wrong is not", () => {
  const full = "This Mac's disk is full. Make some room, then try again."
  assert.equal(forPerson(Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" })), full)
  assert.equal(forPerson(new Error("database or disk is full")), full)
  assert.equal(forPerson(new Sorry("Something for them.")), "Something for them.")
  assert.equal(forPerson(new TypeError("x is undefined")), undefined)
  assert.equal(forPerson("words"), undefined)
})
