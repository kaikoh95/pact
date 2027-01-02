import assert from "node:assert/strict"
import test from "node:test"
import { farGot, farId, farIn, farJob, farOf, forMacOf, hasOf, lineOf, MAIN, mergeHistory, mergeNow, needsOf, openAllMacs, pickMac, readCard, relayed, seenFrom, type Needs } from "../src/all-macs.ts"
import { LISTS } from "../src/all-kept.ts"
import type { Job, JobLine, MacCard, MacLine, Question } from "../src/contract.ts"
import { reachOf } from "../src/reach.ts"

const job = (id: string, started: number, more: Partial<JobLine> = {}): JobLine => ({ id, title: id, line: "Working", state: "working", started, ...more })
const ask = (id: string, of: string, at: number): Question => ({ id, job: of, jobTitle: of, kind: "open", title: "Which one?", lines: [], yes: "Yes", no: "No", at })
const card = (name: string, more: Partial<MacCard> = {}): MacCard => ({ name, awake: true, locked: false, hands: true, has: { recipes: [], apps: [], sites: [] }, jobs: [], asks: [], ...more })
const mac = (id: string, more: Partial<MacLine> = {}): MacLine => ({ ...lineOf(id, card(id)), ...more })

test("a job of another Mac is named by that Mac and its id there", () => {
  assert.equal(farId("b7", "j1"), "b7@j1")
  const rows: [unknown, ReturnType<typeof farOf>][] = [
    ["b7@j1", { mac: "b7", id: "j1" }], ["main@a-b_c", { mac: MAIN, id: "a-b_c" }], ["j1", undefined], ["@j1", undefined], ["b7@", undefined], [7, undefined], [undefined, undefined],
  ]
  for (const [id, want] of rows) assert.deepEqual(farOf(id), want, String(id))
})

test("a Mac counts when it is on, within reach and Pact is open there", () => {
  const rows: [string, Partial<MacCard>, { gone?: boolean }, MacLine["reach"]][] = [
    ["awake and here", {}, {}, "here"],
    ["locked still counts", { locked: true }, {}, "here"],
    ["its screen is asleep", { awake: false }, {}, "asleep"],
    ["the Pact app isn't open", { hands: false }, {}, "away"],
    ["its line is gone", {}, { gone: true }, "away"],
  ]
  for (const [name, more, o, want] of rows) assert.equal(lineOf("m", card("Mac", more), o).reach, want, name)
  const running = lineOf("m", card("Mac", { jobs: [job("a", 1), job("b", 2, { state: "asking" }), job("c", 3, { promise: { what: "x", asleep: true } }), job("d", 4, { state: "done" })] })).running
  assert.equal(running, 2, "a sleeping promise and a finished job don't count as running")
})

