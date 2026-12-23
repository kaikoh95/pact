import assert from "node:assert/strict"
import { createServer } from "node:http"
import { after, before, beforeEach, test } from "node:test"
import worker from "../worker.js"

const HOME = "https://pact.example"
let list, kept, answers, tries, room

// Stands in for the database, over a real connection.
before(async () => {
  list = createServer(async (request, response) => {
    let body = ""
    for await (const part of request) body += part
    kept.push({ path: request.url, key: request.headers.apikey, body: JSON.parse(body) })
    response.writeHead(answers).end()
  })
  await new Promise(done => list.listen(0, "127.0.0.1", done))
})
after(() => list.close())
beforeEach(() => { kept = []; answers = 204; tries = []; room = true })

const env = () => ({
  SUPABASE_URL: `http://127.0.0.1:${list.address().port}`, SUPABASE_KEY: "public",
  LIMIT: { limit: async ({ key }) => (tries.push(key), { success: room }) },
  ASSETS: { fetch: async () => new Response("the 404 page", { status: 404 }) },
})
const send = (fields, headers = {}, more = env()) => worker.fetch(new Request(`${HOME}/interest`, {
  method: "POST", body: new URLSearchParams(fields), headers: { "sec-fetch-site": "same-origin", "cf-connecting-ip": "192.0.2.7", ...headers },
}), more)

test("an email goes on the list, and nothing else does", async () => {
  const answer = await send({ email: " mum@example.com ", website: "", name: "Mum" })
  assert.equal(answer.status, 204)
  assert.equal(answer.headers.get("cache-control"), "no-store")
  assert.deepEqual(kept, [{ path: "/rest/v1/rpc/pact_interest", key: "public", body: { p_email: "mum@example.com" } }])
  assert.deepEqual(tries, ["192.0.2.7"])
})

test("without scripts, the browser goes back to a thank you", async () => {
  const answer = await send({ email: "mum@example.com" }, { "sec-fetch-mode": "navigate" })
  assert.equal(answer.status, 303)
  assert.equal(answer.headers.get("location"), "/#thanks")
  assert.equal(kept.length, 1)
  const wrong = await send({ email: "mum" }, { "sec-fetch-mode": "navigate" })
  assert.equal(wrong.status, 400)
  assert.match(await wrong.text(), /go back and try again/)
})

test("anything that isn't an email is turned away", async () => {
  for (const email of ["", "mum", "mum@example", "a b@example.com", "mum@example.com\nbcc@example.com", `${"m".repeat(250)}@example.com`]) assert.equal((await send({ email })).status, 400, email)
  assert.equal((await send({})).status, 400)
  const odd = await worker.fetch(new Request(`${HOME}/interest`, { method: "POST", body: "{}", headers: { "content-type": "application/json" } }), env())
  assert.equal(odd.status, 400)
  assert.equal((await send({ email: "mum@example.com", more: "x".repeat(5000) })).status, 413)
  assert.deepEqual(kept, [])
})

test("a robot that fills the hidden box is thanked and forgotten", async () => {
  assert.equal((await send({ email: "robot@example.com", website: "https://robot.example" })).status, 204)
  assert.deepEqual(kept, [])
})

test("another site can't use the form, and too many tries have to wait", async () => {
  assert.equal((await send({ email: "mum@example.com" }, { "sec-fetch-site": "cross-site" })).status, 403)
  room = false
  assert.equal((await send({ email: "mum@example.com" })).status, 429)
  assert.deepEqual(kept, [])
})

test("if the list can't take it, it says so", async () => {
  answers = 500
  assert.equal((await send({ email: "mum@example.com" })).status, 503)
  answers = 429
  assert.equal((await send({ email: "mum@example.com" })).status, 503)
  const { SUPABASE_URL, ...without } = env()
  assert.equal((await send({ email: "mum@example.com" }, {}, without)).status, 503, "not connected yet")
  assert.equal((await send({ email: "mum@example.com" }, {}, { ...env(), SUPABASE_URL: "http://127.0.0.1:1" })).status, 503)
})

test("everything else is not found", async () => {
  const answer = await worker.fetch(new Request(`${HOME}/nothing`), env())
  assert.equal(answer.status, 404)
  const read = await worker.fetch(new Request(`${HOME}/interest`), env())
  assert.equal(read.status, 405)
  assert.equal(read.headers.get("allow"), "POST")
})
