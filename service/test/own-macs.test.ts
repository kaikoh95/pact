import assert from "node:assert/strict"
import test from "node:test"
import type { Browser } from "../src/contract.ts"
import { NOT_A_MAC, openOwnMacs, ownMacSays, TAKEN_OFF, type CameBy } from "../src/own-macs.ts"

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
