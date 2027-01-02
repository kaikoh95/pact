import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { forMacOf, MAIN, openAllMacs, seenFrom } from "../src/all-macs.ts"
import { joined, openAllNotes } from "../src/all-notes.ts"
import type { Commands, MacCard } from "../src/contract.ts"
import { noteHow, notesFor, offeredNotes, readNote, tastes } from "../src/likes.ts"
import type { MainKept } from "../src/macs.ts"
import { openPrivate, type JobKept, type Private } from "../src/private.ts"

const own: JobKept = { id: "j", title: "", line: "", state: "working", wish: "Find a lamp", ai: "", control: "pact", resumes: 0, plan: [], started: 1 }
const card = (name: string): MacCard => ({ name, awake: true, locked: false, hands: true, has: { recipes: [], apps: [], sites: [] }, jobs: [], asks: [] })
const main = (key: string) => ({ id: "main", since: 1, paired: { me: { public: key, secret: "" } } }) as unknown as MainKept
const turn = () => new Promise(done => setImmediate(done))

/** A main Mac and the others, each with its own store, and the lines between them as plain calls. */
function macsOf(t: TestContext, ids: string[], older: string[] = []) {
  const all = new Map<string, ReturnType<typeof one>>()
  const down = new Set<string>()
  const asked: string[] = []
  const heard = new Map<string, Map<string, { heard(value: unknown): void; last?: string }>>()
  const lines = new Map<string, { from: string; to: string; name: string; last?: string; heard(value: unknown): void }>()
  let closed = false

  function tell() {
    const book = all.get(MAIN)!
    for (const [id, watches] of heard) {
      if (down.has(id)) continue
      for (const [name, watch] of [...watches]) {
        const value = name === "myMacs" ? seenFrom(book.macs.views.myMacs(), id) : forMacOf(book.macs.views.forMac(), id)
        const text = JSON.stringify(value)
        if (text === watch.last) continue
        watch.last = text
        watch.heard(value)
      }
    }
    for (const one of [...lines.values()]) {
      if (down.has(one.from) || down.has(one.to)) continue
      const value = one.name === "notes" && !older.includes(one.to) ? all.get(one.to)!.notes.view() : null
      const text = JSON.stringify(value)
      if (text === one.last) continue
      one.last = text
      one.heard(value)
    }
  }

  function one(id: string) {
    const home = mkdtempSync(join(tmpdir(), "pact-notes-"))
    const store = openPrivate(home)
    const isMain = id === MAIN
    if (!isMain) store.put("main", "main", main("first"))
    const later = (ms: number, done: () => void) => { if (ms) return () => {}; setImmediate(() => { if (!closed) done() }); return () => {} }
    const notes = openAllNotes({
      private: store, later, macs: () => macs.far.macs(), watch: mac => macs.far.watch(mac, "notes"), value: mac => macs.far.value(mac, "notes"),
      ask: (mac, note) => { asked.push(`${id} asks ${mac} for ${note}`); return macs.pass(mac, "note", { id: note }) },
    })
    const watches = new Map<string, { heard(value: unknown): void; last?: string }>()
    if (!isMain) heard.set(id, watches)
    const macs = openAllMacs({
      later, main: () => !store.get("main", "main"), mainName: () => "Book", card: () => card(id),
      own: name => (name === "notes" && !older.includes(id) ? notes.view() : null),
      run: async () => null,
      line: {
        async ask<T>(mac: string, what: string, details: unknown) {
          if (down.has(id) || down.has(mac)) throw new Error("away")
          if (what !== "note" || older.includes(mac)) throw new Error("unknown")
          return await all.get(mac)!.notes.handlers.note(details as Commands["note"][0]) as T
        },
        watch(mac, name, heard) {
          const key = `${id} ${mac} ${name}`
          lines.set(key, { from: id, to: mac, name, heard })
          return () => void lines.delete(key)
        },
      },
      toMain: {
        here: () => !down.has(id),
        ask: async <T,>(what: string, details: unknown) => {
          if (down.has(id)) throw new Error("away")
          const book = all.get(MAIN)!.macs
          if (what === "macTells") return void book.told(id, details as never) as T
          return await book.onMac(id, details as never) as T
        },
      },
      changed: name => { if (name === "myMacs") notes.stir() },
    })
    if (!isMain) {
      watches.set("myMacs", { heard: view => macs.heardMacs(view) })
      watches.set("forMac", { heard: slice => macs.heardForMac(slice) })
    }
    store.onChange(kind => { if (kind === "like" || kind === "learn" || kind === "pick" || kind === "job") setImmediate(() => { if (!closed) macs.stir() }) })
    return { store, notes, macs, home }
  }
  for (const id of [MAIN, ...ids]) all.set(id, one(id))
  t.after(() => {
    closed = true
    for (const mac of all.values()) { mac.notes.close(); mac.store.close(); rmSync(mac.home, { recursive: true, force: true }) }
  })

  const settle = async () => { for (let i = 0; i < 40; i++) { await turn(); tell() } }
  const present = (list = ids) => all.get(MAIN)!.macs.present(list.map(id => ({ id, name: id, here: !down.has(id) })))
  const start = async () => {
    present()
    for (const id of ids) all.get(id)!.macs.lineBack()
    await settle()
  }
  const line = async (id: string, up: boolean) => {
    if (up) down.delete(id)
    else down.add(id)
    present()
    const mac = all.get(id)!.macs
    if (up) {
      for (const watch of [...heard.get(id)!.values(), ...lines.values()]) delete watch.last
      mac.lineBack()
    }
    mac.stir()
    await settle()
  }
  const store = (id: string): Private => all.get(id)!.store
  const copies = (id: string) => store(id).list("farLike").map(copy => [copy.id, copy.words]).sort()
  return { all, asked, settle, start, present, line, store, copies }
}

