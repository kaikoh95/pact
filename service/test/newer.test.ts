import assert from "node:assert/strict"
import { test } from "node:test"
import { openNewer } from "../src/newer-ask.ts"
import { macVersion, newerFor, newerIn, older, parts, releaseAnswer, releasePage, repositoryOf, versionNews } from "../src/newer.ts"

test("versions are compared part by part as numbers, and what is no version is never older or newer", () => {
  const table: [string, string, boolean][] = [
    ["0.1.9", "0.1.10", true], ["0.1.10", "0.1.9", false], ["0.1.14", "0.1.14", false], ["0.1.14", "0.2.0", true], ["0.9.9", "1.0.0", true],
    ["1.0", "1.0.1", true], ["1.0.0", "1.0", false], ["v0.1.14", "0.1.15", true],
    ["0.1.14", "0.1.15-beta", false], ["0.1.14", "newest", false], ["", "0.1.15", false], ["0.1.14", "0.1.x", false],
  ]
  for (const [one, than, said] of table) assert.equal(older(one, than), said, `${one} before ${than}`)
  assert.deepEqual(parts("v0.1.15"), [0, 1, 15])
  for (const no of ["0.1.15-rc.1", "v", "1..2", "1.2.3.4.5", " 0.1.15", 15, null, undefined]) assert.equal(parts(no), undefined, String(no))
})

test("the repository is read from package.json's field in each way it is written, and names both addresses", () => {
  for (const field of ["github:someone/pact", "someone/pact", "https://github.com/someone/pact", "https://github.com/someone/pact.git", "git+https://github.com/someone/pact.git", { type: "git", url: "git+https://github.com/someone/pact.git" }]) {
    assert.equal(repositoryOf(field), "someone/pact", JSON.stringify(field))
  }
  for (const field of [undefined, "", 7, {}, "https://example.com/someone/pact", "someone/pact/more", "https://github.com/someone/pact?x=1"]) assert.equal(repositoryOf(field), undefined, JSON.stringify(field))
  assert.equal(releaseAnswer("someone/pact"), "https://api.github.com/repos/someone/pact/releases/latest")
  assert.equal(releasePage("someone/pact"), "https://github.com/someone/pact/releases/latest")
})

test("only a release that is newer, whole and has a .dmg counts", () => {
  const dmg = "https://github.com/someone/pact/releases/download/v0.1.15/Pact-0.1.15-mac-arm64.dmg"
  const zip = { name: "Pact-0.1.15-mac-arm64.zip", browser_download_url: dmg.replace(".dmg", ".zip") }
  const release = (more: object = {}) => ({ tag_name: "v0.1.15", draft: false, prerelease: false, assets: [zip, { browser_download_url: dmg }], body: "not read", ...more })
  const table: [string, unknown, string, string | undefined][] = [
    ["newer", release(), "0.1.14", "0.1.15"],
    ["by number, not by letter", release({ tag_name: "v0.1.10" }), "0.1.9", "0.1.10"],
    ["the same", release(), "0.1.15", undefined],
    ["older than this one", release(), "0.2.0", undefined],
    ["a draft", release({ draft: true }), "0.1.14", undefined],
    ["a prerelease", release({ prerelease: true }), "0.1.14", undefined],
    ["a tag that is no version", release({ tag_name: "v0.1.15-rc.1" }), "0.1.14", undefined],
    ["no tag", release({ tag_name: undefined }), "0.1.14", undefined],
    ["no .dmg", release({ assets: [zip] }), "0.1.14", undefined],
    ["no assets", release({ assets: undefined }), "0.1.14", undefined],
    ["a .dmg that isn't https", release({ assets: [{ browser_download_url: "http://example.com/Pact.dmg" }] }), "0.1.14", undefined],
    ["too many asked", { message: "API rate limit exceeded" }, "0.1.14", undefined],
    ["nothing", null, "0.1.14", undefined],
    ["a list", [release()], "0.1.14", undefined],
  ]
  for (const [what, answer, have, said] of table) assert.equal(newerIn(answer, have)?.version, said, what)
  assert.deepEqual(newerIn(release(), "0.1.14"), { version: "0.1.15", dmg })
})

