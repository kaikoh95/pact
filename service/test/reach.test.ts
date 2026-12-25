import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import type { Browser, Commands } from "../src/contract.ts"
import { COMMANDS, VIEWS, everything, reachOf } from "../src/reach.ts"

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

const CANNOT_WORK_AWAY: Partial<Record<keyof Commands, string>> = {
  door: "Its address is the Mac's own (127.0.0.1), which opens only in a browser on that Mac.",
}

test("your own browser may see every view and ask every command, except what cannot work away from the Mac", () => {
  const mine = reachOf(browser("mine"))
  for (const name of namesIn("Views")) assert.ok(mine.view(name.endsWith("/") ? `${name}abc` : name), name)
  for (const command of namesIn("Commands") as (keyof Commands)[]) {
    assert.equal(mine.may(command, {}), !Object.hasOwn(CANNOT_WORK_AWAY, command), CANNOT_WORK_AWAY[command] ?? command)
    assert.equal(reachOf("mine").may(command, {}), mine.may(command, {}), command)
  }
  for (const which of ["see", "click", "mic"]) assert.ok(mine.may("switch", { which }), "the Mac's own switches, as its window has them: macOS decides, not Pact")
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
