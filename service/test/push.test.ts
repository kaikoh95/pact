// "Pact needs you". Nothing leaves this Mac: the push service here is a pretend one on it.
import assert from "node:assert/strict"
import { createPublicKey, verify } from "node:crypto"
import { createServer, type IncomingHttpHeaders } from "node:http"
import type { AddressInfo } from "node:net"
import test, { type TestContext } from "node:test"
import { newPushKeys, openNotices, pushAllowed, wake, type Subscriber } from "../src/push.ts"

async function pretend(t: TestContext, status: () => number = () => 201) {
  const got: { path: string; headers: IncomingHttpHeaders; body: string }[] = []
  const server = createServer((request, response) => {
    let body = ""
    request.on("data", part => (body += part)).on("end", () => {
      got.push({ path: request.url!, headers: request.headers, body })
      response.writeHead(status(), { location: "/elsewhere" }).end()
    })
  })
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  t.after(() => new Promise(done => server.close(done)))
  return { at: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, got }
}

test("a notice is an empty body, signed with this browser's own key, and says nothing but where it is from", async t => {
  const service = await pretend(t), keys = newPushKeys(), now = Date.now()
  assert.equal(await wake(`${service.at}/abc`, keys, { contact: "https://portal.example", now }), "sent")
  const { headers, body } = service.got[0]!
  assert.equal(body, "")
  assert.equal(headers["content-length"], "0")
  assert.deepEqual([headers.ttl, headers.urgency, headers.topic], ["600", "high", "pact"])
  const [, jwt, key] = /^vapid t=(.+), k=(.+)$/.exec(headers.authorization!)!
  assert.equal(key, keys.public)
  const [head, claims, signature] = jwt!.split("."), raw = Buffer.from(key!, "base64url")
  const read = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString())
  assert.deepEqual(read(head!), { typ: "JWT", alg: "ES256" })
  assert.deepEqual(read(claims!), { aud: service.at, exp: Math.floor(now / 1000) + 3600, sub: "https://portal.example" })
  const jwk = { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") }
  assert.ok(verify("sha256", Buffer.from(`${head}.${claims}`), { key: createPublicKey({ format: "jwk", key: jwk }), dsaEncoding: "ieee-p1363" }, Buffer.from(signature!, "base64url")))
  assert.notEqual(newPushKeys().public, keys.public)
})

test("404 and 410 say the address is gone, anything else is for later, and a redirect isn't followed", async t => {
  for (const [status, said] of [[404, "gone"], [410, "gone"], [429, "later"], [500, "later"], [307, "later"]] as const) {
    const service = await pretend(t, () => status)
    assert.equal(await wake(`${service.at}/a`, newPushKeys(), { contact: "https://portal.example", now: Date.now() }), said, `${status}`)
    assert.equal(service.got.length, 1, `${status}`)
  }
})

test("only the push services that are known, over https, and a pretend one only when it is given from outside", () => {
  for (const one of ["https://web.push.apple.com/QOx", "https://fcm.googleapis.com/fcm/send/a", "https://updates.push.services.mozilla.com/wpush/v2/a", "https://wns2-par02p.notify.windows.com/w/?token=a"]) assert.ok(pushAllowed(one), one)
  for (const one of [
    "http://web.push.apple.com/a", "https://web.push.apple.com.evil.example/a", "https://evilpush.apple.com/a", "https://push.apple.com.evil.example/a", "https://evilnotify.windows.com/a",
    "https://example.com/a", "https://127.0.0.1/a", "https://localhost/a", "https://user@web.push.apple.com/a", "https://web.push.apple.com:8443/a", "https://storage.googleapis.com/a", "nonsense", "",
    "http://127.0.0.1:5000/a", `https://web.push.apple.com/${"a".repeat(2000)}`,
  ]) assert.equal(pushAllowed(one), false, one)
  assert.ok(pushAllowed("http://127.0.0.1:5000/a", "http://127.0.0.1:5000"))
  assert.equal(pushAllowed("http://127.0.0.1:5001/a", "http://127.0.0.1:5000"), false)
})

// ---------- When one is sent ----------

function world(answer: () => "sent" | "gone" | "later" = () => "sent") {
  const sent: string[] = [], forgot: string[] = [], timers: { at: number; ms: number; done(): void; off: boolean }[] = []
  let now = 0
  let subscribers: Subscriber[] = [{ id: "phone", endpoint: "phone", keys: newPushKeys() }]
  const notices = openNotices({
    subscribers: () => subscribers,
    forget: id => { forgot.push(id); subscribers = subscribers.filter(one => one.id !== id) },
    contact: "https://portal.example", now: () => 0,
    later: (ms, done) => { const timer = { at: now + ms, ms, done, off: false }; timers.push(timer); return () => { timer.off = true } },
    send: async endpoint => { sent.push(endpoint); return answer() },
  })
  const settle = () => new Promise(done => setImmediate(done))
  const fire = async () => { for (const timer of timers.splice(0)) if (!timer.off) timer.done(); await settle() }
  const pass = async (ms: number) => {
    now += ms
    for (const timer of timers) if (!timer.off && timer.at <= now) { timer.off = true; timer.done() }
    await settle()
  }
  const waiting = () => timers.filter(timer => !timer.off).map(timer => timer.ms)
  return { notices, sent, forgot, settle, fire, pass, waiting }
}

