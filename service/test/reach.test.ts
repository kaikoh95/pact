import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import type { Browser, Commands } from "../src/contract.ts"
import { NAMED } from "../src/all-macs.ts"
import { COMMANDS, NOT_FROM_A_MAC, VIEWS, everything, ownMac, reachOf } from "../src/reach.ts"

/** Read from the contract's text: types are gone by the time this runs. */
function namesIn(type: "Views" | "Commands") {
  const source = readFileSync(new URL("../src/contract.ts", import.meta.url), "utf8")
  const body = source.split(`export type ${type} = {\n`)[1]!.split("\n}")[0]!
  const names = [...body.matchAll(/^  (\w+):/gm)].map(found => found[1]!)
  if (type === "Views") names.push(...[...source.matchAll(/\[\w+: `(\w+\/)\$\{string\}`\]/g)].map(found => found[1]!))
  return names
}

test("every view and command of the contract is in the table", () => {
  assert.ok(namesIn("Views").includes("job/") && namesIn("Views").includes("draft/") && namesIn("Commands").includes("saveCopy"), "the contract was read")
  assert.deepEqual(Object.keys(VIEWS).sort(), namesIn("Views").sort())
  assert.deepEqual(Object.keys(COMMANDS).sort(), namesIn("Commands").sort())
})

const browser = (what: Browser["what"]): Browser => ({ id: "b", name: "A phone", what, here: true, seen: 0 })

test("your own browser may see every view and ask every command, as the Mac's window may", () => {
  const mine = reachOf(browser("mine"))
  for (const name of namesIn("Views")) assert.ok(mine.view(name.endsWith("/") ? `${name}abc` : name), name)
  for (const command of namesIn("Commands") as (keyof Commands)[]) {
    assert.ok(mine.may(command, {}), command)
    assert.equal(reachOf("mine").may(command, {}), mine.may(command, {}), command)
  }
  for (const which of ["see", "click", "mic"]) assert.ok(mine.may("switch", { which }), "the Mac's own switches: macOS decides, not Pact")
  assert.ok(mine.may("door", {}) && mine.may("saveCopy", { into: "/Users/ana/Desktop" }) && mine.may("closing", { ask: "quit" }), "nothing is kept for the Mac's window alone")
  assert.ok(mine.may("limits", { second: null }) && mine.may("voice", { spoken: { cents: 1, also: [] } }) && mine.may("code", { what: "mine" }), "what widens power too: it is written down, not refused")
})

test("something new is never open by accident", () => {
  const mine = reachOf("mine")
  for (const name of ["", "passwords", "job", "jobs/a", "constructor", "__proto__", "toString"]) assert.ok(!mine.view(name), name)
  for (const command of ["", "wipe", "constructor", "__proto__", "toString"]) assert.ok(!mine.may(command as keyof Commands, {}), command)
})

test("a friend's and a second yes's browser are still refused everything outside their own", () => {
  const hers = reachOf(browser("second"))
  for (const name of namesIn("Views")) assert.equal(hers.view(name.endsWith("/") ? `${name}abc` : name), name === "second", name)
  for (const command of namesIn("Commands") as (keyof Commands)[]) assert.equal(hers.may(command, {}), command === "second" || command === "notices", command)
  const theirs = reachOf(browser("friend"))
  for (const name of namesIn("Views")) assert.ok(!theirs.view(name.endsWith("/") ? `${name}abc` : name), name)
  for (const command of namesIn("Commands") as (keyof Commands)[]) assert.ok(!theirs.may(command, {}), command)
  for (const who of [hers, theirs]) assert.ok(!who.may("switch", { which: "see" }) && !who.may("door", {}))
  assert.ok(reachOf(browser("mine")).view("now"))
})

test("who says a second yes may see what waits for them, say it, and leave, and nothing else", () => {
  const theirs = reachOf(browser("second"))
  for (const name of namesIn("Views")) assert.equal(theirs.view(name.endsWith("/") ? `${name}abc` : name), name === "second", name)
  for (const command of namesIn("Commands") as (keyof Commands)[]) assert.equal(theirs.may(command, {}), command === "second" || command === "notices", command)
  assert.ok(theirs.may("browser", { id: "b", end: true }), "itself")
  for (const details of [{ to: "sam@example.com", second: 100 }, {}, { circle: "c" }]) {
    assert.ok(!theirs.may("invitePeople", details) && !reachOf(browser("friend")).may("invitePeople", details), "neither they nor a friend invites anybody")
    assert.ok(reachOf("mine").may("invitePeople", details))
  }
  assert.ok(!theirs.may("browser", { id: "c", end: true }) && !theirs.may("browser", null), "nobody else")
})

