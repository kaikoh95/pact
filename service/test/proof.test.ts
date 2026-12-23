import assert from "node:assert/strict"
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, join } from "node:path"
import { test, type TestContext } from "node:test"
import { check } from "../../engine/src/record.ts"
import { verdict } from "../../engine/src/verify.ts"
import { why } from "../../engine/src/why.ts"
import type { JobBody, Proof } from "../../engine/src/types.ts"
import type { Job } from "../src/contract.ts"
import type { Hands } from "../src/hands.ts"
import { newId, openKeys } from "../src/keys.ts"
import { openPrivate, type JobKept } from "../src/private.ts"
import { openProof } from "../src/proof.ts"
import { openRecord } from "../src/record.ts"
import { control, entries, folder, kinds, pact, pretendHands, puppet, type Page, type PretendHands } from "./scripted.ts"

const SHOP = "https://shop.example/lamp"
const lamp = (): Page => ({
  title: "Lamp for Zelda Quorn",
  controls: [control("button", "Add to basket", { at: [10, 80, 120, 30] }), control("button", "Pay now", { at: [200, 300, 120, 40] })],
  words: ["Deliver to 14 Fernleigh Terrace", "Order total", "$24.00"],
})
/** What the person, their AI and the page said. None of it belongs in a proof, or anywhere once forgotten. */
const personal = ["Zelda", "Quorn", "Fernleigh", "Mauveine", "Nasturtium", "Periwinkle", "Saltmarsh"]

function camera(hands: PretendHands) {
  hands.on("record", ({ file }) => { writeFileSync(file, "a film"); return { started: Date.now() } })
  hands.on("recordEnd", () => ({ seconds: 5, bytes: 6 }))
  hands.on("see", ({ picture }, usual) => ({ ...usual(), ...(picture && { picture: Buffer.from("a picture").toString("base64") }) }))
}

/** A whole job: asked, looked, paid for after a yes, steered, asked about, finished. */
async function bought(t: TestContext, people: string[] = []) {
  const ai = puppet()
  const hands = pretendHands({ [SHOP]: lamp })
  camera(hands)
  const s = await pact(t, { brains: [ai.brain], hands })
  await s.window.ask("limits", { currency: "USD", oneCents: 100_00, monthCents: 500_00, people })
  const { job } = await s.window.ask("ask", { words: "Buy a lamp for Zelda Quorn" })
  const view = (ready?: (job: Job) => unknown) => s.window.view(`job/${job}`, ready)
  await ai.call("open", { address: SHOP, say: "Opening Nasturtium" })
  await ai.call("press", { number: 1, say: "Adding the Periwinkle one", why: "Saltmarsh is cheaper" })
  await s.window.ask("say", { job, words: "make it Mauveine" })
  await ai.call("look")
  const paying = ai.call("press", { number: 2, say: "Paying Zelda's order" })
  const { id } = (await view(j => j.questions.length)).questions[0]!
  await s.window.ask("answer", { question: id, yes: true })
  await paying
  await ai.call("finish", { done: true, result: "Ordered for Zelda Quorn, 14 Fernleigh Terrace" })
  await view(j => j.recordings.length && kinds(entries(s.home, job)).includes("recording.kept"))
  return { ...s, ai, hands, job, view, proofs: join(s.home, "recordings", "Proofs") }
}

const files = (folder: string) => readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter(file => file.isFile()).map(file => join(file.parentPath, file.name))
/** Which of the words can be found in any file there, by its bytes or its name. */
const found = (folder: string, words: string[]) => files(folder).flatMap(file => {
  const bytes = readFileSync(file)
  return words.filter(word => bytes.includes(word) || file.includes(word)).map(word => `${word} in ${basename(file)}`)
})

