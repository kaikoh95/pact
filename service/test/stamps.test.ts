import { randomBytes } from "node:crypto"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import { WebSocket } from "ws"
import { pair } from "../../sealed/src/browser.ts"
import type { Brain, Use } from "../src/brains/brain.ts"
import type { Stamp, Views } from "../src/contract.ts"
import { start } from "../src/main.ts"
import { socketFrom } from "../src/mesh.ts"
import { patch } from "../src/patch.ts"
import { ANA, BEN, startAccounts, tokenOf } from "./on-account.ts"

const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
async function until<T>(what: string, look: () => T | undefined | false | null, ms = 20_000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await wait(20)) {
    const got = look()
    if (got) return got
  }
  throw new Error(`It never came to this: ${what}`)
}
const brain = (uses: Use[]): Brain => ({
  id: "claude", name: "Claude", local: true, look: async () => ({ id: "claude", name: "Claude", about: "", state: "ready", local: true }),
  run: ({ use }) => { uses.push(use); return { tell() {}, stop: async () => {} } },
})
const VIEWS = ["myMacs", "browsers", "me", "stamps", "account", "macs", "now"]

function page(address: string, code: string) {
  const line = new WebSocket(`${address.replace("http", "ws")}/line`, { origin: address })
  const views: Record<string, any> = {}, waits = new Map<number, { done(got: any): void; fail(why: Error): void }>(), names: Record<string, number> = {}
  let last = 0
  line.on("open", () => line.send(JSON.stringify({ hello: { code } })))
  const here = new Promise<void>(done => line.on("message", data => {
    const said = JSON.parse(String(data))
    if (said.welcome) return done()
    if (said.view) return void (views[said.view] = "all" in said ? said.all : said.set.reduce(patch, views[said.view]))
    const one = waits.get(said.id)
    if (said.ok) one?.done(said.got)
    else one?.fail(new Error(said.why))
  }))
  return {
    here, views,
    send: (what: string, details: object = {}) => new Promise<any>((done, fail) => { waits.set(++last, { done, fail }); line.send(JSON.stringify({ id: last, do: what, with: details })) }),
    watch(...more: string[]) { for (const name of more) names[name] = 0; line.send(JSON.stringify({ watch: names })) },
  }
}

/** A Mac that can be turned off and on again. */
async function mac(t: TestContext, portal: Awaited<ReturnType<typeof startAccounts>>, name: string, account?: string, since = 1) {
  const home = portal.home(account, since), secret = name.padEnd(40, "x"), uses: Use[] = []
  let pact: Awaited<ReturnType<typeof start>> | undefined, hand: WebSocket | undefined, own!: ReturnType<typeof page>
  const on = async () => {
    pact = await start({ home, brains: [brain(uses)], portal: portal.at, secret })
    const line = hand = new WebSocket(`${pact.address.replace("http", "ws")}/hand`, { origin: pact.address })
    line.on("open", () => { line.send(JSON.stringify({ hello: { secret, mac: name, system: "26" } })); line.send(JSON.stringify({ told: "awake", awake: true, locked: false })) })
    line.on("message", data => {
      const { id, do: what } = JSON.parse(String(data))
      line.send(JSON.stringify({ id, ok: true, got: what === "switches" ? { see: true, click: true, mic: false } : what === "apps" ? { apps: [{ name: "Safari", bundle: "com.apple.Safari", running: false }], browser: "com.apple.Safari" } : what === "windows" ? { windows: [] } : what === "close" ? { left: [] } : { did: true } }))
    })
    line.on("error", () => {})
    own = page(pact.address, pact.code)
    await own.here
    own.watch(...VIEWS)
    await until("the app is here", () => own.views.me?.mac.hands && own.views.stamps)
  }
  const off = async () => { const was = pact; pact = undefined; hand?.terminate(); await was?.close() }
  t.after(async () => { await off(); portal.drop(home) })
  await on()
  await own.send("me", { name: "Ana", setUp: "done" })
  await own.send("ai", { id: "claude", use: true })
  return {
    name, home, uses, on, off,
    get own() { return own },
    stamps: () => own.views.stamps as Views["stamps"],
    /** The other Mac, as this one shows it. */
    other: (): Stamp | undefined => (own.views.stamps as Views["stamps"]).active.find(one => !one.self),
    macs: () => (own.views.myMacs as Views["myMacs"]).macs,
    key: () => (JSON.parse(readFileSync(join(home, "keys.json"), "utf8")) as { pact: { key: string } }).pact.key,
    job: async () => (await own.send("ask", { words: "Wait", mac: (own.views.myMacs as Views["myMacs"]).self })).job as string,
  }
}
type Mac = Awaited<ReturnType<typeof mac>>
const joined = (...macs: Mac[]) => until("they are one Pact", () => macs.every(one => one.macs().filter(mac => mac.reach === "here" && mac.stamp).length === macs.length))
async function byCode(main: Mac, second: Mac) {
  const joining = second.own.send("mac", { join: (await main.own.send("code", { what: "mine" })).code })
  await main.own.send("pair", { id: (await until("it asks to come in", () => main.own.views.browsers?.asks[0])).id, yes: true })
  await joining
}
async function accounts(t: TestContext) {
  const portal = await startAccounts()
  t.after(() => portal.stop())
  return portal
}
/** A phone is paired with a Mac from another Mac. */
async function phoneBy(portal: { at: string }, from: Mac, there: string) {
  const on = (what: string, details: object) => from.own.send("onOther", { mac: there, do: what, with: details })
  from.own.watch(...VIEWS, `on/${there}/browsers`)
  const { code } = await on("code", { what: "mine" })
  const coming = pair(portal.at, code.split("#pair=")[1]!, { name: "Phone" }, { words() {}, socket: socketFrom(portal.at) })
  const ask = await until("who asks there is shown here", () => from.own.views[`on/${there}/browsers`]?.asks[0])
  await on("pair", { id: ask.id.split("@")[1], yes: true })
  await coming
  return until("it is on that Mac's list here", () => from.own.views[`on/${there}/browsers`]?.list.find((one: { name: string }) => one.name === "Phone"))
}

