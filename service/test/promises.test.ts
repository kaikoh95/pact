// Promises in the service: the heartbeat, a look and what it writes, catching up after sleep, telling only when it
// matters, the cap that asks, and releasing. The jobs and the record stand in as lists; the time is the test's own.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import type { Body } from "../../engine/src/types.ts"
import type { Got } from "../src/brains/brain.ts"
import type { Going, PromiseHooks } from "../src/jobs.ts"
import { openKeys } from "../src/keys.ts"
import { openPrivate } from "../src/private.ts"
import { BEAT, openPromises, when } from "../src/promises.ts"
import { openQuestions } from "../src/questions.ts"
import { openRecord, type Ledger } from "../src/record.ts"
import { openViews } from "../src/views.ts"

const MINUTE = 60_000
const HOUR = 3_600_000, DAY = 24 * HOUR
const T = new Date(2026, 11, 1, 9, 0).getTime()

/** real: the signed record itself takes every entry, with this Mac's own kind of keys, as the service's does. */
function world(t: TestContext, real = false) {
  const home = mkdtempSync(join(tmpdir(), "pact-promises-"))
  const store = openPrivate(home), views = openViews()
  t.after(() => { views.close(); store.close(); rmSync(home, { recursive: true, force: true }) })
  store.put("limits", "limits", { currency: "USD", freeCents: 0, oneCents: 10_000, monthCents: 50_000, messages: "ask", people: [], off: [], free: [] })
  let now = T, ids = 0
  const keys = real ? openKeys(home, "Mac") : undefined, ledger = keys && openRecord(home, keys, () => now)
  if (ledger) t.after(() => ledger.close())
  const timers: { at: number; done: () => void }[] = []
  const written: { log: string; as: string; body: Body }[] = [], said: { job: string; words: string }[] = [], noticed: string[] = [], room: string[] = []
  const state = new Map<string, "asleep" | "looking" | "ended">(), ends: ((job: string, outcome: "done" | "stopped" | "failed") => void)[] = []
  let hooks!: PromiseHooks
  const questions = openQuestions({ private: store, now: () => now, title: () => "" })
  const end = (id: string, outcome: "done" | "stopped" | "failed") => {
    if (state.get(id) === "ended") return
    state.set(id, "ended")
    store.put("job", id, { ...store.get("job", id)!, state: outcome }, id)
    for (const listen of ends) listen(id, outcome)
  }
  const promises = openPromises({
    jobs: {
      promises: given => { hooks = given },
      startPromise(ask, promise) {
        const id = `job-${++ids}`
        if (ledger && keys) {
          // a job's first entries, as the jobs write them
          ledger.write(id, "person", { kind: "pact.opened", terms: { goal: store.keep(ask.words, id), members: [keys.person.id], opened: now, until: promise.until }, devices: [{ id: keys.person.device, name: "Mac", key: keys.person.key }], gate: keys.gate.key })
          ledger.write(id, "person", { kind: "passport.added", passport: { pact: keys.pact.id, person: keys.person.id, key: keys.pact.key, avatar: "fire", ai: "" } })
          ledger.write(id, "person", { kind: "grant.given", grant: { id: "grant", from: keys.person.id, to: keys.pact.id, limits: store.keep("{}", id), until: promise.until } })
        }
        store.put("job", id, { id, title: promise.what, line: "", state: "waiting", wish: ask.words, ai: "", control: "pact", plan: [], started: now, promise: { what: promise.what } }, id)
        state.set(id, promise.asleep !== undefined ? "asleep" : "looking")
        return id
      },
      sleep: id => { if (state.get(id) !== "ended") state.set(id, "asleep") },
      look: id => state.get(id) === "asleep" && (state.set(id, "looking"), true),
      resting: id => state.get(id) === undefined || state.get(id) === "ended" ? undefined : state.get(id) === "asleep",
      sleepLine() {}, endPromise: (id, outcome) => end(id, outcome),
      onEnded: listen => { ends.push(listen); return () => {} },
      desk: { questions, paid: () => 0 },
      tell: (job, words) => void said.push({ job, words }),
      keep() {},
    },
    record: { write: (log: string, as: "person" | "pact" | "gate", body: Body) => { written.push({ log, as, body }); return ledger ? ledger.write(log, as, body) : {} } } as unknown as Ledger,
    private: store, views, now: () => now,
    later: (ms, done) => { const timer = { at: now + ms, done }; timers.push(timer); return () => void timers.splice(timers.indexOf(timer), 1) },
    notify: notice => void noticed.push(notice.title),
    room: { says: (_, words) => (room.push(words), true), here: circle => circle === "family" },
  })
  t.after(() => promises.close())
  /** The clock moves, and every beat that fell due on the way is given. */
  const pass = (ms: number) => {
    const until = now + ms
    for (;;) {
      const next = timers.filter(timer => timer.at <= until).sort((a, b) => a.at - b.at)[0]
      if (!next) break
      timers.splice(timers.indexOf(next), 1)
      now = Math.max(now, next.at)
      next.done()
    }
    now = until
  }
  /** The Mac was asleep: no beat was given meanwhile, and one comes on waking. */
  const asleep = (ms: number) => { now += ms; for (const timer of timers) timer.at = Math.max(timer.at, now); promises.beat() }
  const lookDone = (id: string, details: Record<string, unknown>): Promise<Got> => hooks.tool({ id, kept: store.get("job", id)! } as unknown as Going, "look_done", details)
  const kinds = () => written.map(one => `${one.as} ${one.body.kind}`)
  const used = (id: string, tokens: number) => store.put("job", id, { ...store.get("job", id)!, used: { in: tokens, out: 0, cached: 0 } }, id)
  return { ledger, promises, store, questions, written, said, noticed, room, state, pass, asleep, lookDone, kinds, used, end, at: () => now, brief: (id: string) => hooks.brief(id), limit: (id: string, words: string, until?: number) => hooks.limit!(id, words, until) }
}

