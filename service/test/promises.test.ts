// Promises in the service: the heartbeat, a look and what it writes, catching up after sleep, telling only when it
// matters, the cap that asks, and releasing. The jobs and the record stand in as lists; the time is the test's own.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import type { Body } from "../../engine/src/types.ts"
import type { Got } from "../src/brains/brain.ts"
import { overJob } from "../../engine/src/state.ts"
import type { Going, PromiseHooks, RoomSaid } from "../src/jobs.ts"
import { roomPromisePays, ruleFor, waitsForRoom } from "../src/promise-room.ts"
import { reachOf } from "../src/reach.ts"
import { regrant } from "../src/regrant.ts"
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
  const grants = new Map<string, { grant: string; until: number }>(), theirs: { job: string; words: string; toAi: boolean }[] = []
  const reads: string[] = [], asked: string[] = [] // what their AI answers next, and what it was asked
  const opened: { circle: string; words: string }[] = [], on = new Set<string>() // shared jobs opened for a purchase, and which are still on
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
          ledger.write(id, "person", { kind: "grant.given", grant: { id: "grant", from: keys.person.id, to: keys.pact.id, ...(ask.mostCents !== undefined && { most: { cents: ask.mostCents, currency: "USD" } }), limits: store.keep("{}", id), until: promise.until } })
        }
        grants.set(id, { grant: "grant", until: promise.until })
        store.put("job", id, { id, title: promise.what, line: "", state: "waiting", wish: ask.words, ai: "", control: "pact", plan: [], started: now, promise: { what: promise.what } }, id)
        state.set(id, promise.asleep !== undefined ? "asleep" : "looking")
        return id
      },
      sleep: id => { if (state.get(id) !== "ended") state.set(id, "asleep") },
      look: id => state.get(id) === "asleep" && (state.set(id, "looking"), true),
      resting: id => state.get(id) === undefined || state.get(id) === "ended" ? undefined : state.get(id) === "asleep",
      signs: () => undefined, // no AI runs here, so silence tells nothing
      sleepLine() {}, endPromise: (id, outcome) => end(id, outcome),
      onEnded: listen => { ends.push(listen); return () => {} },
      desk: { questions, paid: () => 0 },
      tell: (job, words) => void said.push({ job, words }),
      keep() {},
      // as the jobs do it: the person's own two entries, and the job acts under the fresh grant from then on
      regrant(id, most) {
        const fresh = `grant-${++ids}`
        if (ledger && keys) regrant({ record: ledger, person: keys.person.id, pact: keys.pact.id, limits: store.keep("{}", id), fresh }, { id, ...grants.get(id)! }, most)
        grants.set(id, { grant: fresh, until: grants.get(id)!.until })
        return fresh
      },
      promiseSaid: (job, words, toAi) => void theirs.push({ job, words, toAi }),
      inRoom: (id, shared) => void store.put("job", id, { ...store.get("job", id)!, room: shared }, id),
    },
    record: { write: (log: string, as: "person" | "pact" | "gate", body: Body) => { written.push({ log, as, body }); return ledger ? ledger.write(log, as, body) : {} } } as unknown as Ledger,
    private: store, views, now: () => now,
    later: (ms, done) => { const timer = { at: now + ms, done }; timers.push(timer); return () => void timers.splice(timers.indexOf(timer), 1) },
    notify: notice => void noticed.push(notice.title),
    room: { says: (_, words) => (room.push(words), true), here: circle => circle === "family" },
    read: async question => { asked.push(question); return reads.shift() },
    shared: { on: shared => on.has(shared), open: async (circle, words) => { const id = `shared-${++ids}`; opened.push({ circle, words }); on.add(id); return id } },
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
  const going = (id: string) => ({ id, kept: store.get("job", id)! }) as unknown as Going
  return { grants, theirs, reads, asked, opened, on, keys, askRoom: (id: string) => hooks.room!(going(id)), roomSaid: (id: string, how: RoomSaid) => hooks.heard!(id, how), ledger, promises, store, questions, written, said, noticed, room, state, pass, asleep, lookDone, kinds, used, end, at: () => now, brief: (id: string) => hooks.brief(id), watching: (job: object) => hooks.watching!(job as Going), saw: (job: object, details: Record<string, unknown>) => hooks.tool(job as Going, "saw_for_promise", details), limit: (id: string, words: string, until?: number) => hooks.limit!(id, words, until) }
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
  assert.match(w.brief(id!)!, /one look of it[\s\S]*Tell them at once when: under \$150[\s\S]*never with `finish`/)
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

