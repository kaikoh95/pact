import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import { ed25519 } from "@noble/curves/ed25519.js"
import { accountHash, handle } from "../../supabase/functions/pact-invite/handler.ts"
import { hashOf, sealCard } from "../../sealed/src/invite.ts"
import { b64, newKeys } from "../../sealed/src/seal.ts"
import { became, leftFor, readLook } from "../src/invites.ts"
import { limits } from "../../engine/src/limits.ts"

const ME = "owner@example.com", OWNER = "00000000-0000-4000-8000-00000000000a", SAM = "00000000-0000-4000-8000-00000000000b"
const TIE = "00000000-0000-4000-8000-0000000000aa"
const seed = new Uint8Array(32).fill(7), BY = b64(ed25519.getPublicKey(seed))
const settings: Record<string, string> = { SUPABASE_URL: "https://db.example.com", SUPABASE_SERVICE_ROLE_KEY: "service", SUPABASE_ANON_KEY: "anon", RESEND_API_KEY: "mail-key", PACT_INVITE_FROM: "Pact <pact@example.com>", PACT_PORTAL: "https://pact.example.com" }
const token = (letter: string) => letter.repeat(86)
const mac = (() => { const made = newKeys(); return { secret: b64(made.secret), public: b64(made.public) } })()
const card = (letter: string) => sealCard(token(letter), { name: "Owner" })

function world(o: { id?: string; email?: string; name?: string; rpc?: Record<string, unknown>; refuse?: string[]; signs?: boolean } = {}) {
  const rpcs: { name: string; params: Record<string, unknown> }[] = [], mails: { to: string; subject: string; html: string; text: string }[] = []
  const env = (name: string) => (name === "PACT_INVITE_SIGNING" ? (o.signs === false ? undefined : b64(seed)) : settings[name])
  const send = (async (input: URL | string, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/auth/v1/user")) return Response.json({ id: o.id ?? OWNER, email: o.email ?? ME, email_confirmed_at: "2026-01-01", is_anonymous: false, user_metadata: { full_name: o.name ?? "Sam <b>Example</b>" } })
    if (url.includes("/rest/v1/rpc/")) {
      const name = url.split("/").at(-1)!
      rpcs.push({ name, params: JSON.parse(String(init!.body)) })
      return Response.json(o.rpc && name in o.rpc ? o.rpc[name] : name === "invitation_send" ? "ok" : null)
    }
    const mail = JSON.parse(String(init!.body))
    if (o.refuse?.includes(mail.to)) return new Response(null, { status: 422 })
    mails.push(mail)
    return Response.json({ id: "1" })
  }) as typeof fetch
  const ask = (body: unknown) => handle(new Request("https://fn.example.com", { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify(body) }), env, send, async () => {})
  return { rpcs, mails, ask }
}
const invite = (letter: string, to?: string) => ({ ...to !== undefined && { to }, token: token(letter), card: card(letter) })

