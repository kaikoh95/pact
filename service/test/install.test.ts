// mac/install.sh puts a finished build where apps live. Every run here is given a folder of its own as PACT_APPS:
// nothing touches /Applications. The pretend app is signed by mac/sign.sh, with this copy's own certificate.
import assert from "node:assert/strict"
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, test, type TestContext } from "node:test"
import { fileURLToPath } from "node:url"

const repository = fileURLToPath(new URL("../../", import.meta.url))
const script = join(repository, "mac/install.sh")

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "pact-install-")))
after(() => rmSync(scratch, { recursive: true, force: true }))

const plist = (identifier: string) => `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>${identifier}</string>
<key>CFBundleExecutable</key><string>Pact</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
`

/** macOS's own programs don't run as copies, so the pretend app's two are one small program that only waits. */
let waits: string | undefined
function program() {
  if (waits) return waits
  writeFileSync(join(scratch, "waits.c"), "#include <stdlib.h>\n#include <unistd.h>\nint main(int n, char **a) { sleep(n > 1 ? atoi(a[1]) : 60); return 0; }\n")
  execFileSync("/usr/bin/cc", ["-o", join(scratch, "waits"), join(scratch, "waits.c")])
  return waits = join(scratch, "waits")
}

type Kind = { build?: string; signer?: "ours" | "other"; identifier?: string }
const made = new Map<string, string>()
/** A signed pretend Pact.app at `at`. Each kind is signed once and then copied. */
function app(at: string, { build = "one", signer = "ours", identifier = "io.kaikoh.pact" }: Kind = {}) {
  const kind = `${build}-${signer}-${identifier}`
  let template = made.get(kind)
  if (!template) {
    template = join(scratch, "made", kind, "Pact.app")
    mkdirSync(join(template, "Contents/MacOS"), { recursive: true })
    mkdirSync(join(template, "Contents/Resources"))
    writeFileSync(join(template, "Contents/Info.plist"), plist(identifier))
    writeFileSync(join(template, "Contents/Resources/build.txt"), build)
    for (const name of ["Pact", "node"]) cpSync(program(), join(template, "Contents/MacOS", name))
    if (signer === "ours") execFileSync(join(repository, "mac/sign.sh"), [template], { stdio: "pipe" })
    else execFileSync("/usr/bin/codesign", ["--force", "--sign", "-", "--identifier", identifier, template], { stdio: "pipe" })
    made.set(kind, template)
  }
  execFileSync("/usr/bin/ditto", [template, at])
  return at
}

/** A folder for apps and a place for a build, both new. */
function places(t: TestContext, name = "") {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "pact-install-one-")))
  t.after(() => {
    spawnSync("/bin/chmod", ["-R", "-N", folder])
    spawnSync("/bin/chmod", ["-R", "u+w", folder])
    rmSync(folder, { recursive: true, force: true })
  })
  const apps = join(folder, `Apps${name}`), dist = join(folder, `checkout${name}`, "dist")
  mkdirSync(apps)
  mkdirSync(dist, { recursive: true })
  return { folder, apps, dist, build: join(dist, "Pact.app"), installed: join(apps, "Pact.app") }
}

function install(apps: string, args: string[], at = script) {
  const ran = spawnSync("/bin/bash", [at, ...args], { env: { ...process.env, PACT_APPS: apps }, encoding: "utf8", timeout: 40_000 })
  return { code: ran.status, out: ran.stdout, err: ran.stderr }
}

/** Every name in a folder with what it holds, to see that nothing at all changed. */
function held(folder: string) {
  return readdirSync(folder, { recursive: true, encoding: "utf8" }).sort().map(path => {
    const at = join(folder, path), is = lstatSync(at)
    return [path, is.mode, is.isSymbolicLink() ? readlinkSync(at) : is.isFile() ? readFileSync(at).toString("base64") : ""]
  })
}
const which = (bundle: string) => readFileSync(join(bundle, "Contents/Resources/build.txt"), "utf8")
const holds = (bundle: string) => spawnSync("/usr/bin/codesign", ["--verify", "--strict", "--deep", bundle]).status === 0

/** It stopped with one sentence, and neither the folder for apps nor the build changed. */
function refuses(at: { apps: string; dist: string }, args: string[], sentence: string) {
  const before = [held(at.apps), held(at.dist)]
  const ran = install(at.apps, args)
  assert.deepEqual([ran.code, ran.err, ran.out], [1, `${sentence}\n`, ""])
  assert.deepEqual([held(at.apps), held(at.dist)], before)
}

const administrator = (apps: string) => `You need to be an administrator of this Mac to put an app into ${apps}.`
const somethingElse = (apps: string) => `Something else called Pact.app is in ${apps}. Move it away first.`
const buildFirst = "Build it first: pnpm build && mac/build.sh"
const switches = "Open it from there. It asks for two switches in System Settings: to see the screen, and to click and type."

