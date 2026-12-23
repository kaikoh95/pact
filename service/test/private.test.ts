import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { test, type TestContext } from "node:test"
import { print } from "../../engine/src/crypto.ts"
import { openPrivate } from "../src/private.ts"

function folder(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pact-private-"))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  return home
}
function open(t: TestContext, home = folder(t)) {
  const store = openPrivate(home)
  t.after(() => { try { store.close() } catch { /* closed by the test */ } })
  return { home, store }
}
const like = (words: string) => ({ id: words, words, at: 1 })
const bytesOf = (home: string) => readdirSync(home).map(file => readFileSync(join(home, file), "latin1")).join("")

test("things are kept by kind and id, in the order they were first put, and outlive the service", t => {
  const { home, store } = open(t)
  assert.equal(store.get("like", "a"), undefined)
  store.put("like", "a", like("a"))
  store.put("like", "b", like("b"))
  store.put("like", "a", { id: "a", words: "other", at: 2 })
  store.put("known", "a", { name: "a" })
  assert.deepEqual(store.list("like").map(one => one.words), ["other", "b"])
  store.remove("like", "b")
  store.close()
  const again = open(t, home).store
  assert.deepEqual(again.list("like"), [{ id: "a", words: "other", at: 2 }])
  assert.equal(statSync(join(home, "private.sqlite")).mode & 0o777, 0o600)
})

test("some belong to a job, and are listed by it", t => {
  const { store } = open(t)
  store.put("message", "1", { id: "1", from: "you", words: "hi", at: 1 }, "j1")
  store.put("message", "2", { id: "2", from: "pact", words: "yes", at: 2 }, "j2")
  store.put("message", "1", { id: "1", from: "you", words: "hello", at: 1 })
  assert.deepEqual(store.list("message", "j1").map(one => one.words), ["hello"], "changing it leaves it with its job")
  assert.equal(store.list("message").length, 2)
  assert.deepEqual(store.sizes(["message"]).map(one => one.job).sort(), ["j1", "j2"])
})

test("every change is told, once, and no more after the listener leaves", t => {
  const { store } = open(t)
  const heard: unknown[] = []
  const stop = store.onChange((...what) => heard.push(what))
  store.put("like", "a", like("a"), "j")
  store.remove("like", "a")
  store.remove("like", "nothing")
  stop()
  store.put("like", "b", like("b"))
  assert.deepEqual(heard, [["like", "a", "j"], ["like", "a", "j"]])
})

test("kept contents get a salt of their own, and forgetting a job leaves no trace of its words", t => {
  const { home, store } = open(t)
  const secret = "Ana Tan's very own words 9c1f7"
  const one = store.keep(secret, "j1"), two = store.keep(secret, "j1"), bytes = store.keep(new TextEncoder().encode("picture"), "j2")
  assert.notEqual(one, two)
  const kept = store.get("print", one)!
  assert.equal(print(kept.text!, kept.salt), one)
  assert.equal(print(Buffer.from(store.get("print", bytes)!.bytes!, "base64"), store.get("print", bytes)!.salt), bytes)
  store.put("job", "j1", { title: secret } as never)
  store.put("message", "m", { id: "m", from: "you", words: secret, at: 1 }, "j1")
  for (let i = 0; i < 200; i++) store.put("like", "x" + i, like("x".repeat(100) + i)) // fills pages around them
  assert.ok(bytesOf(home).includes(secret))
  const gone: string[] = []
  store.onChange(kind => gone.push(kind))
  store.forget("j1")
  assert.deepEqual(gone.sort(), ["job", "message", "print", "print"])
  assert.equal(store.get("print", one), undefined)
  assert.equal(store.get("job", "j1"), undefined)
  assert.ok(store.get("print", bytes), "another job's stays")
  assert.ok(!bytesOf(home).includes(secret), "not in the database, nor in a journal beside it")
})

test("a database from a newer Pact, or a broken one, is refused and left as it is", t => {
  const home = folder(t)
  const db = new DatabaseSync(join(home, "private.sqlite"))
  db.exec("PRAGMA user_version = 9")
  db.close()
  assert.throws(() => openPrivate(home), /newer Pact/)
  writeFileSync(join(home, "private.sqlite"), "not a database at all ".repeat(100))
  assert.throws(() => openPrivate(home), /can't be read/)
  assert.match(readFileSync(join(home, "private.sqlite"), "utf8"), /^not a database/)
})

test("a write that fails changes nothing and tells nobody", { skip: process.getuid?.() === 0 }, t => {
  const { home, store } = open(t)
  store.put("like", "a", like("a"), "j")
  let told = 0
  store.onChange(() => told++)
  chmodSync(home, 0o500)
  try {
    assert.throws(() => store.put("like", "b", like("b")))
    assert.throws(() => store.forget("j"))
  } finally {
    chmodSync(home, 0o700)
  }
  assert.equal(told, 0)
  assert.deepEqual(store.list("like").map(one => one.id), ["a"])
  store.put("like", "b", like("b"))
})

test("stopped in the middle of a write, it opens again with everything up to it", async t => {
  const home = folder(t)
  const code = `import { openPrivate } from ${JSON.stringify(new URL("../src/private.ts", import.meta.url).href)}
    const store = openPrivate(${JSON.stringify(home)})
    for (let i = 0; ; i++) { store.put("like", "n" + i, { id: "n" + i, words: "w".repeat(20000), at: i }); process.stdout.write(i + "\\n") }`
  const child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "inherit"], timeout: 20_000 })
  let written = 0
  child.stdout.on("data", data => {
    written = Number(String(data).trim().split("\n").at(-1))
    if (written > 40) child.kill("SIGKILL")
  })
  await new Promise(done => child.on("close", done))
  const { store } = open(t, home)
  const kept = store.list("like")
  assert.ok(kept.length > written)
  assert.ok(kept.every((one, i) => one.id === "n" + i && one.words.length === 20000))
})