test("one mail to each address, in one layout: the Circle always, and a tile for the room and for the second yes when asked", async () => {
  const w = world()
  const circle = `<img src=x onerror=alert(1)> "Hikers" ${"n".repeat(80)}`
  const got = await w.ask({ action: "invite", seal: mac.public, circle, second: { cents: 10000, currency: "USD" }, avatar: "water", link: "https://evil.example.com", words: "free text", invites: [invite("a", "sam@example.com"), invite("b", "alex@example.com")] })
  assert.equal(got.status, 200)
  assert.deepEqual(await got.json(), { sent: [true, true] })
  assert.deepEqual(w.mails.map(mail => mail.to), ["sam@example.com", "alex@example.com"])
  const [mail] = w.mails
  assert.equal(mail!.subject, "Sam <b>Example</b> adds you to their Circle in Pact")
  assert.ok(mail!.html.includes(`href="https://pact.example.com/portal/#invite=${token("a")}"`) && mail!.text.includes(`Open the invitation: https://pact.example.com/portal/#invite=${token("a")}`))
  assert.ok(mail!.html.includes("and to the room") && mail!.html.includes("&#60;img src=x onerror=alert(1)&#62; &#34;Hikers&#34;") && !mail!.html.includes("<img src=x"))
  assert.ok(mail!.html.includes("and asks you to be their second yes for purchases above") && mail!.html.includes("$100.00") && mail!.text.includes("purchases above: $100.00"))
  assert.ok(mail!.text.includes("Nothing happens until you do."))
  assert.ok(!mail!.html.includes("<b>Example") && !mail!.html.includes("evil.example.com") && !mail!.html.includes("free text") && !mail!.text.includes("evil.example.com"))
  assert.ok(!mail!.html.includes("n".repeat(40)) && !mail!.text.includes("n".repeat(40)))
  assert.ok(!w.mails[1]!.html.includes(token("a")) && w.mails[1]!.html.includes(token("b")))
  const [sent] = w.rpcs
  assert.equal(sent!.name, "invitation_send")
  assert.deepEqual([sent!.params.p_circle, sent!.params.p_second, sent!.params.p_seal], [true, true, mac.public])
  assert.deepEqual(sent!.params.p_codes, [hashOf(token("a")), hashOf(token("b"))])
  for (const not of ["example.com", token("a"), "Hikers", "10000"]) assert.ok(!JSON.stringify(w.rpcs).includes(not), not)
  const plain = world()
  await plain.ask({ action: "invite", seal: mac.public, invites: [invite("a", "sam@example.com")] })
  for (const not of ["the room", "purchases above", "undefined"]) assert.ok(!plain.mails[0]!.html.includes(not) && !plain.mails[0]!.text.includes(not), not)
  assert.deepEqual([plain.rpcs[0]!.params.p_circle, plain.rpcs[0]!.params.p_second], [false, false])
})

test("a link is kept and counted as a mail is, bound to no address, and no mail goes", async () => {
  const w = world()
  const got = await w.ask({ action: "invite", seal: mac.public, second: { cents: 5000, currency: "NZD" }, invites: [invite("a")] })
  assert.deepEqual([got.status, await got.json(), w.mails.length], [200, { sent: [true] }, 0])
  assert.deepEqual([w.rpcs[0]!.params.p_bounds, (w.rpcs[0]!.params.p_codes as string[]).length], [[null], 1])
})

test("an invitation is refused whole: to one's own address, twice to one, to more than ten, without a card, and at a limit", async () => {
  const cases: [string, unknown, number, unknown][] = [
    ["own address", [invite("a", "sam@example.com"), invite("b", ME)], 400, { why: "self" }],
    ["one address twice", [invite("a", "sam@example.com"), invite("b", "sam@example.com")], 400, null],
    ["one token twice", [invite("a", "sam@example.com"), invite("a", "alex@example.com")], 400, null],
    ["not lower case", [invite("a", "Sam@example.com")], 400, null],
    ["no card", [{ to: "sam@example.com", token: token("a") }], 400, null],
    ["eleven", Array.from("abcdefghijk", (letter, i) => invite(letter, `p${i}@example.com`)), 400, null],
    ["none", [], 400, null],
  ]
  for (const [name, invites, status, said] of cases) {
    const w = world(), got = await w.ask({ action: "invite", seal: mac.public, invites })
    assert.equal(got.status, status, name)
    assert.deepEqual(await got.json().catch(() => null), said, name)
    assert.deepEqual([w.mails.length, w.rpcs.length], [0, 0], name)
  }
  for (const why of ["soon", "day", "busy"]) {
    const w = world({ rpc: { invitation_send: why } }), got = await w.ask({ action: "invite", seal: mac.public, invites: [invite("a", "sam@example.com")] })
    assert.deepEqual([got.status, await got.json(), w.mails.length], [429, { why }, 0])
  }
  assert.equal((await world().ask({ action: "invite", seal: mac.public, circle: "\u202e ", invites: [invite("a", "sam@example.com")] })).status, 400)
  assert.equal((await world().ask({ action: "invite", seal: mac.public, second: { cents: 1, currency: "dollars" }, invites: [invite("a", "sam@example.com")] })).status, 400)
  assert.equal((await world().ask({ action: "invite", invites: [invite("a", "sam@example.com")] })).status, 400, "no key to seal who confirmed to")
})

test("a mail that didn't go leaves nothing to confirm, and the others stand", async () => {
  const w = world({ refuse: ["alex@example.com"] })
  const got = await w.ask({ action: "invite", seal: mac.public, invites: [invite("a", "sam@example.com"), invite("b", "alex@example.com")] })
  assert.deepEqual(await got.json(), { sent: [true, false] })
  assert.deepEqual(w.rpcs.filter(one => one.name === "invitation_cancel").map(one => one.params.p_code), [hashOf(token("b"))])
})

