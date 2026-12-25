import test from "node:test"
import assert from "node:assert/strict"
import { addresses, addressTrouble, newToken, openInvitation, sealInvitation, stepOf, TOKEN } from "../src/invited.ts"
import { b64, newKeys, writeCode } from "../src/seal.ts"

test("the addresses someone typed: trimmed, lower case, each once, the malformed ones named, ten at most", () => {
  const cases: [string, ReturnType<typeof addresses>][] = [
    ["sam@example.com", { to: ["sam@example.com"] }],
    ["  Sam@Example.com , alex@example.com,sam@example.com,, ", { to: ["sam@example.com", "alex@example.com"] }],
    ["sam@example.com; alex@example.com\nkim@example.com", { to: ["sam@example.com", "alex@example.com", "kim@example.com"] }],
    ["", { none: true }],
    [" , ,", { none: true }],
    ["sam@example.com, not an address, alex@example, kim@example.com", { bad: ["not an address", "alex@example"] }],
    ["sam@example.com alex@example.com", { bad: ["sam@example.com alex@example.com"] }], // a space is no comma
    [`${"a".repeat(250)}@example.com`, { bad: [`${"a".repeat(250)}@example.com`] }],
    [Array.from({ length: 10 }, (_, i) => `p${i}@example.com`).join(","), { to: Array.from({ length: 10 }, (_, i) => `p${i}@example.com`) }],
    [Array.from({ length: 11 }, (_, i) => `p${i}@example.com`).join(","), { many: 11 }],
  ]
  for (const [typed, read] of cases) assert.deepEqual(addresses(typed), read, typed)
  assert.equal(addressTrouble(addresses("sam@example.com")), undefined)
  assert.match(addressTrouble(addresses("sam@example.com, nope"))!, /This isn’t an email address: nope$/)
  assert.match(addressTrouble(addresses("x, y"))!, /These aren’t email addresses: x, y$/)
  assert.match(addressTrouble(addresses(Array.from({ length: 11 }, (_, i) => `p${i}@example.com`).join(",")))!, /11 addresses.*10 at a time/)
})

test("a sealed invitation opens only with the key and the token it was sealed for", () => {
  const made = newKeys(), me = { secret: b64(made.secret), public: b64(made.public) }
  const other = newKeys(), them = { secret: b64(other.secret), public: b64(other.public) }
  const token = newToken(), code = writeCode({ meet: new Uint8Array(16).fill(1), mac: new Uint8Array(32).fill(2), secret: new Uint8Array(16).fill(3) })
  assert.match(token, TOKEN)
  const sealed = sealInvitation(me.public, token, { code, circle: "Family" })
  assert.match(sealed, /^[\w-]{48,1024}$/)
  assert.ok(!sealed.includes(code) && !Buffer.from(sealed, "base64url").includes(code))
  assert.deepEqual(openInvitation(me, token, sealed), { code, circle: "Family" })
  assert.equal(openInvitation(them, token, sealed), undefined)
  assert.equal(openInvitation(me, newToken(), sealed), undefined)
  assert.equal(openInvitation(me, token, sealed.slice(0, -2) + "AA"), undefined)
  assert.equal(openInvitation(me, token, "junk"), undefined)
  // what isn't a circle's code is no invitation, whoever sealed it
  assert.equal(openInvitation(me, token, sealInvitation(me.public, token, { code: "x", circle: "Family" })), undefined)
  // the longest name a circle has still fits what is kept of it
  assert.ok(sealInvitation(me.public, token, { code, circle: "\u{1F600}".repeat(60) }).length <= 1024)
})

test("what the page of a mailed invitation to a circle shows", () => {
  const who = { name: "Sam" }
  const cases: [Parameters<typeof stepOf>[0], ReturnType<typeof stepOf>][] = [
    [{}, "loading"],
    [{ can: true }, "loading"],
    [{ can: false, account: who }, "unavailable"],
    [{ can: true, account: null }, "sign in"],
    [{ can: true, account: who }, "loading"], // their Macs haven't been looked for
    [{ can: true, account: who, macs: 0 }, "get pact"], // no Pact on a Mac: nothing is accepted
    [{ can: true, account: who, macs: 0, accepted: true }, "get pact"],
    [{ can: true, account: who, macs: 1 }, "join"],
    [{ can: true, account: who, macs: 2, accepted: true }, "waiting"],
    [{ can: true, account: who, macs: 1, accepted: true, offer: true }, "ready"],
    [{ can: true, account: who, macs: 1, offer: true }, "join"], // nothing is opened that wasn't accepted here
    [{ can: true, account: who, macs: 1, accepted: true, end: "other" }, "other"],
    [{ can: true, account: null, end: "over" }, "over"],
  ]
  for (const [known, step] of cases) assert.equal(stepOf(known), step, JSON.stringify(known))
})
