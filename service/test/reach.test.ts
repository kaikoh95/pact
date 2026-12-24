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
  const no = ["switch", "show", "door", "code", "pair", "newCircle", "invite", "joinCircle", "stopJoining", "letIn", "circle", "openRoom", "room", "vote", "check", "getHelp", "list", "help", "checkPart", "addFile", "paid"]
  for (const command of namesIn("Commands") as (keyof Commands)[]) {
    const details = command === "code" ? { what: "mine" } : {}
    assert.equal(mine.may(command, details), !no.includes(command), command)
  }
  assert.ok(!mine.may("limits", { second: { cents: 1_000_000 } }), "the second yes can't be changed from away")
  assert.ok(mine.may("limits", { oneCents: 5 }))
})

test("something new is never open by accident", () => {
  const mine = reachOf("mine")
  for (const name of ["", "passwords", "job", "jobs/a", "constructor", "__proto__", "toString"]) assert.ok(!mine.view(name), name)
  for (const command of ["", "wipe", "constructor", "__proto__", "toString"]) assert.ok(!mine.may(command as keyof Commands, {}), command)
})

test("a friend and a second are refused everything until they are built", () => {
  for (const what of ["friend", "second"] as const) {
    const theirs = reachOf(browser(what))
    for (const name of namesIn("Views")) assert.ok(!theirs.view(name.endsWith("/") ? `${name}abc` : name), `${what} ${name}`)
    for (const command of namesIn("Commands") as (keyof Commands)[]) assert.ok(!theirs.may(command, {}), `${what} ${command}`)
  }
  assert.ok(reachOf(browser("mine")).view("now"))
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
