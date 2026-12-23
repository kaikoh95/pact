import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { test, type TestContext } from "node:test"
import { check } from "../../engine/src/record.ts"
import type { JobBody } from "../../engine/src/types.ts"
import { newId, openKeys } from "../src/keys.ts"
import { Refused, openRecord } from "../src/record.ts"

const later = 1_000_000
function opening(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pact-record-"))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const keys = openKeys(home, "A Mac")
  const open = () => {
    const record = openRecord(home, keys, () => 500)
    t.after(() => { try { record.close() } catch { /* closed by the test */ } })
    return record
  }
  const opened: JobBody = {
    kind: "pact.opened", terms: { goal: "g", members: [keys.person.id], opened: 1, until: later },
    devices: [{ id: keys.person.device, name: keys.person.name, key: keys.person.key }], gate: keys.gate.key,
  }
  return { home, keys, open, opened }
}

test("the person's own log starts with them, once", t => {
  const { home, keys, open } = opening(t)
  const record = open()
  const [first] = record.entries(record.own)
  assert.equal(first!.event.body.kind, "person.made")
  assert.equal(record.state(record.own).person, keys.person.id)
  record.close()
  const again = open()
  assert.equal(again.own, record.own)
  assert.equal(again.entries(again.own).length, 1)
  assert.equal(statSync(join(home, "record.sqlite")).mode & 0o777, 0o600)
  assert.equal(statSync(join(home, "kept.json")).mode & 0o777, 0o600)
})

test("each entry is signed with the right key, and what the engine refuses is not written", t => {
  const { keys, open, opened } = opening(t)
  const record = open()
  const job = newId()
  assert.throws(() => record.write(job, "person", { kind: "control.returned" }), Refused)
  record.write(job, "person", opened)
  record.write(job, "person", { kind: "passport.added", passport: { pact: keys.pact.id, person: keys.person.id, key: keys.pact.key, avatar: "fire", ai: "An AI" } })
  record.write(job, "pact", { kind: "question.asked", question: "q", words: "p" })
  assert.throws(() => record.write(job, "person", { kind: "control.returned" }), { name: "Refused", message: "They are not in control." })
  assert.throws(() => record.write(job, "gate", { kind: "steer.given", words: "p" }), Refused)
  assert.deepEqual(record.entries(job).map(entry => [entry.n, entry.event.by.as, entry.at]), [[1, "person", 500], [2, "person", 500], [3, "pact", 500]])
  assert.deepEqual(check(record.entries(job)), { ok: true, upTo: 0 })
  assert.equal(record.state(job).n, 3)
  assert.throws(() => { record.entries(job)[0]!.event.body = opened }, TypeError)
  record.state(job).n = 99
  assert.equal(record.state(job).n, 3)
})

test("a checkpoint is kept apart, and a record rewritten behind it is caught and not added to", t => {
  const { home, keys, open, opened } = opening(t)
  const record = open()
  const job = newId()
  record.write(job, "person", opened)
  record.write(job, "person", { kind: "steer.given", words: "p" })
  record.seal(job)
  record.seal(job)
  assert.equal(record.entries(job).length, 3, "sealed once")
  assert.equal(record.state(job).sealed, true)
  const kept = JSON.parse(readFileSync(join(home, "kept.json"), "utf8"))
  assert.equal(kept.gate, keys.gate.key)
  assert.deepEqual(kept.checkpoints, [{ log: job, n: 2, head: record.entries(job)[1]!.hash }])
  assert.deepEqual(record.checked(job), { entries: 3, ok: true })
  record.close()
  const db = new DatabaseSync(join(home, "record.sqlite"))
  assert.throws(() => db.exec("UPDATE entries SET n = n"), /only ever added to/)
  db.prepare("DELETE FROM entries WHERE log = ? AND n > 1").run(job)
  db.close()
  const again = open()
  assert.deepEqual(again.checked(job), { entries: 1, ok: false, problem: "missing" })
  assert.throws(() => again.write(job, "person", { kind: "steer.given", words: "p" }), /record was changed/)
})

test("a whole job can be dropped, with its checkpoints, and the person's own log can't", t => {
  const { home, open, opened } = opening(t)
  const record = open()
  const one = newId(), two = newId()
  for (const job of [one, two]) { record.write(job, "person", opened); record.seal(job) }
  record.drop(one)
  assert.deepEqual(record.entries(one), [])
  assert.equal(record.state(one).status, "new")
  assert.deepEqual(JSON.parse(readFileSync(join(home, "kept.json"), "utf8")).checkpoints.map((point: { log: string }) => point.log), [two])
  assert.throws(() => record.drop(record.own))
  assert.equal(record.entries(two).length, 2)
})

test("a kept copy that can't be read is not written over", t => {
  const { home, open } = opening(t)
  open().close()
  writeFileSync(join(home, "kept.json"), "{")
  assert.throws(open, /kept copy.*can't be read/i)
  assert.equal(readFileSync(join(home, "kept.json"), "utf8"), "{")
})

test("whoever is told of an entry is told after it is written", t => {
  const { open, opened } = opening(t)
  const record = open()
  const heard: string[] = []
  record.onWrite(log => heard.push(`${log} ${record.entries(log).length}`))
  record.write("j", "person", opened)
  assert.deepEqual(heard, ["j 1"])
})

test("stopped in the middle of a write, it opens again with everything up to it", async t => {
  const { home, open, opened } = opening(t)
  const at = (name: string) => JSON.stringify(new URL(`../src/${name}.ts`, import.meta.url).href)
  const code = `import { openRecord } from ${at("record")}
    import { openKeys } from ${at("keys")}
    const record = openRecord(${JSON.stringify(home)}, openKeys(${JSON.stringify(home)}, "A Mac"), () => 500)
    record.write("job", "person", ${JSON.stringify(opened)})
    for (let i = 0; ; i++) { record.write("job", "person", { kind: "steer.given", words: "p" + i }); record.seal("job"); process.stdout.write(record.entries("job").length + "\\n") }`
  const child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "inherit"], timeout: 30_000 })
  let written = 0
  child.stdout.on("data", data => {
    written = Number(String(data).trim().split("\n").at(-1))
    if (written > 30) child.kill("SIGKILL")
  })
  await new Promise(done => child.on("close", done))
  const record = open()
  assert.ok(record.entries("job").length >= written)
  assert.equal(record.checked("job").ok, true)
  record.write("job", "person", { kind: "steer.given", words: "after" })
  record.seal("job")
  assert.equal(record.checked("job").ok, true)
})

test("a write the disk refuses changes nothing", { skip: process.getuid?.() === 0 }, t => {
  const { home, open, opened } = opening(t)
  const record = open()
  record.write("j", "person", opened)
  chmodSync(home, 0o500)
  try {
    assert.throws(() => record.write("j", "person", { kind: "steer.given", words: "p" }))
  } finally {
    chmodSync(home, 0o700)
  }
  assert.equal(record.entries("j").length, 1)
  assert.equal(record.state("j").n, 1)
  record.write("j", "person", { kind: "steer.given", words: "p" })
  assert.deepEqual(record.checked("j"), { entries: 2, ok: true })
})