test("your own browser is shown the words another one is waiting with, as the Mac's window is, so that it can be added from there", () => {
  const value = { list: [], asks: [{ id: "a", name: "Someone", words: ["one", "two", "three"] }] }
  assert.equal(reachOf("mine").show("browsers", value), value)
  assert.equal(everything.show("browsers", value), value)
})

test("a window on the Mac may do all of it", () => {
  for (const command of namesIn("Commands") as (keyof Commands)[]) assert.ok(everything.may(command, {}), command)
})

test("a browser's signing key for a circle is only ever given by that browser, under its own id", () => {
  const key = "c".repeat(64), mine = reachOf(browser("mine"))
  assert.ok(mine.may("circle", { id: "family", phone: { id: "b", key } }), "its own")
  for (const phone of [{ id: "another", key }, { key }, { id: ["b"], key }, null, "b"]) assert.ok(!mine.may("circle", { id: "family", phone }), JSON.stringify(phone))
  assert.ok(mine.may("circle", { id: "family", name: "Family" }), "the rest of the command is as before")
  for (const who of [reachOf(browser("second")), reachOf(browser("friend")), reachOf("mine"), everything]) assert.ok(!who.may("circle", { id: "family", phone: { id: "b", key } }))
  assert.ok(everything.may("circle", { id: "family", lostMac: "mac2" }))
})

// What every command does for another Mac of the person. A new one is in none of these until somebody decides.
const OF_A_WHOLE_MAC = ["ai", "look", "switch", "pause", "login", "settings", "tidy", "saveCopy", "me", "voice", "mac"]
const BY_ANOTHER_WAY: Record<string, string> = {
  onCall: "the call it is about is the one the window is on", hangUp: "the call it is about is the one the window is on",
  note: "every Mac copies the others' notes by itself", filePart: "a file is fetched when it is shown",
  stamp: "it names the Mac itself, and goes by the main Mac", door: "a browser opens on that Mac", account: "each Mac signs in for itself", resetPassport: "a stamp does it", show: "it opens something on that Mac", closing: "it is asked on the Mac that closes",
  limits: "the main Mac keeps them for all", newer: "every Mac looks for itself", suggest: "it is about what is being written in this window",
  update: "it names the Mac itself, and goes by the main Mac",
  newCircle: "a room is on every Mac", invite: "a room is on every Mac", joinCircle: "a room is on every Mac", stopJoining: "a room is on every Mac", comeIn: "a room is on every Mac",
  openRoom: "a room is on every Mac", room: "a room is on every Mac", vote: "a room is on every Mac", check: "a room is on every Mac", checkPart: "a room is on every Mac", paid: "a room is on every Mac",
  letIn: "a room is on every Mac", circle: "a room is on every Mac", chat: "a room is on every Mac", share: "a room is on every Mac", reach: "a room is on every Mac", keepRecipe: "a room is on every Mac",
  invitePeople: "each Mac mails for itself, and anybody can be invited from any of them", invitation: "each Mac keeps those it sent", friend: "each Mac keeps whom it knows",
}

test("every command can be done on another Mac of the person, or there is a reason why not", () => {
  const ways = (name: string) => [Object.hasOwn(NAMED, name), OF_A_WHOLE_MAC.includes(name), Object.hasOwn(BY_ANOTHER_WAY, name)].filter(Boolean).length
  for (const name of Object.keys(COMMANDS) as (keyof Commands)[]) {
    const not = NOT_FROM_A_MAC[name]
    if (not) assert.ok(not.why.length > 10, name)
    if (!not) assert.equal(ways(name), 1, `${name}: does it name a thing (NAMED), is it about a whole Mac, or is there a reason?`)
    if (not?.but || not?.same) assert.equal(ways(name), 1, `${name}: a part of it is allowed, so there has to be a way to ask for it`)
    if (not && !not.but && !not.same && name !== "update") assert.equal(ways(name), 0, name)
  }
  for (const name of [...Object.keys(NAMED), ...OF_A_WHOLE_MAC, ...Object.keys(BY_ANOTHER_WAY)]) assert.ok(Object.hasOwn(COMMANDS, name), name)
})