test("nothing is sent without a question, or while a page of theirs is showing", async () => {
  const w = world(), page = {}
  w.notices.asks([])
  w.notices.showing(page, true)
  w.notices.asks(["a"])
  await w.settle()
  w.notices.showing(page, false) // they saw it
  w.notices.asks(["a"])
  await w.settle()
  assert.deepEqual(w.sent, [])
})

test("three questions send one, until they come", async () => {
  const w = world(), page = {}
  for (const asks of [["a"], ["a", "b"], ["a", "b", "c"]]) w.notices.asks(asks)
  await w.settle()
  assert.deepEqual(w.sent, ["phone"])
  w.notices.showing(page, true)
  w.notices.showing(page, false)
  w.notices.asks(["a", "b", "c", "d"])
  await w.settle()
  assert.deepEqual(w.sent, ["phone", "phone"])
})

test("an answer elsewhere counts as having come", async () => {
  const w = world()
  w.notices.asks(["a"])
  w.notices.asks([])
  w.notices.asks(["b"])
  await w.settle()
  assert.deepEqual(w.sent, ["phone", "phone"])
})

test("an address that is gone is forgotten", async () => {
  const w = world(() => "gone")
  w.notices.asks(["a"])
  await w.settle()
  assert.deepEqual([w.forgot, w.waiting()], [["phone"], []])
})

test("one that didn't get through is tried once more after a minute, and not again", async () => {
  const w = world(() => "later")
  w.notices.asks(["a"])
  await w.settle()
  assert.deepEqual(w.waiting(), [60_000])
  await w.fire()
  assert.deepEqual([w.sent, w.waiting()], [["phone", "phone"], []])
})

test("there is no second try once they have come, or there is nothing left to ask", async () => {
  for (const come of [(n: ReturnType<typeof openNotices>) => n.showing({}, true), (n: ReturnType<typeof openNotices>) => n.asks([])]) {
    const w = world(() => "later")
    w.notices.asks(["a"])
    await w.settle()
    come(w.notices)
    await w.fire()
    assert.deepEqual(w.sent, ["phone"])
  }
})

// ---------- While only the Mac's own window shows ----------

const MINUTE = 60_000

/** The Mac's window is open and can be seen, and a question comes. */
function leftOpen() {
  const w = world(), window = {}
  w.notices.showing(window, true, true)
  w.notices.asks(["a"])
  return { ...w, window }
}

test("a question that waits while only the Mac's window shows is told of after two minutes", async () => {
  const w = leftOpen()
  await w.pass(MINUTE)
  assert.deepEqual(w.sent, [])
  await w.pass(2 * MINUTE)
  assert.deepEqual(w.sent, ["phone"])
})

test("one that is answered within a minute sends nothing", async () => {
  const w = leftOpen()
  await w.pass(MINUTE)
  w.notices.came() // the answer is something done in the window
  w.notices.asks([])
  await w.pass(10 * MINUTE)
  assert.deepEqual([w.sent, w.waiting()], [[], []])
})

test("answered elsewhere, or done something in the window, the two minutes are gone", async () => {
  for (const come of [(n: ReturnType<typeof openNotices>) => n.asks([]), (n: ReturnType<typeof openNotices>) => n.came()]) {
    const w = leftOpen()
    come(w.notices)
    await w.pass(10 * MINUTE)
    assert.deepEqual(w.sent, [])
  }
})

test("when the Mac locks or its last window goes while a question waits, it is told of then", async () => {
  const w = leftOpen(), second = {}
  w.notices.showing(second, true, true)
  await w.pass(MINUTE / 2)
  w.notices.showing(w.window, false, true)
  await w.settle()
  assert.deepEqual(w.sent, [], "one still shows it")
  w.notices.showing(second, false, true)
  await w.settle()
  assert.deepEqual(w.sent, ["phone"])
  await w.pass(10 * MINUTE)
  assert.deepEqual([w.sent, w.waiting()], [["phone"], []])
})

test("a second question meanwhile doesn't start the two minutes again, and still only one is sent", async () => {
  const w = leftOpen()
  await w.pass(1.5 * MINUTE)
  w.notices.asks(["a", "b"])
  await w.pass(MINUTE / 2)
  assert.deepEqual(w.sent, ["phone"])
  w.notices.asks(["a", "b", "c"])
  w.notices.showing(w.window, false, true)
  await w.pass(10 * MINUTE)
  assert.deepEqual(w.sent, ["phone"])
})

test("a window that only stays open isn't coming", async () => {
  const w = leftOpen()
  await w.pass(3 * MINUTE)
  w.notices.showing(w.window, true, true)
  w.notices.asks(["a", "b"])
  w.notices.showing(w.window, false, true)
  await w.pass(10 * MINUTE)
  assert.deepEqual(w.sent, ["phone"])
})

test("with a phone's page to be seen nothing is sent, however long it waits", async () => {
  const w = leftOpen(), page = {}
  w.notices.showing(page, true, false)
  await w.pass(10 * MINUTE)
  w.notices.showing(w.window, false, true)
  w.notices.showing(page, false, false)
  await w.pass(10 * MINUTE)
  assert.deepEqual(w.sent, [])
})
