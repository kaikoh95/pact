import { test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { verdict } from "../src/verify.ts"
import { action, gatekeeper, job, pact } from "./fixtures.test.ts"

const log = job()
log.checkpoint()
const proof = { pact: 1, entries: log.entries } as const
const noEnd = "Each entry is as it was signed. The record has no end, so later entries may be missing."

test("a whole proof says so, and that nothing was kept to check it against", () => {
  assert.deepEqual(verdict(proof), { ok: true, lines: [noEnd, "Not checked against a kept copy."] })
})
test("with a kept copy it says how far that vouches", () => {
  assert.deepEqual(verdict(proof, log.kept()).lines, ["4 entries. Nothing was changed.", "It matches your kept copy up to entry 3."])
  assert.deepEqual(verdict(proof, { ...log.kept(), checkpoints: [] }).lines,
    [noEnd, "Your kept copy has its keys but no checkpoint of it, so it could have been rewritten."])
})
test("a record that has its end says that nothing was changed", () => {
  const ended = job()
  ended.add(gatekeeper, { kind: "pact.closed", outcome: "done", result: "a".repeat(64) })
  assert.equal(verdict({ pact: 1, entries: ended.entries }).lines[0], `${ended.entries.length} entries. Nothing was changed.`)
  assert.equal(verdict({ pact: 1, entries: ended.entries.slice(0, -1) }).lines[0], noEnd)
})
test("anything that isn't signed is refused, in an entry and beside the entries", () => {
  for (const [i, entry] of log.entries.entries()) {
    const entries = log.entries.with(i, { ...entry, note: "paid $1 only" } as never)
    assert.deepEqual(verdict({ pact: 1, entries }), { ok: false, lines: [`Entry ${i + 1} was changed after it was signed.`] })
  }
  assert.deepEqual(verdict({ ...proof, note: "checked by the bank" }), { ok: false, lines: ["This isn't a Pact proof."] })
})
test("each problem is one plain line that names the entry", () => {
  const said = (entries: unknown, kept?: unknown) => {
    const found = verdict({ pact: 1, entries }, kept as never)
    assert.equal(found.ok, false)
    return found.lines.join(" ")
  }
  const edited = structuredClone(log.entries)
  edited[1]!.at = 99
  assert.equal(said(edited), "Entry 2 was changed after it was signed.")
  assert.equal(said(log.entries.slice(1)), "Something is missing or out of order at entry 1.")
  assert.equal(said(log.entries.slice(0, 2), log.kept()), "The record stops short. Entry 3 and what came after it are missing.")
})
test("what is not a proof, or not a kept copy, is not read as one", () => {
  for (const file of [null, 5, {}, { pact: 2, entries: [] }, { pact: 1, entries: "x" }]) {
    assert.deepEqual(verdict(file), { ok: false, lines: ["This isn't a Pact proof."] })
  }
  assert.deepEqual(verdict(proof, {} as never), { ok: false, lines: ["The kept copy isn't one Pact made."] })
})
test("the command reads the files, prints what it found and ends with 1 if something is wrong", () => {
  const folder = mkdtempSync(join(tmpdir(), "pact-verify-"))
  try {
    const [good, kept, cut, junk] = ["good", "kept", "cut", "junk"].map(name => join(folder, `${name}.json`)) as [string, string, string, string]
    writeFileSync(good, JSON.stringify(proof))
    writeFileSync(kept, JSON.stringify(log.kept()))
    writeFileSync(cut, JSON.stringify({ pact: 1, entries: log.entries.slice(0, 2) }))
    writeFileSync(junk, "{ not json")
    const run = (...files: string[]) => spawnSync(process.execPath, ["engine/src/verify.ts", ...files], { encoding: "utf8", timeout: 10_000 })
    assert.deepEqual([run(good).status, run(good).stdout], [0, `${noEnd}\nNot checked against a kept copy.\n`])
    assert.equal(run(good, kept).status, 0)
    assert.equal(run(cut, kept).status, 1)
    for (const args of [[junk], [join(folder, "none.json")], [good, junk], []]) assert.equal(run(...args).status, 1, args.join(" "))
    assert.equal(run(junk).stdout, "That file can't be read.\n")
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
test("only the checker reaches for Node, and only to read its files", () => {
  const names = ["canon", "crypto", "record", "state", "gate", "messaging", "meaning", "words", "money", "recipe", "why", "types"]
  for (const name of names) {
    for (const [, from] of readFileSync(`engine/src/${name}.ts`, "utf8").matchAll(/(?:from|import\()\s*"([^"]+)"/g)) {
      assert.match(from!, /^(\.\/\w+\.ts|@noble\/(curves\/ed25519|hashes\/sha2)\.js)$/, `${name} imports ${from}`)
    }
  }
  assert.doesNotMatch(readFileSync("engine/src/verify.ts", "utf8"), /^import .* from "node:/m)
})
test("a broken rule is said in plain words", () => {
  const bad = job()
  bad.add(pact, { kind: "action.asked", action: action("a1", "pay") })
  bad.checkpoint()
  bad.add(gatekeeper, { kind: "action.decided", action: "a1", outcome: "allow", reason: "ok" })
  assert.deepEqual(verdict({ pact: 1, entries: bad.entries }), { ok: false, lines: ["Entry 6 breaks Pact's own rules: it was allowed without a yes."] })
})