test("Pact picks the Mac for a new ask", () => {
  const recipe: Needs = { recipe: { id: "r1", name: "Book the gym" }, apps: [], sites: [] }
  const needs: Needs = { apps: ["com.apple.Safari"], sites: ["gym.example.com"] }
  const book = mac("book", { name: "MacBook", main: true }), mini = mac("mini", { name: "Mac mini" })
  const has = (one: MacLine, more: Partial<MacLine["has"]>): MacLine => ({ ...one, has: { ...one.has, ...more } })
  const rows: [string, MacLine[], Needs | undefined, string | undefined, { mac: string } | { no: string }][] = [
    ["one Mac", [book], undefined, undefined, { mac: "book" }],
    ["asleep doesn't count", [{ ...book, reach: "asleep" }, mini], undefined, undefined, { mac: "mini" }],
    ["out of reach doesn't count", [book, { ...mini, reach: "away" }], undefined, undefined, { mac: "book" }],
    ["a locked Mac counts when it is the only one", [{ ...book, locked: true }, { ...mini, reach: "away" }], undefined, undefined, { mac: "book" }],
    ["unlocked before locked, even with more running", [{ ...book, locked: true }, { ...mini, running: 3 }], undefined, undefined, { mac: "mini" }],
    ["the recipe is on one Mac only", [book, has({ ...mini, running: 5 }, { recipes: ["r1"] })], recipe, undefined, { mac: "mini" }],
    ["the one known to have the app and the sign-in", [book, has({ ...mini, running: 2 }, { apps: ["com.apple.Safari"], sites: ["gym.example.com"] })], needs, undefined, { mac: "mini" }],
    ["where nothing is known of what a Mac has, none is left out", [{ ...book, running: 1 }, mini], needs, undefined, { mac: "mini" }],
    ["the fewest running jobs", [{ ...book, running: 2 }, { ...mini, running: 1 }], undefined, undefined, { mac: "mini" }],
    ["a Mac whose desktop is free, before the one the person is at where a job has it", [{ ...book, here: true, running: 1 }, mini], undefined, undefined, { mac: "mini" }],
    ["a tie goes to the Mac the person is at", [book, { ...mini, here: true }], undefined, undefined, { mac: "mini" }],
    ["a tie in a browser goes to the main Mac", [mini, book], undefined, undefined, { mac: "book" }],
    ["a tie between two second Macs, from a browser, goes to the first by id", [{ ...book, reach: "away" }, mac("zed"), mini], undefined, undefined, { mac: "mini" }],
    ["the person named a Mac", [book, { ...mini, running: 9, locked: true }], undefined, "mini", { mac: "mini" }],
    ["the named Mac is asleep", [book, { ...mini, reach: "asleep" }], undefined, "mini", { no: "Mac mini is asleep, so it can't take this. Pick another Mac, or let Pact pick." }],
    ["the named Mac is out of reach", [book, { ...mini, reach: "away" }], undefined, "mini", { no: "Pact can't reach Mac mini, so it can't take this. Pick another Mac, or let Pact pick." }],
    ["the named Mac lacks the recipe", [has(book, { recipes: ["r1"] }), mini], recipe, "mini", { no: "Mac mini doesn't have the recipe “Book the gym”, so it can't take this. Pick another Mac, or let Pact pick." }],
    ["the named Mac is gone", [book], undefined, "mini", { no: "That Mac isn't one of yours any more. Pick another." }],
    ["no Mac can: each says why", [{ ...has(book, { recipes: ["r1"] }), reach: "asleep" }, mini, mac("old", { name: "Old iMac", reach: "away" })], recipe, undefined,
      { no: "No Mac of yours can take this right now: MacBook is asleep, Mac mini doesn't have the recipe “Book the gym”, Pact can't reach Old iMac." }],
  ]
  for (const [name, macs, need, forced, want] of rows) assert.deepEqual(pickMac(macs, need, forced), want, name)
})

test("what a recipe needs, and what a Mac is known to have", () => {
  const recipes = [{ id: "r1", name: "Gym", needs: { macs: 1, apps: ["a", "b"], signedIn: ["gym.example.com"] } }, { id: "r2", name: "Bins", needs: { macs: 1, apps: ["b"], signedIn: [] } }]
  assert.deepEqual(hasOf(recipes), { recipes: ["r1", "r2"], apps: ["a", "b"], sites: ["gym.example.com"] })
  assert.deepEqual(needsOf(recipes[0]), { recipe: { id: "r1", name: "Gym" }, apps: ["a", "b"], sites: ["gym.example.com"] })
  assert.deepEqual(needsOf(undefined), { apps: [], sites: [] })
})

test("the jobs of all the Macs are one list, and those of another Mac are marked", () => {
  const mini = mac("mini", { name: "Mac mini", jobs: [job("m1", 30, { picture: "/file/p", room: "r", app: { name: "Safari", icon: "/file/i" } })], asks: [ask("q1", "m1", 5)] })
  const old = mac("old", { name: "Old iMac", reach: "away", jobs: [job("o1", 10)] })
  const now = mergeNow({ jobs: [job("a", 20)], asks: [ask("q0", "a", 9)] }, [mini, old])
  assert.deepEqual(now.jobs.map(one => [one.id, one.on]), [["mini@m1", { mac: "mini", name: "Mac mini" }], ["a", undefined], ["old@o1", { mac: "old", name: "Old iMac", away: true }]])
  assert.deepEqual([now.jobs[0]!.picture, now.jobs[0]!.room, now.jobs[0]!.app], [undefined, undefined, { name: "Safari" }], "an address of the other Mac's files means nothing here")
  assert.deepEqual(now.asks.map(one => [one.id, one.job, one.on?.name]), [["mini@q1", "mini@m1", "Mac mini"], ["q0", "a", undefined]])
})

