import { limits } from "../../engine/src/limits.ts"
import test from "node:test"
import assert from "node:assert/strict"
import { addresses, addressTrouble, circleStep, hashOf, linkOf, newToken, openCard, openWith, readCircleWay, roomsSaid, readWay, sealCard, sealTo, stepOf, TOKEN, vouched, wayAbout, type Card, type Seen } from "../src/invite.ts"
import { b64, newKeys, writeCode } from "../src/seal.ts"

const keys = () => { const made = newKeys(); return { secret: b64(made.secret), public: b64(made.public) } }

const MOST = limits.room.mailedAtOnce
test("the addresses someone typed: trimmed, lower case, each once, the malformed ones named, and no more than fit one send", () => {
  const cases: [string, ReturnType<typeof addresses>][] = [
    ["sam@example.com", { to: ["sam@example.com"] }],
    ["  Sam@Example.com , alex@example.com,sam@example.com,, ", { to: ["sam@example.com", "alex@example.com"] }],
    ["sam@example.com; alex@example.com\nkim@example.com", { to: ["sam@example.com", "alex@example.com", "kim@example.com"] }],
    ["", { none: true }],
    [" , ,", { none: true }],
    ["sam@example.com, not an address, alex@example, kim@example.com", { bad: ["not an address", "alex@example"] }],
    ["sam@example.com alex@example.com", { bad: ["sam@example.com alex@example.com"] }],
    [`${"a".repeat(250)}@example.com`, { bad: [`${"a".repeat(250)}@example.com`] }],
    [Array.from({ length: MOST }, (_, i) => `p${i}@example.com`).join(","), { to: Array.from({ length: MOST }, (_, i) => `p${i}@example.com`) }],
    [Array.from({ length: MOST + 1 }, (_, i) => `p${i}@example.com`).join(","), { many: MOST + 1 }],
  ]
  for (const [typed, read] of cases) assert.deepEqual(addresses(typed), read, typed)
  assert.equal(addressTrouble(addresses("sam@example.com")), undefined)
  assert.match(addressTrouble(addresses("sam@example.com, nope"))!, /This isn’t an email address: nope$/)
  assert.match(addressTrouble(addresses("x, y"))!, /These aren’t email addresses: x, y$/)
  assert.match(addressTrouble(addresses(Array.from({ length: MOST + 1 }, (_, i) => `p${i}@example.com`).join(",")))!, new RegExp(`${MOST + 1} addresses.*${MOST} at a time`))
})

test("an invitation's card opens only with the token of its link, and says no more than a card may", () => {
  const token = newToken()
  assert.match(token, TOKEN)
  assert.match(hashOf(token), /^[a-f0-9]{64}$/)
  assert.equal(linkOf("https://pact.example.com/portal/", token), `https://pact.example.com/portal/#invite=${token}`)
  const card: Card = { name: "Sam", avatar: "water", circle: "Hikers", second: { cents: 100_00, currency: "USD" } }
  const sealed = sealCard(token, card)
  assert.match(sealed, /^[\w-]{24,2048}$/)
  assert.ok(!Buffer.from(sealed, "base64url").includes("Hikers"))
  assert.deepEqual(openCard(token, sealed), card)
  assert.equal(openCard(newToken(), sealed), undefined, "another link's token")
  assert.equal(openCard(token, sealed.slice(0, -2) + "AA"), undefined)
  assert.equal(openCard(token, "junk"), undefined)
  assert.deepEqual(openCard(token, sealCard(token, { name: "Sam" })), { name: "Sam" })
  const odd = { name: "S\u202eam" + "x".repeat(80), avatar: "gold", circle: "", second: { cents: -1, currency: "usd" }, mac: "x" } as unknown as Card
  assert.deepEqual(openCard(token, sealCard(token, odd)), { name: "Sam" + "x".repeat(57) })
  assert.ok(sealCard(token, { name: "\u{1F600}".repeat(60), avatar: "grass", circle: "\u{1F600}".repeat(60), second: { cents: Number.MAX_SAFE_INTEGER, currency: "NZD" } }).length <= 2048)
})

