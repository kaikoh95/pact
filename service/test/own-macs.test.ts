import assert from "node:assert/strict"
import test from "node:test"
import type { Browser } from "../src/contract.ts"
import { NOT_A_MAC, openOwnMacs, ownMacSays, TAKEN_OFF, updateAsker, type CameBy } from "../src/own-macs.ts"

test("a lost Mac is lost everywhere: off every circle's card, and its line to the main Mac ends", () => {
  const kept = new Map<string, CameBy>(), ended: string[] = [], lost: string[] = []
  const macs = openOwnMacs({
    kept: { put: (id, value) => void kept.set(id, value), remove: id => void kept.delete(id), list: () => [...kept.values()] },
    end: browser => void ended.push(browser), lose: (circle, mac) => void lost.push(`${circle} ${mac}`), onCard: () => true,
  })
  macs.came("friends", "mac-f", "line-1")
  macs.came("family", "mac-g", "line-1")
  macs.came("friends", "mac-h", "line-2")
  macs.lost("mac-f")
  assert.deepEqual(lost, ["family mac-g"], "the circle it was asked in has taken it off already")
  assert.deepEqual(ended, ["line-1"])
  assert.deepEqual([...kept.keys()], ["mac-h"])
  macs.lost("nobody's")
  assert.deepEqual(ended, ["line-1"])
})

test("only another Mac of the person is given a circle, and not one that was taken off a card", () => {
  const on = () => true, off = (circle: string, mac: string) => !(circle === "family" && mac === "mac-g"), away = () => undefined
  const friends = { id: "mac-f", circle: "friends" }, family = { id: "mac-g", circle: "family" }
  const rows: [string, Pick<Browser, "what" | "mac">, typeof friends[], (circle: string, mac: string) => boolean | undefined, ReturnType<typeof ownMacSays>][] = [
    ["a joined Mac", { what: "mine", mac: true }, [], on, "yes"],
    ["a joined Mac that has circles", { what: "mine", mac: true }, [friends, family], on, "yes"],
    ["a paired phone or browser", { what: "mine" }, [], on, "not a Mac"],
    ["a Mac paired before Macs were marked, given a circle then", { what: "mine" }, [friends], on, "yes"],
    ["a browser of the one who says a second yes", { what: "second" }, [], on, "not a Mac"],
    ["a second-yes browser that says it is a Mac", { what: "second", mac: true }, [friends], on, "not a Mac"],
    ["a friend who was let in", { what: "friend" }, [], on, "not a Mac"],
    ["a friend who says it is a Mac", { what: "friend", mac: true }, [friends], on, "not a Mac"],
    ["a Mac taken off one card", { what: "mine", mac: true }, [friends, family], off, { lost: "mac-g" }],
    ["an earlier Mac taken off one card", { what: "mine" }, [family], off, { lost: "mac-g" }],
    ["a Mac whose circle is no longer here", { what: "mine", mac: true }, [family], away, "yes"],
  ]
  for (const [name, asker, given, onCard, says] of rows) assert.deepEqual(ownMacSays(asker, given, onCard), says, name)
})

test("a Mac taken off a card elsewhere is lost everywhere at its next ask, and a browser is told no", () => {
  const kept = new Map<string, CameBy>(), ended: string[] = [], lost: string[] = [], off = new Set<string>()
  const macs = openOwnMacs({
    kept: { put: (id, value) => void kept.set(id, value), remove: id => void kept.delete(id), list: () => [...kept.values()] },
    end: browser => void ended.push(browser), lose: (circle, mac) => void lost.push(`${circle} ${mac}`), onCard: (_, mac) => !off.has(mac),
  })
  const mac = { id: "line-1", what: "mine", mac: true } as const
  assert.throws(() => macs.asks({ id: "phone", what: "mine" }), { message: NOT_A_MAC })
  macs.asks(mac)
  macs.came("friends", "mac-f", "line-1")
  macs.came("family", "mac-g", "line-1")
  macs.asks(mac)
  off.add("mac-g")
  assert.throws(() => macs.asks(mac), { message: TAKEN_OFF })
  assert.deepEqual(lost, ["friends mac-f"])
  assert.deepEqual(ended, ["line-1"])
  assert.equal(kept.size, 0)
})

test("an update of Pact is asked for by the person's own browser or another Mac of theirs, and by nobody else", () => {
  const rows: [string, Pick<Browser, "what" | "mac">, ReturnType<typeof updateAsker>][] = [
    ["their own paired browser", { what: "mine" }, "person"],
    ["another Mac of theirs", { what: "mine", mac: true }, "mac"],
    ["a friend", { what: "friend" }, undefined],
    ["somebody from a room, let into a job", { what: "friend" }, undefined],
    ["a friend who says it is a Mac", { what: "friend", mac: true }, undefined],
    ["who says a second yes", { what: "second" }, undefined],
    ["a second yes that says it is a Mac", { what: "second", mac: true }, undefined],
  ]
  for (const [name, asker, want] of rows) assert.equal(updateAsker(asker), want, name)
})

test("a Mac marked lost, and one that was removed, can't ask for an update", () => {
  const kept = new Map<string, CameBy>(), ended: string[] = [], off = new Set<string>()
  const macs = openOwnMacs({
    kept: { put: (id, value) => void kept.set(id, value), remove: id => void kept.delete(id), list: () => [...kept.values()] },
    end: browser => void ended.push(browser), lose: () => {}, onCard: (_, mac) => !off.has(mac),
  })
  const mini = { id: "line-1", what: "mine", mac: true } as const
  const asks = (asker: Pick<Browser, "id" | "what" | "mac">) => { if (updateAsker(asker) === "mac") macs.asks(asker) }
  macs.came("friends", "mac-f", "line-1")
  asks(mini)
  off.add("mac-f")
  assert.throws(() => asks(mini), { message: TAKEN_OFF })
  assert.deepEqual(ended, ["line-1"], "its line to this Mac ends, so it asks nothing more")
  macs.lost("mac-f")
  assert.equal(kept.size, 0)
})
