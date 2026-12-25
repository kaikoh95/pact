// The place that mails invitations, with every server it asks stood in for. No mail goes and no database is touched.
import test from "node:test"
import assert from "node:assert/strict"
import { handleSecond } from "../../supabase/functions/pact-invite/handler.ts"

const ME = "owner@example.com", OWNER = "00000000-0000-4000-8000-00000000000a"
const env = (name: string) => ({ SUPABASE_URL: "https://db.example.com", SUPABASE_SERVICE_ROLE_KEY: "service", SUPABASE_ANON_KEY: "anon", RESEND_API_KEY: "mail-key", PACT_INVITE_FROM: "Pact <pact@example.com>", PACT_PORTAL: "https://pact.example.com" })[name]
const token = (letter: string) => letter.repeat(86)

/** Stands in for the sign-in server, the database's functions and the mail provider, and keeps what each was sent. */
function world(o: { email?: string; rpc?: Record<string, unknown>; refuse?: string[] } = {}) {
  const rpcs: { name: string; params: Record<string, unknown> }[] = [], mails: { to: string; subject: string; html: string; text: string }[] = []
  const send = (async (input: URL | string, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/auth/v1/user")) return Response.json({ id: OWNER, email: o.email ?? ME, email_confirmed_at: "2026-01-01", is_anonymous: false, user_metadata: { full_name: "Sam <b>Example</b>" } })
    if (url.includes("/rest/v1/rpc/")) {
      const name = url.split("/").at(-1)!
      rpcs.push({ name, params: JSON.parse(String(init!.body)) })
      return Response.json(o.rpc && name in o.rpc ? o.rpc[name] : name.startsWith("invite_send") ? "ok" : null)
    }
    const mail = JSON.parse(String(init!.body))
    if (o.refuse?.includes(mail.to)) return new Response(null, { status: 422 })
    mails.push(mail)
    return Response.json({ id: "1" })
  }) as typeof fetch
  const ask = (body: unknown) => handleSecond(new Request("https://fn.example.com", { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify(body) }), env, send, async () => {})
  return { rpcs, mails, ask }
}

test("a circle's mail: one to each address, with nothing of the caller's but the circle's name, cut and escaped", async () => {
  const w = world()
  const circle = `<img src=x onerror=alert(1)> "Hikers" ${"n".repeat(80)}`
  const got = await w.ask({ action: "send", kind: "circle", circle, avatar: "water", link: "https://evil.example.com", words: "free text", invites: [{ to: "sam@example.com", code: token("a") }, { to: "alex@example.com", code: token("b") }] })
  assert.equal(got.status, 200)
  assert.deepEqual(await got.json(), { sent: [true, true] })
  assert.deepEqual(w.mails.map(mail => mail.to), ["sam@example.com", "alex@example.com"])
  const [mail] = w.mails
  assert.equal(mail!.subject, "Sam <b>Example</b> invites you to a circle on Pact")
  assert.ok(mail!.html.includes(`href="https://pact.example.com/portal/#circle=${token("a")}"`))
  assert.ok(!mail!.html.includes("<img src=x") && mail!.html.includes("&#60;img src=x onerror=alert(1)&#62; &#34;Hikers&#34;"))
  assert.ok(!mail!.html.includes("<b>Example") && !mail!.html.includes("evil.example.com") && !mail!.html.includes("free text") && !mail!.text.includes("evil.example.com"))
  assert.ok(!mail!.html.includes("n".repeat(40)) && !mail!.text.includes("n".repeat(40))) // 60 signs of a name at most
  assert.ok(!w.mails[1]!.html.includes(token("a")) && w.mails[1]!.html.includes(token("b")))
  // what is kept: hashes only, and each mail counts
  const sent = w.rpcs.find(one => one.name === "invite_send_many")!
  assert.equal(sent.params.p_kind, "circle")
  assert.equal((sent.params.p_codes as string[]).length, 2)
  assert.ok(!JSON.stringify(w.rpcs).includes("example.com") && !JSON.stringify(w.rpcs).includes(token("a")))
})

test("a circle's mail is refused whole: to one's own address, twice to one, to more than ten, and at a limit", async () => {
  const invite = (to: string, letter: string) => ({ to, code: token(letter) })
  const cases: [string, unknown, number, unknown][] = [
    ["own address", [invite("sam@example.com", "a"), invite(ME, "b")], 400, { why: "self" }],
    ["one address twice", [invite("sam@example.com", "a"), invite("sam@example.com", "b")], 400, null],
    ["one token twice", [invite("sam@example.com", "a"), invite("alex@example.com", "a")], 400, null],
    ["not lower case", [invite("Sam@example.com", "a")], 400, null],
    ["eleven", Array.from("abcdefghijk", (letter, i) => invite(`p${i}@example.com`, letter)), 400, null],
    ["none", [], 400, null],
  ]
  for (const [name, invites, status, said] of cases) {
    const w = world(), got = await w.ask({ action: "send", kind: "circle", circle: "Hikers", invites })
    assert.equal(got.status, status, name)
    assert.deepEqual(await got.json().catch(() => null), said, name)
    assert.deepEqual([w.mails.length, w.rpcs.length], [0, 0], name)
  }
  const w = world({ rpc: { invite_send_many: "soon" } }), got = await w.ask({ action: "send", kind: "circle", circle: "Hikers", invites: [invite("sam@example.com", "a")] })
  assert.deepEqual([got.status, await got.json(), w.mails.length], [429, { why: "soon" }, 0])
  const nameless = await world().ask({ action: "send", kind: "circle", circle: "\u202e ", invites: [invite("sam@example.com", "a")] })
  assert.equal(nameless.status, 400)
})