test("the version spots say one thing: nothing, the Mac is older, or a newer Pact is out", () => {
  const table: [string, Parameters<typeof versionNews>[0], ReturnType<typeof versionNews>][] = [
    ["the Mac's window, nothing newer", { page: "0.1.14", away: false }, undefined],
    ["the Mac's window, a newer one out", { page: "0.1.14", away: false, newer: "0.1.15" }, "newer"],
    ["the Mac's window, what was found is its own", { page: "0.1.15", away: false, newer: "0.1.15" }, undefined],
    ["the Mac's window, what was found is older", { page: "0.1.15", away: false, newer: "0.1.9" }, undefined],
    ["away, the same", { page: "0.1.14", away: true, mac: "0.1.14" }, undefined],
    ["away, the Mac older than the page", { page: "0.1.15", away: true, mac: "0.1.14" }, "mac older"],
    ["away, both: one line", { page: "0.1.15", away: true, mac: "0.1.14", newer: "0.1.15" }, "mac older"],
    ["away, both, and a newer one than the page too", { page: "0.1.15", away: true, mac: "0.1.14", newer: "0.1.16" }, "mac older"],
    ["away, page and Mac the same, a newer one out", { page: "0.1.14", away: true, mac: "0.1.14", newer: "0.1.15" }, "newer"],
    ["away, the Mac ahead of the page, a newer one out", { page: "0.1.14", away: true, mac: "0.1.15", newer: "0.1.16" }, "newer"],
    ["away, the Mac ahead of the page", { page: "0.1.14", away: true, mac: "0.1.15" }, undefined],
    ["away, a Mac that doesn't say its version", { page: "0.1.15", away: true }, undefined],
    ["away, a Mac that doesn't say its version, a newer one out", { page: "0.1.15", away: true, newer: "0.1.16" }, undefined],
  ]
  for (const [what, given, said] of table) assert.equal(versionNews(given), said, what)
})

test("the Mac asks its own repository soon after the start, daily and when Settings opens after an hour, tells once of each version, and is silent when it fails", async () => {
  const dmg = { browser_download_url: "https://github.com/someone/pact/releases/download/v/Pact.dmg" }
  let at = 0, changes = 0, kept: string | undefined
  const waits: { ms: number; done: () => void }[] = [], asked: string[] = [], notices: string[] = []
  let answer: () => { status: number; json(): Promise<unknown> } = () => { throw new Error("not online") }
  const newer = openNewer({
    version: "0.1.14", repository: "someone/pact", now: () => at,
    get: async address => { asked.push(address); return answer() },
    later: (ms, done) => { waits.push({ ms, done }); return () => {} },
    told: { get: () => kept, put: version => void (kept = version) }, changed: () => changes++, notify: version => notices.push(version),
  })
  const settle = () => new Promise(done => setImmediate(done))
  const release = (tag: string) => () => ({ status: 200, json: async () => ({ tag_name: tag, assets: [dmg] }) })
  assert.deepEqual([asked.length, waits.map(wait => wait.ms)], [0, [10_000]], "nothing is asked at the very start")

  waits.shift()!.done()
  await settle()
  assert.deepEqual(asked, ["https://api.github.com/repos/someone/pact/releases/latest"])
  assert.deepEqual([newer.newer(), notices, changes, waits.map(wait => wait.ms)], [undefined, [], 0, [24 * 60 * 60 * 1000]])

  answer = release("v0.1.15")
  newer.opened()
  at += 60 * 60 * 1000 + 1
  newer.opened()
  await settle()
  assert.deepEqual([asked.length, newer.newer(), notices, changes, kept], [2, "0.1.15", ["0.1.15"], 1, "0.1.15"])

  for (const failed of [() => ({ status: 403, json: async () => ({}) }), () => ({ status: 429, json: async () => ({}) }), () => ({ status: 200, json: async () => { throw new Error("no JSON") } })]) {
    answer = failed
    waits.shift()!.done()
    await settle()
  }
  assert.deepEqual([asked.length, newer.newer(), notices, changes], [5, "0.1.15", ["0.1.15"], 1], "a failure changes nothing and says nothing")

  answer = release("v0.1.15")
  waits.shift()!.done()
  await settle()
  assert.deepEqual(notices, ["0.1.15"], "the same version is told of once")
  answer = release("v0.1.16")
  waits.shift()!.done()
  await settle()
  assert.deepEqual([newer.newer(), notices], ["0.1.16", ["0.1.15", "0.1.16"]])

  const again: string[] = []
  const next = openNewer({ version: "0.1.14", repository: "someone/pact", now: () => at, get: async () => answer(), later: (ms, done) => { waits.push({ ms, done }); return () => {} }, told: { get: () => kept, put: version => void (kept = version) }, changed() {}, notify: version => again.push(version) })
  waits.pop()!.done()
  await settle()
  assert.deepEqual([next.newer(), again], ["0.1.16", []])

  let none = 0
  openNewer({ version: "0.1.14", repository: undefined, now: () => at, get: async () => { none++; return answer() }, later: () => { none++; return () => {} }, told: { get: () => kept, put() {} }, changed() {}, notify() {} }).opened()
  assert.equal(none, 0, "without a repository nothing is asked")
})