test("a way opens only with the key it was sealed to, for the tie and the use it is about", () => {
  const me = keys(), other = keys(), tie = "00000000-0000-4000-8000-000000000001"
  const way = { meet: "m".repeat(22), mac: "k".repeat(43), name: "Sam" }
  const sealed = sealTo(me.public, wayAbout(tie, "friend"), way)
  assert.match(sealed, /^[\w-]{24,2048}$/)
  assert.deepEqual(readWay(me, tie, "friend", sealed), { ...way, use: "friend" })
  assert.equal(readWay(other, tie, "friend", sealed), undefined, "another browser's key")
  assert.equal(readWay(me, tie, "second", sealed), undefined, "a friend's way lets nobody say a second yes")
  assert.equal(readWay(me, "00000000-0000-4000-8000-000000000002", "friend", sealed), undefined, "another tie")
  assert.equal(openWith(me, wayAbout(tie, "friend"), sealed.slice(0, -2) + "AA"), undefined)
  assert.equal(readWay(me, tie, "friend", sealTo(me.public, wayAbout(tie, "friend"), { meet: "short", mac: way.mac })), undefined, "no meeting point")
  const code = writeCode({ meet: new Uint8Array(16).fill(1), mac: new Uint8Array(32).fill(2), secret: new Uint8Array(16).fill(3) })
  const circle = sealTo(me.public, wayAbout(tie, "circle"), { code, circle: "Hikers" })
  assert.deepEqual(readCircleWay(me, tie, circle), { codes: [code], circle: "Hikers" })
  assert.deepEqual(readCircleWay(me, tie, sealTo(me.public, wayAbout(tie, "circle"), { code, circle: "Hikers and Bikers", more: [code, "x", 3] })), { codes: [code, code], circle: "Hikers and Bikers" })
  assert.equal(readCircleWay(other, tie, circle), undefined)
  assert.equal(readCircleWay(me, tie, sealed), undefined)
  assert.equal(readCircleWay(me, tie, sealTo(me.public, wayAbout(tie, "circle"), { code: "x", circle: "Hikers" })), undefined)
})

test("without the public key of the place in between its word is taken, with it only what it signed", () => {
  assert.equal(vouched(undefined, "", "a", "b"), true)
  assert.equal(vouched("k".repeat(43), "", "a", "b"), false)
  assert.equal(vouched("k".repeat(43), "s".repeat(86), "a", "b"), false)
  assert.equal(vouched("k".repeat(43), undefined, "a"), false)
})

test("what the one page of an invitation shows: nothing is theirs before they confirm", () => {
  const who = { name: "Sam" }, card = { name: "Alex" }
  const open: Seen = { state: "open", card, circle: false, second: false, link: false, fits: true, self: false }
  const cases: [Parameters<typeof stepOf>[0], ReturnType<typeof stepOf>][] = [
    [{}, "loading"],
    [{ can: true }, "loading"],
    [{ can: false, account: who }, "unavailable"],
    [{ can: true, account: null }, "sign in"],
    [{ can: true, account: null, seen: open }, "sign in"],
    [{ can: true, account: who }, "loading"],
    [{ can: true, account: who, seen: "over" }, "over"],
    [{ can: true, account: who, seen: open }, "card"],
    [{ can: true, account: who, seen: { ...open, link: true } }, "card"],
    [{ can: true, account: who, seen: { ...open, fits: false } }, "other"],
    [{ can: true, account: who, seen: { ...open, self: true } }, "self"],
    [{ can: true, account: who, seen: open, declined: true }, "declined"],
    [{ can: true, account: who, seen: { ...open, state: "declined" } }, "declined"],
    [{ can: true, account: who, seen: { ...open, state: "confirmed", tie: "t" } }, "done"],
    [{ can: true, account: who, seen: { ...open, state: "confirmed" } }, "card"],
    [{ can: true, account: who, seen: { state: "open", circle: false, second: false, link: false, fits: true, self: false } }, "over"],
  ]
  for (const [known, step] of cases) assert.equal(stepOf(known), step, JSON.stringify(known))
})

test("confirmed into a circle: their own Mac joins, and without one they are told to get Pact", () => {
  assert.equal(circleStep({}), "loading")
  assert.equal(circleStep({ macs: 0 }), "get pact")
  assert.equal(circleStep({ macs: 0, offer: true }), "get pact")
  assert.equal(circleStep({ macs: 1 }), "waiting")
  assert.equal(circleStep({ macs: 2, offer: true }), "ready")
})

test("the names of several rooms stand in one line no longer than one name may be", () => {
  assert.equal(roomsSaid(["Hikers"]), "Hikers")
  assert.equal(roomsSaid(["Hikers", "Bikers"]), "Hikers and Bikers")
  assert.equal(roomsSaid(["A", "B", "C"]), "A, B and C")
  for (const names of [Array.from({ length: 16 }, (_, i) => `Room number ${i}`), ["x".repeat(60), "y".repeat(60)]]) {
    const said = roomsSaid(names)
    assert.ok([...said].length <= 60, said)
    assert.match(said, / and \d+ more$/)
  }
})
