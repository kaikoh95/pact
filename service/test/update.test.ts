// The owner updates their Mac with their yes. What must hold, each from what is given: only their own windows may ask,
// nothing is fetched but a release of the named repository, a download that doesn't check out is never put in, and
// without their yes nothing happens.
import assert from "node:assert/strict"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { accepts, read } from "../../engine/src/state.ts"
import { device, gate, gatekeeper, job, Log, pact, person } from "../../engine/test/fixtures.test.ts"
import { limits } from "../../engine/src/limits.ts"
import type { Browser } from "../src/contract.ts"
import { everything, reachOf } from "../src/reach.ts"
import { macUpdate } from "../src/update-mac.ts"
import { NO_DOWNLOAD, openUpdate, outcomeOf, releaseFile, releaseHop, swapRefusal, updateLines, UPDATE_WORDS, type Found } from "../src/update.ts"

const browser = (what: Browser["what"]): Browser => ({ id: "b", name: "A phone", what, here: true, seen: 0 })

test("only the owner's own window or paired browser may ask for the update, or see it", () => {
  for (const mine of [everything, reachOf("mine"), reachOf(browser("mine"))]) {
    assert.ok(mine.view("update") && mine.may("update", { to: "0.1.15" }) && mine.may("update", { later: true }))
  }
  for (const what of ["second", "friend"] as const) {
    const theirs = reachOf(browser(what))
    assert.ok(!theirs.view("update"), `${what} isn't shown it`)
    for (const details of [{ to: "0.1.15" }, { later: true }, {}]) assert.ok(!theirs.may("update", details), `${what} can't ask`)
  }
})

const REPO = "someone/pact", FILE = "https://github.com/someone/pact/releases/download/v0.1.15/Pact-0.1.15-mac-arm64.dmg"

test("only a release of the named repository is fetched, over https, and every address it is sent on to is looked at", () => {
  const first: [unknown, boolean][] = [
    [FILE, true],
    ["https://github.com/Someone/Pact/releases/download/v0.1.15/Pact.dmg", true], // GitHub's names don't mind capitals
    ["http://github.com/someone/pact/releases/download/v0.1.15/Pact.dmg", false], // not https
    ["https://github.com/else/pact/releases/download/v0.1.15/Pact.dmg", false], // another owner
    ["https://github.com/someone/pact2/releases/download/v0.1.15/Pact.dmg", false], // another repository
    ["https://github.com/someone/pact/releases/download/v0.1.15/Pact.zip", false],
    ["https://github.com/someone/pact/releases/download/newest/Pact.dmg", false], // the tag is no version
    ["https://github.com/someone/pact/releases/download/v0.1.15/more/Pact.dmg", false],
    ["https://github.com/someone/pact/releases/download/v0.1.15/../../../../else/pact/Pact.dmg", false],
    ["https://github.com/someone/pact/releases/download/v0.1.15/%2e%2e/Pact.dmg", false],
    ["https://github.com/someone/pact/archive/v0.1.15/Pact.dmg", false], // not a release's file
    ["https://github.com.evil.example/someone/pact/releases/download/v0.1.15/Pact.dmg", false], // look-alike hosts
    ["https://github.com@evil.example/someone/pact/releases/download/v0.1.15/Pact.dmg", false],
    ["https://evil.example/github.com/someone/pact/releases/download/v0.1.15/Pact.dmg", false],
    ["https://xgithub.com/someone/pact/releases/download/v0.1.15/Pact.dmg", false],
    ["https://www.github.com/someone/pact/releases/download/v0.1.15/Pact.dmg", false],
    ["https://github.com./someone/pact/releases/download/v0.1.15/Pact.dmg", false],
    ["https://user:secret@github.com/someone/pact/releases/download/v0.1.15/Pact.dmg", false], // a name and password
    ["https://user@github.com/someone/pact/releases/download/v0.1.15/Pact.dmg", false],
    ["https://github.com:8443/someone/pact/releases/download/v0.1.15/Pact.dmg", false], // a port of its own
    ["https://github.com\\@evil.example/someone/pact/releases/download/v0.1.15/Pact.dmg", false],
    [" https://github.com/someone/pact/releases/download/v0.1.15/Pact.dmg", false],
    ["https://objects.githubusercontent.com/github-production-release-asset/1/2", false], // only ever where a download is sent on to
    ["file:///Applications/Pact.dmg", false], ["", false], [undefined, false], [15, false],
  ]
  for (const [address, said] of first) assert.equal(releaseFile(address, REPO), said, String(address))
  assert.equal(releaseFile(FILE, undefined), false, "no repository named: nothing is fetched")

  const sentOn: [unknown, boolean][] = [
    ["https://objects.githubusercontent.com/github-production-release-asset/1/2?sig=abc", true],
    ["https://release-assets.githubusercontent.com/github-production-release-asset/1/2?sig=abc", true],
    [FILE, true],
    ["http://objects.githubusercontent.com/github-production-release-asset/1/2", false],
    ["https://objects.githubusercontent.com.evil.example/a", false],
    ["https://evil.example/objects.githubusercontent.com/a", false],
    ["https://raw.githubusercontent.com/else/pact/main/Pact.dmg", false], // anybody's files
    ["https://objects.githubusercontent.com:444/a", false],
    ["https://x@objects.githubusercontent.com/a", false],
    ["https://github.com/else/pact/releases/download/v0.1.15/Pact.dmg", false],
    ["https://evil.example/Pact.dmg", false],
  ]
  for (const [address, said] of sentOn) assert.equal(releaseHop(address, REPO), said, String(address))
})