test("the newest Pact known for a Mac is newer than what it runs", () => {
  const rows: [string, string, (string | undefined)[], string | undefined][] = [
    ["nothing known", "0.1.15", [], undefined],
    ["what it found itself", "0.1.15", ["0.1.16"], "0.1.16"],
    ["another Mac runs a newer one", "0.1.15", [undefined, "0.1.16", undefined], "0.1.16"],
    ["the newest of several", "0.1.15", ["0.1.16", "0.1.18", "0.1.17"], "0.1.18"],
    ["the same or older is not newer", "0.1.16", ["0.1.16", "0.1.15"], undefined],
    ["what is no version", "0.1.15", ["latest"], undefined],
  ]
  for (const [name, has, known, want] of rows) assert.equal(newerFor(has, known), want, name)
})

test("what a row says of the Pact on another Mac", () => {
  const rows: [string, Parameters<typeof macVersion>[0], (string | undefined)[], ReturnType<typeof macVersion>][] = [
    ["a Mac from before it said its version", { reach: "here" }, ["0.1.16"], undefined],
    ["up to date", { reach: "here", pact: { version: "0.1.16", updates: true } }, ["0.1.16"], { version: "0.1.16" }],
    ["it found a newer one", { reach: "here", pact: { version: "0.1.15", newer: "0.1.16", updates: true } }, [], { version: "0.1.15", to: "0.1.16" }],
    ["this Mac runs a newer one", { reach: "asleep", pact: { version: "0.1.15", updates: true } }, ["0.1.16"], { version: "0.1.15", to: "0.1.16" }],
    ["it can't update itself", { reach: "here", pact: { version: "0.1.15", newer: "0.1.16" } }, ["0.1.16"], { version: "0.1.15" }],
    ["out of reach: the last known version, and no update", { reach: "away", pact: { version: "0.1.15", newer: "0.1.16", updates: true, at: "going" } }, ["0.1.16"], { version: "0.1.15", away: true }],
    ["updating", { reach: "here", pact: { version: "0.1.15", newer: "0.1.16", updates: true, at: "downloading" } }, [], { version: "0.1.15", to: "0.1.16", at: "downloading" }],
    ["it didn't work", { reach: "here", pact: { version: "0.1.15", newer: "0.1.16", updates: true, said: "The update didn't work. Nothing was changed." } }, [], { version: "0.1.15", to: "0.1.16", said: "The update didn't work. Nothing was changed." }],
  ]
  for (const [name, mac, known, want] of rows) assert.deepEqual(macVersion(mac, known), want, name)
})
