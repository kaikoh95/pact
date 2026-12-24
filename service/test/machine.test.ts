import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { test, type TestContext } from "node:test"
import type { Hands } from "../src/hands.ts"
import { gpuUse, openMachine, processUse } from "../src/machine.ts"
import { openPrivate, type JobKept } from "../src/private.ts"

test("graphics is what macOS keeps for its driver, or nothing", () => {
  assert.equal(gpuUse('"PerformanceStatistics" = {"Device Utilization %"=37,"Renderer Utilization %"=12}'), 0.37)
  assert.equal(gpuUse('"Device Utilization %"=4\n"Device Utilization %"=130'), 1)
  assert.equal(gpuUse("+-o AGXAccelerator"), null)
  assert.equal(gpuUse(""), null)
})

test("Pact's share is its own processes, their children and the AI it uses", () => {
  const ps = "  10     1  20.0  100\n  11    10  10.0   50\n  12    11   5.0   25\n  20     1  50.0 1000\n  30     1   2.5  200\n  31    30   2.5  100\n 99 10 90.0 900\n"
  assert.deepEqual(processUse(ps, [10, 30], 99), { cpu: 40, memory: 475 * 1024 })
  assert.deepEqual(processUse("rubbish", [10]), { cpu: 0, memory: 0 })
})

function setting(t: TestContext, here = true) {
  const home = mkdtempSync(join(tmpdir(), "pact-machine-"))
  const recordings = join(home, "recordings")
  const trash = join(home, "the-trash")
  mkdirSync(recordings)
  mkdirSync(trash)
  mkdirSync(join(home, "files"))
  const store = openPrivate(home)
  t.after(() => { store.close(); rmSync(home, { recursive: true, force: true }) })
  const asked: string[][] = []
  let fails = false
  const hands = {
    here,
    async ask(what: string, details: { files: string[] }) {
      assert.equal(what, "trash")
      if (fails) throw new Error("no")
      asked.push(details.files)
      let bytes = 0
      for (const file of details.files) { bytes += readFileSync(file).length; renameSync(file, join(trash, basename(file))) }
      return { bytes }
    },
  } as unknown as Hands
  const machine = openMachine({ home, recordings, private: store, hands, name: () => "A Mac", pids: () => [] })
  const job = (id: string, more: Partial<JobKept> = {}) => {
    store.put("job", id, { id, title: "Lamp " + id, line: "", state: "done", wish: "a lamp", ai: "An AI", control: "pact", plan: [], started: 5, ...more }, id)
  }
  const recording = (id: string, path = join(recordings, id + ".mp4")) => {
    writeFileSync(path, "x".repeat(1000))
    return { recordings: [{ file: path, started: 1, from: 0, seconds: 1, bytes: 1000 }] }
  }
  return { home, store, machine, job, recording, asked, trash, fail: () => { fails = true } }
}

test("this Mac is measured, with what Pact keeps on it", async t => {
  const { store, machine, job, recording, home } = setting(t)
  job("a", recording("a"))
  store.put("message", "m", { id: "m", from: "you", words: "hello", at: 1 }, "a")
  store.put("recipe", "r", { id: "r", name: "Lamp", made: { at: 9 } } as never)
  writeFileSync(join(home, "files", "still.jpg"), "12345")
  const now = await machine.measure()
  assert.equal(now.name, "A Mac")
  for (const part of [now.cpu.all, now.cpu.pact, now.gpu?.all ?? 0]) assert.ok(part >= 0 && part <= 1, String(part))
  assert.ok(now.memory.total > 0 && now.memory.all > 0 && now.memory.all <= now.memory.total && now.memory.pact > 0)
  assert.ok(now.storage.total > now.storage.free && now.storage.pact >= 1005)
  const kept = Object.fromEntries(now.kept.map(one => [one.what, one]))
  assert.deepEqual(Object.keys(kept), ["recordings", "history", "files", "recipes", "ai"])
  assert.deepEqual(kept.recordings!.items, [{ id: "a", name: "Lamp a", at: 5, bytes: 1000 }])
  assert.equal(kept.history!.items[0]!.id, "a")
  assert.deepEqual(kept.files!.items.map(item => [item.id, item.bytes]), [["still.jpg", 5]])
  assert.deepEqual(kept.recipes!.items.map(item => [item.id, item.name, item.at]), [["r", "Lamp", 9]])
  assert.deepEqual(kept.ai!.items, [])
})