// ---------- Steering a promise in words ----------

test("a budget changed in the person's own words is signed by them as a fresh grant, shows in its sentence and trail, and binds the next look", async t => {
  const w = world(t, true)
  const { promise: id } = await w.promises.handlers.promise({ ...fitbit, budgetCents: 15_000 })
  await w.lookDone(id!, { found: "$162.00", cents: 16200 })
  w.reads.push('{"budget":"200"}')
  const got = await w.promises.handlers.steerPromise({ id: id!, words: "make it under $200" })
  assert.deepEqual(got, { changed: ["You changed the budget to under $200"] })
  assert.match(w.asked[0]!, /"words":"make it under \$200"/)
  const entries = w.ledger!.entries(id!), state = w.ledger!.state(id!)
  assert.deepEqual(entries.slice(-3).map(entry => `${entry.event.by.as} ${entry.event.body.kind}`), ["person grant.ended", "person grant.given", "person promise.changed"])
  const fresh = w.grants.get(id!)!.grant
  assert.deepEqual(entries.at(-1)!.event.body, { kind: "promise.changed", terms: (entries.at(-1)!.event.body as { terms: string }).terms, by: fitbit.by, grant: fresh, budget: { cents: 20_000, currency: "USD" } })
  // the grant it was given stays as it was signed, ended, and the new one stands in its place
  assert.deepEqual([state.grants.grant!.most, state.grants.grant!.ended], [{ cents: 15_000, currency: "USD" }, true])
  assert.deepEqual([state.grants[fresh]!.most, state.grants[fresh]!.ended, state.grants[fresh]!.after], [{ cents: 20_000, currency: "USD" }, false, "grant"])
  assert.deepEqual(w.ledger!.checked(id!), { entries: entries.length, ok: true })
  const p = w.store.get("promise", id!)!
  assert.deepEqual(p.budget, { cents: 20_000, currency: "USD" })
  assert.equal(p.notes!.at(-1)!.words, "You changed the budget to under $200")
  assert.match(w.said.at(-1)!.words, /^You changed the budget to under \$200\. I’ll keep looking/)
  assert.deepEqual(w.theirs.at(-1), { job: id!, words: "make it under $200", toAi: false }, "their words are in the job, and are no steering for an AI")
  // the next look pays under the fresh grant: $180 is within it, and would have been over the $150 it had
  w.ledger!.write(id!, "pact", { kind: "action.asked", action: { id: "a1", grant: fresh, act: "press", meaning: "pay", where: { app: "com.apple.Safari", site: "shop.example" }, money: { cents: 18_000, currency: "USD" }, what: w.store.keep("Buy now", id!) } })
  assert.equal(overJob(w.ledger!.state(id!), w.ledger!.state(id!).deeds.a1!), false)
  assert.throws(() => w.ledger!.write(id!, "pact", { kind: "action.asked", action: { id: "a2", grant: "grant", act: "press", meaning: "pay", where: { app: "com.apple.Safari" }, what: w.store.keep("Buy", id!) } }), "nothing more is asked under the grant that ended")
})

test("an amount, a date or a rhythm the person didn't give is never taken from an AI: Pact asks back in one line and nothing changes", async t => {
  const w = world(t)
  const { promise: id } = await w.promises.handlers.promise({ ...fitbit, budgetCents: 15_000 })
  const before = w.written.length
  for (const [said, words, ask] of [
    ['{"budget":"300"}', "make it cheaper", /How much may it spend at most\?/],
    ['{"budget":"none"}', "whatever it takes", /How much may it spend at most\?/],
    ['{"by":"2026-02-31"}', "until the end of February", /Until which day/],
    ['{"by":"2026-11-01"}', "until 1 November", /Until which day/],
    ['{"often":"twice a day"}', "look twice a day", /How often should it look\?/],
    ['{"ask":"Is $200 the most it may spend, or the price to tell you at?"}', "200", /the most it may spend, or the price/],
    ["I think they want a bigger budget.", "more", /couldn’t tell what should change/],
  ] as const) {
    w.reads.push(said)
    const got = await w.promises.handlers.steerPromise({ id: id!, words })
    assert.deepEqual(got.changed, [], said)
    assert.match(got.ask!, ask, said)
    assert.equal(w.store.get("promise", id!)!.asked!.words, got.ask)
    assert.equal(w.theirs.at(-1)!.toAi, false, "what couldn't be read steers no look either")
  }
  assert.equal(w.written.length, before, "nothing was signed")
  assert.deepEqual(w.store.get("promise", id!)!.budget, { cents: 15_000, currency: "USD" })
  assert.equal(w.store.get("promise", id!)!.notes, undefined)
})