test("a mail that didn't go leaves nothing to accept, and the others stand", async () => {
  const w = world({ refuse: ["alex@example.com"] })
  const got = await w.ask({ action: "send", kind: "circle", circle: "Hikers", invites: [{ to: "sam@example.com", code: token("a") }, { to: "alex@example.com", code: token("b") }] })
  assert.deepEqual(await got.json(), { sent: [true, false] })
  const kept = w.rpcs.find(one => one.name === "invite_send_many")!.params.p_codes as string[]
  assert.deepEqual(w.rpcs.filter(one => one.name === "invite_cancel").map(one => one.params.p_code), [kept[1]])
})

test("a second yes is mailed as before, by the function that was there before", async () => {
  const w = world()
  const got = await w.ask({ action: "send", kind: "second", to: "sam@example.com", cents: 10000, currency: "USD", code: token("a") })
  assert.equal(got.status, 200)
  assert.deepEqual(w.rpcs.map(one => one.name), ["invite_send"])
  assert.ok(w.mails[0]!.html.includes(`/portal/#second=${token("a")}`) && w.mails[0]!.text.includes("Your yes is asked for purchases over $100.00."))
  assert.equal((await world().ask({ action: "send", kind: "other", to: "sam@example.com", cents: 1, currency: "USD", code: token("a") })).status, 400)
})

test("what was sealed is handed to the invited address alone, and left by the inviting account for one key", async () => {
  const key = "k".repeat(43), offer = "s".repeat(200)
  const ok = world({ email: "sam@example.com", rpc: { invite_take: { state: "ok", key, offer } } })
  assert.deepEqual(await (await ok.ask({ action: "take", code: token("a") })).json(), { key, offer })
  const early = await world({ rpc: { invite_take: { state: "ok", key, offer: null } } }).ask({ action: "take", code: token("a") })
  assert.deepEqual([early.status, await early.json()], [200, {}])
  assert.equal((await world({ rpc: { invite_take: { state: "other" } } }).ask({ action: "take", code: token("a") })).status, 403)
  assert.equal((await world({ rpc: { invite_take: { state: "gone" } } }).ask({ action: "take", code: token("a") })).status, 404)
  const left = world({ rpc: { invite_offer: true } })
  assert.equal((await left.ask({ action: "offer", code: token("a"), key, offer })).status, 200)
  assert.deepEqual(left.rpcs[0]!.params.p_owner, OWNER)
  assert.equal((await world({ rpc: { invite_offer: false } }).ask({ action: "offer", code: token("a"), key, offer })).status, 404)
  for (const bad of [{ key, offer: "<script>" }, { key: "short", offer }, { key, offer: "s".repeat(1025) }]) assert.equal((await world().ask({ action: "offer", code: token("a"), ...bad })).status, 400)
  const waiting = world({ rpc: { invite_waiting: [{ code: "c", key, name: "Sam" }] } })
  assert.deepEqual(await (await waiting.ask({ action: "waiting" })).json(), { waiting: [{ code: "c", key, name: "Sam" }] })
})

test("a plain invitation: one mail to each address with no word of the caller's, and the same rows and limits as a circle's", async () => {
  const w = world()
  const got = await w.ask({ action: "send", kind: "friend", circle: "Hikers", avatar: "grass", link: "https://evil.example.com", words: "free text", invites: [{ to: "sam@example.com", code: token("a") }, { to: "alex@example.com", code: token("b") }] })
  assert.equal(got.status, 200)
  assert.deepEqual(await got.json(), { sent: [true, true] })
  assert.deepEqual(w.mails.map(mail => mail.to), ["sam@example.com", "alex@example.com"])
  const [mail] = w.mails
  assert.equal(mail!.subject, "Sam <b>Example</b> invites you to Pact")
  assert.ok(mail!.html.includes(`href="https://pact.example.com/portal/#friend=${token("a")}"`) && mail!.text.includes(`Accept: https://pact.example.com/portal/#friend=${token("a")}`))
  assert.ok(mail!.text.includes("Nothing is shared until then."))
  for (const not of ["Hikers", "evil.example.com", "free text", "The circle", "purchases over", "undefined"]) assert.ok(!mail!.html.includes(not) && !mail!.text.includes(not), not)
  assert.ok(!mail!.html.includes("<b>Example"))
  const sent = w.rpcs.find(one => one.name === "invite_send_many")!
  assert.equal(sent.params.p_kind, "friend")
  assert.equal((sent.params.p_codes as string[]).length, 2)
  assert.ok(!JSON.stringify(w.rpcs).includes("example.com") && !JSON.stringify(w.rpcs).includes(token("a")))
})

test("a plain invitation is refused whole: to one's own address, to more than ten, and at a limit", async () => {
  const invite = (to: string, letter: string) => ({ to, code: token(letter) })
  const cases: [string, unknown, number, unknown][] = [
    ["own address", [invite(ME, "a")], 400, { why: "self" }],
    ["eleven", Array.from("abcdefghijk", (letter, i) => invite(`p${i}@example.com`, letter)), 400, null],
    ["none", [], 400, null],
  ]
  for (const [name, invites, status, said] of cases) {
    const w = world(), got = await w.ask({ action: "send", kind: "friend", invites })
    assert.equal(got.status, status, name)
    assert.deepEqual(await got.json().catch(() => null), said, name)
    assert.deepEqual([w.mails.length, w.rpcs.length], [0, 0], name)
  }
  const w = world({ rpc: { invite_send_many: "day" } }), got = await w.ask({ action: "send", kind: "friend", invites: [invite("sam@example.com", "a")] })
  assert.deepEqual([got.status, await got.json(), w.mails.length], [429, { why: "day" }, 0])
})