test("History over all the Macs says which Mac's jobs are missing", () => {
  const mini = mac("mini", { name: "Mac mini" }), old = mac("old", { name: "Old iMac", reach: "away" }), new_ = mac("new", { name: "New Mac" })
  const own = { jobs: [job("a", 40, { state: "done" }), job("b", 10, { state: "done" })], total: 7 }
  const all = mergeHistory(own, [{ mac: mini, got: { jobs: [job("m", 30, { state: "failed" })], total: 3 } }, { mac: old, got: { jobs: [job("o", 20, { state: "done" })], total: 1 } }, { mac: new_, got: undefined }], 3)
  assert.deepEqual(all.jobs.map(one => one.id), ["a", "mini@m", "old@o"])
  assert.equal(all.total, 11)
  assert.deepEqual(all.away, ["Old iMac", "New Mac"])
  assert.equal(mergeHistory(own, [{ mac: mini, got: { jobs: [], total: 0 } }], 3).away, undefined)
})

test("a job of another Mac is shown with its recording and picture, at addresses of this Mac", () => {
  const whole = { ...job("j", 1, { picture: "/file/p" }), wish: "w", ai: "", control: "pact", plan: [], steps: [], chat: [], questions: [ask("q", "j", 2)], recordings: [{ url: "/file/r", from: 0, started: 1, seconds: 2, bytes: 3, file: "f" }], why: [], labels: { allowed: "enforced", happened: "claimed" }, proof: { entries: 1, ok: true }, recipe: "r", again: "Try again" } as Job
  const far = farJob(whole, mac("mini", { name: "Mac mini" }), (id, url) => `/here/${id}${url}`)
  assert.deepEqual([far.id, far.picture, far.recordings.map(film => [film.url, film.seconds]), far.recipe, far.again, far.on], ["mini@j", "/here/mini/file/p", [["/here/mini/file/r", 2]], "mini@r", "Try again", { mac: "mini", name: "Mac mini" }])
  assert.deepEqual(far.questions.map(one => [one.id, one.job]), [["mini@q", "mini@j"]])
})

test("a command about a job of another Mac goes to that Mac, with the id it has there", () => {
  const rows: [unknown, ReturnType<typeof farIn>][] = [
    [{ job: "mini@j1" }, { mac: "mini", details: { job: "j1" } }],
    [{ question: "main@q1", yes: false }, { mac: MAIN, details: { question: "q1", yes: false } }],
    [{ job: "j1", words: "me@example.com" }, undefined],
    [{ words: "mini@j1" }, undefined],
    ["mini@j1", undefined],
  ]
  assert.deepEqual(farIn({ id: "mini@l1", words: null }, "like"), { mac: "mini", details: { id: "l1", words: null } })
  assert.deepEqual(farIn({ words: "Gym", recipe: "mini@r1" }, "ask"), { mac: "mini", details: { words: "Gym", recipe: "r1" } })
  assert.equal(farIn({ id: "me@example.com" }, "invite"), undefined, "an address is no Mac")
  for (const [details, want] of rows) assert.deepEqual(farIn(details), want, JSON.stringify(details))
  assert.deepEqual(farGot({ job: "j9" }, "mini"), { job: "mini@j9" })
  assert.deepEqual(farGot({ promise: "p9", sentence: "s", first: 1 }, "mini"), { promise: "mini@p9", sentence: "s", first: 1 })
  assert.equal(farGot(null, "mini"), null)
})

test("another Mac is shown the jobs and what is kept, and nothing else", () => {
  const rows: [string, boolean][] = [
    ["job/j1", true], ["history/20", true], ["history/20/gym", true], ["history/0", false], ["job/mini@j1", false], ["job/a/b", false],
    ["machine", true], ["machine/x", false], ["now", false], ["limits", false], ["browsers", false], ["recipe/r1", true], ["recipes", true], ["likes", true], ["like/l1", true], ["like/mini@l1", false], ["learnings", true], ["promises", true], ["promises/20", true], ["promise/p1", true], ["draft/j1/exact", true], ["settings", false], ["me", false], ["circles", false], ["chat/c", false], ["second", false],
  ]
  for (const [name, want] of rows) assert.equal(relayed(name), want, name)
})