test("the parts that were read are changed and signed, what is no part goes to the next look, and without an AI all of it does", async t => {
  const w = world(t)
  const { promise: id } = await w.promises.handlers.promise(fitbit)
  w.reads.push('{"often":"hour 12","by":"2027-01-31","tell":"it is under $120","rest":"only black ones"}')
  const got = await w.promises.handlers.steerPromise({ id: id!, words: "look twice a day until the end of January, tell me when it's under $120, only black ones" })
  assert.deepEqual(got.changed, ["You changed the date to 31 January 2027", "You changed how often it looks to every 12 hours", "You changed when to tell you at once to: it is under $120", "You said for the next look: “only black ones”"])
  const p = w.store.get("promise", id!)!
  assert.deepEqual([p.every, p.tell, new Date(p.by!).getMonth()], [{ each: "hour", n: 12 }, "it is under $120", 0])
  assert.match(p.sentence, /^Every 12 hours until 31 January 2027/)
  assert.equal(w.kinds().at(-1), "person promise.changed")
  assert.equal(w.theirs.at(-1)!.toAi, true, "the words go to the next look's AI")
  assert.deepEqual(p.notes!.map(note => note.by), ["you", "you", "you", "you"])
  // no AI of theirs can be asked: nothing is guessed, and the words are passed on as they are
  const signed = w.written.length
  const unread = await w.promises.handlers.steerPromise({ id: id!, words: "skip the refurbished ones" })
  assert.deepEqual(unread, { changed: ["You said for the next look: “skip the refurbished ones”"], unread: true })
  assert.equal(w.written.length, signed)
  await w.promises.handlers.changePromise({ id: id!, release: true })
  await assert.rejects(w.promises.handlers.steerPromise({ id: id!, words: "budget $50" }), /has ended/)
})

test("only the owner steers a promise or changes its budget: a friend's browser and a second yes's can ask for neither", () => {
  const friend = { id: "b1", name: "Friend", what: "friend" } as unknown as Parameters<typeof reachOf>[0]
  const second = { id: "b2", name: "Second", what: "second" } as unknown as Parameters<typeof reachOf>[0]
  for (const command of ["steerPromise", "changePromise", "promise"] as const) {
    assert.equal(reachOf("mine").may(command, { id: "p", words: "budget $900" }), true)
    assert.equal(reachOf(friend).may(command, { id: "p", words: "budget $900" }), false)
    assert.equal(reachOf(second).may(command, { id: "p", words: "budget $900" }), false)
  }
})

// ---------- A room's promise that would buy ----------

