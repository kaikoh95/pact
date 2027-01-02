import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { WebSocket } from "ws"
import { startLocal } from "../../relay/test/local.ts"
import { open, pair } from "../../sealed/src/browser.ts"
import { say } from "../../sealed/src/seal.ts"
import { newSigning, signEntry } from "../../sealed/src/sign.ts"
import type { Brain, Use } from "../src/brains/brain.ts"
import type { Job, Views } from "../src/contract.ts"
import { start } from "../src/main.ts"
import { windowOn } from "../src/macs.ts"
import { patch } from "../src/patch.ts"
import { socketFrom } from "../src/mesh.ts"
import { callMac } from "../../pages/src/look/macs.ts"
import { SOUND, writePacket } from "../src/sound.ts"
import { SAYS } from "./fake-voice.ts"

const signal = new AbortController().signal
const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
async function until<T>(what: string, look: () => T | undefined | false | null): Promise<T> {
  for (const end = Date.now() + 15_000; Date.now() < end; await wait(20)) {
    const got = look()
    if (got) return got
  }
  throw new Error(`It never came to this: ${what}`)
}

const SAFARI = "com.apple.Safari"
const window = { id: 31, app: "Safari", bundle: SAFARI, title: "Mail", url: "https://mail.example/", frame: [0, 0, 800, 600], front: true }
const does: Record<string, unknown> = {
  pick: { files: [] },
  switches: { see: true, click: true, mic: false }, clipGet: { text: "from there" }, glance: { words: "Send" }, close: { left: [] },
  apps: { apps: [{ name: "Safari", bundle: SAFARI, running: false }], browser: SAFARI }, windows: { windows: [window] }, open: { window, made: [{ owner: "7@1", window: 31 }] },
  see: { window, scale: 1, controls: [{ mark: "1", role: "button", name: "Send", at: [10, 10, 80, 30], after: 0 }], words: ["Mail"], more: { up: false, down: false } },
}

type Told = { what: string; with: any }

/** The Mac app of a Mac that isn't there: it says yes to everything, and has a picture whenever one is asked for. */
function app(address: string, secret: string, asked: string[], told: Told[]) {
  const line = new WebSocket(`${address.replace("http", "ws")}/hand`, { origin: address })
  let live: number | undefined
  line.on("open", () => {
    line.send(JSON.stringify({ hello: { secret, mac: "Mac", system: "26" } }))
    line.send(JSON.stringify({ told: "awake", awake: true, locked: false }))
  })
  line.on("message", data => {
    const { id, do: what, with: details } = JSON.parse(String(data))
    asked.push(what)
    told.push({ what, with: details })
    line.send(JSON.stringify({ id, ok: true, got: does[what] ?? { did: true } }))
    if (what === "live") live = details.window ?? undefined
    if (what !== "liveNext" || live === undefined) return
    const picture = Buffer.alloc(64)
    picture[0] = 1
    picture.writeUInt32BE(live, 2)
    setTimeout(() => line.readyState === 1 && line.send(picture), 10)
  })
  return { lock: (locked: boolean) => line.send(JSON.stringify({ told: "awake", awake: true, locked })) }
}

function page(address: string, code: string) {
  const line = new WebSocket(`${address.replace("http", "ws")}/line`, { origin: address })
  const views: Record<string, any> = {}, waits = new Map<number, { done(got: any): void; fail(why: Error): void }>(), pictures: Buffer[] = []
  let last = 0
  const names: Record<string, number> = {}
  line.on("open", () => line.send(JSON.stringify({ hello: { code } })))
  const here = new Promise<void>(done => line.on("message", (data: Buffer, binary) => {
    if (binary) return void pictures.push(Buffer.from(data))
    const said = JSON.parse(String(data))
    if (said.welcome) return done()
    if (said.view) return void (views[said.view] = "all" in said ? said.all : said.set.reduce(patch, views[said.view]))
    const one = waits.get(said.id)
    if (said.ok) one?.done(said.got)
    else one?.fail(new Error(said.why))
  }))
  return {
    here, views, pictures,
    send: (what: string, details: object = {}) => new Promise<any>((done, fail) => { waits.set(++last, { done, fail }); line.send(JSON.stringify({ id: last, do: what, with: details })) }),
    watch(...more: string[]) { for (const name of more) names[name] = 0; line.send(JSON.stringify({ watch: names })) },
    sound(number: number, voice: boolean) { line.send(Buffer.concat([Uint8Array.of(SOUND), writePacket({ voice: 0, number, opus: Uint8Array.of(voice ? 1 : 0, 1) })])) },
    drew() {
      const n = Buffer.alloc(4)
      if (pictures.length) n.writeUInt32BE(pictures.at(-1)!.readUInt32BE(1))
      line.send(n)
    },
  }
}