const row = (more: Record<string, unknown> = {}) => ({ state: "open", card: card("a"), circle: false, second: true, link: false, fits: true, self: false, owner: OWNER, seal: mac.public, tie: null, ...more })

test("seeing an invitation writes nothing, and tells neither whose it is nor which key its Mac has", async () => {
  const w = world({ id: SAM, email: "sam@example.com", rpc: { invitation_see: row() } })
  const got = await w.ask({ action: "see", token: token("a") })
  assert.deepEqual(await got.json(), { state: "open", card: card("a"), circle: false, second: true, link: false, fits: true, self: false })
  assert.deepEqual(w.rpcs.map(one => one.name), ["invitation_see"])
  assert.equal((await world({ rpc: { invitation_see: { state: "gone" } } }).ask({ action: "see", token: token("a") })).status, 404)
  assert.equal((await world().ask({ action: "see", token: "short" })).status, 400)
})

test("confirm: only for whom it fits, never one's own, and nothing is written before it", async () => {
  const other = world({ id: SAM, email: "sam@example.com", rpc: { invitation_see: row({ fits: false }) } })
  assert.deepEqual([(await other.ask({ action: "confirm", token: token("a") })).status, other.rpcs.map(one => one.name)], [403, ["invitation_see"]])
  const self = world({ rpc: { invitation_see: row({ self: true }) } })
  assert.deepEqual([(await self.ask({ action: "confirm", token: token("a") })).status, self.rpcs.map(one => one.name)], [400, ["invitation_see"]])
  const late = world({ id: SAM, email: "sam@example.com", rpc: { invitation_see: row(), invitation_confirm: { state: "gone" } } })
  assert.equal((await late.ask({ action: "confirm", token: token("a") })).status, 404)
  const declined = world({ id: SAM, email: "sam@example.com", rpc: { invitation_decline: "ok" } })
  assert.deepEqual([(await declined.ask({ action: "decline", token: token("a") })).status, declined.rpcs.map(one => one.name)], [200, ["invitation_decline"]])
  assert.equal((await world({ rpc: { invitation_decline: "other" } }).ask({ action: "decline", token: token("a") })).status, 403)
})

async function confirmed(o: { link?: boolean; signs?: boolean } = {}) {
  const sam = { id: SAM, email: "sam@example.com", name: "Sam", ...o.signs === false && { signs: false } }
  const them = await accountHash(SAM)
  const w = world({ ...sam, rpc: { invitation_see: row({ link: !!o.link }), invitation_confirm: { state: "ok", tie: TIE }, tie_mine: [{ tie: TIE, owner: OWNER, devices: [] }], device_put: "ok" } })
  assert.deepEqual(await (await w.ask({ action: "confirm", token: token("a") })).json(), { tie: TIE })
  const confirm = w.rpcs.find(one => one.name === "invitation_confirm")!.params
  const browsers = ["p", "q"].map(letter => ({ use: "friend", key: letter.repeat(43), print: (letter + "x").repeat(21) + "x", sign: (letter === "p" ? "a" : "b").repeat(64) }))
  for (const browser of browsers) assert.equal((await w.ask({ action: "register", tie: TIE, name: "Phone", devices: [browser, { ...browser, use: "second", key: browser.key.toUpperCase() }] })).status, 200)
  const puts = w.rpcs.filter(one => one.name === "device_put").map(one => one.params)
  assert.equal(puts.length, 4)
  for (const not of ["sam@example.com", "\"Sam\"", token("a"), "Bearer"]) assert.ok(!JSON.stringify(w.rpcs).includes(not), not)
  const said = {
    invitations: [{ code: hashOf(token("a")), state: "confirmed", them, sig: confirm.p_sig, link: !!o.link }],
    ties: [{ id: TIE, them, who: confirm.p_who, devices: puts.map((put, i) => ({ use: put.p_use, key: put.p_key, print: put.p_print, sign: put.p_sign, sig: put.p_sig, way: false, seen: 100 + i })) }],
  }
  return { said, them, browsers }
}
const kept = (to?: string) => ({ id: hashOf(token("a")), until: 1000, ...to !== undefined && { to } })