describe("mac/install.sh", { skip: process.platform !== "darwin" && "only a Mac has apps" }, () => {
  test("a first install puts the app there and takes the build away", t => {
    const at = places(t)
    app(at.build)
    const before = held(at.build)

    const ran = install(at.apps, [at.build])

    assert.deepEqual([ran.code, ran.err, ran.out], [0, "", `Pact is in ${at.apps}.\n${switches}\n`])
    assert.deepEqual(held(at.installed), before)
    assert.ok(holds(at.installed))
    assert.deepEqual(readdirSync(at.apps), ["Pact.app"])
    assert.ok(!existsSync(at.build))
  })

  test("an update signed by the same certificate takes the old one's place", t => {
    const at = places(t)
    app(at.installed)
    app(at.build, { build: "two" })

    const ran = install(at.apps, [at.build])

    assert.deepEqual([ran.code, ran.err, ran.out], [0, "", `Pact is in ${at.apps}.\n`])
    assert.equal(which(at.installed), "two")
    assert.ok(holds(at.installed))
    assert.deepEqual(readdirSync(at.apps), ["Pact.app"])
    assert.ok(!existsSync(at.build))
  })

  test("without an argument it installs the build of its own checkout", t => {
    const at = places(t)
    const mac = join(at.folder, "copy/mac")
    mkdirSync(mac, { recursive: true })
    for (const name of ["install.sh", "meets.sh"]) cpSync(join(repository, "mac", name), join(mac, name))
    app(join(mac, "dist/Pact.app"))

    const ran = install(at.apps, [], join(mac, "install.sh"))

    assert.equal(ran.code, 0, ran.err)
    assert.equal(which(at.installed), "one")
    assert.ok(!existsSync(join(mac, "dist/Pact.app")))
  })

  test("a build signed by somebody else is refused", t => {
    const at = places(t)
    app(at.installed)
    app(at.build, { build: "two", signer: "other" })

    refuses(at, [at.build], `This build is signed differently from the Pact in ${at.apps}, so macOS would ask for its two switches again. If you want it all the same, move ${at.installed} to the Trash first.`)
  })

  test("while Pact is open nothing changes", async t => {
    const at = places(t)
    app(at.installed)
    app(at.build, { build: "two" })
    // By another name than its path, as some programs start: what counts is which program runs.
    const open = spawn(join(at.installed, "Contents/MacOS/Pact"), ["60"], { stdio: "ignore", argv0: "somebody" })
    t.after(() => open.kill("SIGKILL"))
    await new Promise((started, failed) => open.once("spawn", () => started(undefined)).once("error", failed))

    refuses(at, [at.build], "Pact is open. Quit it, then run this again.")
    assert.equal(open.exitCode ?? open.signalCode, null, "it was sent no signal")
  })

  test("while Pact is open from the build itself, the build is not taken away", async t => {
    const at = places(t)
    app(at.build)
    const open = spawn(join(at.build, "Contents/MacOS/Pact"), ["60"], { stdio: "ignore", argv0: "somebody" })
    t.after(() => open.kill("SIGKILL"))
    await new Promise((started, failed) => open.once("spawn", () => started(undefined)).once("error", failed))

    refuses(at, [at.build], "Pact is open from this build. Quit it, then run this again.")
    assert.equal(open.exitCode ?? open.signalCode, null, "it was sent no signal")
  })

  test("another app called Pact is never replaced", t => {
    const at = places(t)
    app(at.installed, { identifier: "com.example.pact" })
    app(at.build)

    refuses(at, [at.build], somethingElse(at.apps))
  })

  test("a link called Pact.app is refused and what it points to is untouched", t => {
    const at = places(t)
    const elsewhere = app(join(at.folder, "elsewhere/Pact.app"))
    symlinkSync(elsewhere, at.installed)
    app(at.build, { build: "two" })
    const before = held(elsewhere)

    refuses(at, [at.build], somethingElse(at.apps))
    assert.deepEqual(held(elsewhere), before)
  })

  test("a file called Pact.app is refused", t => {
    const at = places(t)
    writeFileSync(at.installed, "not an app")
    app(at.build)

    refuses(at, [at.build], somethingElse(at.apps))
  })

  test("without a build nothing is touched", t => {
    const at = places(t)
    app(join(at.apps, ".Pact-new.app"))

    refuses(at, [at.build], buildFirst)
  })

  test("a build changed after it was signed is refused before anything is touched", t => {
    const at = places(t)
    app(join(at.apps, ".Pact-old.app"))
    app(at.build)
    writeFileSync(join(at.build, "Contents/Resources/build.txt"), "changed")

    refuses(at, [at.build], buildFirst)
  })

  test("another app given as the build is neither installed nor taken away", t => {
    const at = places(t)
    app(at.build, { identifier: "com.example.pact" })

    refuses(at, [at.build], buildFirst)
  })

  test("the trial build is never installed", t => {
    const at = places(t)
    const trial = app(join(at.dist, "trial/Pact.app"))

    refuses(at, [trial], "The trial build is never installed.")
  })

  test("the app that is already there is not taken for a build", t => {
    const at = places(t)
    app(at.installed)

    refuses(at, [at.installed], `That is the Pact already in ${at.apps}, not a new build.`)
  })

  test("a folder that can't be written to needs an administrator", t => {
    const at = places(t)
    app(at.build)
    chmodSync(at.apps, 0o555)

    refuses(at, [at.build], administrator(at.apps))
  })

  test("a copy left over from a cut-short run is cleaned away", t => {
    const at = places(t)
    app(at.installed)
    mkdirSync(join(at.apps, ".Pact-new.app/Contents"), { recursive: true })
    writeFileSync(join(at.apps, ".Pact-new.app/Contents/half"), "half a copy")
    app(at.build, { build: "two" })

    const ran = install(at.apps, [at.build])

    assert.equal(ran.code, 0, ran.err)
    assert.equal(which(at.installed), "two")
    assert.deepEqual(readdirSync(at.apps), ["Pact.app"])
  })

  test("an app set aside by a cut-short run is put back, and the install goes on", t => {
    const at = places(t)
    const aside = app(join(at.apps, ".Pact-old.app"))
    app(at.build, { build: "two", signer: "other" })

    // Refused only because the old one is back and compared with.
    const refused = install(at.apps, [at.build])
    assert.equal(refused.code, 1)
    assert.match(refused.err, /signed differently/)
    assert.ok(!existsSync(aside))
    assert.equal(which(at.installed), "one")

    cpSync(at.installed, aside, { recursive: true })
    rmSync(at.installed, { recursive: true })
    rmSync(at.build, { recursive: true })
    app(at.build, { build: "two" })
    const ran = install(at.apps, [at.build])

    assert.deepEqual([ran.code, ran.out], [0, `Pact is in ${at.apps}.\n`], ran.err)
    assert.equal(which(at.installed), "two")
    assert.deepEqual(readdirSync(at.apps), ["Pact.app"])
  })

  test("spaces in both paths are no trouble", t => {
    const at = places(t, " with  two spaces")
    app(at.installed)
    app(at.build, { build: "two" })

    const ran = install(at.apps, [at.build])

    assert.equal(ran.code, 0, ran.err)
    assert.equal(which(at.installed), "two")
    assert.deepEqual(readdirSync(at.apps), ["Pact.app"])
    assert.ok(!existsSync(at.build))
  })

  test("a copy that fails halfway leaves the old app whole, and the next run works", t => {
    const at = places(t)
    app(at.installed)
    app(at.build, { build: "two" })
    const before = [held(at.installed), held(at.build)]
    // Folders made in here from now on take nothing: the copy is begun and can't be filled.
    execFileSync("/bin/chmod", ["+a", "everyone deny add_file,add_subdirectory,directory_inherit,only_inherit", at.apps])

    const ran = install(at.apps, [at.build])

    assert.deepEqual([ran.code, ran.err], [1, `Pact couldn't be copied to ${at.apps}, so nothing was changed.\n`])
    assert.deepEqual([held(at.installed), held(at.build)], before)
    assert.deepEqual(readdirSync(at.apps), ["Pact.app"])

    execFileSync("/bin/chmod", ["-N", at.apps])
    assert.equal(install(at.apps, [at.build]).code, 0)
    assert.equal(which(at.installed), "two")
  })

  test("Ctrl-C during the copy leaves the old app and nothing beside it", async t => {
    const at = places(t)
    app(at.installed)
    const big = app(join(at.folder, "big/Pact.app"), { build: "big" })
    // Big enough that the copy and its checks take a while.
    writeFileSync(join(big, "Contents/Resources/big"), Buffer.alloc(200_000_000))
    execFileSync(join(repository, "mac/sign.sh"), [big], { stdio: "pipe" })
    const before = held(at.installed)

    const run = spawn("/bin/bash", [script, big], { env: { ...process.env, PACT_APPS: at.apps }, stdio: "ignore", detached: true })
    const ended = new Promise<number | null>(done => run.once("exit", done))
    while (!existsSync(join(at.apps, ".Pact-new.app")) && run.exitCode === null) await new Promise(again => setTimeout(again, 2))
    process.kill(-run.pid!, "SIGINT") // the script and what it started, as a terminal does

    assert.notEqual(await ended, 0)
    assert.deepEqual(readdirSync(at.apps), ["Pact.app"])
    assert.deepEqual(held(at.installed), before)
    assert.ok(existsSync(big))
  })
})
