import assert from "node:assert/strict"
import test from "node:test"
import type { MacLine } from "../../service/src/contract.ts"
import { callMac, everyMac, macChips, onMac, otherMacs } from "../src/look/macs.ts"
import { nextOwn } from "../src/portal/which.ts"

const mac = (id: string, name: string, reach: MacLine["reach"] = "here"): MacLine => ({ id, name, reach, running: 0, has: { recipes: [], apps: [], sites: [] }, jobs: [], asks: [] })

test("a job on another Mac says which, and says so when that Mac can't be reached", () => {
  assert.equal(onMac({ mac: "b7", name: "Mac mini" }), "on Mac mini")
  assert.equal(onMac({ mac: "b7", name: "Mac mini", away: true }), "Can’t reach Mac mini right now")
})

test("the Macs to pick from show only with more than one Mac, and one that can't take an ask says why", () => {
  const rows: [string, MacLine[] | undefined, ReturnType<typeof macChips>][] = [
    ["not known yet", undefined, []],
    ["one Mac", [mac("main", "MacBook")], []],
    ["two Macs", [mac("main", "MacBook"), mac("b7", "Mac mini")], [{ id: "main", name: "MacBook" }, { id: "b7", name: "Mac mini" }]],
    ["one asleep, one out of reach", [mac("main", "MacBook"), mac("b7", "Mac mini", "asleep"), mac("c9", "Old iMac", "away")],
      [{ id: "main", name: "MacBook" }, { id: "b7", name: "Mac mini", off: "asleep" }, { id: "c9", name: "Old iMac", off: "out of reach" }]],
  ]
  for (const [name, macs, want] of rows) assert.deepEqual(macChips(macs), want, name)
})

test("a call is taken by the Mac that was named, or by the one Pact picks, and never by another in its place", () => {
  const view = (self: string, ...macs: MacLine[]) => ({ macs, self })
  const book = mac("main", "MacBook"), mini = mac("b7", "Mac mini")
  const rows: [string, ReturnType<typeof view>, string | undefined, ReturnType<typeof callMac>][] = [
    ["one Mac", view("main", book), undefined, undefined],
    ["as good as each other: the one the page is at", view("b7", book, mini), undefined, { mac: "b7", name: "Mac mini" }],
    ["the near one is busy", view("main", { ...book, running: 2 }, mini), undefined, { mac: "b7", name: "Mac mini" }],
    ["the near one is locked", view("main", { ...book, locked: true }, mini), undefined, { mac: "b7", name: "Mac mini" }],
    ["named, and busy", view("main", book, { ...mini, running: 3 }), "b7", { mac: "b7", name: "Mac mini" }],
    ["named, and asleep", view("main", book, mac("b7", "Mac mini", "asleep")), "b7", { no: "Mac mini is asleep, so it can’t take the call. Call another Mac?" }],
  ]
  for (const [name, macs, named, want] of rows) assert.deepEqual(callMac(macs, named), want, name)
})

test("a browser whose Mac is away goes to the person's next Mac, and stops once each was tried", () => {
  const rows: [string, string[], string, string[], string | undefined][] = [
    ["the other Mac", ["book", "mini"], "book", [], "mini"],
    ["back to the first, which wasn't tried in this round", ["book", "mini"], "mini", [], "book"],
    ["each was tried", ["book", "mini"], "mini", ["book"], undefined],
    ["one Mac only", ["book"], "book", [], undefined],
    ["three Macs, one tried", ["book", "mini", "old"], "mini", ["book"], "old"],
  ]
  for (const [name, own, current, tried, want] of rows) assert.equal(nextOwn(own, current, tried), want, name)
})

test("each other Mac of the person says its Pact, and when it can be updated", () => {
  const book: MacLine = { ...mac("main", "MacBook"), main: true }, mini = (reach: MacLine["reach"], pact?: MacLine["pact"]): MacLine => ({ ...mac("b7", "Mac mini", reach), ...(pact && { pact }) })
  const rows: [string, MacLine, (string | undefined)[], string | undefined][] = [
    ["up to date", mini("here", { version: "0.1.16", updates: true }), ["0.1.16"], undefined],
    ["a newer one is out", mini("here", { version: "0.1.15", newer: "0.1.16", updates: true }), [], "0.1.16"],
    ["this Mac runs a newer one", mini("asleep", { version: "0.1.15", updates: true }), ["0.1.16", undefined], "0.1.16"],
    ["it is updating", mini("here", { version: "0.1.15", newer: "0.1.16", updates: true, at: "downloading" }), [], "0.1.16"],
    ["out of reach", mini("away", { version: "0.1.15", newer: "0.1.16", updates: true }), ["0.1.16"], undefined],
    ["it can't update itself", mini("here", { version: "0.1.15", newer: "0.1.16" }), [], undefined],
    ["an older Pact that doesn't say", mini("here"), ["0.1.16"], undefined],
  ]
  for (const [name, line, known, to] of rows) {
    const [other, ...more] = otherMacs({ macs: [book, line], self: "main" }, known)
    assert.deepEqual([more.length, other!.id, other!.pact?.to], [0, "b7", to], name)
  }
  assert.deepEqual(otherMacs({ macs: [book, mini("here")], self: "b7" }, []).map((one) => [one.id, one.main]), [["main", true]], "seen from the second Mac, the main one is the other")
  assert.deepEqual([otherMacs(undefined, []), otherMacs(null, []), otherMacs({ macs: [book], self: "main" }, [])], [[], [], []])
})

test("a browser shows every Mac it is paired with, also one the Mac it talks to doesn't know, and none twice", () => {
  const book: MacLine = { ...mac("main", "MacBook"), meet: "m1" }, seen = (macs: MacLine[], own: Parameters<typeof everyMac>[1]) =>
    everyMac({ macs, self: "main" }, own).macs.map((one) => [one.id, one.name, one.reach, one.meet])
  const self = ["main", "MacBook", "here", "m1"]
  assert.deepEqual(seen([book], [{ meet: "m2", name: "Mac mini", reach: "here" }]), [self, ["m2", "Mac mini", "here", "m2"]], "not added to each other")
  assert.deepEqual(seen([book, { ...mac("b7", "Mac mini"), meet: "m2" }], [{ meet: "m2", name: "Mac mini", reach: "here" }]), [self, ["b7", "Mac mini", "here", "m2"]], "added to each other")
  assert.deepEqual(seen([book, mac("b7", "Mac mini", "away")], [{ meet: "m2", name: "Mac mini", reach: "here" }]), [self, ["b7", "Mac mini", "here", "m2"]], "lost to the other Mac, but this browser reaches it")
  assert.deepEqual(seen([book], [{ meet: "m2", reach: "away" }]), [self, ["m2", "Another Mac", "away", "m2"]], "it never said its name")
  assert.deepEqual(seen([book, mac("b7", "Mac mini", "away")], []), [self, ["b7", "Mac mini", "away", undefined]], "this browser isn't paired with it")
})
