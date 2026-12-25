// The list of friends: who is on it, once, what it shows of them, and with which keys they are let into a job.
import assert from "node:assert/strict"
import { test } from "node:test"
import { befriend, keysOf, shownAs, type FriendKept } from "../src/known.ts"
import { lookIn, notSent } from "../src/invites.ts"
import { sharesKeys } from "../src/portal.ts"
import { idOf, placeOf } from "../../sealed/src/keep.ts"
import { reachOf } from "../src/reach.ts"

const browser = { print: "p".repeat(43), key: "k".repeat(43), sign: "a".repeat(64) }
const ids = () => { let n = 0; return () => `f${++n}` }
const THEM = "e".repeat(64), TIE = "00000000-0000-4000-8000-0000000000aa"

test("whoever confirms is a friend once, by their account and else by their address: what they confirm later is added", () => {
  const id = ids(), all: FriendKept[] = []
  const put = (one: FriendKept) => { const at = all.findIndex(was => was.id === one.id); if (at < 0) all.push(one); else all[at] = one }
  put(befriend(all, { to: "Sam@Example.com ", name: "Sam", at: 100, them: THEM, tie: TIE }, id))
  assert.deepEqual(all, [{ id: "f1", to: "sam@example.com", name: "Sam", at: 100, them: THEM, tie: TIE }])
  // into a circle, twice into the same one: the same friend, also that. The day they first accepted stays
  for (const at of [300, 400]) put(befriend(all, { to: "sam@example.com", name: "Sam E", at, circle: { circle: "c1", member: "m1" } }, id))
  assert.deepEqual(all, [{ id: "f1", to: "sam@example.com", name: "Sam E", at: 100, them: THEM, tie: TIE, circles: [{ circle: "c1", member: "m1" }] }])
  // the same account under an address written otherwise is still them, and a name is kept until they give another
  put(befriend(all, { to: "s.am@example.com", name: "", at: 500, them: THEM, tie: TIE }, id))
  assert.deepEqual([all.length, all[0]!.to, all[0]!.name], [1, "sam@example.com", "Sam E"])
  // someone else is someone else
  put(befriend(all, { to: "alex@example.com", name: "alex@example.com", at: 600, them: "d".repeat(64), tie: TIE }, id))
  assert.deepEqual(all[1], { id: "f2", to: "alex@example.com", name: "", at: 600, them: "d".repeat(64), tie: TIE })
})

test("someone who accepted under an older Pact keeps what was known of them when their account is tied", () => {
  const old: FriendKept = { id: "f1", to: "sam@example.com", name: "Sam", at: 100, browser, second: "b1", circles: [{ circle: "c1", member: "m1" }] }
  assert.deepEqual(befriend([old], { to: "sam@example.com", name: "Sam", at: 900, them: THEM, tie: TIE }, ids()), { ...old, them: THEM, tie: TIE })
})

test("a friend is let into a job with the keys of every browser of their account, the one seen last first, each once", () => {
  const phone = { print: "q".repeat(43), key: "l".repeat(43), sign: "b".repeat(64) }, laptop = { print: "r".repeat(43), key: "m".repeat(43), sign: "c".repeat(64) }
  assert.deepEqual(keysOf({ devices: [{ ...phone, seen: 1 }, { ...laptop, seen: 2 }] }), [laptop, phone])
  // the one browser an older Pact knew still counts, after those of the account
  assert.deepEqual(keysOf({ devices: [{ ...phone, seen: 1 }], browser }), [phone, browser])
  assert.deepEqual(keysOf({ devices: [{ ...browser, seen: 1 }], browser }), [browser])
  assert.deepEqual(keysOf({}), [])
})

test("the list shows what else a friend is only while it is so, and who can be let in from it", () => {
  const sam: FriendKept = { id: "f1", to: "sam@example.com", name: "Sam", at: 100, them: THEM, tie: TIE, devices: [{ ...browser, seen: 1 }], secondFor: 5000, circles: [{ circle: "c1", member: "m1" }, { circle: "c2", member: "m2" }] }
  const now = { second: "b1", account: (id: string) => (id === "b1" ? THEM : undefined), circle: (circle: string, member: string) => (circle === "c1" && member === "m1" ? "Hikers" : undefined), visiting: (print: string) => (print === browser.print ? "j1" : undefined) }
  assert.deepEqual(shownAs(sam, now), { id: "f1", name: "Sam", to: "sam@example.com", at: 100, reach: true, second: true, circles: ["Hikers"], job: "j1" })
  // someone else says the second yes now, they left the circle and are in no job
  assert.deepEqual(shownAs(sam, { second: "b9", account: () => "d".repeat(64), circle: () => undefined, visiting: () => undefined }), { id: "f1", name: "Sam", to: "sam@example.com", at: 100, reach: true })
  // the paired browser of an older Pact still says it
  assert.equal(shownAs({ id: "f3", to: "kim@example.com", name: "Kim", at: 1, second: "b1" }, { ...now, account: () => undefined }).second, true)
  // with no browser of theirs signed in yet, they are listed and can't be let in from the list
  assert.deepEqual(shownAs({ id: "f2", to: "alex@example.com", name: "", at: 1, them: "d".repeat(64) }, { second: undefined, account: () => undefined, circle: () => undefined, visiting: () => "j1" }), { id: "f2", name: "alex@example.com", to: "alex@example.com", at: 1, reach: false })
})

