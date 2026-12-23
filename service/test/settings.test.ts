import assert from "node:assert/strict"
import { chmodSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import type { Me, Tell, Views } from "../src/contract.ts"
import type { Told } from "../src/hand.ts"
import type { Hands } from "../src/hands.ts"
import { newId, openKeys } from "../src/keys.ts"
import { openPrivate } from "../src/private.ts"
import { openRecord } from "../src/record.ts"
import { currencyOf, firstLimit, openSettings } from "../src/settings.ts"
import { followStore, openViews } from "../src/views.ts"

const turn = () => new Promise<void>(done => setImmediate(() => setImmediate(done)))

function setting(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pact-settings-"))
  const keys = openKeys(home, "A Mac")
  const clock = { now: new Date(2026, 11, 24, 12).getTime() }
  const told = new Set<(told: Told) => void>(), presence = new Set<(here: boolean) => void>()
  const asked: unknown[][] = []
  const hands = {
    here: false, mac: undefined as Hands["mac"],
    onTold: (listen: (told: Told) => void) => { told.add(listen); return () => told.delete(listen) },
    onHere: (listen: (here: boolean) => void) => { presence.add(listen); return () => presence.delete(listen) },
    async ask(what: string, details: unknown) {
      if (!this.here) throw new Error("away")
      asked.push([what, details])
      return what === "switches" ? { see: true, click: false, mic: false } : undefined
    },
  }
  const opened: { close(): void }[] = []
  function open() {
    const record = openRecord(home, keys, () => clock.now), store = openPrivate(home), views = openViews()
    opened.push(record, store, views)
    followStore(views, store, record)
    const settings = openSettings({ record, private: store, hands: hands as unknown as Hands, views, keys, now: () => clock.now, firstName: () => "Ana", macName: () => "Ana's Mac", currency: () => "NZD" })
    function look<K extends keyof Views>(name: K) {
      let value: unknown
      const stop = views.watch(name, 0, (message: Tell) => { if ("all" in message) value = message.all })
      stop()
      return value as Views[K]
    }
    return { record, store, views, settings, look, do: settings.handlers, close: () => { for (const one of opened.splice(0).reverse()) one.close() } }
  }
  t.after(() => { for (const one of opened.splice(0).reverse()) one.close(); rmSync(home, { recursive: true, force: true }) })
  const connect = () => { hands.here = true; hands.mac = { name: "Ana's MacBook", system: "26.0" }; for (const listen of presence) listen(true) }
  const say = (message: Told) => { for (const listen of told) listen(message) }
  return { home, keys, clock, open, connect, say, asked, hands }
}

const own = (record: ReturnType<typeof openRecord>) => record.entries(record.own).map(entry => entry.event.body.kind)

test("the first limits are worth about the same everywhere", () => {
  assert.equal(firstLimit("USD"), 100_00)
  assert.equal(firstLimit("EUR"), 100_00)
  assert.equal(firstLimit("JPY"), 10_000_00)
  assert.equal(firstLimit("KRW"), 100_000_00)
  assert.equal(firstLimit("IDR"), 1_000_000_00)
  assert.equal(firstLimit("INR"), 5_000_00)
  assert.equal(firstLimit("XYZ"), 100_00) // one nobody listed: careful, and theirs to change
})

test("the first start: the person's name, their Mac's currency and careful limits, signed", t => {
  const { open, keys } = setting(t)
  const { look, record } = open()
  const me = look("me")
  assert.deepEqual(me, {
    name: "Ana", avatar: "fire", pact: "Pact", setUp: "avatar", switches: { see: false, click: false, mic: false }, paused: false, print: me.print, currency: "NZD", you: "mine",
    mac: { id: keys.person.device, name: "Ana's Mac", awake: true, hands: false },
  })
  assert.match(me.print, /^[0-9A-F]{4} [0-9A-F]{4} [0-9A-F]{4}$/)
  assert.deepEqual(look("limits"), { currency: "NZD", freeCents: 0, oneCents: 10000, monthCents: 50000, messages: "ask", people: [], off: [], free: [], usedCents: 0, stopped: [] })
  assert.deepEqual(look("settings"), { theme: "system", stillness: false, largerText: false, readAloud: false, record: true, offerRecipes: true })
  assert.deepEqual(look("likes"), [])
  assert.deepEqual(own(record), ["person.made", "limits.set"])
})

test("every window knows which currency is the person's own, also after they change it", async t => {
  const { look, do: does, views } = setting(t).open()
  assert.equal(look("me").currency, "NZD")
  const told: unknown[] = []
  views.watch("me", 0, message => told.push(message))
  await does.limits!({ currency: "EUR" })
  await turn()
  assert.equal(told.length, 2, "said at once")
  assert.equal(look("me").currency, "EUR")
})

test("changes are kept, shown at once and there after a restart", async t => {
  const { open } = setting(t)
  const first = open()
  const seen: Me[] = []
  first.views.watch("me", 0, message => { if ("all" in message) seen.push(message.all as Me) ; else if ("set" in message) seen.push({ set: message.set } as never) })
  await first.do.me!({ name: "  Ana Tan ", avatar: "water", pact: "Dewdrop", setUp: "done" })
  await first.do.settings!({ theme: "dark", record: false })
  await first.do.limits!({ freeCents: 500, off: ["shop.example"], free: [{ what: "send", where: "mail.example", until: new Date(2027, 0, 1).getTime() }] })
  await first.do.like!({ words: "Likes warm light" })
  await turn()
  assert.equal(seen.length, 2)
  assert.deepEqual(own(first.record), ["person.made", "limits.set", "passport.added", "limits.set"])
  first.close()
  const again = open()
  assert.deepEqual([again.look("me").name, again.look("me").avatar, again.look("me").pact, again.look("me").setUp], ["Ana Tan", "water", "Dewdrop", "done"])
  assert.equal(again.look("settings").theme, "dark")
  assert.equal(again.look("settings").offerRecipes, true)
  assert.equal(again.look("limits").freeCents, 500)
  assert.equal(again.look("limits").oneCents, 10000)
  assert.deepEqual(again.look("likes").map(like => like.words), ["Likes warm light"])
  assert.equal(own(again.record).length, 4)
})

test("what doesn't make sense is turned down in plain words, and nothing changes", async t => {
  const { open } = setting(t)
  const { do: commands, look, record } = open()
  const before = JSON.stringify([look("me"), look("settings"), look("limits")])
  const rubbish: [keyof typeof commands, unknown][] = [
    ["me", { name: "" }], ["me", { name: "x".repeat(101) }], ["me", { avatar: "stone" }], ["me", { print: "1" }], ["me", { setUp: 1 }],
    ["settings", { theme: "blue" }], ["settings", { stillness: "yes" }], ["settings", { other: true }],
    ["limits", { oneCents: -1 }], ["limits", { oneCents: 1.5 }], ["limits", { currency: "dollars" }], ["limits", { messages: "always" }],
    ["limits", { off: "shop" }], ["limits", { people: [5] }], ["limits", { people: Array(201).fill("a") }],
    ["limits", { free: [{ what: "pay", until: 9e12 }] }], ["limits", { free: [{ what: "send" }] }], ["limits", { usedCents: 0 }],
    ["like", { words: "" }], ["like", { words: "x".repeat(501) }], ["like", { id: "nothing", words: "a" }], ["like", { id: "nothing", words: null }],
    ["switch", { which: "everything" }], ["pause", { on: "yes" }],
  ]
  for (const [command, details] of rubbish) {
    await assert.rejects((commands[command] as (details: unknown) => Promise<unknown>)(details), { name: "Sorry" }, `${command} ${JSON.stringify(details).slice(0, 60)}`)
  }
  assert.equal(JSON.stringify([look("me"), look("settings"), look("limits")]), before)
  assert.deepEqual(own(record), ["person.made", "limits.set"])
})

test("a like can be changed and forgotten", async t => {
  const { open } = setting(t)
  const { do: commands, look } = open()
  await commands.like!({ words: "Tea" })
  const [like] = look("likes")
  await commands.like!({ id: like!.id, words: "Coffee" })
  assert.deepEqual(look("likes"), [{ ...like!, words: "Coffee" }])
  await commands.like!({ id: like!.id, words: null })
  assert.deepEqual(look("likes"), [])
})

test("pausing the passport is signed in their log and in every job still going", async t => {
  const { open, keys, clock } = setting(t)
  const { do: commands, look, record, store, settings } = open()
  for (const [id, state] of [["going", "working"], ["over", "done"]] as const) {
    record.write(id, "person", {
      kind: "pact.opened", terms: { goal: "g", members: [keys.person.id], opened: 1, until: clock.now + 1000 },
      devices: [{ id: keys.person.device, name: "A Mac", key: keys.person.key }], gate: keys.gate.key,
    })
    record.write(id, "person", { kind: "passport.added", passport: { pact: keys.pact.id, person: keys.person.id, key: keys.pact.key, avatar: "fire", ai: "" } })
    store.put("job", id, { id, state } as never, id)
  }
  const heard: boolean[] = []
  settings.onPause(on => heard.push(on))
  await commands.pause!({ on: true })
  await commands.pause!({ on: true })
  assert.equal(look("me").paused, true)
  assert.deepEqual(own(record).slice(2), ["passport.added", "passport.paused"])
  assert.equal(record.state("going").passports[keys.pact.id]!.paused, true)
  assert.equal(record.state("over").passports[keys.pact.id]!.paused, false)
  await commands.pause!({ on: false })
  assert.equal(record.state("going").passports[keys.pact.id]!.paused, false)
  assert.deepEqual(heard, [true, false])
})

test("the Mac's hands, switches and sleep show at once", async t => {
  const { open, connect, say, asked } = setting(t)
  const { do: commands, views } = open()
  await assert.rejects(commands.switch!({ which: "see" }))
  let me: any
  views.watch("me", 0, message => { if ("all" in message) me = message.all; else if ("set" in message) for (const [path, value] of message.set) { if (path.length === 2) me[path[0]!][path[1]!] = value } })
  connect()
  await turn()
  assert.deepEqual([me.mac.hands, me.mac.name, me.switches.see, me.switches.click], [true, "Ana's MacBook", true, false])
  say({ told: "switches", see: true, click: true, mic: false })
  say({ told: "awake", awake: false, locked: true })
  await turn()
  assert.deepEqual([me.switches.click, me.mac.awake], [true, false])
  await commands.switch!({ which: "click" })
  assert.deepEqual(asked.at(-1), ["openSwitch", { which: "click" }])
})

test("what was paid this month, and what the limits stopped", async t => {
  const { open, keys, clock } = setting(t)
  const { look, record, store } = open()
  const job = newId()
  const december = clock.now
  clock.now = new Date(2026, 10, 30).getTime()
  const open_ = (id: string) => {
    record.write(id, "person", {
      kind: "pact.opened", terms: { goal: "g", members: [keys.person.id], opened: 1, until: december + 1e9 },
      devices: [{ id: keys.person.device, name: "A Mac", key: keys.person.key }], gate: keys.gate.key,
    })
    record.write(id, "person", { kind: "passport.added", passport: { pact: keys.pact.id, person: keys.person.id, key: keys.pact.key, avatar: "fire", ai: "" } })
    record.write(id, "person", { kind: "grant.given", grant: { id: "g", from: keys.person.id, to: keys.pact.id, limits: "p", until: december + 1e8 } })
  }
  const pay = (id: string, cents: number, currency: string, result?: "done" | "failed" | "unknown", allow = true) => {
    const action = { id: newId(), grant: "g", act: "press" as const, meaning: "pay" as const, where: { app: "a" }, money: { cents, currency }, what: "p" }
    record.write(job, "pact", { kind: "action.asked", action })
    record.seal(job) // nothing is allowed until the record up to the asking is signed
    record.write(job, "gate", { kind: "action.decided", action: action.id, outcome: allow ? "allow" : "refuse", reason: allow ? "allowed_ahead" : "switched_off" })
    if (result) record.write(job, "gate", { kind: "action.done", action: action.id, result, evidence: "p" })
  }
  open_(job)
  pay(job, 100, "NZD", "done") // last month
  clock.now = december
  pay(job, 2400, "NZD", "done")
  pay(job, 300, "NZD", "unknown") // may have happened
  pay(job, 50, "NZD") // allowed and under way
  pay(job, 7000, "NZD", "failed")
  pay(job, 9000, "USD", "done")
  pay(job, 8000, "NZD", undefined, false)
  assert.equal(record.spent("NZD", new Date(2026, 11, 1).getTime()), 2750)
  store.put("job", job, { id: job, title: "Desk lamp", state: "done" } as never, job)
  store.put("step", "s1", { id: "s1", words: "Pay now", who: "pact", at: 5, state: "refused", reason: "You've switched this shop off" }, job)
  store.put("step", "s2", { id: "s2", words: "Look", who: "pact", at: 6, state: "done" }, job)
  const limits = look("limits")
  assert.equal(limits.usedCents, 2750)
  assert.deepEqual(limits.stopped, [{ at: 5, job, jobTitle: "Desk lamp", words: "You've switched this shop off" }])
})

test("the currency is the Mac's own, from the region it is set to", () => {
  assert.equal(currencyOf("en_NZ"), "NZD")
  assert.equal(currencyOf("en_US@rg=sgzzzz"), "SGD")
  assert.equal(currencyOf("zh-Hans_JP"), "JPY")
  assert.equal(currencyOf("de_DE@currency=CHF"), "CHF")
  assert.equal(currencyOf("fr_FR"), "EUR")
  assert.equal(currencyOf(""), "USD")
  assert.equal(currencyOf("tlh"), "USD")
})

test("stopping everything reaches whoever runs the jobs even when nothing can be written, and can be tried again", { skip: process.getuid?.() === 0 }, async t => {
  const { open, home } = setting(t)
  const { do: commands, record, settings, look } = open()
  await commands.me!({ setUp: "done" })
  const heard: boolean[] = []
  settings.onPause(on => heard.push(on))
  chmodSync(home, 0o500)
  try {
    await assert.rejects(commands.pause!({ on: true }))
  } finally {
    chmodSync(home, 0o700)
  }
  assert.deepEqual(heard, [true])
  await commands.pause!({ on: true })
  assert.equal(look("me").paused, true)
  assert.equal(Object.values(record.state(record.own).passports)[0]!.paused, true)
})
