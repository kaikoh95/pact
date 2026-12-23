// The app takes along only what mac/pack.mjs copies. What it leaves out shows here, not first when the app is built.
import assert from "node:assert/strict"
import { execFile, spawn } from "node:child_process"
import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

const repository = fileURLToPath(new URL("../../", import.meta.url))

test("the packed service starts from what was packed", async t => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "pact-packed-")))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  await promisify(execFile)(process.execPath, [join(repository, "mac/pack.mjs"), repository, join(folder, "Resources")])
  const service = spawn(process.execPath, [join(folder, "Resources/service/src/main.ts"), "--app"], {
    env: { ...process.env, PACT_HOME: join(folder, "home") }, stdio: ["pipe", "pipe", "pipe"],
  })
  t.after(() => service.kill("SIGKILL"))
  let errors = ""
  service.stderr.on("data", data => { errors += data })
  service.stdin.write('{"secret":"only-to-see-that-it-starts"}\n')
  const line = await Promise.race([
    new Promise<string>(done => createInterface(service.stdout).once("line", done)),
    new Promise<string>(done => service.once("close", () => done(""))),
  ])
  assert.match(line, /"ready"/, errors)
  const { address } = (JSON.parse(line) as { ready: { address: string } }).ready
  assert.equal((await fetch(address)).status, 200)
  service.stdin.end()
  await new Promise(done => service.once("exit", done))
})
