import assert from "node:assert/strict"
import { test } from "node:test"
import type { Settings } from "../src/contract.ts"
import { settingsNow } from "../src/settings.ts"

test("settings stored by 0.1.7 lose the key that is gone and keep the rest", () => {
  const kept: Settings = { theme: "dark", stillness: true, largerText: false, readAloud: true, record: false, offerRecipes: false, wholeScreen: true }
  assert.deepEqual(settingsNow({ ...kept, askedOnce: true } as Settings), kept)
  assert.deepEqual(settingsNow(kept), kept)
})
