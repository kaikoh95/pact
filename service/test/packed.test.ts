// The app takes along only what mac/pack.mjs copies. What it leaves out shows here, not first when the app is built.
import assert from "node:assert/strict"
import { execFile, spawn } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

const repository = fileURLToPath(new URL("../../", import.meta.url))

/** What a line of the list has to say for one package: its name, then its version, in the cells of one row. */
function listed(list: string, name: string, version: string) {
  return list.split("\n").some(line => {
    const [, first = "", second = ""] = line.split("|")
    return (first.includes(`\`${name}\``) || first.includes(`[${name}]`)) && second.split(/,| and /).map(one => one.trim()).includes(version)
  })
}

test("every package the app takes along is named with its version in mac/THIRD-PARTY.md", async t => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "pact-listed-")))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  await promisify(execFile)(process.execPath, [join(repository, "mac/pack.mjs"), repository, folder])
  const list = readFileSync(join(repository, "mac/THIRD-PARTY.md"), "utf8")

  const packed = readdirSync(join(folder, "node_modules"), { recursive: true, encoding: "utf8" })
    .filter(path => path.endsWith("package.json"))
    .map(path => JSON.parse(readFileSync(join(folder, "node_modules", path), "utf8")) as { name?: string; version?: string })
    .filter(one => one.name && one.version)
  // The pages are built into one, so what they took is read from what they import. The portal is no part of the app.
  const pages = readdirSync(join(repository, "pages/src"), { recursive: true, encoding: "utf8" })
    .filter(path => /\.tsx?$/.test(path) && !path.startsWith("portal"))
    .flatMap(path => [...readFileSync(join(repository, "pages/src", path), "utf8").matchAll(/^import\s+(?!type\b)[^"']*["']([^."'][^"']*)["']/gm)].map(match => match[1]!))
    .map(name => name.split("/").slice(0, name.startsWith("@") ? 2 : 1).join("/"))
  const built = [...new Set([...pages, "scheduler"])].map(name => {
    const beside = [join(repository, "node_modules", name), join(realpathSync(join(repository, "node_modules/react-dom")), "..", name)].find(at => existsSync(join(at, "package.json")))!
    return { name, version: (JSON.parse(readFileSync(join(beside, "package.json"), "utf8")) as { version: string }).version }
  })

  assert.ok(packed.length > 3 && built.length > 2)
  assert.deepEqual([...packed, ...built].filter(one => !listed(list, one.name!, one.version!)).map(one => `${one.name} ${one.version}`), [])
})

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