test("a proof is the signed record alone, checks out, and holds nothing personal", async t => {
  const s = await bought(t, ["Gooseberry"])
  const { file } = await s.window.ask("saveProof", { job: s.job })
  const day = new Date(Date.now()).toLocaleDateString("sv")
  assert.equal(file, join(s.proofs, `Buy a lamp for Zelda Quorn ${day}.json`))
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.deepEqual(await s.hands.heard("reveal"), { file })
  const text = readFileSync(file, "utf8")
  const proof = JSON.parse(text) as Proof
  assert.equal(verdict(proof).ok, true)
  assert.equal(proof.pact, 1)
  assert.equal(proof.entries.at(-1)!.event.body.kind, "checkpoint.signed")
  const mac = (JSON.parse(readFileSync(join(s.home, "keys.json"), "utf8")) as { person: { name: string } }).person.name
  for (const word of [...personal, "Gooseberry", "Add to basket", "monthCents", mac]) assert.ok(!text.includes(word), "something personal is in the proof")
  assert.match(text, /shop\.example/)
  assert.match(text, /2400/)
  const opened = proof.entries[0]!.event.body as Extract<JobBody, { kind: "pact.opened" }>
  assert.deepEqual(opened.devices.map(device => device.name), ["Mac"])

  s.hands.on("reveal", () => { throw new Error("The Finder didn't open.") })
  const again = await s.window.ask("saveProof", { job: s.job })
  assert.notEqual(again.file, file, "never over another")
  assert.ok(existsSync(again.file))
  await assert.rejects(s.window.ask("saveProof", { job: "made up" }), /doesn't know that job/)
})

test("Why? names the person's Mac, which the record itself doesn't", async t => {
  const s = await bought(t)
  const job = await s.view()
  const mac = (JSON.parse(readFileSync(join(s.home, "keys.json"), "utf8")) as { person: { name: string } }).person.name
  assert.ok(job.why.some(line => line.note === `On ${mac}`), "the yes was on this Mac")
  const list = entries(s.home, s.job)
  const words = { deed: () => undefined, said: () => undefined }
  assert.ok(why(list, words).some(line => line.note === "On Mac"))
})

test("forgotten is forgotten, and the month's total stays right", async t => {
  const s = await bought(t)
  const used = async () => (await s.window.view("limits")).usedCents
  assert.equal(await used(), 2400)
  const { recordings } = await s.view()
  const film = join(s.home, "recordings", basename(recordings[0]!.file))
  assert.ok(existsSync(film) && found(s.home, personal).length)

  await s.window.ask("forget", { job: s.job, record: true })
  assert.ok(!existsSync(film))
  assert.deepEqual(found(s.home, personal), [])
  assert.deepEqual(entries(s.home, s.job), [])
  assert.equal(await s.window.view("history", list => !list.length).then(list => list.length), 0)
  assert.equal(await used(), 2400)
  assert.ok(files(join(s.home, "files")).some(file => basename(file).startsWith("icon-")), "an app's icon is for all jobs")
  await assert.rejects(s.window.ask("forget", { job: s.job }), /doesn't know that job/)
})

test("without the record too, the signed part stays and still checks out", async t => {
  const s = await bought(t)
  await s.window.ask("forget", { job: s.job })
  assert.deepEqual(found(s.home, personal), [])
  assert.equal(check(entries(s.home, s.job)).ok, true)
})

test("only a job that has ended can be forgotten", async t => {
  const ai = puppet()
  const s = await pact(t, { brains: [ai.brain] })
  const { job } = await s.window.ask("ask", { words: "a lamp" })
  await assert.rejects(s.window.ask("forget", { job }), /Stop this job first/)
  await s.window.ask("stop", { job })
  await s.window.ask("forget", { job })
})

// ---------- The parts by themselves ----------

function kept(t: TestContext, o: { clone?: (from: string, to: string) => Promise<void>; room?: () => Promise<{ free: number; total: number }>; now?: () => number } = {}) {
  const home = folder(t)
  const films = join(home, "movies")
  for (const one of [films, join(home, "files")]) mkdirSync(one)
  const keys = openKeys(home, "A Mac")
  const now = o.now ?? (() => new Date(2026, 11, 24, 15, 40).getTime())
  const record = openRecord(home, keys, now)
  const store = openPrivate(home)
  t.after(() => { record.close(); store.close() })
  const hands = { here: false, ask: async () => { throw new Error("away") } } as unknown as Hands
  const open = (more: { private?: typeof store; record?: typeof record } = {}) => openProof({ home, folder: films, private: store, record, hands, now, clone: o.clone, room: o.room, ...more })
  const add = (id: string, more: Partial<JobKept> = {}, paid?: number) => {
    const film = join(films, `${id}.mp4`), picture = join(home, "files", `${id}.jpg`)
    writeFileSync(film, "a film of " + id)
    writeFileSync(picture, "a picture")
    store.put("job", id, {
      id, title: "Lamp " + id, line: "", state: "done", wish: "Nasturtium " + id, ai: "An AI", control: "pact", plan: [], started: new Date(2026, 11, 20).getTime(),
      recordings: [{ file: film, started: 1, from: 0, seconds: 1, bytes: 11 }], picture, ...more,
    }, id)
    record.write(id, "person", {
      kind: "pact.opened", terms: { goal: store.keep("Nasturtium", id), members: [keys.person.id], opened: 1, until: now() + 1e9 },
      devices: [{ id: keys.person.device, name: "Mac", key: keys.person.key }], gate: keys.gate.key,
    })
    if (paid !== undefined) {
      record.write(id, "person", { kind: "passport.added", passport: { pact: keys.pact.id, person: keys.person.id, key: keys.pact.key, avatar: "fire", ai: "An AI" } })
      record.write(id, "person", { kind: "grant.given", grant: { id: "g" + id, from: keys.person.id, to: keys.pact.id, limits: "p", until: now() + 1e9 } })
      record.write(id, "pact", { kind: "action.asked", action: { id: "a" + id, grant: "g" + id, act: "press", meaning: "pay", where: { app: "com.apple.Safari", site: "shop.example" }, money: { cents: paid, currency: "USD" }, what: "w" } })
      record.write(id, "gate", { kind: "action.decided", action: "a" + id, outcome: "ask", reason: "needs_yes" })
      record.write(id, "person", { kind: "action.answered", action: "a" + id, yes: true })
      record.seal(id)
      record.write(id, "gate", { kind: "action.decided", action: "a" + id, outcome: "allow", reason: "ok" })
    }
    return { film, picture }
  }
  return { home, films, keys, record, store, add, open, now }
}
const gone = (s: ReturnType<typeof kept>, id: string) => {
  assert.equal(s.store.get("job", id), undefined)
  assert.equal(s.record.entries(id).length, 0)
  assert.ok(!existsSync(join(s.films, `${id}.mp4`)))
}

test("forgetting that was cut off after any step can be done again", async t => {
  const s = kept(t)
  const cut = () => { throw new Error("the power went") }
  const steps = [
    { record: { ...s.record, drop: cut } },
    { private: { ...s.store, forget: cut } },
  ]
  for (const [i, broken] of steps.entries()) {
    const id = `j${i}`
    const { film, picture } = s.add(id)
    await assert.rejects(s.open(broken).handlers.forget({ job: id, record: true }), /power/)
    assert.ok(!existsSync(film) && !existsSync(picture))
    assert.ok(s.store.get("job", id), "its words go last")
    assert.equal(s.record.entries(id).length > 0, i === 0)
    await s.open().handlers.forget({ job: id, record: true })
    gone(s, id)
  }
})

test("a file outside Pact's own folders is never deleted, whatever the store says", async t => {
  const s = kept(t)
  const theirs = join(s.home, "theirs.txt")
  writeFileSync(theirs, "theirs")
  s.add("a", { recordings: [{ file: theirs, started: 1, from: 0, seconds: 1, bytes: 6 }, { file: join(s.films, "..", "theirs.txt"), started: 1, from: 0 }], picture: theirs })
  s.store.put("like", "l", { id: "l", words: "Likes brass", at: 1, from: "Lamp a" })
  await s.open().handlers.forget({ job: "a" })
  assert.equal(readFileSync(theirs, "utf8"), "theirs")
  assert.deepEqual(s.store.get("like", "l"), { id: "l", words: "Likes brass", at: 1 }, "without the job's name")
})

test("what a dropped record paid is still counted, as a time, a currency and cents, for 62 days", t => {
  let at = new Date(2026, 11, 24).getTime()
  const s = kept(t, { now: () => at })
  s.add("a", {}, 2400)
  s.add("b", {}, 100)
  assert.equal(s.record.spent("USD", 0), 2500)
  s.record.drop("a")
  s.record.drop("a")
  assert.equal(s.record.spent("USD", 0), 2500)
  assert.equal(s.record.spent("NZD", 0), 0)
  assert.equal(s.record.spent("USD", at + 1), 0)
  at += 63 * 24 * 60 * 60 * 1000
  s.record.drop("b")
  assert.equal(s.record.spent("USD", 0), 0, "too old to matter to any month, so it isn't kept")
})

test("a copy holds what a person can read, each job's proof and films, and no key", async t => {
  const s = kept(t)
  s.add("a", {}, 2400)
  s.add("b", { title: "Lamp a", state: "working" })
  s.store.put("step", "s", { id: "s", words: "Adding Lamp B", why: "It's cheaper", who: "pact", at: new Date(2026, 11, 20, 9, 5).getTime(), state: "done" }, "a")
  s.store.put("message", "m", { id: "m", from: "you", words: "the cheaper one", at: 1 }, "a")
  s.store.put("job", "a", { ...s.store.get("job", "a")!, result: "**Order placed**" }, "a")
  s.store.put("recipe", "r", { id: "r", name: "Desk/lamp", about: "Buys it" } as never)
  s.store.put("known", "k", { name: "a secret button" })
  const { file } = await s.open().handlers.saveCopy({})
  const root = join(s.films, "Copies", "Pact 2026-12-24 15.40")
  assert.equal(file, root)
  const read = (path: string) => readFileSync(join(root, path), "utf8")
  assert.equal(read("Read me.txt").trim().split("\n").length, 4)
  assert.deepEqual(readdirSync(join(root, "Jobs")).sort(), ["2026-12-20 Lamp a", "2026-12-20 Lamp a 2"])
  const job = "Jobs/2026-12-20 Lamp a"
  for (const words of ["Nasturtium a", "09:05 Adding Lamp B", "It's cheaper", "the cheaper one", "**Order placed**"]) assert.ok(read(`${job}/job.md`).includes(words), words)
  assert.equal(check((JSON.parse(read(`${job}/proof.json`)) as Proof).entries).ok, true)
  assert.equal(read(`${job}/a.mp4`), "a film of a")
  assert.equal(read(`${job}/picture.jpg`), "a picture")
  assert.equal(JSON.parse(read("Recipes/Desklamp.json")).about, "Buys it")
  const all = JSON.parse(read("everything.json"))
  assert.deepEqual(Object.keys(all).sort(), ["ai", "job", "like", "limits", "me", "message", "own", "question", "recipe", "settings", "step"])
  assert.equal(check((all.own as Proof).entries).ok, true)
  const secrets = [s.keys.person.secret, s.keys.pact.secret, s.keys.gate.secret]
  assert.deepEqual(found(root, [...secrets, "a secret button"]), [])
  assert.notEqual((await s.open().handlers.saveCopy({})).file, root)
})

test("a copy of a whole service has nothing that lets anyone in", async t => {
  const s = await bought(t)
  const { file } = await s.window.ask("saveCopy", {})
  const keys = JSON.parse(readFileSync(join(s.home, "keys.json"), "utf8"))
  const windows = readFileSync(join(s.home, "windows.json"), "utf8").match(/[0-9a-f]{32,}|[A-Za-z0-9_-]{32,}/g) ?? []
  assert.ok(windows.length, "a window's key was kept")
  assert.deepEqual(found(file, [keys.person.secret, keys.pact.secret, keys.gate.secret, "the-apps-own-secret", s.service.code, ...windows]), [])
})

test("where films can't be cloned they are copied if there is room for them all, and otherwise left out", async t => {
  const clone = async () => { throw new Error("not on this disk") }
  for (const [free, there] of [[100e9, true], [2e9, false]] as const) {
    const s = kept(t, { clone, room: async () => ({ free, total: 200e9 }) })
    s.add("a")
    const { file } = await s.open().handlers.saveCopy({})
    assert.equal(existsSync(join(file, "Jobs", "2026-12-20 Lamp a", "a.mp4")), there)
    assert.equal(/films are not in it/i.test(readFileSync(join(file, "Read me.txt"), "utf8")), !there)
  }
})

test("a copy that fails halfway is removed", async t => {
  const s = kept(t)
  s.add("a")
  s.add("b")
  const broken = { ...s.record, entries: (id: string) => { if (id === "b") throw new Error("the disk is full"); return s.record.entries(id) } }
  await assert.rejects(s.open({ record: broken }).handlers.saveCopy({}), /couldn't save a copy/)
  assert.deepEqual(readdirSync(join(s.films, "Copies")), [])
  assert.ok(existsSync(join(s.films, "a.mp4")))
})

test("a path under the person's own folder is told with ~", async () => {
  const { asRead } = await import("../src/recordings.ts")
  assert.equal(asRead(join(homedir(), "Movies", "Pact", "Proofs", "Desk lamp.json")), "~/Movies/Pact/Proofs/Desk lamp.json")
})
