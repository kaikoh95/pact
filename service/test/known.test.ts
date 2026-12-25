// The list of friends: who is on it, once, and what it shows of them.
import assert from "node:assert/strict"
import { test } from "node:test"
import { befriend, shownAs, type FriendKept } from "../src/known.ts"
import { byMail, codeLasts, mailed, needsWords, sharesKeys, worksAgain } from "../src/portal.ts"
import { idOf, placeOf } from "../../sealed/src/keep.ts"
import { openInvitation, sealInvitation } from "../../sealed/src/invited.ts"
import { b64, newKeys, writeCode } from "../../sealed/src/seal.ts"
import { reachOf } from "../src/reach.ts"

const browser = { print: "p".repeat(43), key: "k".repeat(43), sign: "a".repeat(64) }
const ids = () => { let n = 0; return () => `f${++n}` }

test("whoever accepts is a friend once, by their address: what they accept later is added to what is known of them", () => {
  const id = ids(), all: FriendKept[] = []
  const put = (one: FriendKept) => { const at = all.findIndex(was => was.id === one.id); if (at < 0) all.push(one); else all[at] = one }
  put(befriend(all, { to: "Sam@Example.com ", name: "Sam", at: 100, browser }, id))
  assert.deepEqual(all, [{ id: "f1", to: "sam@example.com", name: "Sam", at: 100, browser }])
  // invited to say a second yes as well: the same friend, also that
  put(befriend(all, { to: "sam@example.com", name: "sam@example.com", at: 200, second: "b1" }, id))
  assert.deepEqual(all, [{ id: "f1", to: "sam@example.com", name: "Sam", at: 100, browser, second: "b1" }])
  // and into a circle, twice into the same one
  for (const at of [300, 400]) put(befriend(all, { to: "sam@example.com", name: "Sam E", at, circle: { circle: "c1", member: "m1" } }, id))
  assert.deepEqual(all, [{ id: "f1", to: "sam@example.com", name: "Sam E", at: 100, browser, second: "b1", circles: [{ circle: "c1", member: "m1" }] }])
  // invited again, they accept with another browser: that one takes the place of the first
  const newer = { ...browser, print: "q".repeat(43) }
  put(befriend(all, { to: "sam@example.com", name: "", at: 500, browser: newer }, id))
  assert.deepEqual(all[0]!.browser, newer)
  assert.equal(all[0]!.name, "Sam E")
  // someone else is someone else
  put(befriend(all, { to: "alex@example.com", name: "", at: 600, second: "b2" }, id))
  assert.deepEqual(all[1], { id: "f2", to: "alex@example.com", name: "", at: 600, second: "b2" })
})

test("the list shows what else a friend is only while it is so, and who can be let in from it", () => {
  const sam: FriendKept = { id: "f1", to: "sam@example.com", name: "Sam", at: 100, browser, second: "b1", circles: [{ circle: "c1", member: "m1" }, { circle: "c2", member: "m2" }] }
  const now = { second: "b1", circle: (circle: string, member: string) => (circle === "c1" && member === "m1" ? "Hikers" : undefined), visiting: (print: string) => (print === browser.print ? "j1" : undefined) }
  assert.deepEqual(shownAs(sam, now), { id: "f1", name: "Sam", to: "sam@example.com", at: 100, reach: true, second: true, circles: ["Hikers"], job: "j1" })
  // someone else says the second yes now, they left the circle and are in no job
  assert.deepEqual(shownAs(sam, { second: "b9", circle: () => undefined, visiting: () => undefined }), { id: "f1", name: "Sam", to: "sam@example.com", at: 100, reach: true })
  // without a browser of theirs that this Mac knows, they are listed and let in with a code
  assert.deepEqual(shownAs({ id: "f2", to: "alex@example.com", name: "", at: 1, second: "b2" }, { second: undefined, circle: () => undefined, visiting: () => "j1" }), { id: "f2", name: "alex@example.com", to: "alex@example.com", at: 1, reach: false })
})