test("cleaning up moves only what Pact stored to the Trash, and keeps the job", async t => {
  const { store, machine, job, recording, asked, home } = setting(t)
  job("a", recording("a"))
  job("b", recording("b"))
  writeFileSync(join(home, "keys.json"), "keys")
  assert.deepEqual(await machine.tidy("recordings", ["a", "unknown", "../keys.json"]), { bytes: 1000 })
  assert.deepEqual(asked, [[join(home, "recordings", "a.mp4")]])
  assert.equal(store.get("job", "a")!.recordings!.length, 1, "what is known of it is kept, for when it is put back")
  assert.ok(store.get("job", "b")!.recordings)
  assert.deepEqual(await machine.tidy("files", ["../keys.json", "../../etc/passwd"]), { bytes: 0 })
  assert.equal(asked.length, 1)
})

test("all the films of a job are counted and go together", async t => {
  const { store, machine, job, recording, asked, home } = setting(t)
  const [first] = recording("a").recordings
  const [second] = recording("a 2").recordings
  job("a", { recordings: [first!, second!, { file: join(home, "recordings", "gone.mp4"), started: 1, from: 2 }] })
  assert.deepEqual((await machine.measure()).kept[0]!.items.map(item => [item.id, item.bytes]), [["a", 2000]])
  assert.deepEqual(await machine.tidy("recordings", ["a"]), { bytes: 2000 })
  assert.deepEqual(asked, [[first!.file, second!.file]])
  assert.deepEqual((await machine.measure()).kept[0]!.items, [], "nothing of it takes room any more")
})

test("a film that was cleaned up and put back is there again", async t => {
  const { store, machine, job, recording, trash } = setting(t)
  const { recordings: [film] } = recording("a")
  job("a", { recordings: [film!] })
  let changed = 0
  store.onChange(kind => { if (kind === "job") changed++ })
  await machine.tidy("recordings", ["a"])
  assert.ok(changed, "whoever is looking hears of it")
  renameSync(join(trash, basename(film!.file)), film!.file)
  assert.deepEqual((await machine.measure()).kept[0]!.items.map(item => [item.id, item.bytes]), [["a", 1000]])
})

test("a path that isn't Pact's own, or a job still going, is never touched", async t => {
  const { machine, job, recording, asked, home } = setting(t)
  const elsewhere = join(home, "keys.json")
  job("x", recording("x", elsewhere))
  job("y", { ...recording("y"), state: "working" })
  assert.deepEqual(await machine.tidy("recordings", ["x", "y"]), { bytes: 0 })
  assert.equal(asked.length, 0)
  assert.ok(existsSync(elsewhere))
})

test("chats and recipes go to the Trash as a file, so they can be had back", async t => {
  const { store, machine, job, asked, trash } = setting(t)
  job("a", { stood: { r: { b1: "14 Tampines Street" } } })
  store.put("message", "m", { id: "m", from: "you", words: "the cheaper one", at: 1 }, "a")
  store.put("step", "s", { id: "s", words: "Adding Lamp B", who: "pact", at: 1, state: "done" }, "a")
  store.keep("said", "a")
  store.put("recipe", "r", { id: "r", name: "Lamp", made: { at: 9 } } as never)
  assert.ok((await machine.tidy("history", ["a"])).bytes > 0)
  await machine.tidy("recipes", ["r"])
  assert.equal(store.list("message").length, 0)
  assert.equal(store.list("print").length, 0)
  assert.equal(store.list("recipe").length, 0)
  assert.ok(store.get("job", "a") && store.get("step", "s"), "Why? still works")
  assert.equal(store.get("job", "a")!.stood, undefined, "what they filled in goes with their words")
  assert.match(readFileSync(join(trash, basename(asked[0]![0]!)), "utf8"), /the cheaper one[\s\S]*"said"/)
})

test("without the app, or when the Trash fails, nothing is removed", async t => {
  const away = setting(t, false)
  away.job("a", away.recording("a"))
  await assert.rejects(away.machine.tidy("recordings", ["a"]), /Pact app has to be open/)
  const { store, machine, job, fail, home } = setting(t)
  job("a")
  store.put("message", "m", { id: "m", from: "you", words: "hi", at: 1 }, "a")
  fail()
  await assert.rejects(machine.tidy("history", ["a"]))
  assert.equal(store.list("message").length, 1)
  assert.ok(!existsSync(join(home, "tidy")) || (await import("node:fs")).readdirSync(join(home, "tidy")).length === 0)
  for (const rubbish of [["nothing", ["a"]], ["history", "a"], ["history", [5]]]) await assert.rejects(machine.tidy(rubbish[0] as never, rubbish[1] as never), /didn't understand/)
})