const like = (store: Private, id: string, words: string, more: { where?: string; title?: string; circle?: string } = {}) => store.put("like", id, { id, words, at: 1, ...more })
const long = "How to order\n".repeat(20_000)

test("each Mac copies the others' notes whole, and follows what changes and goes there", async t => {
  const macs = macsOf(t, ["mini", "air"])
  like(macs.store("mini"), "a", "Window seats")
  like(macs.store("mini"), "b", long, { title: "Ordering", where: "shop.example" })
  like(macs.store("air"), "c", "Oat milk")
  like(macs.store(MAIN), "d", "No nuts")
  await macs.start()
  assert.deepEqual(macs.copies(MAIN).map(([id]) => id), ["air@c", "mini@a", "mini@b"])
  assert.deepEqual(macs.copies("mini").map(([id]) => id), ["air@c", "main@d"])
  assert.equal(macs.store(MAIN).get("farLike", "mini@b")!.words, long)
  assert.deepEqual(tastes(macs.store("mini"), own).sort(), ["No nuts", "Oat milk", "Window seats"])
  assert.match(notesFor(macs.store(MAIN), own, "shop.example")!, /Ordering/)
  assert.match(readNote(macs.store("air"), own, "Ordering")!, /How to order/)
  assert.ok(offeredNotes(macs.store(MAIN), own).some(offered => offered.id === "mini@b"))

  const before = macs.asked.length
  like(macs.store("mini"), "a", "Aisle seats")
  macs.store("mini").remove("like", "b")
  await macs.settle()
  assert.deepEqual(macs.copies(MAIN).filter(([id]) => id!.startsWith("mini")), [["mini@a", "Aisle seats"]])
  assert.deepEqual(macs.asked.slice(before).sort(), ["air asks mini for a", "main asks mini for a"], "only what changed is fetched again")
})