test("a plain invitation's code lasts seven days, needs no words, and is no second yes's", () => {
  const visit = { what: "known", to: "sam@example.com" } as const
  assert.equal(codeLasts(visit), 7 * 86_400_000)
  assert.equal(needsWords(visit), false)
  assert.equal(worksAgain(visit), true)
  assert.equal(byMail(visit), true)
  assert.equal(mailed(visit), false, "what is done for an open second yes is never done for it")
  assert.equal(byMail({ what: "friend", job: "j", may: "watch", minutes: 5 }), false, "a friend's code is compared by its words")
})

test("a friend's browser sees the list of friends no more than anything else of the owner's", () => {
  for (const what of ["friend", "second"] as const) {
    const reach = reachOf({ id: "b", name: "Sam", what, here: true, seen: 0 })
    assert.equal(reach.view("known"), false, what)
    for (const command of ["inviteFriend", "friend", "letFriendIn"] as const) assert.equal(reach.may(command, {}), false, `${what} ${command}`)
  }
  const mine = reachOf({ id: "b", name: "Phone", what: "mine", here: true, seen: 0 })
  assert.equal(mine.view("known"), true)
  assert.equal(mine.may("letFriendIn", {}), true)
})

test("the two roles of one browser at one Mac share nothing: its keys as a second yes are never a friend's, nor the reverse", () => {
  const second = { print: "s".repeat(43), key: "t".repeat(43), sign: "b".repeat(64) }
  assert.equal(sharesKeys([second], browser), false, "keys made for being a friend, and for nothing else")
  for (const part of ["print", "key", "sign"] as const) assert.equal(sharesKeys([second], { ...browser, [part]: second[part] }), true, part)
  // only the second yes's own line may say its friend's keys, and nothing else is added to what it may ask
  const says = reachOf({ id: "b", name: "Sam", what: "second", here: true, seen: 0 })
  assert.equal(says.may("knowMe", {}), true)
  for (const command of ["letFriendIn", "inviteFriend", "friend", "take", "touch", "keys", "live", "code", "limits"] as const) assert.equal(says.may(command, { job: "j" }), false, command)
  assert.equal(says.view("visit"), false)
  assert.equal(reachOf({ id: "b", name: "Sam", what: "friend", here: true, seen: 0 }).may("knowMe", {}), false, "a friend in a job names no keys")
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

test("a circle's sealed invitation carries a friend's code only for the key it was sealed to, and opens as before without one", () => {
  const me = newKeys(), mine = { secret: b64(me.secret), public: b64(me.public) }, token = "T".repeat(86)
  const code = () => writeCode({ meet: crypto.getRandomValues(new Uint8Array(16)), mac: newKeys().public, secret: crypto.getRandomValues(new Uint8Array(16)) })
  const circle = code(), friend = code()
  assert.deepEqual(openInvitation(mine, token, sealInvitation(mine.public, token, { code: circle, circle: "Hikers" })), { code: circle, circle: "Hikers" })
  assert.deepEqual(openInvitation(mine, token, sealInvitation(mine.public, token, { code: circle, circle: "Hikers", friend })), { code: circle, circle: "Hikers", friend })
  assert.deepEqual(openInvitation(mine, token, sealInvitation(mine.public, token, { code: circle, circle: "Hikers", friend: "not a code" })), { code: circle, circle: "Hikers" })
  const other = newKeys()
  assert.equal(openInvitation({ secret: b64(other.secret), public: b64(other.public) }, token, sealInvitation(mine.public, token, { code: circle, circle: "Hikers", friend })), undefined)
  // the longest name a circle has, with both codes, fits where the sealed words are kept
  assert.ok(sealInvitation(mine.public, token, { code: circle, circle: "\u{1F9D7}".repeat(60), friend }).length <= 1024)
  // made for the key that accepted, it needs no words and is no mail's
  assert.equal(needsWords({ what: "known", to: "sam@example.com", key: mine.public }), false)
})