test("a friend's browser sees the list of friends and the invitations no more than anything else of the owner's", () => {
  for (const what of ["friend", "second"] as const) {
    const reach = reachOf({ id: "b", name: "Sam", what, here: true, seen: 0 })
    for (const view of ["known", "invites"]) assert.equal(reach.view(view), false, `${what} ${view}`)
    for (const command of ["invitePeople", "invitation", "friend", "letFriendIn"] as const) assert.equal(reach.may(command, {}), false, `${what} ${command}`)
  }
  const mine = reachOf({ id: "b", name: "Phone", what: "mine", here: true, seen: 0 })
  assert.equal(mine.view("known") && mine.view("invites"), true)
  assert.equal(mine.may("letFriendIn", {}) && mine.may("invitePeople", {}) && mine.may("invitation", {}), true)
})

test("the two roles of one browser at one Mac share nothing: its keys as a second yes are never a friend's, nor the reverse", () => {
  const second = { print: "s".repeat(43), key: "t".repeat(43), sign: "b".repeat(64) }
  assert.equal(sharesKeys([second], browser), false, "keys made for being a friend, and for nothing else")
  for (const part of ["print", "key", "sign"] as const) assert.equal(sharesKeys([second], { ...browser, [part]: second[part] }), true, part)
  // who says a second yes is let into nothing as a friend by that, and may ask nothing of a friend's or the owner's
  const says = reachOf({ id: "b", name: "Sam", what: "second", here: true, seen: 0 })
  for (const command of ["letFriendIn", "invitePeople", "invitation", "friend", "take", "touch", "keys", "live", "code", "limits"] as const) assert.equal(says.may(command, { job: "j" }), false, command)
  assert.equal(says.view("visit"), false)
})

test("what a browser kept before there were friends is where it was, and a friend's pairing with the same Mac is beside it", () => {
  // as 0.1.11 wrote them: a person's own by code, one by signing in, and a second yes's
  const meet = "m".repeat(22), old: { meet: string; known?: true; account?: true; as?: "second"; of?: string }[] = [{ meet }, { meet, account: true }, { meet, as: "second", of: "Alex" }]
  for (const one of old) assert.deepEqual([placeOf(one), idOf(one)], ["macs", meet])
  const friend = { meet, as: "friend" as const, of: "Alex", known: true as const }
  assert.deepEqual([placeOf(friend), idOf(friend)], ["friends", `friend.${meet}`])
  assert.notEqual(idOf(friend), idOf(old[2]!))
  // a friend who came with a code for one visit is kept as before: the visit is all of it
  assert.equal(placeOf({ meet, as: "friend", of: "Alex" } as { known?: true }), "macs")
})

test("the place that keeps invitations is asked often after a send, soon while a second yes is waited for, seldom for friends' browsers, and else not", () => {
  const now = 10_000_000
  assert.equal(lookIn(now, {}), undefined)
  assert.equal(lookIn(now, { ties: true }), 300_000)
  assert.equal(lookIn(now, { open: now - 60_000, ties: true }), 30_000)
  assert.equal(lookIn(now, { open: now - 3_600_000 }), 120_000)
  assert.equal(lookIn(now, { asked: true, open: now - 3_600_000 }), 20_000)
})

test("why an invitation didn't go, in words", () => {
  assert.match(notSent(429, "soon"), /30 seconds/)
  assert.match(notSent(429, "day"), /tomorrow/)
  assert.match(notSent(429, "busy"), /an hour/)
  assert.match(notSent(400, "self"), /your own address\. Invite someone else/)
  assert.match(notSent(400, "self", true), /among them/)
  assert.match(notSent(401, undefined), /Sign in again/)
  assert.match(notSent(400, undefined, true), /those addresses/)
  assert.match(notSent(0, undefined), /online/)
})