test("a Mac that is away, a lost line and a start before the list came keep the copies; a removed Mac's go at once", async t => {
  const macs = macsOf(t, ["mini", "air"])
  like(macs.store("mini"), "a", "Window seats")
  like(macs.store(MAIN), "d", "No nuts")
  macs.store("air").put("farLike", "gone@x", { id: "gone@x", words: "Kept from before", at: 1, mac: "gone", stamp: "s", under: "first" })
  macs.all.get("air")!.notes.stir()
  await macs.settle()
  assert.deepEqual(macs.copies("air"), [["gone@x", "Kept from before"]], "no list was heard yet")

  await macs.start()
  assert.deepEqual(macs.copies("air"), [["main@d", "No nuts"], ["mini@a", "Window seats"]])
  await macs.line("mini", false)
  assert.deepEqual(macs.copies(MAIN), [["mini@a", "Window seats"]], "the other Mac is off")
  assert.deepEqual(macs.copies("mini"), [["main@d", "No nuts"]], "its own line to the main Mac is lost")
  assert.deepEqual(macs.copies("air").length, 2)
  like(macs.store(MAIN), "e", "Late trains")
  await macs.settle()
  await macs.line("mini", true)
  assert.deepEqual(macs.copies("mini"), [["main@d", "No nuts"], ["main@e", "Late trains"]])

  macs.present(["air"])
  await macs.settle()
  assert.deepEqual(macs.copies(MAIN), [])
  assert.deepEqual(macs.copies("air").map(([id]) => id), ["main@d", "main@e"])

  macs.store("air").remove("main", "main")
  macs.all.get("air")!.notes.stir()
  await turn()
  assert.deepEqual(macs.copies("air"), [], "it left its main Mac")
})

test("a circle's note never leaves its Mac", async t => {
  const macs = macsOf(t, ["mini"])
  like(macs.store("mini"), "c", "What the family likes", { circle: "family" })
  await macs.start()
  assert.deepEqual(macs.copies(MAIN), [])
  assert.equal(await macs.all.get("mini")!.notes.handlers.note({ id: "c" }), null)
  assert.deepEqual(macs.all.get("mini")!.notes.view().notes, [])
})

test("an older Pact is left be", async t => {
  const macs = macsOf(t, ["mini"], ["mini"])
  like(macs.store("mini"), "a", "Window seats")
  await macs.start()
  await macs.line("mini", false)
  await macs.line("mini", true)
  assert.deepEqual([macs.copies(MAIN), macs.asked.filter(ask => ask.startsWith("main"))], [[], []])
})

test("only a job of the person's own gets them, what two Macs say counts once, and it isn't noted again", async t => {
  const macs = macsOf(t, ["mini", "air"])
  for (const id of [MAIN, "mini", "air"]) like(macs.store(id), "same", "Window seats")
  like(macs.store("mini"), "h", "Use the search box", { where: "shop.example" })
  await macs.start()
  assert.deepEqual(tastes(macs.store(MAIN), own), ["Window seats"])
  assert.deepEqual(tastes(macs.store("mini"), { ...own, circle: "family" }), [])
  assert.deepEqual(tastes(macs.store(MAIN), { ...own, part: { list: "l", part: "p", for: "Ben" } }), [])
  assert.equal(noteHow(macs.store(MAIN), { id: "n", job: "j", window: { app: "Safari", url: "https://shop.example/" }, words: "Use the search box", at: 2 }), true)
  assert.equal(macs.store(MAIN).get("like", "n"), undefined)
})

test("the other Macs' learnings are kept for suggestions while learning is on", async t => {
  const macs = macsOf(t, ["mini"])
  for (const id of ["a", "b"]) macs.store("mini").put("job", id, { ...own, id, wish: "A lamp under $40" })
  await macs.start()
  const book = macs.all.get(MAIN)!.notes
  assert.ok(book.habits().some(habit => habit.words === "You usually set a budget under $40"))
  await macs.line("mini", false)
  assert.ok(book.habits().length > 0)
  await macs.line("mini", true)
  macs.store("mini").put("learn", "learn", { on: true, since: 5, removed: [] })
  await macs.settle()
  assert.deepEqual(book.habits(), [], "cleared there")
  macs.store(MAIN).put("learn", "learn", { on: false, removed: [] })
  assert.deepEqual([book.habits(), macs.store(MAIN).list("farHabits")], [[], []])
})

test("this Mac's learnings come first, and one part of a task is spoken for once", () => {
  const habit = (id: string, words: string, part?: "budget") => ({ id, words, from: "", jobs: [], ...(part && { lead: { part, say: words } }) })
  const both = joined([habit("budget", "under $40", "budget")], [habit("pick:budget", "under $90", "budget"), habit("shop:a", "You usually buy from a"), habit("shop:a", "again")])
  assert.deepEqual(both.map(one => one.words), ["under $40", "You usually buy from a"])
})
