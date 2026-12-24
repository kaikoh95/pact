import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import type { Browser, Commands } from "../src/contract.ts"
import { COMMANDS, VIEWS, everything, reachOf } from "../src/reach.ts"

/** The names a type of the contract has, read from its text: types are gone by the time this runs. */
function namesIn(type: "Views" | "Commands") {
  const source = readFileSync(new URL("../src/contract.ts", import.meta.url), "utf8")
  const body = source.split(`export type ${type} = {\n`)[1]!.split("\n}")[0]!
  const names = [...body.matchAll(/^  (\w+):/gm)].map(found => found[1]!)
  // the views that have an id in their name
  if (type === "Views") names.push(...[...source.matchAll(/\[\w+: `(\w+\/)\$\{string\}`\]/g)].map(found => found[1]!))
  return names
}

test("every view and command of the contract is in the table", () => {
  assert.ok(namesIn("Views").includes("job/") && namesIn("Views").includes("draft/") && namesIn("Commands").includes("saveCopy"), "the contract was read")
  assert.deepEqual(Object.keys(VIEWS).sort(), namesIn("Views").sort())
  assert.deepEqual(Object.keys(COMMANDS).sort(), namesIn("Commands").sort())
})

const browser = (what: Browser["what"]): Browser => ({ id: "b", name: "A phone", what, here: true, seen: 0 })

test("your own browser may see everything, and do all but what only the Mac may", () => {
  const mine = reachOf("mine")
  for (const name of ["me", "now", "history", "recipes", "limits", "machine", "ais", "likes", "settings", "stage", "browsers", "job/abc", "recipe/abc", "draft/abc/steps"]) assert.ok(mine.view(name), name)
  const no = ["switch", "show", "door", "code", "pair", "second", "newCircle", "invite", "joinCircle", "stopJoining", "letIn", "circle", "tryRoom", "openRoom", "room", "vote", "check", "getHelp", "list", "help", "checkPart", "addFile", "paid", "share", "reach", "sendRecipe", "keepRecipe", "mac"]
  for (const command of namesIn("Commands") as (keyof Commands)[]) {
    const details = command === "code" ? { what: "mine" } : {}
    assert.equal(mine.may(command, details), !no.includes(command), command)
  }
  assert.ok(!mine.view("second"), "what waits for someone else")
  assert.ok(mine.may("limits", { second: { cents: 1 } }), "whether it gets looser is for the settings to say")
})

test("something new is never open by accident", () => {
  const mine = reachOf("mine")
  for (const name of ["", "passwords", "job", "jobs/a", "constructor", "__proto__", "toString"]) assert.ok(!mine.view(name), name)
  for (const command of ["", "wipe", "constructor", "__proto__", "toString"]) assert.ok(!mine.may(command as keyof Commands, {}), command)
})

test("a friend is refused everything until that is built", () => {
  const theirs = reachOf(browser("friend"))
  for (const name of namesIn("Views")) assert.ok(!theirs.view(name.endsWith("/") ? `${name}abc` : name), name)
  for (const command of namesIn("Commands") as (keyof Commands)[]) assert.ok(!theirs.may(command, {}), command)
  assert.ok(reachOf(browser("mine")).view("now"))
})

test("who says a second yes may see what waits for them, say it, and leave, and nothing else", () => {
  const theirs = reachOf(browser("second"))
  for (const name of namesIn("Views")) assert.equal(theirs.view(name.endsWith("/") ? `${name}abc` : name), name === "second", name)
  for (const command of namesIn("Commands") as (keyof Commands)[]) assert.equal(theirs.may(command, {}), command === "second" || command === "notices", command)
  assert.ok(theirs.may("browser", { id: "b", end: true }), "itself")
  assert.ok(!theirs.may("browser", { id: "c", end: true }) && !theirs.may("browser", null), "nobody else")
})

test("a browser away from the Mac isn't told the words another one is waiting with", () => {
  const value = { list: [], asks: [{ id: "a", name: "Someone", words: ["one", "two", "three"] }] }
  assert.deepEqual(reachOf("mine").show("browsers", value), { list: [] })
  assert.equal(everything.show("browsers", value), value)
  assert.deepEqual(value.asks.length, 1, "what was given is left as it was")
})

test("a window on the Mac may do all of it", () => {
  for (const command of namesIn("Commands") as (keyof Commands)[]) assert.ok(everything.may(command, {}), command)
})