test("two Macs on one account do for each other what the portal does, and each asks the sign-in server itself", async t => {
  const portal = await accounts(t)
  const main = await mac(t, portal, "MacBook", ANA, 1), mini = await mac(t, portal, "Mini", ANA, 2)
  await joined(main, mini)
  const other = main.macs().find(one => !one.main)!.id
  for (const [from, there, at] of [[main, other, mini], [mini, "main", main]] as const) {
    const phone = await phoneBy(portal, from, there)
    assert.ok(at.own.views.browsers.list.some((one: { name: string }) => one.name === "Phone"), "it is paired with that Mac")
    await from.own.send("onOther", { mac: there, do: "browser", with: { id: phone.id.split("@")[1], end: true } })
    await until("it is off that Mac", () => !at.own.views.browsers.list.some((one: { name: string }) => one.name === "Phone"))
  }
  await assert.rejects(main.own.send("onOther", { mac: other, do: "second", with: { id: "q", yes: true } }), /can't be done from another Mac/)
  await assert.rejects(main.own.send("onOther", { mac: other, do: "onOther", with: { mac: "main", do: "stop", with: {} } }), /can't be done from another Mac/)
})

test("Macs paired with a code keep to what they could do, also when the other one says it is on the account", async t => {
  const portal = await accounts(t)
  // The second Mac is on another account, and the portal is made to pass on what it sends to the main Mac all the same.
  const main = await mac(t, portal, "MacBook", ANA), mini = await mac(t, portal, "Mini", BEN)
  await byCode(main, mini)
  await joined(main, mini)
  const no = (what: string, details: object) => assert.rejects(mini.own.send("onOther", { mac: "main", do: what, with: details }), /same account/, what)
  await no("code", { what: "mine" })
  await no("resetPassport", {})
  await no("account", { out: true })
  await no("stamp", { mac: main.macs().find(one => !one.main)!.id, do: "revoke" })
  await assert.rejects(mini.own.send("stamp", { mac: "main", do: "revoke" }), /same account/)
  assert.equal(mini.stamps().may, false)
  const meet = portal.macs().find(one => one.account === ANA)!.meet, main_ = JSON.parse(readFileSync(join(main.home, "portal.json"), "utf8")) as { browsers: { print: string; key: string; sign: string }[] }
  const { print, key, sign } = main_.browsers[0]!
  assert.equal(await portal.enter(tokenOf(BEN), { meet, print, key, sign, name: "Mini" } as never, true), false, "the main Mac checks whose token it is")
  await no("code", { what: "mine" })
  await mini.own.send("stamp", { mac: "main", do: "pause" })
  await until("pausing is as before", () => main.own.views.me.paused)
  await main.own.send("stamp", { do: "resume" })
  // Its own person's main Mac takes it off, as before: what goes on there goes on, and its key stays until it joins again.
  const key_ = mini.key(), job = await mini.job()
  await until("it is going", () => main.other()?.running)
  await main.own.send("stamp", { mac: main.macs().find(one => !one.main)!.id, do: "revoke" })
  await until("it is by itself", () => mini.own.views.macs.role === "main" && !main.other())
  assert.equal(mini.key(), key_)
  assert.ok(mini.own.views.now.jobs.some((one: { id: string; state: string }) => one.id === job && one.state !== "stopped"))
  assert.equal(main.stamps().revoked[0]?.code, true)
  await assert.rejects(main.own.send("stamp", { mac: main.stamps().revoked[0]!.meet, do: "again" }), /with a code/)
  await mini.own.send("stop", { job })
  await byCode(main, mini)
  await joined(main, mini)
  await until("it has another key", () => mini.key() !== key_)
  assert.deepEqual(main.stamps().revoked, [])
})

test("a pause or a resume reaches a Mac that was off, and the later one counts", async t => {
  const portal = await accounts(t)
  const main = await mac(t, portal, "MacBook", ANA, 1), mini = await mac(t, portal, "Mini", ANA, 2)
  await joined(main, mini)
  await mini.own.send("stamp", { do: "pause" })
  await until("both are paused", () => main.own.views.me.paused && mini.own.views.me.paused && main.other()?.paused && mini.other()?.paused)
  await main.own.send("stamp", { do: "resume" })
  await until("both go on", () => !main.own.views.me.paused && !mini.own.views.me.paused && !main.other()?.paused)
  await mini.off()
  await until("it is off", () => main.other()?.reach === "away")
  await main.own.send("stamp", { mac: main.other()!.id, do: "pause" })
  await until("it is shown to wait", () => main.other()?.waits === "pause" && main.other()?.paused)
  assert.equal(main.own.views.me.paused, false, "only that one")
  await main.off()
  await main.on()
  await until("a restart keeps it", () => main.other()?.waits === "pause")
  await mini.on()
  await until("it caught up", () => mini.own.views.me.paused && main.other()?.reach === "here" && !main.other()?.waits)

  // The pause is said first and the resume after it, on a Mac that hasn't heard of the pause.
  await mini.own.send("stamp", { mac: mini.own.views.myMacs.self, do: "resume" })
  await until("it goes on", () => main.other()?.paused === undefined)
  await mini.own.send("pause", { on: true, at: 1 })
  assert.equal(mini.own.views.me.paused, false, "an older pause is no longer true")
  await main.off()
  await mini.own.send("stamp", { do: "pause" })
  await until("the main Mac's waits", () => mini.other()?.waits === "pause")
  await wait(20)
  await main.on()
  await until("the main Mac caught up from a second one", () => main.own.views.me.paused && !mini.other()?.waits)
  await main.off()
  await mini.own.send("stamp", { mac: "main", do: "resume" })
  await mini.off()
  await mini.on()
  await main.on()
  await until("and with a resume, over two restarts", () => main.own.views.me.paused === false && mini.other()?.reach === "here")
  assert.equal(mini.own.views.me.paused, true)
})

test("a revoked Mac stops, makes another key and is by itself, and comes back with a new stamp", async t => {
  const portal = await accounts(t)
  const main = await mac(t, portal, "MacBook", ANA, 1), mini = await mac(t, portal, "Mini", ANA, 2)
  await joined(main, mini)
  const old = mini.key(), number = mini.own.views.me.print, job = await mini.job()
  await until("it is going", () => main.other()?.running)
  await main.own.send("stamp", { mac: main.other()!.id, do: "revoke" })
  await until("it is off at once", () => !main.other() && main.stamps().revoked.length === 1)
  assert.equal(main.stamps().revoked[0]!.print, number)
  await until("it is by itself, with another key", () => mini.own.views.macs.role === "main" && mini.key() !== old)
  await until("its job has stopped", () => mini.own.views.now.jobs.every((one: { id: string; state: string }) => one.id !== job || one.state === "stopped"))
  await mini.own.send("stop", { job: await mini.job() }) // its person can go on using it
  await wait(4000)
  assert.ok(!main.other(), "it doesn't join by itself")
  await main.own.send("stamp", { mac: main.stamps().revoked[0]!.meet, do: "again" })
  await joined(main, mini)
  await until("the new stamp", () => main.other()?.print === mini.own.views.me.print && main.stamps().revoked.length === 0)
  assert.notEqual(mini.own.views.me.print, number)

  const before = mini.key()
  await main.own.send("stamp", { mac: main.other()!.id, do: "revoke" })
  await until("it is off again", () => main.stamps().revoked.length === 1)
  await main.own.send("stamp", { mac: main.stamps().revoked[0]!.meet, do: "again" })
  await joined(main, mini)
  await until("asked back while it was still leaving, it has a new key too", () => mini.key() !== before && main.other()?.print === mini.own.views.me.print)
})

test("a Mac that is off when it is revoked is off the others at once, and loses its key when it is back", async t => {
  const portal = await accounts(t)
  const main = await mac(t, portal, "MacBook", ANA, 1), mini = await mac(t, portal, "Mini", ANA, 2)
  await joined(main, mini)
  const old = mini.key(), id = main.other()!.id
  await mini.job()
  await mini.off()
  await until("it is off", () => main.other()?.reach === "away")
  await main.own.send("stamp", { mac: id, do: "revoke" })
  await until("it is gone", () => main.macs().length === 1 && main.stamps().revoked.length === 1)
  await main.off()
  await main.on()
  assert.equal(main.stamps().revoked.length, 1)
  assert.equal(main.macs().length, 1, "a restart doesn't bring it back")
  await mini.on()
  await until("it has another key and is by itself", () => mini.key() !== old && mini.own.views.macs.role === "main")
  assert.equal(main.macs().length, 1)
  await until("its pairing has ended", () => !main.own.views.browsers.list.length)

  await mini.off()
  await until("the portal has seen it go", () => !main.own.views.account.macs?.length)
  await main.own.send("stamp", { mac: main.stamps().revoked[0]!.meet, do: "again" })
  await until("it is to come back", () => main.stamps().revoked[0]?.back)
  await mini.on()
  await joined(main, mini)
})

test("a proof of a pairing that has ended lets nothing in, as a new browser on the account is", async t => {
  const portal = await accounts(t), main = await mac(t, portal, "MacBook", ANA)
  const { meet } = await until("it is on the account", () => portal.macs()[0]), key = () => randomBytes(32).toString("base64url")
  const comes = (name: string) => portal.enter(tokenOf(ANA), { meet, print: key(), key: key(), sign: randomBytes(32).toString("hex"), name } as { meet: string })
  assert.equal(await comes("Mini, proving"), false)
  assert.deepEqual(main.own.views.browsers.list, [])
  assert.equal(await comes("Phone"), true)
  await until("the browser is listed", () => main.own.views.browsers.list.length === 1)
})

test("the only Mac gets a new stamp at once, and stays usable", async t => {
  const portal = await accounts(t), only = await mac(t, portal, "MacBook"), old = only.key(), number = only.own.views.me.print
  const job = await only.job()
  await only.own.send("stamp", { mac: only.stamps().active[0]!.id, do: "revoke" })
  assert.notEqual(only.key(), old)
  await until("the new number", () => only.stamps().active[0]?.print === only.own.views.me.print && only.own.views.me.print !== number)
  assert.ok(only.own.views.now.jobs.every((one: { id: string; state: string }) => one.id !== job || one.state === "stopped"))
  assert.deepEqual(only.stamps().revoked, [])
  await only.job()
})

test("a second Mac can revoke the main one, and becomes it, also while that is off", async t => {
  const portal = await accounts(t)
  const main = await mac(t, portal, "MacBook", ANA, 1), mini = await mac(t, portal, "Mini", ANA, 2)
  await joined(main, mini)
  const old = main.key()
  await until("it may", () => mini.stamps().may)
  await main.off()
  await until("the main Mac is off", () => mini.other()?.reach === "away")
  await mini.own.send("stamp", { mac: "main", do: "revoke" })
  await until("it leads now", () => mini.own.views.macs.role === "main" && mini.macs().length === 1 && mini.stamps().revoked.length === 1)
  assert.equal(mini.own.views.macs.missing, undefined, "it isn't missed")
  await main.on()
  await until("the one that was off has another key and is by itself", () => main.key() !== old && main.macs().length === 1, 30_000)
  await wait(4000)
  assert.ok(mini.macs().length === 1 && main.macs().length === 1)
  await mini.own.send("stamp", { mac: mini.stamps().revoked[0]!.meet, do: "again" })
  await joined(mini, main)
  assert.equal(mini.own.views.macs.role, "main")

  // Revoked at the main Mac itself: another one leads from then on.
  const number = mini.own.views.me.print
  await until("the second one has shown its account", () => mini.macs().find(one => !one.main))
  await mini.own.send("stamp", { mac: "main", do: "revoke" })
  await until("the other one leads", () => main.own.views.macs.role === "main" && main.stamps().revoked.length === 1)
  await until("this one is by itself", () => mini.own.views.me.print !== number && mini.macs().length === 1)
})

test("a second Mac that takes itself off is by itself, and the main one lists it as revoked", async t => {
  const portal = await accounts(t)
  const main = await mac(t, portal, "MacBook", ANA, 1), mini = await mac(t, portal, "Mini", ANA, 2)
  await joined(main, mini)
  const old = mini.key()
  await mini.own.send("stamp", { mac: mini.own.views.myMacs.self, do: "revoke" })
  assert.notEqual(mini.key(), old)
  await until("both know", () => mini.macs().length === 1 && main.macs().length === 1 && main.stamps().revoked.length === 1)
})
