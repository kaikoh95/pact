import assert from "node:assert/strict"
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import type { Patch, Tell } from "../src/contract.ts"
import { openFiles } from "../src/files.ts"
import { openKeys } from "../src/keys.ts"
import { openPrivate, type JobKept } from "../src/private.ts"
import { openRecord } from "../src/record.ts"
import { diff, followStore, openViews, storeViews } from "../src/views.ts"

type Seen = Extract<Tell, { view: string }>
const turn = () => new Promise<void>(done => setImmediate(() => setImmediate(done)))

// How a window applies a patch. This is what the pages have to do.
function apply(view: unknown, set: Patch): unknown {
  for (const [path, ...value] of set) {
    if (!path.length) { view = structuredClone(value[0]); continue }
    let at = view as any
    for (const key of path.slice(0, -1)) at = at[key]
    const last = path.at(-1)!
    if (value.length) at[last] = structuredClone(value[0])
    else if (Array.isArray(at)) at.splice(last as number, 1)
    else delete at[last]
  }
  return view
}
function window_() {
  const told: Seen[] = []
  let view: unknown, v = 0
  return {
    told,
    get view() { return view },
    get v() { return v },
    tell(message: Tell) {
      const seen = JSON.parse(JSON.stringify(message)) as Seen
      told.push(seen)
      view = "all" in seen ? seen.all : apply(view, (seen as { set: Patch }).set)
      v = seen.v
    },
  }
}

test("a changed step sends that step, not the job", () => {
  const before = { title: "Lamp", steps: [{ id: "a", state: "done" }, { id: "b", state: "doing" }] }
  const after = { title: "Lamp", steps: [{ id: "a", state: "done" }, { id: "b", state: "done" }] }
  assert.deepEqual(diff(before, after), [[["steps", 1, "state"], "done"]])
})

test("something taken out of a list is spliced out, not rewritten", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }]
  assert.deepEqual(diff(list, [list[0], list[2]]), [[[1]]])
  assert.deepEqual(diff(list, [...list, { id: "d" }]), [[[3], { id: "d" }]])
  assert.deepEqual(diff(list, [{ id: "d" }, ...list]), [[[], [{ id: "d" }, ...list]]])
})

test("applying the patches always gives exactly the view, over a thousand random changes", () => {
  let seed = 7
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const make = (depth: number): unknown => {
    switch (random(depth > 2 ? 4 : 7)) {
      case 0: return random(100)
      case 1: return "word" + random(20)
      case 2: return random(2) === 0
      case 3: return null
      case 4: return Array.from({ length: random(4) }, () => make(depth + 1))
      case 5: return Array.from({ length: random(5) }, () => ({ id: "i" + random(8), x: make(depth + 2) }))
      default: return Object.fromEntries(Array.from({ length: random(5) }, () => ["k" + random(6), make(depth + 1)]))
    }
  }
  const change = (value: any, depth = 0): any => {
    if (random(6) === 0 || value === null || typeof value !== "object") return make(depth)
    const copy: any = structuredClone(value)
    const keys = Object.keys(copy)
    if (Array.isArray(copy)) {
      const how = random(5)
      if (how === 0 && copy.length) copy.splice(random(copy.length), 1)
      else if (how === 1) copy.splice(random(copy.length + 1), 0, make(depth + 1))
      else if (how === 2) copy.push(make(depth + 1))
      else if (how === 3) copy.reverse()
      else if (copy.length) { const i = random(copy.length); copy[i] = change(copy[i], depth + 1) }
    } else if (random(4) === 0 && keys.length) delete copy[keys[random(keys.length)]!]
    else { const key = keys.length && random(3) ? keys[random(keys.length)]! : "k" + random(6); copy[key] = change(copy[key] ?? 0, depth + 1) }
    return copy
  }
  let view: unknown = make(0)
  let seen: unknown = structuredClone(view)
  for (let i = 0; i < 1000; i++) {
    const next = change(view)
    seen = apply(seen, JSON.parse(JSON.stringify(diff(view, next))))
    assert.deepEqual(seen, next, `change ${i}`)
    view = next
  }
})

test("worked out once a turn, and only while somebody watches", async () => {
  const views = openViews()
  let worked = 0, value = { n: 0 }
  views.provide("me", () => { worked++; return value })
  views.changed("me")
  await turn()
  assert.equal(worked, 0)
  const a = window_()
  const stop = views.watch("me", 0, a.tell)
  assert.equal(worked, 1)
  for (let n = 1; n <= 5; n++) { value = { n }; views.changed("me") }
  await turn()
  assert.equal(worked, 2)
  assert.deepEqual(a.view, { n: 5 })
  assert.equal(a.told.length, 2)
  stop()
  views.changed("me")
  await turn()
  assert.equal(worked, 2)
  views.close()
})

test("two windows on one view get the same versions, and nothing when nothing changed", async () => {
  const views = openViews()
  let value = { words: "a" }
  views.provide("me", () => value)
  const a = window_(), b = window_()
  views.watch("me", 0, a.tell)
  views.watch("me", 0, b.tell)
  views.changed("me")
  await turn()
  assert.equal(a.told.length, 1)
  value = { words: "b" }
  views.changed()
  await turn()
  assert.deepEqual([a.v, a.view], [b.v, b.view])
  assert.equal(a.told.length, 2)
  views.close()
})