test("each Mac is told which of the Macs it is, and a browser is at none", () => {
  const view = { macs: [mac(MAIN, { main: true, here: true }), mac("b7")], self: MAIN }
  assert.deepEqual(seenFrom(view, "b7")!.macs.map(one => [one.id, one.here]), [[MAIN, undefined], ["b7", true]])
  assert.deepEqual(seenFrom(view, undefined)!.macs.map(one => one.here), [undefined, undefined])
  assert.equal(seenFrom(null, "b7"), null)
  const all = { b7: { asks: [{ id: 1, do: "stop", with: { job: "j" } }], watch: [] }, c9: { asks: [], watch: ["job/x"] } }
  assert.deepEqual(forMacOf(all, "c9"), { asks: [], watch: ["job/x"] })
  assert.equal(forMacOf(all, "nobody"), null)
  assert.equal(forMacOf(null, "b7"), null)
})

test("a friend and a second yes see none of it and can ask none of it", () => {
  const friend = reachOf({ id: "f", name: "Ana", what: "friend", here: true, seen: 0 }), second = reachOf({ id: "s", name: "Ben", what: "second", here: true, seen: 0 })
  for (const reach of [friend, second]) {
    for (const name of ["myMacs", "allNow", "allHistory/20", "forMac", "at/main/job/j1", "job/mini@j1"]) assert.equal(reach.view(name), false, name)
    for (const command of ["onMac", "macTells", "update"] as const) assert.equal(reach.may(command, {}), false, command)
    assert.equal(reach.may("update", { to: "0.1.16", mac: "mini" }), false, "nor an update of any Mac")
  }
})

test("a card from another Mac is read with care", () => {
  assert.equal(readCard(null), undefined)
  assert.equal(readCard({ name: "x" }), undefined)
  const read = readCard({ name: "Mac mini", awake: true, locked: "yes", hands: true, has: { recipes: ["r", 3], apps: "no" }, meet: "m", jobs: [job("j", 1), { id: "mini@j" }, 4], asks: [ask("q", "j", 1), { id: "q2" }] })!
  assert.deepEqual([read.name, read.awake, read.locked, read.hands, read.has, read.meet], ["Mac mini", true, false, true, { recipes: ["r"], apps: [], sites: [] }, "m"])
  assert.deepEqual([read.jobs.map(one => one.id), read.asks.map(one => one.id)], [["j"], ["q"]])
})

test("the Pact a Mac says it runs is read with care too", () => {
  const said = (pact: unknown) => readCard({ ...card("Mac mini"), pact })!.pact
  const rows: [string, unknown, MacCard["pact"]][] = [
    ["a version", { version: "0.1.15" }, { version: "0.1.15" }],
    ["all of it", { version: "0.1.15", newer: "0.1.16", updates: true, at: "checking", said: "The update didn't work. Nothing was changed." }, { version: "0.1.15", newer: "0.1.16", updates: true, at: "checking", said: "The update didn't work. Nothing was changed." }],
    ["no version", { newer: "0.1.16" }, undefined],
    ["what is no version", { version: "latest", newer: "0.1.16" }, undefined],
    ["a newer one that is no version, and a step that is none", { version: "0.1.15", newer: "https://example.com/Pact.dmg", updates: "yes", at: "installing", said: 7 }, { version: "0.1.15" }],
    ["nothing", undefined, undefined],
  ]
  for (const [name, pact, want] of rows) assert.deepEqual(said(pact), want, name)
  assert.equal(said({ version: "0.1.15", said: "x".repeat(900) })!.said!.length, 300)
  assert.deepEqual(lineOf("m", card("Mac", { pact: { version: "0.1.15" } }), { gone: true }).pact, { version: "0.1.15" }, "a Mac out of reach keeps the version it said last")
})