test("a room's promise never pays without its room: paying always waits for a shared job there, under the room's rule", async t => {
  const own = { promise: {} }, ofRoom = { promise: {}, circle: "family" }, sharedJob = { room: "r1", circle: "family" }
  // whatever pays waits for the room, before any shared job is open for it and whatever its limits would allow
  assert.deepEqual((["pay", "book"] as const).map(meaning => [waitsForRoom(ofRoom, meaning), roomPromisePays(ofRoom, meaning)]), [[true, true], [true, true]])
  assert.deepEqual((["look", "harmless", "unsure", "send", "sign_in"] as const).map(meaning => waitsForRoom(ofRoom, meaning)), [false, false, false, false, false])
  assert.deepEqual((["pay", "book", "send"] as const).map(meaning => waitsForRoom(own, meaning)), [false, false, false], "a promise outside a room is its person's alone")
  assert.deepEqual((["pay", "unsure", "send", "sign_in", "look"] as const).map(meaning => waitsForRoom(sharedJob, meaning)), [true, true, true, false, false], "a shared job's own job is as it was")
  // a room from before rooms had a rule: the one it last started a shared job with, where it still fits, and otherwise everyone's yes
  assert.deepEqual(ruleFor(undefined, [], ["ana", "ben"]), { by: "all" })
  assert.deepEqual(ruleFor(undefined, [{ by: "own" }, { by: "most" }, { by: "all" }], ["ana", "ben"]), { by: "most" })
  assert.deepEqual(ruleFor(undefined, [{ by: "leader", leader: "cat" }], ["ana", "ben"]), { by: "all" }, "a leader who is out decides nothing")
  assert.deepEqual(ruleFor(undefined, [{ by: "leader", leader: "ben" }], ["ana", "ben"]), { by: "leader", leader: "ben" })
  // the room's own rule comes before whatever its shared jobs were started with
  assert.deepEqual(ruleFor({ by: "most" }, [{ by: "all" }], ["ana", "ben"]), { by: "most" })
  assert.deepEqual(ruleFor({ by: "leader", leader: "cat" }, [{ by: "most" }], ["ana", "ben"]), { by: "all" }, "the room's leader is out: everyone, not an older job's rule")

  const w = world(t)
  const { promise: id } = await w.promises.handlers.promise({ ...fitbit, room: "family" })
  assert.match(w.brief(id!)!, /what it buys is the room’s to decide/)
  await w.askRoom(id!)
  assert.deepEqual(w.opened, [{ circle: "family", words: "For the promise “The lowest price for a Fitbit Air”: the lowest price for a Fitbit Air" }])
  assert.equal(w.store.get("job", id!)!.room, "shared-2", "it is that shared job's from here on")
  assert.match(w.room.at(-1)!, /nothing is bought unless the room says yes by its rule/)
  await w.askRoom(id!)
  assert.equal(w.opened.length, 1, "while that one is on, the same one is asked")
  w.on.clear()
  await w.askRoom(id!)
  assert.equal(w.opened.length, 2, "one that is over can't say yes, so a new one is opened")
  const { promise: alone } = await w.promises.handlers.promise(fitbit)
  await assert.rejects(w.askRoom(alone!), /nobody there can be asked/)
})

test("a no from the room, or no answer in time, buys nothing and leaves the promise looking, and says so in its trail and in the room", async t => {
  const w = world(t)
  const { promise: id } = await w.promises.handlers.promise({ ...fitbit, room: "family" })
  await w.askRoom(id!)
  w.roomSaid(id!, { is: "no", title: "Pay $129.00?" })
  let p = w.store.get("promise", id!)!
  assert.equal(p.ended, undefined)
  assert.deepEqual(p.notes!.at(-1), { at: w.at(), by: "room", words: "The room said no to “Pay $129.00”, so nothing was bought. I go on looking." })
  assert.match(w.room.at(-1)!, /The room said no to “Pay \$129\.00”, so nothing was bought\. I go on looking\.$/)
  w.roomSaid(id!, { is: "late", title: "Pay $129.00?" })
  assert.match(w.store.get("promise", id!)!.notes!.at(-1)!.words, /didn’t answer “Pay \$129\.00” in time, so nothing was bought/)
  // the look ends as any look does, and the next one comes
  await w.lookDone(id!, { found: "$129.00 at shop.example. The room didn’t say yes.", cents: 12900 })
  p = w.store.get("promise", id!)!
  assert.equal(p.ended, undefined)
  assert.equal(w.state.get(id!), "asleep")
  assert.ok(p.next && p.next.at > w.at())
  w.pass(2 * DAY)
  assert.equal(w.state.get(id!), "looking", "it looks again")
  w.roomSaid(id!, { is: "done", title: "$129.00 at shop.example" })
  assert.equal(w.store.get("promise", id!)!.notes!.at(-1)!.words, "Bought with the room’s yes: $129.00 at shop.example.")
  assert.equal(w.noticed.length, 1, "what was bought is told at once")
})

test("when a look is next reads as a person says it", () => {
  assert.equal(when(T + HOUR, T), "today 10am")
  assert.equal(when(T + 11.5 * HOUR, T), "today 8:30pm")
  assert.equal(when(T + DAY, T), "tomorrow 9am")
  assert.equal(when(T + 3 * DAY, T), "Friday 9am")
  assert.equal(when(T + 14 * DAY, T), "15 December 9am")
})

// ---------- Glancing along the way ----------