test("a window that comes back gets what it missed, also what changed while nobody watched", async () => {
  const views = openViews()
  let value = { a: 1, b: 1 }
  views.provide("me", () => value)
  const a = window_()
  const stop = views.watch("me", 0, a.tell)
  stop()
  value = { a: 2, b: 1 }
  views.changed("me")
  views.watch("me", a.v, a.tell)
  assert.deepEqual((a.told[1] as { set: Patch }).set, [[["a"], 2]])
  assert.deepEqual(a.view, value)
  views.watch("me", a.v, a.tell)
  assert.equal(a.told.length, 2, "up to date: nothing to say")
  views.close()
})

test("over 200 changes ago, or from before a restart, it gets the whole view", async () => {
  const views = openViews()
  let n = 0
  // large, so that the changes are always smaller than the whole view and only their number decides
  const pad = "x".repeat(50_000)
  views.provide("me", () => ({ n, pad }))
  const a = window_()
  views.watch("me", 0, a.tell)
  for (const [changes, whole] of [[200, false], [201, true]] as const) {
    const b = window_()
    views.watch("me", 0, b.tell)()
    const old = b.v, from = n
    for (let i = 1; i <= changes; i++) { n = from + i; views.changed("me"); await turn() }
    views.watch("me", old, b.tell)()
    assert.equal("all" in b.told.at(-1)!, whole, `${changes} changes ago`)
    assert.deepEqual(b.view, { n: from + changes, pad })
  }

  const later = openViews()
  later.provide("me", () => ({ n }))
  later.watch("me", a.v, a.tell)
  assert.ok("all" in a.told.at(-1)!)
  views.close()
  later.close()
})

test("a view by the one it names, one that isn't there, and one that fails", async () => {
  const views = openViews()
  const names = new Set(["job/1", "job/2"])
  views.provide("job/", name => names.has(name) ? { name } : null)
  views.provide("broken", () => { throw new Error("secret words") })
  const a = window_(), none = window_(), broken = window_()
  views.watch("job/1", 0, a.tell)
  views.watch("job/9", 0, none.tell)
  views.watch("broken", 0, broken.tell)
  views.watch("nothing like it", 0, broken.tell)
  assert.deepEqual(a.view, { name: "job/1" })
  assert.equal(none.view, null)
  assert.deepEqual(broken.told.map(told => [told.view, "all" in told && told.all]), [["broken", null], ["nothing like it", null]])
  names.delete("job/1")
  views.changed("job/")
  await turn()
  assert.equal(a.view, null)
  views.close()
})

test("a live view is measured only while somebody looks", async () => {
  const views = openViews()
  let value: number | undefined, started = 0, stopped = 0, news = () => {}
  views.provide("machine", () => value, changed => { started++; news = changed; return () => { stopped++ } })
  const a = window_()
  assert.equal(started, 0)
  const stop = views.watch("machine", 0, a.tell)
  const also = views.watch("machine", 0, () => {})
  assert.equal(started, 1)
  assert.equal(a.told.length, 0, "not measured yet")
  value = 5
  news()
  await turn()
  assert.equal(a.view, 5)
  stop()
  assert.equal(stopped, 0)
  also()
  assert.equal(stopped, 1)
  views.close()
})

// ---------- The views of what is kept ----------

function kept(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pact-views-"))
  const keys = openKeys(home, "A Mac")
  const record = openRecord(home, keys, () => 500), store = openPrivate(home), views = openViews(), files = openFiles()
  followStore(views, store, record)
  storeViews(views, { record, private: store, files })
  t.after(() => { views.close(); record.close(); store.close(); rmSync(home, { recursive: true, force: true }) })
  function job(id: string, more: Partial<JobKept> = {}) {
    store.put("job", id, { id, title: "Lamp " + id, line: "Looking", state: "working", wish: "a lamp", ai: "An AI", control: "pact", plan: [], started: 1, ...more }, id)
  }
  const look = (name: string) => { const window = window_(); views.watch(name, 0, window.tell)(); return window.view as any }
  return { home, keys, record, store, views, job, look }
}