/** A main Mac and a second one, with the line between them as plain calls. */
function twoMacs() {
  const changes: string[] = []
  const timers = new Set<() => void>()
  const later = (_: number, done: () => void) => { timers.add(done); return () => void timers.delete(done) }
  const ran: [string, string, unknown][] = []
  const state = { line: true, bookJobs: [job("b1", 10)], miniJobs: [job("m1", 20)], miniLocked: false }
  const mainWatches = new Map<string, (value: unknown) => void>()
  const whole = (id: string, name: string): Job => ({ ...job(id, 1), title: name, wish: "w", ai: "", control: "pact", plan: [], steps: [], chat: [], questions: [], recordings: [], why: [], labels: { allowed: "enforced", happened: "claimed" }, proof: { entries: 0, ok: true } })
  const book = openAllMacs({ live: () => () => {},
    later, main: () => true, mainName: () => undefined, card: () => card("MacBook", { jobs: state.bookJobs }),
    own: name => (name === "now" ? { jobs: state.bookJobs, asks: [] } : name.startsWith("job/") ? whole(name.slice(4), "on the MacBook") : { jobs: [job("bh", 5, { state: "done" })], total: 1 }),
    run: async (what, details) => { ran.push(["MacBook", what, details]); return what === "ask" ? { job: "b2" } : null },
    toMain: { here: () => false, ask: () => Promise.reject(new Error("no main")), watch: () => () => {} },
    changed: name => { changes.push(name); tell() },
  })
  const mini = openAllMacs({ live: () => () => {},
    later, main: () => false, mainName: () => "MacBook", card: () => card("Mac mini", { jobs: state.miniJobs, locked: state.miniLocked }),
    own: name => (name === "now" ? { jobs: state.miniJobs, asks: [] } : name.startsWith("job/") ? whole(name.slice(4), "on the Mac mini") : { jobs: [job("mh", 7, { state: "done" })], total: 2 }),
    run: async (what, details) => {
      ran.push(["Mac mini", what, details])
      if (what === "answer") throw new Error("inside")
      return what === "ask" ? { job: "m2" } : null
    },
    toMain: {
      here: () => state.line,
      ask: async <T,>(what: string, details: unknown) => {
        if (!state.line) throw new Error("away")
        if (what === "macTells") return void book.told("mini", details as never) as T
        return await book.onMac("mini", details as never) as T
      },
      watch: (name, heard) => { mainWatches.set(name, heard); tell(); return () => void mainWatches.delete(name) },
    },
    changed: () => {},
  })
  // What the second Mac watches of the main Mac, sent as the main Mac's line would: its own part of each view.
  const stops = new Map<string, () => void>()
  let telling = false
  function tell() {
    if (telling || !state.line) return
    telling = true
    for (const [name, heard] of [...mainWatches]) {
      if (name.startsWith("at/") && !stops.has(name)) stops.set(name, book.views.liveAt(() => {}, name))
      heard(name === "myMacs" ? seenFrom(book.views.myMacs(), "mini") : name === "forMac" ? forMacOf(book.views.forMac(), "mini") : book.views.at(name))
    }
    telling = false
  }
  const settle = async () => { for (let i = 0; i < 20; i++) { await new Promise(done => setImmediate(done)); tell() } }
  mainWatches.set("myMacs", view => mini.heardMacs(view))
  mainWatches.set("forMac", slice => mini.heardForMac(slice))
  return { book, mini, state, ran, tell, settle, timers }
}