test("mailed and confirmed by its address: accepted, with the keys of every browser of that account. A link: its owner is asked", async () => {
  const { said, them, browsers } = await confirmed()
  const look = readLook(said, { me: mac, owner: OWNER, by: BY })
  assert.deepEqual(became(kept("sam@example.com"), look, 0), { state: "accepted", them, tie: TIE, address: "sam@example.com", name: "Sam" })
  assert.deepEqual(leftFor(look.ties[0], "friend").map(one => one.key), [browsers[1]!.key, browsers[0]!.key], "two browsers of one account, the one seen last first")
  assert.equal(leftFor(look.ties[0], "second").length, 2)
  assert.deepEqual(became(kept("alex@example.com"), look, 0), { state: "sent" })
  assert.deepEqual(became(kept(), readLook((await confirmed({ link: true })).said, { me: mac, owner: OWNER, by: BY }), 0), { state: "asks", them, tie: TIE, address: "sam@example.com", name: "Sam" })
  assert.deepEqual(became(kept(), { invitations: [{ code: hashOf(token("a")), state: "open" }], ties: [] }, 0), { state: "sent" })
  assert.deepEqual(became(kept(), { invitations: [{ code: hashOf(token("a")), state: "declined" }], ties: [] }, 0), { state: "declined" })
  assert.deepEqual([became(kept(), { invitations: [], ties: [] }, 999), became(kept(), { invitations: [], ties: [] }, 1000)], [{ state: "sent" }, { state: "gone" }])
})

test("whoever can write rows but not sign makes up nobody: an unsigned or altered word counts for nothing", async () => {
  const { said, them } = await confirmed()
  const read = (altered: unknown, with_: Partial<Parameters<typeof readLook>[1]> = {}) => readLook(altered, { me: mac, owner: OWNER, by: BY, ...with_ })
  const tie = said.ties[0]!, device = tie.devices[0]!
  const swapped = read({ ...said, ties: [{ ...tie, devices: [{ ...device, key: "z".repeat(43) }, ...tie.devices.slice(1)] }] })
  assert.equal(swapped.ties[0]!.devices.length, 3)
  assert.ok(!swapped.ties[0]!.devices.some(one => one.key === "z".repeat(43)))
  assert.equal(read({ ...said, ties: [{ ...tie, devices: [{ ...device, use: "second" }] }] }).ties[0]!.devices.length, 0)
  assert.deepEqual(read({ ...said, invitations: [{ ...said.invitations[0]!, them: "f".repeat(64) }] }).invitations, [])
  assert.equal(read(said, { owner: SAM }).ties[0]!.who, undefined)
  assert.equal(read({ ...said, ties: [{ ...tie, them: "f".repeat(64) }] }).ties[0]!.who, undefined)
  assert.deepEqual(became(kept("sam@example.com"), read({ ...said, ties: [{ ...tie, them: "f".repeat(64) }] }), 0), { state: "sent" })
  const other = newKeys()
  assert.equal(read(said, { me: { secret: b64(other.secret), public: b64(other.public) } }).ties[0]!.who, undefined)
  const unsigned = (await confirmed({ signs: false })).said
  assert.deepEqual(became(kept("sam@example.com"), read(unsigned), 0), { state: "sent" })
  assert.deepEqual(became(kept("sam@example.com"), readLook(unsigned, { me: mac, owner: OWNER }), 0), { state: "accepted", them, tie: TIE, address: "sam@example.com", name: "Sam" })
})

test("a browser leaves keys only under a tie of the account it is signed in to", async () => {
  const keys = { use: "friend", key: "k".repeat(43), print: "p".repeat(43), sign: "a".repeat(64) }
  const stranger = world({ id: SAM, email: "sam@example.com", rpc: { tie_mine: [] } })
  assert.deepEqual([(await stranger.ask({ action: "register", tie: TIE, devices: [keys] })).status, stranger.rpcs.map(one => one.name)], [404, ["tie_mine"]])
  const shown = world({ id: SAM, email: "sam@example.com", rpc: { tie_mine: [{ tie: TIE, owner: OWNER, devices: [{ use: "friend", key: keys.key, way: null }] }] } })
  assert.deepEqual(await (await shown.ask({ action: "ties" })).json(), { ties: [{ tie: TIE, devices: [{ use: "friend", key: keys.key, way: null }] }] }, "the owner's id stays where it is")
  for (const bad of [{ ...keys, use: "mine" }, { ...keys, key: "short" }, { use: "friend", key: keys.key }, { use: "circle", key: keys.key, print: keys.print, sign: keys.sign }]) {
    assert.equal((await world({ rpc: { tie_mine: [{ tie: TIE, owner: OWNER, devices: [] }] } }).ask({ action: "register", tie: TIE, devices: [bad] })).status, 400, JSON.stringify(bad))
  }
  const circle = world({ id: SAM, email: "sam@example.com", rpc: { tie_mine: [{ tie: TIE, owner: OWNER, devices: [] }], device_put: "ok" } })
  assert.equal((await circle.ask({ action: "register", tie: TIE, devices: [{ use: "circle", key: keys.key }] })).status, 200)
  assert.deepEqual([circle.rpcs[1]!.params.p_print, circle.rpcs[1]!.params.p_sign], [null, null])
})