test("a download sent on to anywhere else is not followed, and one larger than the platform's bound is not taken", async () => {
  const home = mkdtempSync(join(tmpdir(), "pact-update-"))
  const real = globalThis.fetch
  try {
    const update = macUpdate({ home, resources: join(home, "none") })
    const asked: string[] = []
    const may = (address: string, first: boolean) => first ? releaseFile(address, REPO) : releaseHop(address, REPO)
    const answers: Record<string, () => Response> = {
      [FILE]: () => new Response(null, { status: 302, headers: { location: "https://evil.example/Pact.dmg" } }),
    }
    globalThis.fetch = (async (address: string) => { asked.push(address); return answers[address]!() }) as typeof fetch
    await assert.rejects(update.download(FILE, may, new AbortController().signal))
    assert.deepEqual(asked, [FILE], "the other site was never asked")

    asked.length = 0
    await assert.rejects(update.download("https://evil.example/Pact.dmg", may, new AbortController().signal))
    assert.deepEqual(asked, [], "nor is an address that is no release's")

    const store = "https://release-assets.githubusercontent.com/github-production-release-asset/1/2?sig=abc"
    answers[FILE] = () => new Response(null, { status: 302, headers: { location: store } })
    answers[store] = () => new Response("x", { status: 200, headers: { "content-length": String(limits.app.updateMegabytes * 1024 * 1024 + 1) } })
    await assert.rejects(update.download(FILE, may, new AbortController().signal), /too large/)

    answers[store] = () => new Response("a small file", { status: 200 })
    const got = await update.download(FILE, may, new AbortController().signal)
    assert.ok(got.file.startsWith(join(home, "update")), "into a folder of Pact's own")
    update.clean()
    await new Promise(done => setTimeout(done, 50))
    assert.deepEqual(readdirSync(join(home, "update")), [], "and every try is taken away again")
  } finally {
    globalThis.fetch = real
    rmSync(home, { recursive: true, force: true })
  }
})

const good: Found = { sound: true, identifier: "io.kaikoh.pact", version: "0.1.15", meets: true }
const running = { identifier: "io.kaikoh.pact", version: "0.1.14" }