test("a sighting is taken only for the person's own open promise, is signed by the Pact, and tells at once when it meets what they asked", async t => {
  const w = world(t, true)
  const { promise: id } = await w.promises.handlers.promise(fitbit)
  await w.lookDone(id!, { found: "$162.00 at shop.example", where: "shop.example", cents: 16200 })
  const { promise: gone } = await w.promises.handlers.promise({ what: "the price of a kettle", by: T + 5 * DAY })
  await w.promises.handlers.changePromise({ id: gone!, release: true })
  const { promise: resting } = await w.promises.handlers.promise({ what: "the price of a lamp", by: T + 5 * DAY })
  await w.lookDone(resting!, { found: "$40.00" })
  await w.promises.handlers.changePromise({ id: resting!, pause: true })
  const job = { id: "shopping", kept: { title: "Order the weekly groceries" } }
  // what the job's AI is told: the open one, by its id, and never one that ended or is paused
  assert.match(w.watching(job)!, new RegExp(`never go looking[\\s\\S]*- ${id}: the lowest price for a Fitbit Air \\(to be told at once when: under \\$150\\)$`))
  const before = w.kinds().length, news = w.noticed.length
  for (const promise of ["nobody's", gone, resting, undefined]) assert.match((await w.saw(job, { promise, found: "$1.00", cents: 100 })).words, /nothing was noted/)
  // a part of somebody else's job, and a look of the promise itself, have nothing to note it for
  assert.equal(w.watching({ id: "part", kept: { title: "A part", part: { list: "l", part: "p", for: "Sam" } } }), undefined)
  assert.match((await w.saw({ id: "part", kept: { title: "A part", part: { list: "l", part: "p", for: "Sam" } } }, { promise: id, found: "$1.00", cents: 100 })).words, /nothing was noted/)
  assert.match((await w.saw({ id, kept: w.store.get("job", id!)! }, { promise: id, found: "$1.00", cents: 100 })).words, /nothing was noted/)
  assert.equal(w.kinds().length, before, "nothing was written for any of them")
  assert.equal(w.noticed.length, news)

  // seen, and not under $150: noted and signed, and nobody is told
  assert.match((await w.saw(job, { promise: id, found: "$155.00 at market.example", where: "market.example", cents: 15500, tell: true })).words, /^Noted/)
  assert.equal(w.kinds().at(-1), "pact promise.seen")
  assert.equal(w.noticed.length, news, "the amount they named is held to the price that was read, whatever the AI says")
  // the same page again in the same job is one line
  assert.match((await w.saw(job, { promise: id, found: "$155.00, still", where: "market.example", cents: 15500 })).words, /noted already/)
  // under $150: they are told at once
  w.pass(MINUTE)
  await w.saw(job, { promise: id, found: "$149.00 at market.example", where: "market.example", cents: 14900 })
  assert.equal(w.noticed.length, news + 1)
  const p = w.store.get("promise", id!)!
  assert.deepEqual(p.seen, [
    { at: T, found: "$155.00 at market.example", where: "market.example", price: { cents: 15500, currency: "USD" }, job: "shopping", title: "Order the weekly groceries" },
    { at: T + MINUTE, found: "$149.00 at market.example", where: "market.example", price: { cents: 14900, currency: "USD" }, job: "shopping", title: "Order the weekly groceries", told: true },
  ])
  assert.match(p.news!.words, /^Seen while doing “Order the weekly groceries”: \$149\.00/)
  assert.equal(p.looks.length, 1, "it is no look")
  // the real record took both, signed by this Mac's Pact, and the next look is told of them
  const entries = w.ledger!.entries(id!).filter(entry => entry.event.body.kind === "promise.seen")
  assert.equal(entries.length, 2)
  assert.ok(entries.every(entry => entry.event.by.as === "pact" && (entry.event.body as { job: string }).job === "shopping"))
  assert.equal(w.ledger!.checked(id!).ok, true)
  assert.match(w.brief(id!)!, /Seen along the way since then[\s\S]*\$149\.00 at market\.example, at market\.example/)
  assert.equal(w.room.length, 0, "nothing of it goes to a room")
})

test("a shared job notes a sighting only for a promise of its own room", async t => {
  const w = world(t)
  const { promise: own } = await w.promises.handlers.promise(fitbit)
  const { promise: rooms } = await w.promises.handlers.promise({ what: "the price of a tent", by: T + 5 * DAY, room: "family" })
  const shared = { id: "shared", kept: { title: "Camping trip", room: "room-1", circle: "family" } }
  assert.ok(w.watching(shared)!.includes(rooms!) && !w.watching(shared)!.includes(own!))
  assert.match((await w.saw(shared, { promise: own, found: "$140.00", cents: 14000 })).words, /nothing was noted/)
  assert.match((await w.saw(shared, { promise: rooms, found: "$90.00", cents: 9000 })).words, /^Noted/)
})