test("now has what is going and what needs the person, history what has ended, newest first", t => {
  const { store, job, look, home } = kept(t)
  assert.deepEqual([look("now"), look("history"), look("recipes"), look("ais"), look("stage")], [{ jobs: [], asks: [] }, [], [], [], null])
  job("a", { started: 1, state: "done", ended: 9 })
  job("b", { started: 2, picture: join(home, "b.jpg"), app: { name: "Safari", icon: join(home, "safari.png") } })
  job("c", { started: 3, state: "asking" })
  job("d", { started: 4, state: "stopped", ended: 8 })
  const question = { id: "q", job: "c", jobTitle: "Lamp c", kind: "yes", title: "Pay $24.00?", lines: [], yes: "Pay", no: "Not now", at: 5 } as const
  store.put("question", "q", { ...question, lines: [] }, "c")
  store.put("question", "old", { ...question, lines: [], id: "old", answered: { at: 6, yes: true } }, "c")
  const now = look("now")
  assert.deepEqual(now.jobs.map((one: any) => one.id), ["c", "b"])
  assert.deepEqual(look("history").map((one: any) => one.id), ["d", "a"])
  assert.deepEqual(now.asks, [question])
  assert.match(now.jobs[1].picture, /^\/file\//)
  assert.match(now.jobs[1].app.icon, /^\/file\//)
  assert.ok(!("wish" in now.jobs[0]), "a line in a list is short")
})

test("one job: its steps, chat, questions, recording, why and proof", async t => {
  const { keys, record, store, job, look, views, home } = kept(t)
  assert.equal(look("job/none"), null)
  writeFileSync(join(home, "a.mp4"), "a film")
  job("a", { recordings: [{ file: join(home, "a.mp4"), started: 1, from: 0, seconds: 3, bytes: 10 }, { file: join(home, "b.mp4"), started: 2, from: 3 }] })
  record.write("a", "person", {
    kind: "pact.opened", terms: { goal: "p", members: [keys.person.id], opened: 1, until: 9999 },
    devices: [{ id: keys.person.device, name: "A Mac", key: keys.person.key }], gate: keys.gate.key,
  })
  store.put("step", "s1", { id: "s1", words: "Looking", who: "pact", at: 2, state: "doing" }, "a")
  store.put("message", "m", { id: "m", from: "you", words: "the cheaper one", at: 3 }, "a")
  const window = window_()
  views.watch("job/a", 0, window.tell)
  const view = window.view as any
  assert.deepEqual([view.title, view.wish, view.control, view.steps.length, view.chat.length], ["Lamp a", "a lamp", "pact", 1, 1])
  assert.deepEqual(view.questions, [])
  assert.equal(view.recordings.length, 1, "only those that have ended")
  assert.match(view.recordings[0].url, /^\/file\//)
  assert.deepEqual([view.recordings[0].from, view.recordings[0].seconds, view.recordings[0].file], [0, 3, join(home, "a.mp4")])
  assert.ok(view.why.some((line: any) => line.words.includes("a lamp")))
  assert.deepEqual(view.proof, { entries: 1, ok: true })
  assert.deepEqual(view.labels, { allowed: "enforced", happened: "claimed" })
  store.put("step", "s1", { id: "s1", words: "Looking", who: "pact", at: 2, state: "done" }, "a")
  await turn()
  assert.deepEqual((window.told.at(-1) as { set: Patch }).set, [[["steps", 0, "state"], "done"]])
  record.write("a", "person", { kind: "steer.given", words: "p" })
  await turn()
  assert.deepEqual((window.view as any).proof, { entries: 2, ok: true })
  store.forget("a")
  await turn()
  assert.equal(window.view, null)
})

test("recipes, one recipe, and the AIs", t => {
  const { store, look } = kept(t)
  const recipe = {
    id: "r", version: 1, name: "Desk lamp", about: "Buys it", kind: "exact", needs: { macs: 1, apps: [], signedIn: [] }, blanks: [],
    steps: [{ words: "Pick it" }], made: { by: "p", at: 1, from: "j" }, worked: 2, failed: 0, avatar: "fire",
  } as const
  store.put("recipe", "r", { ...recipe, needs: { macs: 1, apps: [], signedIn: [] }, blanks: [], steps: [{ words: "Pick it" }] })
  store.put("ai", "a", { id: "a", name: "An AI", about: "Found on this Mac", state: "ready", local: false })
  assert.deepEqual(look("recipes"), [{ id: "r", name: "Desk lamp", about: "Buys it", kind: "exact", worked: 2, failed: 0, needs: recipe.needs, avatar: "fire" }])
  assert.deepEqual(look("recipe/r"), recipe)
  assert.equal(look("recipe/none"), null)
  assert.equal(look("ais")[0].name, "An AI")
})

test("a job names its recipe only while the recipe is there", t => {
  const { store, job, look } = kept(t)
  job("a", { state: "done", recipe: "r" })
  assert.equal(look("job/a").recipe, undefined)
  store.put("recipe", "r", { id: "r", name: "Lamp" } as never)
  assert.equal(look("job/a").recipe, "r")
  store.remove("recipe", "r")
  assert.equal(look("job/a").recipe, undefined, "so that it can be saved again")
})

test("a film is shown only while its file is there, and comes back when it does", t => {
  const { home, job, look } = kept(t)
  const file = join(home, "a.mp4")
  writeFileSync(file, "a film")
  job("a", { state: "done", recordings: [{ file, started: 1, from: 0, seconds: 3, bytes: 6 }] })
  assert.equal(look("job/a").recordings.length, 1)
  renameSync(file, join(home, "in-the-trash"))
  assert.deepEqual(look("job/a").recordings, [])
  renameSync(join(home, "in-the-trash"), file)
  assert.equal(look("job/a").recordings.length, 1)
})