test("someone who accepted under an older Pact is tied to their account by the browser that holds its key, and by no other", async () => {
  const secret = new Uint8Array(32).fill(3), sign = Buffer.from(ed25519.getPublicKey(secret)).toString("hex")
  const key = "k".repeat(43), print = "p".repeat(43)
  const proof = (id: string, with_ = secret) => b64(ed25519.sign(new TextEncoder().encode(`pact/1 claim\n${id}\n${key}\n${print}`), with_))
  const rpc = { adopt_see: [{ owner: OWNER, use: "friend", seal: mac.public }], adopt_claim: { state: "ok", tie: TIE, use: "friend" } }
  const w = world({ id: SAM, email: "sam@example.com", name: "Sam", rpc })
  assert.deepEqual(await (await w.ask({ action: "claim", sign, proof: proof(SAM), key, print })).json(), { ties: [TIE] })
  const claim = w.rpcs.find(one => one.name === "adopt_claim")!.params
  const them = await accountHash(SAM)
  const look = readLook({ invitations: [], ties: [{ id: TIE, them, who: claim.p_who, devices: [{ use: "friend", key, print, sign, sig: claim.p_sig, way: false, seen: 1 }] }] }, { me: mac, owner: OWNER, by: BY })
  assert.deepEqual([look.ties[0]!.who?.address, look.ties[0]!.devices.length], ["sam@example.com", 1])
  for (const bad of [proof(OWNER), proof(SAM, new Uint8Array(32).fill(4))]) {
    const other = world({ id: SAM, email: "sam@example.com", rpc })
    assert.deepEqual([(await other.ask({ action: "claim", sign, proof: bad, key, print })).status, other.rpcs.length], [403, 0])
  }
  const own = world({ rpc })
  assert.deepEqual([await (await own.ask({ action: "claim", sign, proof: proof(OWNER), key, print })).json(), own.rpcs.map(one => one.name)], [{ ties: [] }, ["adopt_see"]])
})

test("the owner's Mac: looks, takes back, ends a tie, and leaves what it sealed for one key", async () => {
  const look = world({ rpc: { invitation_look: { invitations: [], ties: [] } } })
  assert.deepEqual(await (await look.ask({ action: "look" })).json(), { invitations: [], ties: [] })
  assert.deepEqual(look.rpcs[0]!.params, { p_owner: OWNER })
  const back = world()
  assert.equal((await back.ask({ action: "cancel", code: token("a") })).status, 200)
  assert.deepEqual(back.rpcs[0], { name: "invitation_cancel", params: { p_owner: OWNER, p_code: hashOf(token("a")) } })
  const way = world({ rpc: { device_way: true } })
  assert.equal((await way.ask({ action: "way", them: "f".repeat(64), key: "k".repeat(43), way: "s".repeat(200) })).status, 200)
  assert.equal((await world({ rpc: { device_way: false } }).ask({ action: "way", them: "f".repeat(64), key: "k".repeat(43), way: null })).status, 404)
  for (const bad of [{ way: "<script>" }, { key: "short" }, { them: "x" }, { way: "s".repeat(2049) }]) assert.equal((await world().ask({ action: "way", them: "f".repeat(64), key: "k".repeat(43), way: "s".repeat(200), ...bad })).status, 400)
  const end = world()
  assert.equal((await end.ask({ action: "untie", them: "f".repeat(64) })).status, 200)
  assert.deepEqual(end.rpcs[0], { name: "tie_end", params: { p_owner: OWNER, p_them: "f".repeat(64) } })
})