test("a download is put in only if it is sound, is Pact, is the version announced, is newer, and has the same signer", () => {
  assert.equal(swapRefusal(good, running, "0.1.15"), null)
  const table: [string, Found, typeof running, string][] = [
    ["a signature that doesn't hold", { ...good, sound: false }, running, "0.1.15"],
    ["another signer", { ...good, meets: false }, running, "0.1.15"],
    ["another bundle id", { ...good, identifier: "io.kaikoh.pact2" }, running, "0.1.15"],
    ["no bundle id", { ...good, identifier: undefined }, running, "0.1.15"],
    ["the running app's id isn't known", good, { ...running, identifier: undefined as unknown as string }, "0.1.15"],
    ["the same version", { ...good, version: "0.1.14" }, running, "0.1.14"],
    ["an older version", { ...good, version: "0.1.13" }, running, "0.1.13"],
    ["a newer version than the announced one", { ...good, version: "0.1.16" }, running, "0.1.15"],
    ["an older one under a newer name", { ...good, version: "0.1.13" }, running, "0.1.15"],
    ["no version inside", { ...good, version: undefined }, running, "0.1.15"],
    ["what is no version", { ...good, version: "newest" }, running, "newest"],
  ]
  for (const [what, found, have, announced] of table) assert.notEqual(swapRefusal(found, have, announced), null, what)
})

/** An update with everything that touches the Mac stood in for, and a record that keeps what was written. */
function opened(o: { found?: Found; version?: string; able?: boolean; release?: { version: string; dmg: string } | undefined; download?: "fails" | "waits"; asks?: { version: string; dmg: string } } = {}) {
  const written: { at: number; body: { kind: string } & Record<string, unknown> }[] = [], did: string[] = []
  let pending: { to: string; had: string; folder?: string; pid?: number } | undefined
  let release = "release" in o ? o.release : { version: "0.1.15", dmg: FILE }
  const s = { result: undefined as number | undefined, alive: true, version: o.version ?? "0.1.14" }
  const update = openUpdate({
    get version() { return s.version }, repository: REPO, able: () => o.able !== false,
    release: () => release, ask: async () => { did.push("asked GitHub"); if (o.asks) release = o.asks },
    write: step => void written.push({ at: written.length + 1, body: step }), entries: () => written,
    pending: { get: () => pending, put: next => { pending = next } },
    download: (address, may, stop) => {
      did.push(`download ${address}`)
      assert.ok(may(address, true), "the address is asked about first")
      if (o.download === "fails") return Promise.reject(new Error("offline"))
      if (o.download === "waits") return new Promise((_, fail) => stop.addEventListener("abort", () => fail(new Error("stopped"))))
      return Promise.resolve({ folder: "/home/update/try", file: "/home/update/try/Pact.dmg" })
    },
    check: async () => { did.push("check"); return { found: o.found ?? good, running: { identifier: running.identifier }, app: "/home/update/try/new/Pact.app" } },
    hand: () => { did.push("hand"); return 77 },
    result: () => s.result, alive: () => s.alive,
    clean: folder => void did.push(`clean ${folder ?? "all"}`),
    changed: () => {},
  })
  const settled = () => new Promise(done => setTimeout(done, 5))
  return { update, written, did, s, settled, pending: () => pending }
}
const kinds = (written: { body: Record<string, unknown> }[]) => written.map(({ body }) => body.kind === "update.ended" ? body.outcome : body.kind)

test("no yes, no update: nothing is fetched, written or handed over until the owner says Update, and Later changes nothing", async () => {
  const { update, written, did, settled } = opened()
  update.look()
  assert.deepEqual(update.view(), { to: "0.1.15", lines: [] })
  await update.handler({ later: true })
  await settled()
  assert.deepEqual([written, did], [[], []], "a newer Pact that is known does nothing by itself, and Later does nothing")
  for (const no of [{}, { to: 15 }, { to: "newest" }, { yes: true }]) await assert.rejects(update.handler(no as never), /understand/)
  assert.deepEqual([written, did], [[], []])
})