const fitbit = { what: "the lowest price for a Fitbit Air", by: T + 14 * DAY, tell: "under $150" }

test("a promise is signed by the person when it is given, and its first look starts at the next beat without waiting", async t => {
  const w = world(t)
  const seen = await w.promises.handlers.promise({ ...fitbit, see: true })
  assert.equal(seen.promise, undefined)
  assert.equal(w.written.length, 0, "seeing its parts makes nothing")
  const { promise: id, sentence } = await w.promises.handlers.promise(fitbit)
  assert.match(sentence, /^I’ll keep looking into this until 15 December/)
  assert.deepEqual(w.kinds(), ["person promise.made"])
  assert.equal(w.state.get(id!), "looking")
  assert.match(w.brief(id!)!, /one short look of it[\s\S]*Tell them at once when: under \$150[\s\S]*never with `finish`/)
})

test("a look is signed by the Pact, Pact's own next look is kept with its reason, and nothing is told when nothing matters", async t => {
  const w = world(t)
  const { promise: id } = await w.promises.handlers.promise(fitbit)
  const got = await w.lookDone(id!, { found: "$162.00 at shop.example, unchanged", where: "shop.example", cents: 16200, next_minutes: 3 * 24 * 60, why: "Sale starts Friday" })
  assert.equal(got.ended, true)
  assert.deepEqual(w.kinds(), ["person promise.made", "pact promise.looked"])
  assert.equal(w.state.get(id!), "asleep")
  const p = w.store.get("promise", id!)!
  assert.deepEqual(p.next, { at: T + 3 * DAY, why: "Sale starts Friday" })
  assert.deepEqual(p.looks[0]!.price, { cents: 16200, currency: "USD" })
  assert.equal(w.noticed.length, 0)
  assert.equal(p.news, undefined)
  assert.match(w.said.at(-1)!.words, /^Look 1: \$162\.00 at shop\.example, unchanged Next look Friday 9am: Sale starts Friday\.$/)
  // nothing is busy until then, and then the heartbeat starts the next look
  w.pass(3 * DAY - BEAT)
  assert.equal(w.state.get(id!), "asleep")
  w.pass(BEAT)
  assert.equal(w.state.get(id!), "looking")
})

test("it tells at once when what they asked for is seen, and a look that couldn't read names no price", async t => {
  const w = world(t)
  const { promise: id } = await w.promises.handlers.promise(fitbit)
  await w.lookDone(id!, { found: "The page wanted a sign-in", cents: 14000, trouble: "The page asked for a sign-in", tell: true })
  const first = w.store.get("promise", id!)!.looks[0]!
  assert.equal(first.price, undefined, "never a guessed price")
  assert.equal(first.told, undefined)
  assert.equal(w.noticed.length, 0)
  assert.match(w.said.at(-1)!.words, /I couldn’t read it this time: The page asked for a sign-in\. I’ll try another way next time\./)
  w.pass(DAY)
  await w.lookDone(id!, { found: "$149.00 at shop.example", cents: 14900, tell: true })
  assert.deepEqual(w.noticed, ["The lowest price for a Fitbit Air"])
  assert.equal(w.store.get("promise", id!)!.news?.words, "$149.00 at shop.example")
  await w.promises.handlers.changePromise({ id: id!, seen: true })
  assert.equal(w.store.get("promise", id!)!.news, undefined)
})

