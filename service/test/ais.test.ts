import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { openAis } from "../src/ais.ts"
import { openPrivate } from "../src/private.ts"
import { clock, scripted } from "./scripted.ts"

function ais(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pact-ais-"))
  const store = openPrivate(home)
  t.after(() => { store.close(); rmSync(home, { recursive: true, force: true }) })
  const one = scripted(async () => {}), two = scripted(async () => {}, { id: "codex", name: "Codex" })
  const time = clock()
  let now = 1000
  const open = () => openAis({ brains: [one, two], private: store, now: () => now, later: time.later })
  return { store, one, two, time, open, at: (next: number) => { now = next } }
}

test("Pact asks before it first uses an AI it found", async t => {
  const s = ais(t)
  const all = s.open()
  await all.look()
  assert.deepEqual(all.list().map(ai => [ai.name, ai.state]), [["Claude Code", "not asked"], ["Codex", "not asked"]])
  assert.equal(all.pick(), undefined)
  await all.handlers.ai({ id: "codex", use: true })
  assert.equal(all.pick()!.brain.id, "codex")
  assert.equal(all.list()[1]!.state, "in use")
})

test("the one chosen last is in use, with its model, and it stays so after a restart", async t => {
  const s = ais(t)
  const all = s.open()
  await all.look()
  await all.handlers.ai({ id: "claude", use: true })
  await all.handlers.ai({ id: "codex", use: true, model: "small" })
  assert.deepEqual(all.list().map(ai => ai.state), ["ready", "in use"])
  assert.deepEqual([all.pick()!.brain.id, all.pick()!.model], ["codex", "small"])
  assert.equal(all.pick(["codex"])!.brain.id, "claude")
  const again = s.open()
  await again.look()
  assert.deepEqual([again.pick()!.brain.id, again.pick()!.model], ["codex", "small"])
  await again.handlers.ai({ id: "codex", use: true, model: null })
  assert.equal(again.pick()!.model, undefined)
  await again.handlers.ai({ id: "codex", use: false })
  assert.deepEqual(again.list().map(ai => ai.state), ["in use", "off"])
  assert.equal(again.pick(["claude"]), undefined)
  await assert.rejects(again.handlers.ai({ id: "nobody", use: true }), /doesn't know/)
})

test("one at its limit or signed out isn't picked, and there is news when it has room again", async t => {
  const s = ais(t)
  const all = s.open()
  await all.look()
  await all.handlers.ai({ id: "claude", use: true })
  const room: string[] = []
  all.onRoom(id => room.push(id))
  all.heard("claude", { is: "limit", until: 3_600_000 })
  assert.equal(all.list()[0]!.state, "at its limit")
  assert.equal(all.pick(), undefined)
  s.at(3_600_001)
  await s.time.pass(60_000)
  assert.deepEqual(room, ["claude"])
  assert.equal(all.pick()!.brain.id, "claude")
  all.heard("claude", { is: "signed out" })
  assert.equal(all.pick(), undefined)
  assert.equal(all.list()[0]!.state, "signed out")
  s.one.is = "ready"
  await all.look()
  assert.equal(all.pick()!.brain.id, "claude")
  assert.equal(room.length, 2)
})
