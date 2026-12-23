import assert from "node:assert/strict"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { test, type TestContext } from "node:test"
import type { Got, News, Use } from "../src/brains/brain.ts"
import { local } from "../src/brains/local.ts"
import { tools } from "../src/brief.ts"
import { after, localServer } from "./pretend-ai.ts"

function running(t: TestContext, url: string, wish: string, use: Use, model?: string) {
  let told!: (news: News) => void
  const next = () => new Promise<News>(done => { told = done })
  const first = next()
  const run = local({ servers: [{ name: "Ollama", url }] }).run({ job: "j", brief: "BRIEF", wish, ...(model && { model }), use, news: one => told(one) })
  after(t, () => run.stop())
  return { run, first, next }
}

test("look: what the servers on this Mac have, and nothing else waited for", async t => {
  const one = await localServer(t, ["llama", "nomic-embed-text"]), two = await localServer(t, ["qwen", "llama"])
  const silent = createServer(() => {})
  await new Promise<void>(done => silent.listen(0, "127.0.0.1", done))
  after(t, () => { silent.close(); silent.closeAllConnections() })
  const from = Date.now()
  const ai = await local({ servers: [{ name: "Ollama", url: one.url }, { name: "Stuck", url: `http://127.0.0.1:${(silent.address() as AddressInfo).port}` }, { name: "LM Studio", url: two.url }] }).look()
  assert.ok(Date.now() - from < 2000)
  assert.deepEqual(ai, { id: "local", name: "AI on this Mac", about: "Ollama and LM Studio", state: "ready", local: true, models: ["llama", "qwen"] })
})

test("look: with none there, it says where to get one", async () => {
  assert.deepEqual(await local({ servers: [{ name: "Ollama", url: "http://127.0.0.1:1" }] }).look(), {
    id: "local", name: "AI on this Mac", about: "Not on this Mac", state: "not here", local: true, get: "https://ollama.com/download",
  })
})

test("it gets the brief, the wish and Pact's tools, then each call and its answer, with a picture after it", async t => {
  const server = await localServer(t, ["llama"])
  const a = running(t, server.url, "picture", async () => ({ words: "Here.", window: "Window \"A\"", picture: "cGlj" }))
  await a.first
  const [asked, then] = server.requests
  assert.equal(asked.model, "llama")
  assert.deepEqual(asked.messages, [{ role: "system", content: "BRIEF" }, { role: "user", content: "picture" }])
  assert.deepEqual(asked.tools, tools.map(tool => ({ type: "function", function: { name: tool.name, description: tool.about, parameters: tool.takes } })))
  assert.deepEqual(then.messages.slice(3), [
    { role: "tool", tool_call_id: "c1", content: "Here.\n\nWindow \"A\"" },
    { role: "user", content: [{ type: "image_url", image_url: { url: "data:image/jpeg;base64,cGlj" } }] },
  ])
})

test("only the last two windows stay whole", async t => {
  const server = await localServer(t, ["llama"])
  let n = 0
  const got = (): Got => ({ words: `Answer ${++n}.`, window: `Window ${n}`, picture: `p${n}` })
  const a = running(t, server.url, "four", async () => got())
  await a.first
  const last = server.requests.at(-1).messages
  assert.deepEqual(last.filter((one: any) => one.role === "tool").map((one: any) => one.content), [
    "Answer 1.\n\nAn earlier window.", "Answer 2.\n\nAn earlier window.", "Answer 3.\n\nWindow 3", "Answer 4.\n\nWindow 4",
  ])
  assert.deepEqual(last.filter((one: any) => Array.isArray(one.content)).map((one: any) => one.content[0].image_url.url.slice(-2)), ["p3", "p4"])
})

test("the chosen model is asked, a call that isn't right is only answered, and an ended job ends the turn", async t => {
  const server = await localServer(t, ["llama", "qwen"])
  const asked: unknown[] = []
  const a = running(t, server.url, "garbled", async (tool, details) => { asked.push([tool, details]); return { words: "Pact couldn't read that." } }, "qwen")
  assert.deepEqual(await a.first, { is: "quiet", words: "Done." })
  assert.deepEqual(asked, [["shell", null]])
  assert.equal(server.requests[0].model, "qwen")

  let ended!: () => void
  const over = new Promise<void>(done => { ended = done })
  const before = server.requests.length
  const b = running(t, server.url, "call", async () => { ended(); return { words: "This job has ended.", ended: true } })
  await over
  await b.run.stop()
  assert.equal(server.requests.length, before + 1)
})

test("an answer in another form is broken, in one plain sentence", async t => {
  const server = await localServer(t, ["llama"])
  const got = await running(t, server.url, "strange", async () => ({ words: "" })).first
  assert.deepEqual(got, { is: "broken", words: "Ollama answered in a way Pact doesn't know." })
})