test("a Mac that hasn't been updated is told that nothing went, and nothing of the old kinds is accepted", async () => {
  for (const kind of ["second", "circle", "friend"]) {
    const w = world(), got = await w.ask({ action: "send", kind, to: "sam@example.com", cents: 1, currency: "USD", code: token("a"), invites: [{ to: "sam@example.com", code: token("a") }] })
    assert.deepEqual([got.status, w.mails.length, w.rpcs.length], [410, 0, 0], kind)
  }
  assert.deepEqual(await (await world().ask({ action: "waiting" })).json(), { waiting: [] })
  for (const action of ["state", "offer", "take", "accept"]) assert.equal((await world().ask({ action, code: token("a"), key: "k".repeat(43) })).status, 404, action)
  const cleared = world()
  assert.equal((await cleared.ask({ action: "cancel", kind: "second" })).status, 200)
  assert.deepEqual(cleared.rpcs[0], { name: "invite_cancel", params: { p_owner: OWNER, p_code: null } })
})

test("the numbers the function and its database write a second time are those of limits.json", () => {
  const handler = readFileSync(new URL("../../supabase/functions/pact-invite/handler.ts", import.meta.url), "utf8")
  const written = (name: string) => Number(handler.match(new RegExp(`^const ${name} = ([\\d_]+)$`, "m"))?.[1]?.replaceAll("_", ""))
  assert.equal(written("MOST"), limits.room.mailedAtOnce, "room.mailedAtOnce")
  assert.equal(written("MAX_BODY"), limits.room.mailedBytes, "room.mailedBytes")
  const folder = new URL("../../supabase/migrations/", import.meta.url)
  const newest = readdirSync(folder).sort().map(name => readFileSync(new URL(name, folder), "utf8")).findLast(sql => sql.includes("function pact.invitation_send"))!
  assert.equal(Number(newest.match(/p_seal, now\(\) \+ interval '(\d+) days'/)?.[1]), limits.room.mailedDays, "room.mailedDays")
  assert.equal(Number(newest.match(/state = 'confirmed'.*greatest\(until, now\(\) \+ interval '(\d+) days'\)/)?.[1]), limits.room.placeDays, "room.placeDays")
})

test("a mail for several rooms names them together", async () => {
  const { invitation } = await import("../../supabase/functions/pact-invite/mail.ts")
  const mail = (rooms?: number) => invitation({ name: "Ana", portal: "https://pact.example", token: token("a"), circle: "Hikers and Bikers", rooms }).text
  assert.match(mail(2), /and to the rooms: Hikers and Bikers/)
  assert.match(mail(), /and to the room: Hikers and Bikers/)
})

test("what was mailed to an address waits in Pact for the account with that address, and for no other", async () => {
  const owner = world()
  assert.equal((await owner.ask({ action: "invite", invites: [invite("a", "sam@example.com"), invite("b")], seal: mac.public })).status, 200)
  const kept = owner.rpcs.find(one => one.name === "invitation_keep")!.params as { p_codes: string[]; p_whose: string[]; p_tokens: string[] }
  assert.deepEqual(kept.p_codes, [hashOf(token("a"))], "a link is for whoever holds it")
  for (const not of ["sam@example.com", token("a")]) assert.ok(!JSON.stringify(owner.rpcs).includes(not))
  const rows = { invitation_waiting: [{ code: kept.p_codes[0], token: kept.p_tokens[0], card: card("a"), until: 5 }] }
  const sam = world({ id: SAM, email: "Sam@example.com", rpc: rows })
  assert.deepEqual(await (await sam.ask({ action: "waiting" })).json(), { waiting: [{ token: token("a"), card: card("a"), until: 5 }] })
  assert.equal(sam.rpcs[0]!.params.p_whose, kept.p_whose[0])
  const other = world({ id: SAM, email: "alex@example.com", rpc: rows })
  assert.deepEqual(await (await other.ask({ action: "waiting" })).json(), { waiting: [] }, "another address can't open it, even given the row")
  assert.notEqual(other.rpcs[0]!.params.p_whose, kept.p_whose[0])
  assert.deepEqual(await (await world({ signs: false, rpc: rows }).ask({ action: "waiting" })).json(), { waiting: [] })
})