test("two Macs of one person: each shows the other's jobs, and passes what is asked to the Mac that holds the job", async () => {
  const { book, mini, state, ran, settle } = twoMacs()
  book.present([{ id: "mini", name: "Mac mini", here: true }])
  mini.lineBack()
  await settle()

  assert.deepEqual(book.views.myMacs().macs.map(one => [one.id, one.name, one.reach, one.here, one.main]), [[MAIN, "MacBook", "here", true, true], ["mini", "Mac mini", "here", undefined, undefined]])
  assert.deepEqual(mini.views.myMacs().macs.map(one => [one.id, one.name, one.reach, one.here, one.main]), [[MAIN, "MacBook", "here", undefined, true], ["mini", "Mac mini", "here", true, undefined]])
  assert.deepEqual(book.views.allNow().jobs.map(one => [one.id, one.on?.name]), [["mini@m1", "Mac mini"], ["b1", undefined]])
  assert.deepEqual(mini.views.allNow().jobs.map(one => [one.id, one.on?.name]), [["m1", undefined], ["main@b1", "MacBook"]])

  assert.deepEqual(await book.pass("mini", "stop", { job: "m1" }), null)
  assert.deepEqual(await mini.pass(MAIN, "ask", { words: "hello" }), { job: "b2" })
  assert.deepEqual(ran, [["Mac mini", "stop", { job: "m1" }], ["MacBook", "ask", { words: "hello" }]])
  await assert.rejects(book.pass("mini", "answer", { question: "q" }), /Something went wrong in Pact/, "what went wrong inside the other Mac is never shown")
  await assert.rejects(book.onMac("mini", { mac: MAIN, do: "limits", with: {} }), /didn't understand/, "only what is in the table is passed on")
  await assert.rejects(book.onMac("mini", { mac: "mini", do: "stop", with: { job: "x" } }), /didn't understand/)

  const stopBook = book.views.liveJob(() => {}, "job/mini@m1"), stopMini = mini.views.liveJob(() => {}, "job/main@b1")
  await settle()
  assert.deepEqual([book.views.job("job/mini@m1")?.title, book.views.job("job/mini@m1")?.id], ["on the Mac mini", "mini@m1"])
  assert.deepEqual([mini.views.job("job/main@b1")?.title, mini.views.job("job/main@b1")?.on], ["on the MacBook", { mac: MAIN, name: "MacBook" }])

  const stopHistory = book.views.liveHistory(() => {}, "allHistory/20"), stopTheirs = mini.views.liveHistory(() => {}, "allHistory/20")
  await settle()
  assert.deepEqual(book.views.allHistory("allHistory/20"), { jobs: [{ ...job("mh", 7, { state: "done" }), id: "mini@mh", on: { mac: "mini", name: "Mac mini" } }, job("bh", 5, { state: "done" })], total: 3 })
  assert.deepEqual(mini.views.allHistory("allHistory/20")!.jobs.map(one => one.id), ["mh", "main@bh"])

  state.miniLocked = true
  state.miniJobs = [job("m1", 20), job("m3", 30)]
  mini.stir()
  await settle()
  assert.deepEqual(book.views.myMacs().macs.map(one => [one.name, one.locked, one.running]), [["MacBook", undefined, 1], ["Mac mini", true, 2]])

  state.line = false
  book.present([{ id: "mini", name: "Mac mini", here: false }])
  assert.deepEqual(book.views.allNow().jobs.map(one => [one.id, one.on?.away]), [["mini@m3", true], ["mini@m1", true], ["b1", undefined]], "as they were last known, and marked as out of reach")
  assert.deepEqual(mini.views.allNow().jobs.map(one => [one.id, one.on?.away]), [["m3", undefined], ["m1", undefined], ["main@b1", true]])
  assert.equal(book.views.job("job/mini@m1")?.on?.away, true)
  assert.deepEqual(book.views.allHistory("allHistory/20")!.away, ["Mac mini"])
  await assert.rejects(book.pass("mini", "stop", { job: "m1" }), /Pact can't reach Mac mini right now/)
  await assert.rejects(mini.pass(MAIN, "stop", { job: "b1" }), /Pact can't reach MacBook right now/)

  book.present([])
  assert.deepEqual(book.views.allNow().jobs.map(one => one.id), ["b1"], "a Mac that was removed or marked lost is gone from the lists")
  assert.equal(book.views.job("job/mini@m1"), null)
  for (const stop of [stopBook, stopMini, stopHistory, stopTheirs]) stop()
})

test("a Mac that doesn't answer is given up on, and one Mac can't answer for another", async () => {
  const { book, mini, state, timers, settle } = twoMacs()
  book.present([{ id: "mini", name: "Mac mini", here: true }, { id: "old", name: "Old iMac", here: true }])
  mini.lineBack()
  await settle()
  const asked = book.pass("old", "stop", { job: "o1" })
  book.told("mini", { did: { id: 1, ok: true, got: "from the wrong Mac" } })
  for (const done of [...timers]) done()
  await assert.rejects(asked, /Old iMac didn't answer/)
  assert.deepEqual(book.views.forMac()!.old, { asks: [], watch: [] })
  book.told("mini", { shows: { name: "job/never-asked-for", all: { id: "x" } } })
  assert.equal(book.views.at("at/mini/job/never-asked-for"), null, "what the main Mac didn't ask to see isn't kept")
  assert.equal(book.views.at("at/main/limits"), null)
  assert.equal(mini.views.at("at/main/job/b1"), null, "only the main Mac passes things on")
  state.line = false
})

test("an update is passed to the Mac it is for, by another Mac of the person only", async () => {
  const { book, mini, state, ran, settle } = twoMacs()
  book.present([{ id: "mini", name: "Mac mini", here: true }])
  mini.lineBack()
  await settle()
  assert.deepEqual([book.views.myMacs().self, mini.views.myMacs().self], [MAIN, "mini"])

  assert.equal(await book.pass("mini", "update", { to: "0.1.16" }), null)
  assert.equal(await mini.pass(MAIN, "update", { to: "0.1.16" }), null)
  assert.equal(await book.onMac("mini", { mac: MAIN, do: "update", with: { later: true } }), null)
  assert.deepEqual(ran, [["Mac mini", "update", { to: "0.1.16" }], ["MacBook", "update", { to: "0.1.16" }], ["MacBook", "update", { later: true }]])
  await assert.rejects(book.onMac("mini", { mac: "mini", do: "update", with: { to: "0.1.16" } }), /didn't understand/, "a Mac asks its own window, not the main Mac, for itself")

  book.present([{ id: "mini", name: "Mac mini", here: false }])
  await assert.rejects(book.pass("mini", "update", { to: "0.1.16" }), /Pact can't reach Mac mini right now/, "a Mac out of reach is not asked later")
  book.present([])
  await assert.rejects(book.pass("mini", "update", { to: "0.1.16" }), /Pact can't reach that Mac right now/, "a Mac that was removed or marked lost is asked nothing")
  assert.equal(ran.length, 3)
  state.line = false
})

test("left and opened again at once, a job of another Mac is still shown", async () => {
  const { book, mini, settle } = twoMacs()
  book.present([{ id: "mini", name: "Mac mini", here: true }])
  mini.lineBack()
  const first = book.views.liveJob(() => {}, "job/mini@m1")
  await settle()
  assert.equal(book.views.job("job/mini@m1")?.title, "on the Mac mini")
  first()
  const again = book.views.liveJob(() => {}, "job/mini@m1")
  await settle()
  assert.equal(book.views.job("job/mini@m1")?.title, "on the Mac mini")
  again()
})

test("what every Mac keeps is one list, and each thing is called by its Mac", () => {
  const mini = mac("mini", { name: "Mac mini" }), on = { mac: "mini", name: "Mac mini" }
  const list = (kind: string, own: unknown, got: unknown, name = kind) => LISTS[kind]!(own as never, [{ mac: mini, got }] as never, name)
  assert.deepEqual(list("likes", [{ id: "a", words: "x", at: 1 }], [{ id: "b", words: "y", at: 2, job: "j" }]), [{ id: "mini@b", words: "y", at: 2, job: "mini@j", on }, { id: "a", words: "x", at: 1 }])
  assert.deepEqual(list("learnings", { on: false, lines: [] }, { on: true, lines: [{ id: "h", words: "w", from: "f" }] }), { on: true, lines: [{ id: "mini@h", words: "w", from: "f", on }] })
  const line = (id: string, at: number) => ({ id, next: { at, why: "" }, room: "r" })
  assert.deepEqual(list("promises", { open: [line("p", 9)], done: 1, news: 0 }, { open: [line("q", 3)], done: 2, news: 1 }), { open: [{ id: "mini@q", next: { at: 3, why: "" }, on }, line("p", 9)], done: 3, news: 1 })
  const over = (id: string, at: number) => ({ id, ended: { at, why: "" } })
  assert.deepEqual(list("promises/", { list: [over("p", 1)], total: 1 }, { list: [over("q", 2), over("s", 0)], total: 2 }, "promises/2"), { list: [{ ...over("q", 2), id: "mini@q", on }, over("p", 1)], total: 3 })
})