test("after the Mac slept it catches up with one look and says how many it missed", async t => {
  const w = world(t)
  const { promise: id } = await w.promises.handlers.promise(fitbit)
  await w.lookDone(id!, { found: "$162.00", cents: 16200 })
  w.asleep(4 * DAY)
  assert.equal(w.state.get(id!), "looking")
  await w.lookDone(id!, { found: "$160.00", cents: 16000 })
  const second = w.store.get("promise", id!)!.looks[1]!
  assert.equal(second.missed, 3)
  assert.match(w.said.at(-1)!.words, /^Missed 3 looks while this Mac was asleep or off\. Look 2: \$160\.00/)
  const looked = w.written.at(-1)!.body
  assert.ok(looked.kind === "promise.looked" && looked.missed === 3 && looked.n === 2)
})

test("it is kept when it looked until the date though the price never fell, and broken when the date passed unlooked", async t => {
  const w = world(t)
  const { promise: kept } = await w.promises.handlers.promise(fitbit)
  await w.lookDone(kept!, { found: "$162.00", cents: 16200, next_minutes: 10080 })
  w.asleep(7 * DAY) // straight to its time: nothing fell away
  await w.lookDone(kept!, { found: "$162.00", cents: 16200, next_minutes: 10080 })
  assert.deepEqual(w.noticed, ["The lowest price for a Fitbit Air"], "one line for the week")
  assert.equal(w.store.get("promise", kept!)!.news?.words, "This week: 2 looks, lowest $162.00")
  w.asleep(7 * DAY)
  await w.lookDone(kept!, { found: "$162.00, never under $150", cents: 16200 })
  assert.equal(w.store.get("promise", kept!)!.ended?.outcome, "kept")
  assert.equal(w.kinds().at(-1), "gate promise.ended")
  assert.equal(w.state.get(kept!), "ended")
  assert.equal(w.noticed.length, 2, "the end is told, once")
  assert.equal(w.store.get("promise", kept!)!.looks.some(look => look.missed), false)

  const { promise: broken } = await w.promises.handlers.promise({ what: "a cheaper flight", by: w.at() + 3 * DAY })
  await w.lookDone(broken!, { found: "$410.00", cents: 41000 })
  w.asleep(10 * DAY) // off over the date and its day of grace
  const ended = w.store.get("promise", broken!)!.ended!
  assert.equal(ended.outcome, "broken")
  assert.match(ended.why, /The date passed without my last look/)
  assert.equal(w.kinds().at(-1), "gate promise.ended")
})

test("Pact keeps no cap on what a promise's AI uses: it goes on, asks nothing, and what it used is counted", async t => {
  const w = world(t)
  const { promise: id } = await w.promises.handlers.promise(fitbit)
  w.used(id!, 50_000_000)
  await w.lookDone(id!, { found: "$162.00", cents: 16200 })
  assert.equal(w.questions.of(id!), undefined, "nothing is asked")
  assert.equal(w.store.get("promise", id!)!.used, 50_000_000)
  assert.ok(!w.kinds().includes("person promise.changed"))
  w.pass(DAY)
  assert.equal(w.state.get(id!), "looking", "the next look comes as it would")
})

test("when the AI's own provider is at its limit, that look is written down as one that couldn't, and it tries again when the provider said", async t => {
  const w = world(t)
  const { promise: id } = await w.promises.handlers.promise(fitbit)
  assert.equal(w.state.get(id!), "looking")
  w.limit(id!, "Claude Code is at its limit until 3pm", w.at() + 5 * HOUR)
  const p = w.store.get("promise", id!)!
  assert.equal(p.looks.length, 1)
  assert.equal(p.looks[0]!.trouble, "Claude Code is at its limit until 3pm")
  assert.equal(p.looks[0]!.limit, true)
  assert.match(w.said.at(-1)!.words, /^Look 1: I couldn’t look this time: Claude Code is at its limit until 3pm\. I’ll try again\. Next look /)
  assert.equal(p.looks[0]!.price, undefined)
  assert.equal(p.ended, undefined)
  assert.equal(w.state.get(id!), "asleep")
  assert.equal(w.kinds().at(-1), "pact promise.looked")
  assert.ok(p.next!.at >= w.at() + 5 * HOUR && p.next!.at <= w.at() + 5 * HOUR + 2 * MINUTE)
  w.pass(5 * HOUR + 3 * MINUTE)
  assert.equal(w.state.get(id!), "looking")
})