test("one Mac's app uses a job of another Mac as its own, and nothing once that Mac is removed", async t => {
  const voices = mkdtempSync(join(tmpdir(), "pact-voice-")), before = process.env.PACT_VOICE
  process.env.PACT_VOICE = join(voices, "voice")
  writeFileSync(process.env.PACT_VOICE, `#!/bin/sh\nexec "${process.execPath}" "${fileURLToPath(new URL("./fake-voice.ts", import.meta.url))}"\n`, { mode: 0o700 })
  t.after(() => {
    if (before === undefined) delete process.env.PACT_VOICE
    else process.env.PACT_VOICE = before
    rmSync(voices, { recursive: true, force: true })
  })
  const local = await startLocal()
  const uses: Use[] = []
  const brain: Brain = {
    id: "claude", name: "Claude", local: true, look: async () => ({ id: "claude", name: "Claude", about: "", state: "ready", local: true }),
    run: ({ use }) => { uses.push(use); return { tell() {}, stop: async () => {} } },
  }
  const begin = async (n: number) => {
    const home = mkdtempSync(join(tmpdir(), "pact-two-")), secret = `${n}`.repeat(40), asked: string[] = [], told: Told[] = []
    const pact = await start({ home, brains: n === 3 ? [] : [brain], portal: local.at, secret })
    t.after(async () => { await pact.close(); rmSync(home, { recursive: true, force: true }) })
    const hands = app(pact.address, secret, asked, told)
    const own = page(pact.address, pact.code)
    await own.here
    own.watch("myMacs", "browsers", "me", "call", "stage")
    await until("the app is here", () => own.views.me?.mac.hands)
    await own.send("me", { name: n === 3 ? "Ben" : "Ana", setUp: "done" })
    return { own, asked, told, hands }
  }
  t.after(async () => { await local.stop(); local.remove() })
  const [main, mini, ben] = await Promise.all([begin(1), begin(2), begin(3)])
  const joining = mini.own.send("mac", { join: (await main.own.send("code", { what: "mine" })).code })
  await main.own.send("pair", { id: (await until("the Mac asks to come in", () => main.own.views.browsers?.asks[0])).id, yes: true })
  await joining
  const macs = (one: typeof main) => (one.own.views.myMacs as Views["myMacs"])?.macs ?? []
  await until("each Mac sees the other", () => [main, mini].every(one => macs(one).filter(mac => mac.reach === "here").length === 2))
  const other = macs(main).find(mac => !mac.main)!.id

  await mini.own.send("ai", { id: "claude", use: true })
  const { job } = await mini.own.send("ask", { words: "Send the note" }), there = `${other}@${job}`
  const use = await until("the AI begins", () => uses[0])
  await use("plan", { title: "Note", steps: ["Send it"], goal: "It is sent" }, signal)
  await use("open", { address: "https://mail.example/", say: "Opening the mail" }, signal)
  main.own.watch(`job/${there}`, `on/${other}/stage`)
  const seen = () => main.own.views[`job/${there}`] as Job | undefined

  await t.test("its screen", async () => {
    await main.own.send("live", { job: there, on: true })
    await until("a picture", () => main.own.pictures.length)
    main.own.drew()
    await until("the next one", () => (main.own.drew(), main.own.pictures.length > 2))
  })
  await t.test("taken over, and handed back", async () => {
    await main.own.send("take", { job: there })
    await until("it is the person's", () => main.own.views[`on/${other}/stage`]?.control === "you")
    assert.equal((await main.own.send("copy", { job: there })).text, "from there")
    await main.own.send("back", { job: there })
    await until("it is Pact's again", () => main.own.views[`on/${other}/stage`]?.control === "pact")
  })
  await t.test("a call about it", async () => {
    await main.own.send("call", { job: there })
    await until("the call shows", () => main.own.views.call?.job === there)
    await main.own.send("onCall", { muted: true })
    await until("it is muted there", () => mini.own.views.call?.muted)
    await main.own.send("hangUp")
    await until("it is over on both", () => !main.own.views.call && !mini.own.views.call)
  })
  await t.test("a yes that has to be signed", async () => {
    await use("look", {}, signal)
    const pressing = use("press", { number: 1, say: "Sending the note" }, signal)
    const asked = await Promise.race([until("the question", () => seen()?.questions[0]), pressing.then(got => assert.fail(`It didn't ask: ${got.words}`))])
    assert.ok(asked.sign, "it is one that is signed")
    await main.own.send("answer", { question: asked.id, yes: true })
    await until("it was answered", () => !seen()?.questions.length)
    await pressing
  })
  await t.test("a browser of the person's own signs its yes itself, and without that it is refused", async () => {
    const code = (await main.own.send("code", { what: "mine" })).code.split("#pair=")[1]!
    const pairing = pair(local.at, code, { name: "Phone" }, { words() {}, socket: socketFrom(local.at) })
    await main.own.send("pair", { id: (await until("the phone asks to come in", () => main.own.views.browsers?.asks[0])).id, yes: true })
    const paired = await pairing, heard: Record<string, any> = {}
    const phone = await new Promise<ReturnType<typeof windowOn>>(done => {
      const dialled = open(paired, { socket: socketFrom(local.at), later: (ms, go) => { const timer = setTimeout(go, ms); return () => clearTimeout(timer) }, state() {}, ready(line) {
        const one = windowOn(line, { more: { names: () => ["browsers"], heard: (name, value) => { heard[name] = value } } })
        line.onmessage = (kind, data) => { if (kind === 0) one.heard(say(data)) }
        done(one)
      } })
      t.after(() => dialled.close())
    })
    const { person, device } = (await until("the phone knows itself", () => heard.browsers?.signer)) as { person: string; device: string }
    await use("look", {}, signal)
    const pressing = use("press", { number: 1, say: "Sending it again" }, signal)
    const asked = await until("the question", () => seen()?.questions[0]), { log, action } = asked.sign!
    const said = (by: typeof paired.sign, yes = true) => signEntry(by, log, { as: "person", id: person, device }, { kind: "action.answered", action, yes })
    await assert.rejects(phone.ask("answer", { question: asked.id, yes: true }), /wasn't signed by this browser/)
    await assert.rejects(phone.ask("answer", { question: asked.id, yes: true, signed: said(newSigning()) }), /wasn't signed by this browser/)
    await assert.rejects(phone.ask("answer", { question: asked.id, yes: true, signed: said(paired.sign, false) }), /wasn't signed by this browser/)
    assert.equal(seen()?.questions.length, 1, "it still waits")
    await phone.ask("answer", { question: asked.id, yes: true, signed: said(paired.sign) })
    await until("it was answered", () => !seen()?.questions.length)
    await pressing
    const { code: forFriend } = await phone.ask<{ code: string }>("code", { what: "friend", job: there, may: "watch", minutes: 5 })
    assert.match(forFriend, /#pair=/, "a browser of the person lets a friend in to a job there too")
    const id = main.own.views.browsers.list.find((one: { name: string }) => one.name === "Phone").id
    await main.own.send("browser", { id, end: true })
  })
  const shown = (name: string, from = main) => from.own.views[name] as any
  await t.test("unlocked with the password, which only its own hands get", async () => {
    mini.hands.lock(true)
    await until("it says it is locked", () => macs(main).find(mac => mac.id === other)?.locked)
    const unlocking = main.own.send("unlock", { job: `${other}@mac`, password: "a b c" })
    const got = await until("its hands are asked", () => mini.told.find(one => one.what === "unlock"))
    assert.equal(got.with.password, "a b c")
    mini.hands.lock(false)
    await unlocking
    assert.ok(!main.asked.includes("unlock"))
    assert.ok(!JSON.stringify(main.own.views).includes("a b c"))
  })
  await t.test("its AI, its switches, pausing, a look for AIs and a copy", async () => {
    main.own.watch(`on/${other}/ais`, `on/${other}/me`, `on/${other}/machine`)
    const on = (what: string, details: object) => main.own.send("onOther", { mac: other, do: what, with: details })
    const ai = () => shown(`on/${other}/ais`)?.find((one: { id: string }) => one.id === "claude")
    await until("its AIs", () => ai()?.state === "in use")
    await on("pause", { on: true })
    await until("it is paused", () => shown(`on/${other}/me`)?.paused)
    assert.equal(main.own.views.me.paused, false, "only that one")
    await on("pause", { on: false })
    await until("it goes on", () => shown(`on/${other}/me`)?.paused === false)
    await on("look", {})
    await on("switch", { which: "click" })
    const { file } = await on("saveCopy", {})
    assert.ok(file)
    await main.own.send("carryOn", { job: there }).catch(() => {})
  })
  await t.test("what it may not do there, whatever it asks", async () => {
    const phone = (await mini.own.send("code", { what: "mine" })).code.split("#pair=")[1]!
    void pair(local.at, phone, { name: "Unknown" }, { words() {}, socket: socketFrom(local.at) }).catch(() => {})
    const ask = await until("somebody asks to come in there", () => mini.own.views.browsers?.asks[0])
    const no = (what: string, details: object) => assert.rejects(main.own.send("onOther", { mac: other, do: what, with: details }), /can't be done from another Mac/, what)
    await no("pair", { id: ask.id, yes: true })
    await no("browser", { id: mini.own.views.browsers.list[0]?.id ?? ask.id, end: true })
    await no("code", { what: "mine" })
    await no("resetPassport", {})
    await no("door", {})
    await no("account", { out: true })
    await no("onOther", { mac: "main", do: "stop", with: {} })
    await no("mac", { leave: true })
    main.own.watch(`on/${other}/browsers`, `on/${other}/myMacs`, `on/${other}/account`, `on/${other}/second`)
    await until("who asks there", () => shown(`on/${other}/browsers`))
    assert.deepEqual([shown(`on/${other}/browsers`).asks, shown(`on/${other}/browsers`).list], [[], []], "the person's own devices aren't shown")
    await until("the rest is refused", () => ["myMacs", "account", "second"].every(name => shown(`on/${other}/${name}`) === null))
    await mini.own.send("pair", { id: ask.id, yes: false })
  })
  await t.test("a friend is let in to a job there, and has what the person gives", async () => {
    main.own.watch(`on/${other}/friends`, `on/${other}/browsers`)
    const { code } = await main.own.send("code", { what: "friend", job: there, may: "control", minutes: 5, name: "Kim" })
    const coming = pair(local.at, code.split("#pair=")[1]!, { name: "Kim's phone" }, { words() {}, socket: socketFrom(local.at) })
    const ask = await until("the friend asks to come in", () => shown(`on/${other}/browsers`)?.asks[0])
    assert.ok(ask.id.startsWith(`${other}@`) && ask.words.length)
    await main.own.send("pair", { id: ask.id, yes: true })
    await coming
    const friend = () => shown(`on/${other}/friends`)?.list[0]
    await until("the friend is in", friend)
    assert.equal(friend().job, there)
    await main.own.send("keepShowing", { job: there, to: friend().id, on: true })
    await until("it keeps showing", () => friend()?.keep)
    await main.own.send("showScreen", { job: there, to: friend().id, on: true })
    await until("the whole screen", () => friend()?.whole)
    await main.own.send("give", { job: there, to: friend().id })
    await until("the friend has control", () => friend()?.control)
    await main.own.send("take", { job: there })
    await until("and has it no more", () => friend()?.control === false)
    await main.own.send("back", { job: there })
    await main.own.send("browser", { id: friend().id, end: true })
    await until("the visit is over", () => !friend())
  })
  await t.test("help for its job, its list, its recipe and its promise in a room", async () => {
    const ana = { name: "Ana", avatar: "fire" }, ids = (one: typeof main) => (one.own.views.circles ?? []) as { id: string; people: { id: string; name: string; you?: true }[]; asks?: { id: string }[] }[]
    for (const one of [main, mini, ben]) one.own.watch("circles", "joining", "theirs")
    const { circle } = await main.own.send("newCircle", { name: "Home", me: ana })
    const { code } = await main.own.send("invite", { circle })
    const { id } = await ben.own.send("joinCircle", { code, me: { name: "Ben", avatar: "water" } })
    await main.own.send("letIn", { circle, id: (await until("Ben asks", () => ids(main)[0]?.asks?.[0])).id, yes: true })
    await until("Ben may come in", () => ben.own.views.joining?.length === 0 || ben.own.send("comeIn", { id }).then(() => true, () => false))
    const member = (await until("both of Ana's Macs know Ben", () => ids(mini)[0]?.people.find(one => one.name === "Ben") && ids(main)[0]?.people.find(one => one.name === "Ben"))).id
    const { room } = await main.own.send("getHelp", { job: there, circle, people: [member] })
    for (const one of [main, mini, ben]) one.own.watch(`room/${room}`)
    await until("the room is here too", () => shown(`room/${room}`))
    await until("Ben sees it", () => shown(`room/${room}`, ben))
    await ben.own.send("room", { id: room, join: true })
    await until("the list can be sent", () => shown(`room/${room}`, mini)?.people.find((one: { id: string; state: string }) => one.id === member)?.state === "in")
    await use("look", {}, signal) // it is told first that it was handed back
    await use("split", { title: "Lamps", parts: [{ title: "Lamp A", words: "Find the price of Lamp A", columns: ["Lamp", "Price"], rows: ["Lamp A"] }] }, signal)
    const list = await until("its list", () => seen()?.list)
    assert.ok(list.id.startsWith(`${other}@`) && list.job === there && list.state === "draft")
    await main.own.send("addFile", { job: there, list: list.id, part: list.parts[0]!.id })
    assert.ok(mini.asked.includes("pick") && !main.asked.includes("pick"), "the file is picked at that Mac")
    await main.own.send("list", { list: list.id, send: true })
    await until("it went out", () => seen()?.list?.state === "going")
    await until("Ben has it", () => shown(`room/${room}`, ben)?.lists.length)
    await main.own.send("list", { list: list.id, stop: true })
    await until("it is stopped", () => seen()?.list?.state === "stopped")

    main.own.watch("promises", `on/${other}/eyes`)
    const made = await main.own.send("promise", { what: "Tell me when Lamp B is cheaper", every: { each: "hour", n: 6 }, mac: other })
    assert.ok(made.promise.startsWith(`${other}@`))
    const eyes = () => shown(`on/${other}/eyes`)?.promises[made.promise]
    await until("what it may ask the room", eyes)
    await main.own.send("eyes", { promise: made.promise, off: true })
    await until("the room isn't asked", () => eyes()?.off)

    await use("look", {}, signal)
    await use("finish", { result: "Sent the note.", done: true, shows: "It says it was sent" }, signal)
    await until("it is done", () => seen()?.state === "done")
    const { recipe } = await main.own.send("saveRecipe", { job: there, kind: "steps", name: "Send a note" })
    assert.ok(recipe.startsWith(`${other}@`))
    assert.equal((await main.own.send("sendRecipe", { recipe, circle, see: true })).shown.name, "Send a note")
    await main.own.send("sendRecipe", { recipe, circle })
    await until("Ben has the recipe", () => ben.own.views.theirs?.length)
  })
  await t.test("a call is taken by the Mac that is named, and a job spoken on it runs there", async () => {
    await main.own.send("call", { mac: other })
    await until("it is on at that Mac", () => main.own.views.call?.there?.mac === other && mini.own.views.call)
    assert.equal(main.own.views.call.there.name, macs(main).find(mac => mac.id === other)!.name)
    assert.equal(mini.own.views.call.there, undefined)
    await until("it listens", () => main.own.views.call?.state === "listening")
    for (let n = 0; n < 150; n++) main.own.sound(n, n < 40)
    await until("the call is about a job", () => main.own.views.call?.job)
    const asked = main.own.views.call.job as string
    assert.ok(asked.startsWith(`${other}@`), "what was said became a job of the Mac that took the call")
    assert.equal(main.own.views.call.captions.some((one: { who: string; words: string }) => one.who === "you" && one.words === SAYS), true)
    await main.own.send("hangUp")
    await until("it is over", () => !main.own.views.call && !mini.own.views.call)
    await main.own.send("stop", { job: asked })
    await main.own.send("call", { mac: "main" })
    await until("one on this Mac", () => main.own.views.call)
    assert.equal(main.own.views.call.there, undefined)
    await main.own.send("hangUp")
    await until("that is over", () => !main.own.views.call)
  })
  await t.test("Pact picks another Mac for a call while this one is busy or locked", async () => {
    const pick = () => callMac(main.own.views.myMacs)
    main.hands.lock(true)
    await until("the near one is locked", () => macs(main).find(mac => mac.main)?.locked)
    assert.equal((pick() as { mac: string }).mac, other)
    main.hands.lock(false)
    await until("it is open again", () => !macs(main).find(mac => mac.main)?.locked)
    await main.own.send("ai", { id: "claude", use: true })
    const busy = []
    while (macs(main).find(mac => mac.main)!.running <= macs(main).find(mac => mac.id === other)!.running) {
      const before = macs(main).find(mac => mac.main)!.running
      busy.push((await main.own.send("ask", { words: "Wait", mac: "main" })).job)
      await until("it counts", () => macs(main).find(mac => mac.main)!.running > before)
    }
    const picked = pick() as { mac: string }
    assert.equal(picked.mac, other)
    await main.own.send("call", { mac: picked.mac })
    await until("that one took it", () => mini.own.views.call && !mini.own.views.call.there)
    await main.own.send("hangUp")
    await until("it is over", () => !main.own.views.call)
    for (const job of busy) await main.own.send("stop", { job })
  })
  await t.test("the other way round too", async () => {
    await mini.own.send("live", { job: "main@mac", on: true })
    await until("a picture of the main Mac", () => mini.own.pictures.length)
    mini.own.watch("on/main/me", "on/main/browsers")
    await mini.own.send("onOther", { mac: "main", do: "pause", with: { on: true } })
    await until("the main Mac is paused", () => shown("on/main/me", mini)?.paused && main.own.views.me.paused)
    await mini.own.send("onOther", { mac: "main", do: "pause", with: { on: false } })
    await assert.rejects(mini.own.send("onOther", { mac: "main", do: "browser", with: { id: other, end: true } }), /can't be done from another Mac/)
    await assert.rejects(mini.own.send("onOther", { mac: "main", do: "resetPassport", with: {} }), /can't be done from another Mac/)
    assert.deepEqual(shown("on/main/browsers", mini)?.list ?? [], [], "nor is it shown the person's own browsers")
  })
  await t.test("the way in is no device of the person's own list", () => {
    assert.deepEqual([main, mini].map(one => one.own.views.browsers.list.length), [1, 0])
  })
  await t.test("removing the Mac ends what is open, both ways", async () => {
    await main.own.send("live", { job: `${other}@mac`, on: true })
    await main.own.send("browser", { id: other, end: true })
    await until("it is gone", () => macs(main).length < 2)
    await wait(300)
    const before = [main.own.pictures.length, mini.own.pictures.length]
    for (let i = 0; i < 10; i++) { main.own.drew(); mini.own.drew(); await wait(20) }
    assert.deepEqual([main.own.pictures.length, mini.own.pictures.length], before)
    await assert.rejects(main.own.send("live", { job: `${other}@mac`, on: true }))
    await assert.rejects(mini.own.send("live", { job: "main@mac", on: true }))
    await assert.rejects(mini.own.send("take", { job: "main@mac" }))
    await assert.rejects(main.own.send("call", { mac: other }), /can't reach/, "and no other Mac takes the call in its place")
  })
})
