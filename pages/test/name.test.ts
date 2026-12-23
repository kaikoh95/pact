// What a paired browser is called on the Mac. An iPhone's Home Screen copy keeps its own keys, so it is a line of
// its own beside Safari's, and the two have to be told apart.
import assert from "node:assert/strict"
import test from "node:test"
import { nameOfThis } from "../src/portal/name.ts"

const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1"
const ipad = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15"

test("an iPhone's Safari and its Home Screen copy are two names", () => {
  assert.equal(nameOfThis(iphone, false, 5), "iPhone, Safari")
  assert.equal(nameOfThis(iphone, true, 5), "iPhone, Home Screen")
  // The copy's name for itself has no "Safari" in it.
  assert.equal(nameOfThis(iphone.replace(/ Version.*/, " Mobile/15E148"), true, 5), "iPhone, Home Screen")
})

test("an iPad says it is a Mac, and is known by being touched", () => {
  assert.equal(nameOfThis(ipad, false, 5), "iPad, Safari")
  assert.equal(nameOfThis(ipad, true, 5), "iPad, Home Screen")
  assert.equal(nameOfThis(ipad, false, 0), "Safari on a Mac")
})

test("others are named as before", () => {
  assert.equal(nameOfThis("Mozilla/5.0 (Linux; Android 15) Chrome/140.0 Mobile Safari/537.36", false, 5), "Chrome on Android")
  assert.equal(nameOfThis("Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36 Edg/140.0", true, 0), "Edge on Windows")
})
