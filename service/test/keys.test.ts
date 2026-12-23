import assert from "node:assert/strict"
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import type { IncomingMessage } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { sign, signed } from "../../engine/src/crypto.ts"
import { openDoor, openKeys, ours } from "../src/keys.ts"

function folder(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pact-keys-"))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  return home
}

test("on first start there are three keys, kept for the owner only, and the same ever after", t => {
  const home = folder(t)
  const keys = openKeys(home, "A Mac")
  for (const one of [keys.person, keys.pact, keys.gate]) assert.ok(signed({ a: 1 }, sign({ a: 1 }, one.secret), one.key))
  assert.equal(new Set([keys.person.key, keys.pact.key, keys.gate.key]).size, 3)
  assert.equal(new Set([keys.person.id, keys.person.device, keys.pact.id, keys.gate.id]).size, 4)
  assert.match(keys.person.id, /^[A-Za-z0-9_-]{22}$/)
  assert.equal(statSync(join(home, "keys.json")).mode & 0o777, 0o600)
  chmodSync(join(home, "keys.json"), 0o644)
  assert.deepEqual(openKeys(home, "Renamed Mac"), keys)
  assert.equal(statSync(join(home, "keys.json")).mode & 0o777, 0o600)
})

test("keys that can't be read, or are missing beside a record, are never made anew", t => {
  const home = folder(t)
  writeFileSync(join(home, "keys.json"), '{"person":')
  assert.throws(() => openKeys(home, "A Mac"), /keys.*can't be read/i)
  assert.equal(readFileSync(join(home, "keys.json"), "utf8"), '{"person":')
  rmSync(join(home, "keys.json"))
  writeFileSync(join(home, "record.sqlite"), "x")
  assert.throws(() => openKeys(home, "A Mac"), /keys are missing/i)
  assert.ok(!existsSync(join(home, "keys.json")))
})

const secret = "the-apps-own-secret-32-characters"

test("a code lets one window in once, and it comes back with its key", t => {
  const home = folder(t)
  let now = 1000
  const door = openDoor(home, { secret, now: () => now })
  const code = door.code()
  const key = door.enter({ code })!.key
  assert.match(key, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(door.enter({ code }), null, "used")
  assert.deepEqual(door.enter({ key }), { key })
  assert.deepEqual(openDoor(home, { secret, now: () => now }).enter({ key }), { key }, "also after a restart")
  for (const file of readdirSync(home)) {
    const text = readFileSync(join(home, file), "utf8")
    assert.ok(!text.includes(key) && !text.includes(code) && !text.includes(secret), "kept only as fingerprints")
    assert.equal(statSync(join(home, file)).mode & 0o777, 0o600)
  }
})

test("a wrong code, one older than two minutes, a wrong key and rubbish are shut out", t => {
  let now = 1000
  const door = openDoor(folder(t), { secret, now: () => now })
  const inTime = door.code(), late = door.code()
  now += 120_000
  assert.ok(door.enter({ code: inTime }))
  now += 1
  assert.equal(door.enter({ code: late }), null)
  for (const hello of [{ code: "wrong" }, { key: "wrong" }, { code: "" }, { key: inTime }, { code: 5 }, {}, null, "code", [secret]]) {
    assert.equal(door.enter(hello), null, JSON.stringify(hello))
  }
})

test("the app's own secret works as a code for as long as the service runs", t => {
  let now = 0
  const door = openDoor(folder(t), { secret, now: () => now })
  assert.ok(door.enter({ code: secret }))
  now += 1e9
  assert.ok(door.enter({ code: secret }))
  assert.equal(openDoor(folder(t), { now: () => now }).enter({ code: "" }), null, "no secret, no way in")
})

test("only so many windows and waiting codes are kept, and the oldest go", t => {
  const door = openDoor(folder(t), { now: () => 0 })
  const first = door.code()
  const codes = Array.from({ length: 30 }, () => door.code())
  assert.equal(door.enter({ code: first }), null)
  const early = door.enter({ code: codes.at(-1)! })!.key
  for (let i = 0; i < 100; i++) door.enter({ code: door.code() })
  assert.equal(door.enter({ key: early }), null)
})

test("only this Mac's own address is let through: no foreign Host or Origin", () => {
  const request = (host?: string, origin?: string) => ({ headers: { host, origin }, socket: { localPort: 4180 } }) as unknown as IncomingMessage
  assert.ok(ours(request("127.0.0.1:4180")))
  assert.ok(ours(request("localhost:4180", "http://localhost:4180")))
  assert.ok(ours(request("127.0.0.1:4180", "http://127.0.0.1:4180")))
  for (const [host, origin] of [["evil.example:4180"], ["127.0.0.1:9999"], ["127.0.0.1"], [undefined], ["127.0.0.1:4180", "http://evil.example"], ["127.0.0.1:4180", "null"], ["127.0.0.1:4180", "https://127.0.0.1:4180"], ["127.0.0.1:4180", "http://127.0.0.1:4181"]]) {
    assert.ok(!ours(request(host, origin)), `${host} ${origin}`)
  }
})
