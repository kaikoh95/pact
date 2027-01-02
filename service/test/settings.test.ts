import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import type { Settings } from "../src/contract.ts"
import type { Hands } from "../src/hands.ts"
import { openKeys } from "../src/keys.ts"
import { openPrivate } from "../src/private.ts"
import { openRecord } from "../src/record.ts"
import { openSettings, settingsNow } from "../src/settings.ts"
import { openViews } from "../src/views.ts"

test("settings stored by 0.1.7 lose the key that is gone and keep the rest", () => {
  const kept: Settings = { theme: "dark", stillness: true, largerText: false, readAloud: true, record: false, offerRecipes: false }
  assert.deepEqual(settingsNow({ ...kept, askedOnce: true, wholeScreen: true } as Settings), kept)
  assert.deepEqual(settingsNow(kept), kept)
})

test("a shortcut is kept only once the Mac gave it, and given back with null", async t => {
  const home = mkdtempSync(join(tmpdir(), "pact-settings-")), asked: (string | null)[] = []
  mkdirSync(join(home, "files"))
  const store = openPrivate(home), views = openViews(), keys = openKeys(home, "Mac"), record = openRecord(home, keys, () => 1)
  t.after(() => { views.close(); record.close(); store.close(); rmSync(home, { recursive: true, force: true }) })
  const hands: Hands = {
    here: true, mac: undefined, onTold: () => () => {}, onHere: () => () => {}, onPicture: () => () => {}, close() {},
    ask: async (what, details) => {
      if (what === "shortcut") {
        const { keys } = details as { keys: string | null }
        asked.push(keys)
        if (keys === "cmd+k") throw new Error("taken")
      }
      return {} as never
    },
  }
  const { handlers } = openSettings({ record, private: store, hands, views, keys, now: () => 1, firstName: () => "Ana", macName: () => "Mac", currency: () => "USD" })
  const now = () => store.get("settings", "settings")!, set = (details: object) => handlers.settings!(details as never)
  await set({ floatingKeys: "alt+space", floatingAt: [0.9, 0.1] })
  assert.deepEqual([now().floatingKeys, now().floatingAt], ["alt+space", [0.9, 0.1]])
  await assert.rejects(async () => set({ floatingKeys: "cmd+k" }))
  assert.equal(now().floatingKeys, "alt+space", "the one before stays")
  for (const bad of [{ floatingAt: [2, 0] }, { floatingAt: [1] }, { floatingKeys: "" }, { floatingKeys: "alt + p" }, { theme: null }]) await assert.rejects(async () => set(bad), JSON.stringify(bad))
  await set({ floatingKeys: null, floatingAt: null, floating: false })
  assert.deepEqual([asked.at(-1), "floatingKeys" in now(), "floatingAt" in now(), now().floating], [null, false, false, false])
})