test("their yes is signed into their record first, then the download, the look at it, and the installer", async () => {
  const { update, written, did, settled, pending } = opened()
  await update.handler({ to: "0.1.15" }, "their-phone")
  assert.deepEqual(written[0]!.body, { kind: "update.approved", version: "0.1.15", had: "0.1.14", from: "their-phone" })
  await settled()
  assert.deepEqual(did, [`download ${FILE}`, "check", "hand"])
  assert.deepEqual(pending(), { to: "0.1.15", had: "0.1.14", folder: "/home/update/try", pid: 77 })
  assert.equal(update.view().at, "going")
  await update.handler({ to: "0.1.15" })
  await settled()
  assert.equal(did.filter(one => one === "hand").length, 1, "asked twice, it is one update")
  assert.deepEqual(kinds(written), ["update.approved"], "nothing is said of how it went before it has")
})

test("a version other than the one that is out, or a Mac that can't update itself, is refused before anything is written", async () => {
  const other = opened()
  await assert.rejects(other.update.handler({ to: "0.1.16" }), /couldn't find/)
  assert.deepEqual(other.did, ["asked GitHub"], "the Mac asks once more, and fetches nothing")
  const older = opened({ release: { version: "0.1.13", dmg: FILE } })
  await assert.rejects(older.update.handler({ to: "0.1.13" }), /couldn't find/)
  const same = opened({ version: "0.1.15" })
  await assert.rejects(same.update.handler({ to: "0.1.15" }), /couldn't find/)
  const unable = opened({ able: false })
  await assert.rejects(unable.update.handler({ to: "0.1.15" }), /can't update/)
  assert.equal(unable.update.view().to, undefined)
  for (const one of [other, older, same, unable]) assert.deepEqual(one.written, [])
  // The page is ahead of the Mac, which hasn't found that release yet: it asks, and goes on with what GitHub says.
  const late = opened({ release: undefined, asks: { version: "0.1.15", dmg: FILE } })
  await late.update.handler({ to: "0.1.15" })
  await late.settled()
  assert.deepEqual(late.did, ["asked GitHub", `download ${FILE}`, "check", "hand"])
})

test("a download that doesn't check out is never handed to the installer: nothing is swapped, it is taken away, and the record says so", async () => {
  const bad: [string, Found][] = [
    ["another signer", { ...good, meets: false }], ["another bundle id", { ...good, identifier: "com.else.app" }],
    ["an older version", { ...good, version: "0.1.13" }], ["the same version", { ...good, version: "0.1.14" }],
    ["not the announced version", { ...good, version: "0.1.16" }], ["a signature that doesn't hold", { ...good, sound: false }],
  ]
  for (const [what, found] of bad) {
    const { update, written, did, settled, pending } = opened({ found })
    await update.handler({ to: "0.1.15" })
    await settled()
    assert.deepEqual(did, [`download ${FILE}`, "check", "clean /home/update/try"], what)
    assert.deepEqual(kinds(written), ["update.approved", "refused"], what)
    assert.deepEqual([update.view().said, update.view().at, pending()], [UPDATE_WORDS.refused(), undefined, undefined], what)
  }
  // An address that is no release of the named repository is never asked for at all.
  const elsewhere = opened({ release: { version: "0.1.15", dmg: "https://evil.example/someone/pact/releases/download/v0.1.15/Pact.dmg" } })
  await elsewhere.update.handler({ to: "0.1.15" })
  await elsewhere.settled()
  assert.deepEqual([elsewhere.did, kinds(elsewhere.written)], [["clean all"], ["update.approved", "refused"]])
})

test("a download that fails changes nothing, and Later while it downloads calls it off", async () => {
  const offline = opened({ download: "fails" })
  await offline.update.handler({ to: "0.1.15" })
  await offline.settled()
  assert.deepEqual([offline.did.includes("hand"), kinds(offline.written), offline.update.view().said], [false, ["update.approved", "failed"], NO_DOWNLOAD])

  const { update, written, did, settled, pending } = opened({ download: "waits" })
  await update.handler({ to: "0.1.15" })
  assert.equal(update.view().at, "downloading")
  await update.handler({ later: true })
  await settled()
  assert.deepEqual([did.includes("check"), did.includes("hand"), did.at(-1)], [false, false, "clean all"])
  assert.deepEqual([kinds(written), update.view().at, update.view().said, pending()], [["update.approved", "later"], undefined, undefined, undefined])
})

test("how it ended is read from which Pact runs afterwards and what the installer ended with, and written once", async () => {
  const table: [string, Parameters<typeof outcomeOf>[0], ReturnType<typeof outcomeOf>][] = [
    ["the new Pact runs", { code: 0, version: "0.1.15", to: "0.1.15" }, "done"],
    ["the new Pact runs, whatever the installer said", { code: 5, version: "0.1.15", to: "0.1.15" }, "done"],
    ["the new Pact runs, the installer still tidying", { code: undefined, version: "0.1.15", to: "0.1.15" }, "done"],
    ["they answered Later under a job", { code: 3, version: "0.1.14", to: "0.1.15" }, "later"],
    ["the new one didn't start well", { code: 4, version: "0.1.14", to: "0.1.15" }, "back"],
    ["somebody had to look", { code: 5, version: "0.1.14", to: "0.1.15" }, "back"],
    ["nothing was changed", { code: 1, version: "0.1.14", to: "0.1.15" }, "failed"],
    ["the installer said 0 and the old Pact still runs", { code: 0, version: "0.1.14", to: "0.1.15" }, "failed"],
    ["the installer is gone and said nothing", { code: undefined, version: "0.1.14", to: "0.1.15" }, "failed"],
  ]
  for (const [what, given, said] of table) assert.equal(outcomeOf(given), said, what)

  // The Pact from before is still open while the installer waits: nothing is said yet.
  const back = opened()
  await back.update.handler({ to: "0.1.15" })
  await back.settled()
  back.update.look()
  assert.deepEqual(kinds(back.written), ["update.approved"])
  back.s.result = 4
  back.s.alive = false
  back.update.look()
  back.update.look()
  assert.deepEqual(kinds(back.written), ["update.approved", "back"])
  assert.deepEqual(updateLines(back.written).map(line => line.words), ["The update didn't work. Pact 0.1.14 is back.", "You approved updating Pact to 0.1.15"])
  assert.equal(back.did.at(-1), "clean all")

  // The new Pact opens with the yes still waiting for its end: it writes it at once.
  const done = opened()
  await done.update.handler({ to: "0.1.15" })
  await done.settled()
  done.s.version = "0.1.15"
  done.update.look()
  assert.deepEqual(updateLines(done.written).map(line => line.words), ["Pact updated to 0.1.15", "You approved updating Pact to 0.1.15"])
  assert.ok(!done.did.includes("clean all"), "the installer is still tidying up: its folder is left to it")
  done.s.result = 0
  done.update.look()
  assert.equal(done.did.at(-1), "clean all")
  assert.deepEqual(kinds(done.written), ["update.approved", "done"])
})

test("the yes is the person's own and the outcome the gate's, in their own record and in no job's", () => {
  const log = new Log("ana"), at = 10
  const why = (in_: Log, by: typeof person | typeof pact | typeof gatekeeper, body: Record<string, unknown>) => accepts(read(in_.entries), in_.event(by, body as never), at)
  log.add(person, { kind: "person.made", person: "ana", device, gate: gate.key })
  const approved = { kind: "update.approved", version: "0.1.15", had: "0.1.14" }, ended = { kind: "update.ended", version: "0.1.15", had: "0.1.14", outcome: "done" }
  assert.equal(why(log, person, approved), null)
  assert.equal(why(log, person, { ...approved, from: "phone" }), null)
  assert.equal(why(log, gatekeeper, ended), null)
  assert.notEqual(why(log, pact, approved), null, "never the Pact's own yes")
  assert.notEqual(why(log, gatekeeper, approved), null, "nor the gate's")
  assert.notEqual(why(log, person, ended), null)
  assert.notEqual(why(log, gatekeeper, { ...ended, outcome: "fine" }), null)
  assert.notEqual(why(log, person, { ...approved, more: 1 }), null)
  assert.match(why(job(), person, approved) ?? "", /job/)
})
