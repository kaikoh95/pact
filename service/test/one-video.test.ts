import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import type { Filmer } from "../src/filming.ts"
import { smallOf } from "../src/files.ts"
import { openPrivate } from "../src/private.ts"
import { openRecordings } from "../src/recordings.ts"

const T = 1_700_000_000_000

function pact(t: TestContext, film: Filmer, o: { calling?: () => boolean; state?: string } = {}) {
  const home = mkdtempSync(join(tmpdir(), "pact-one-video-")), store = openPrivate(home)
  const raw = ["one.mp4", "two.mp4"].map(name => join(home, name))
  for (const file of raw) { writeFileSync(file, "raw"); writeFileSync(smallOf(file), "small") }
  store.put("job", "j", {
    id: "j", title: "News", line: "", state: o.state ?? "done", wish: "Find the news", ai: "", control: "pact", plan: [], started: T, ended: T + 40_000, result: "Here it is.",
    recordings: [{ file: raw[0]!, started: T + 1000, from: 0, seconds: 10, bytes: 3 }, { file: raw[1]!, started: T + 20_000, from: 10, seconds: 5, bytes: 3 }],
  } as never)
  for (const [id, at, second] of [["a", 3000, 2], ["b", 22_000, 12]] as const) store.put("step", id, { id, words: id, why: "", who: "pact", at: T + at, second } as never, "j")
  const signed: string[] = [], off = () => () => {}
  const record = { state: () => ({ status: "on" }), write: (_: string, __: string, body: { print: string }) => signed.push(body.print), seal() {} } as never
  const jobs = { keep: (id: string, change: (kept: never) => void) => { const kept = structuredClone(store.get("job", id)!); change(kept as never); store.put("job", id, kept) }, onWindow: off, onActing: off, onEnded: off, window: () => undefined, acting: () => false } as never
  const hands = { here: true, onTold: off, onHere: off, ask: async () => ({}) } as never
  const films = openRecordings({ folder: home, private: store, record, hands, jobs, now: () => T + 60_000, film, calling: o.calling ?? (() => false) })
  t.after(async () => { await films.close(); store.close(); rmSync(home, { recursive: true, force: true }) })
  return { films, store, raw, signed, job: () => store.get("job", "j")!, step: (id: string) => store.get("step", id)!.second! }
}
const makes: Filmer = ({ to, small }) => { writeFileSync(to, "video"); writeFileSync(small, "s"); return { done: Promise.resolve(), stop() {} } }

test("once a job is over its recordings become one video, which is what is signed, and the steps point into it", async t => {
  let plan: Parameters<Filmer>[0]["plan"] | undefined
  const { films, raw, signed, job, step } = pact(t, (asked, told) => { plan = asked.plan; return makes(asked, told) })
  await films.idle()
  const [one, ...more] = job().recordings!
  assert.deepEqual([more.length, one!.whole, one!.from, readFileSync(one!.file, "utf8"), existsSync(smallOf(one!.file))], [0, true, 0, "video", true])
  assert.deepEqual([signed.length, signed[0]], [1, one!.print])
  assert.ok(raw.every(file => !existsSync(file) && !existsSync(smallOf(file))), "what it was made of is gone")
  const shown = plan!.scenes.filter(scene => scene.what === "film")
  assert.deepEqual([step("a"), step("b")], [shown[0]!.at + 2, shown[1]!.at + 2])
  assert.deepEqual(plan!.steps.map(one => one.at), [step("a"), step("b")])
  assert.equal(films.making("j"), undefined)
})

test("where no video can be made, the recordings stay and are signed", async t => {
  const quiet = t.mock.method(console, "error", () => {})
  const { films, raw, signed, job, step } = pact(t, () => ({ done: Promise.reject(new Error("no")), stop() {} }))
  await films.idle()
  assert.deepEqual(job().recordings!.map(one => [one.file, !!one.print, one.whole]), raw.map(file => [file, true, undefined]))
  assert.deepEqual([signed.length, step("a"), raw.every(existsSync), films.making("j")], [2, 2, true, undefined])
  assert.equal(quiet.mock.callCount(), 1)
})

test("it waits for the call about the job to end, and nothing is made of a job that still goes on", async t => {
  let calling = true
  const held = pact(t, makes, { calling: () => calling })
  await held.films.idle()
  assert.deepEqual([held.films.making("j"), held.signed.length, held.job().recordings!.length], [{}, 0, 2])
  calling = false
  held.films.called(["j"])
  await held.films.idle()
  assert.equal(held.job().recordings![0]!.whole, true)
  const going = pact(t, makes, { state: "working" })
  await going.films.idle()
  assert.deepEqual([going.films.making("j"), going.job().recordings!.length], [undefined, 2])
})

test("a job carried on while its video is made keeps its recordings", async t => {
  const done = Promise.withResolvers<void>()
  const { films, raw, job, store, signed } = pact(t, asked => { makes(asked, () => {}); return { done: done.promise, stop() {} } })
  await new Promise(soon => setTimeout(soon, 30))
  assert.deepEqual(films.making("j"), { share: 0 })
  store.put("job", "j", { ...job(), state: "working" })
  done.resolve()
  await films.idle()
  assert.deepEqual([job().recordings!.map(one => one.file), signed.length], [raw, 0])
})

test("what was typed meanwhile goes to the one who draws the video, without what is hidden", async t => {
  let plan: Parameters<Filmer>[0]["plan"] | undefined
  const { films, store } = pact(t, asked => { plan = asked.plan; return makes(asked, () => {}) })
  for (const [id, from, words, at] of [["m", "you", "My card is 4242 4242 4242 4242", 4000], ["n", "pact", "Here it is.", 39_000]] as const) store.put("message", id, { id, from, words, at: T + at, ...(from === "pact" && { about: "result" }) } as never, "j")
  await films.idle()
  const film = plan!.scenes.find(scene => scene.what === "film")!
  assert.deepEqual(plan!.chat!.map(one => [one.who, one.at]), [["you", 0], ["you", film.at + 3]])
  assert.ok(!JSON.stringify(plan).includes("4242 4242"))
})
