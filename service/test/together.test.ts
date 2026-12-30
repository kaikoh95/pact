import assert from "node:assert/strict"
import test from "node:test"
import { joinsNow, mayTake, type About } from "../src/together.ts"

const mac = (meet: string, since: number, as: About["as"] = "alone", chosen?: number) => ({ meet, about: { since, as, ...(chosen !== undefined && { chosen }) } })

test("the first Mac on the account takes the others in, unless its person chose another", () => {
  const rows: [string, ReturnType<typeof mac>[], Record<string, string[]>, string[]?][] = [
    ["two Macs", [mac("new", 2), mac("first", 1)], { first: ["new"], new: [] }],
    ["the newer one was made the main one", [mac("new", 2, "alone", 9), mac("first", 1)], { new: ["first"], first: [] }],
    ["a third comes to a main that is there", [mac("first", 1, "main"), mac("second", 2, "second"), mac("third", 3)], { first: ["third"], second: [], third: [] }],
    ["one that is used by itself is left alone, and takes nobody in", [mac("first", 1, "off"), mac("new", 2)], { first: [], new: [] }],
    ["one its person took off the main Mac", [mac("first", 1, "main"), mac("new", 2)], { first: [], new: [] }, ["new"]],
    ["two that each have Macs are not joined", [mac("first", 1, "main"), mac("other", 2, "main")], { first: [], other: [] }],
  ]
  for (const [name, all, want, skip] of rows) for (const self of all) {
    assert.deepEqual(joinsNow(self, all.filter(one => one !== self), skip), want[self.meet], `${name}: ${self.meet}`)
  }
  assert.deepEqual(joinsNow(mac("new", 2), [{ meet: "older Pact" }]), [], "one that doesn't say is waited for")
})

test("a Mac only joins one that comes before it, so no two are each other's main one", () => {
  const one = (meet: string, since: number, chosen?: number) => ({ meet, about: { since, as: "alone" as const, ...(chosen !== undefined && { chosen }) } })
  const macs = [one("a", 1), one("b", 2), one("c", 2), one("d", 9, 50), one("e", 3, 40)]
  for (const x of macs) for (const y of macs) if (x !== y) assert.notEqual(mayTake(x, y), mayTake(y, x), `${x.meet} ${y.meet}`)
  assert.deepEqual([mayTake(macs[0], macs[1]!), mayTake(macs[3], macs[0]!), mayTake(macs[4], macs[3]!), mayTake({ meet: "x" }, macs[1]!), mayTake(undefined, macs[1]!)], [true, true, false, false, false])
})