test("another Mac of the person may do here what a browser paired with this Mac may, but for a short list", () => {
  const far = ownMac(id => id === "kim"), mine = reachOf("mine")
  for (const name of Object.keys(COMMANDS) as (keyof Commands)[]) assert.equal(far.may(name, {}), mine.may(name, {}) && !(NOT_FROM_A_MAC[name] && !["circle", "invitePeople"].includes(name)), name)
  const rows: [keyof Commands, object, boolean][] = [
    ["pair", { id: "kim", yes: true }, true], ["pair", { id: "phone", yes: true }, false], ["browser", { id: "kim", end: true }, true], ["browser", { id: "phone", end: true }, false],
    ["code", { what: "friend" }, true], ["code", { what: "mine" }, false], ["code", { what: "mine", home: true }, false],
    ["circle", { id: "c", name: "Home" }, true], ["circle", { id: "c", lostMac: "m" }, false], ["circle", { id: "c", phone: { id: "p", key: "k" } }, false],
    ["invitePeople", { to: "a@example.com" }, true], ["invitePeople", { to: "a@example.com", second: 100 }, false], ["invitation", { id: "i", back: true }, true], ["invitation", { id: "i", let: true }, false],
    ["mac", { main: true }, true], ["mac", { leave: true }, false], ["mac", { main: true, join: "x" }, false],
  ]
  for (const [name, details, may] of rows) assert.equal(far.may(name, details), may, JSON.stringify([name, details]))
  for (const name of ["my/recipes", "my/job/j", "my/history/20/gym", "my/notes", "my/me", "browsers"]) assert.ok(far.view(name), name)
  for (const name of ["recipes", "job/j", "my/job/mini@j", "my/my/job/j", "my/on/mini/me", "my/myMacs", "my/allNow", "my/account", "my/second", "my/macs", "my/", "my/passwords", "forMac"]) assert.ok(!far.view(name), name)
})

test("a Mac that this one knows to be on its own account may do here what the portal signed in to it may", () => {
  let signedIn = true
  const far = ownMac(id => id === "kim", () => signedIn), portal = reachOf("mine")
  // On a third Mac, by way of the main Mac, for one device only, or another person's yes.
  const never = ["bringMac", "updateMac", "onOther", "onMac", "update", "letMac", "macTells", "ownMac", "till", "work", "notices", "second"]
  for (const name of Object.keys(COMMANDS) as (keyof Commands)[]) assert.equal(far.may(name, {}), portal.may(name, {}) && !never.includes(name), name)
  const rows: [keyof Commands, object, boolean, boolean][] = [
    // details, on the same account, paired with a code only
    ["pair", { id: "phone", yes: true }, true, false], ["browser", { id: "phone", end: true }, true, false], ["code", { what: "mine" }, true, false],
    ["circle", { id: "c", lostMac: "m" }, true, false], ["circle", { id: "c", phone: { id: "p", key: "k" } }, false, false],
    ["invitePeople", { to: "a@example.com", second: 100 }, true, false], ["invitation", { id: "i", let: true }, true, false],
    ["mac", { leave: true }, true, false], ["mac", { main: true }, true, true], ["mac", { join: "x", by: {} }, false, false], ["mac", { both: "Mac" }, false, false],
    ["resetPassport", {}, true, false], ["stamp", { mac: "m", do: "revoke" }, true, false], ["stamp", { mac: "m", do: "again" }, true, false], ["stamp", { mac: "m", do: "pause" }, true, true], ["stamp", { do: "off" }, false, false],
    ["second", { id: "q", yes: true }, false, false], ["onOther", { mac: "third", do: "stop" }, false, false],
  ]
  for (const yes of [true, false]) {
    signedIn = yes
    for (const [name, details, same, code] of rows) assert.equal(far.may(name, details), yes ? same : code, `${yes ? "same account" : "code"} ${JSON.stringify([name, details])}`)
  }
  assert.ok(!far.view("my/stamps") && !far.view("my/myMacs"))
})