test("a rhythm finer than a day is held, also until a date: it looks at once and then as often as was asked", async t => {
  const w = world(t)
  const { promise: id, sentence, first } = await w.promises.handlers.promise({ what: "the queue at the passport office", by: T + 2 * DAY, every: { each: "minute", n: 10 } })
  assert.match(sentence, /^Every 10 minutes until /)
  assert.equal(first, w.at())
  for (let n = 1; n <= 12; n++) {
    assert.equal(w.state.get(id!), "looking", `look ${n}`)
    await w.lookDone(id!, { found: "12 waiting" })
    assert.equal(w.store.get("promise", id!)!.next!.at, w.at() + 10 * MINUTE)
    w.pass(10 * MINUTE)
  }
  assert.equal(w.store.get("promise", id!)!.looks.length, 12, "twelve looks in two hours, and none held back")
})

test("the person pauses, changes the next look and releases, and stopping its job releases it too", async t => {
  const w = world(t)
  const { promise: id } = await w.promises.handlers.promise({ what: "groceries ready for your yes", every: { each: "week", day: 1 } })
  assert.equal(w.state.get(id!), "asleep", "a routine waits for its day")
  await w.promises.handlers.changePromise({ id: id!, pause: true })
  w.pass(8 * DAY)
  assert.equal(w.state.get(id!), "asleep")
  await w.promises.handlers.changePromise({ id: id!, pause: false, next: w.at() + HOUR })
  assert.deepEqual(w.kinds().slice(-2), ["person promise.changed", "person promise.changed"])
  w.pass(HOUR)
  assert.equal(w.state.get(id!), "looking")
  await w.promises.handlers.changePromise({ id: id!, release: true })
  assert.equal(w.store.get("promise", id!)!.ended?.outcome, "released")
  assert.equal(w.kinds().at(-1), "person promise.ended")
  await assert.rejects(w.promises.handlers.changePromise({ id: id!, pause: true }), /has ended/)

  const { promise: other } = await w.promises.handlers.promise(fitbit)
  w.end(other!, "stopped")
  assert.equal(w.store.get("promise", other!)!.ended?.outcome, "released")
})

test("one look at a time, and in a room each look and the ending leave a line", async t => {
  const w = world(t)
  const { promise: a } = await w.promises.handlers.promise({ ...fitbit, room: "family" })
  const { promise: b } = await w.promises.handlers.promise({ what: "a cheaper flight", by: T + 5 * DAY })
  assert.equal(w.state.get(a!), "looking")
  assert.equal(w.state.get(b!), "asleep", "it waits its turn")
  await w.lookDone(a!, { found: "$162.00", cents: 16200 })
  w.pass(BEAT)
  assert.equal(w.state.get(b!), "looking")
  assert.equal(w.room.length, 2)
  assert.match(w.room[0]!, /My looks are done on this Mac, so they pause while it is off\.$/)
  assert.match(w.room[1]!, /^The lowest price for a Fitbit Air: Look 1: \$162\.00/)
  await assert.rejects(w.promises.handlers.promise({ ...fitbit, room: "elsewhere" }), /isn’t here/)
})

test("the whole story is in the job's own signed record, which verifies, and the person's change and release are theirs", async t => {
  const w = world(t, true)
  const { promise: id } = await w.promises.handlers.promise(fitbit)
  await w.lookDone(id!, { found: "$162.00", cents: 16200 })
  await w.promises.handlers.changePromise({ id: id!, tell: "under $140" })
  w.asleep(DAY)
  await w.lookDone(id!, { found: "$158.00", cents: 15800 })
  await w.promises.handlers.changePromise({ id: id!, release: true })
  const entries = w.ledger!.entries(id!)
  assert.deepEqual(entries.slice(3).map(entry => `${entry.event.by.as} ${entry.event.body.kind}`),
    ["person promise.made", "pact promise.looked", "person promise.changed", "pact promise.looked", "person promise.ended"])
  assert.deepEqual(w.ledger!.checked(id!), { entries: 8, ok: true })
  assert.deepEqual(w.ledger!.state(id!).promise, { by: fitbit.by, looks: 2, paused: false, ended: "released" })
  // what was promised and found stays in words on this Mac: the record holds only their prints
  assert.ok(!JSON.stringify(entries).includes("Fitbit") && !JSON.stringify(entries).includes("$158"))
})

test("when a look is next reads as a person says it", () => {
  assert.equal(when(T + HOUR, T), "today 10am")
  assert.equal(when(T + 11.5 * HOUR, T), "today 8:30pm")
  assert.equal(when(T + DAY, T), "tomorrow 9am")
  assert.equal(when(T + 3 * DAY, T), "Friday 9am")
  assert.equal(when(T + 14 * DAY, T), "15 December 9am")
})
