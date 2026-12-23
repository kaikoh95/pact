import assert from "node:assert/strict"
import { request } from "node:http"
import { test, type TestContext } from "node:test"
import type { Got, Use } from "../src/brains/brain.ts"
import { tools } from "../src/brief.ts"
import { openMcp } from "../src/mcp.ts"

type Sent = { method?: string; headers?: Record<string, string>; body?: unknown; path?: string }
const post = (url: string, token: string | undefined, { method = "POST", headers = {}, body }: Sent = {}) =>
  new Promise<{ status: number; type: string; text: string }>((done, fail) => {
    const sending = request(url, { method, agent: false, headers: { "content-type": "application/json", ...(token !== undefined && { authorization: `Bearer ${token}` }), ...headers } }, response => {
      let text = ""
      response.setEncoding("utf8")
      response.on("data", part => { text += part })
      response.on("end", () => done({ status: response.statusCode!, type: String(response.headers["content-type"] ?? ""), text }))
      response.on("error", fail)
    })
    sending.on("error", fail)
    sending.end(body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body))
  })

const rpc = (method: string, params?: unknown, id: number | undefined = 1) => ({ jsonrpc: "2.0", ...(id !== undefined && { id }), method, ...(params !== undefined && { params }) })
const answer = (text: string) => JSON.parse(text.split("\n").find(line => line.startsWith("data: "))!.slice(6))

async function server(t: TestContext, use: Use = async () => ({ words: "Done." }), every?: number) {
  const mcp = openMcp({ every })
  const run = await mcp.add(use)
  t.after(() => run.end())
  return { mcp, ...run }
}

test("it speaks the three versions, lists Pact's tools and nothing else, and answers a ping", async t => {
  const s = await server(t)
  assert.match(s.url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
  for (const version of ["2025-03-26", "2025-06-18", "2025-11-25"]) {
    const got = await post(s.url, s.token, { body: rpc("initialize", { protocolVersion: version }) })
    assert.equal(JSON.parse(got.text).result.protocolVersion, version)
  }
  const newer = await post(s.url, s.token, { body: rpc("initialize", { protocolVersion: "2099-01-01" }) })
  assert.equal(JSON.parse(newer.text).result.protocolVersion, "2025-11-25")
  const listed = JSON.parse((await post(s.url, s.token, { body: rpc("tools/list") })).text).result.tools
  assert.deepEqual(listed.map((one: any) => one.name), tools.map(one => one.name))
  assert.deepEqual(listed[0].inputSchema, tools[0]!.takes)
  // without this, Claude Code puts a long window in a file instead of showing it
  for (const one of listed) assert.equal(one._meta["anthropic/maxResultSizeChars"], 200_000)
  assert.deepEqual(JSON.parse((await post(s.url, s.token, { body: rpc("ping") })).text).result, {})
  assert.equal((await post(s.url, s.token, { body: { jsonrpc: "2.0", method: "notifications/initialized" } })).status, 202)
  assert.equal(JSON.parse((await post(s.url, s.token, { body: rpc("resources/list") })).text).error.code, -32601)
})

test("only a POST with the run's token, its own host, no origin and at most 1 MB", async t => {
  let calls = 0
  const s = await server(t, async () => { calls++; return { words: "Done." } })
  const body = rpc("tools/call", { name: "look", arguments: {} })
  const status = async (token: string | undefined, sent: Sent) => (await post(s.url, token, { body, ...sent })).status
  assert.equal(await status(undefined, {}), 401)
  assert.equal(await status("wrong", {}), 401)
  assert.equal(await status(s.token, { method: "GET", body: undefined }), 405)
  assert.equal(await status(s.token, { method: "DELETE", body: undefined }), 405)
  assert.equal(await status(s.token, { headers: { origin: "http://127.0.0.1" } }), 403)
  assert.equal(await status(s.token, { headers: { origin: "null" } }), 403)
  assert.equal(await status(s.token, { headers: { host: "evil.example" } }), 403)
  assert.equal(await status(s.token, { headers: { host: s.url.slice(7, -4).replace("127.0.0.1", "localhost") } }), 403)
  assert.equal(await status(s.token, { body: "x".repeat(1_100_000) }), 413)
  assert.equal(await status(s.token, { body: "not json" }), 400)
  assert.equal(calls, 0)
})

test("a call is answered as an event stream: Pact's words, the window, the picture", async t => {
  const got: Got = { words: "Pressed.", window: "Window \"Shop\"", picture: "cGljdHVyZQ==" }
  let asked: unknown
  const s = await server(t, async (tool, details) => { asked = [tool, details]; return got })
  const sent = await post(s.url, s.token, { body: rpc("tools/call", { name: "press", arguments: { number: 1, say: "Pressing" } }, 7) })
  assert.equal(sent.type, "text/event-stream")
  assert.deepEqual(asked, ["press", { number: 1, say: "Pressing" }])
  assert.equal(answer(sent.text).id, 7)
  assert.deepEqual(answer(sent.text).result.content, [
    { type: "text", text: "Pressed." }, { type: "text", text: "Window \"Shop\"" }, { type: "image", data: "cGljdHVyZQ==", mimeType: "image/jpeg" },
  ])
})

test("when Pact has nothing to say of its own, no empty block is sent", async t => {
  const s = await server(t, async () => ({ words: "", window: "Window \"Shop\"" }))
  const sent = await post(s.url, s.token, { body: rpc("tools/call", { name: "look", arguments: {} }) })
  assert.deepEqual(answer(sent.text).result.content, [{ type: "text", text: "Window \"Shop\"" }])
})

test("a call that waits gets a comment now and then, and its signal is cut when the line closes", async t => {
  let signal!: AbortSignal, started!: () => void
  const running = new Promise<void>(done => { started = done })
  const s = await server(t, (_tool, _details, given) => { signal = given; started(); return new Promise(() => {}) }, 5)
  const sending = request(s.url, { method: "POST", agent: false, headers: { authorization: `Bearer ${s.token}` } })
  sending.on("error", () => {})
  const comment = new Promise<string>(done => sending.on("response", response => response.once("data", data => done(String(data)))))
  sending.end(JSON.stringify(rpc("tools/call", { name: "look", arguments: {} })))
  await running
  assert.match(await comment, /^: /)
  assert.equal(signal.aborted, false)
  const aborted = new Promise(done => signal.addEventListener("abort", done))
  sending.destroy()
  await aborted
})

test("after end() the token opens nothing and open calls end; the next run gets a server again", async t => {
  let signal!: AbortSignal, started!: () => void
  const running = new Promise<void>(done => { started = done })
  const mcp = openMcp()
  const first = await mcp.add((_tool, _details, given) => { signal = given; started(); return new Promise(() => {}) })
  const second = await mcp.add(async () => ({ words: "Still here." }))
  t.after(() => second.end())
  assert.equal(first.url, second.url)
  assert.notEqual(first.token, second.token)
  const open = post(first.url, first.token, { body: rpc("tools/call", { name: "look", arguments: {} }) }).catch(() => undefined)
  await running
  first.end()
  assert.equal(signal.aborted, true)
  await open
  assert.equal((await post(first.url, first.token, { body: rpc("ping") })).status, 401)
  second.end()
  await assert.rejects(post(second.url, second.token, { body: rpc("ping") }), /ECONNREFUSED|ECONNRESET/)
  const third = await mcp.add(async () => ({ words: "Back." }))
  t.after(() => third.end())
  assert.equal((await post(third.url, third.token, { body: rpc("ping") })).status, 200)
})
