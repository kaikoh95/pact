// A second yes, from end to end: a real service, the local meeting point, paired browsers, and a pretend shop.
import assert from "node:assert/strict"
import { createServer } from "node:http"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import type { AddressInfo } from "node:net"
import { after, before, test, type TestContext } from "node:test"
import { startLocal, type Local } from "../../relay/test/local.ts"
import { socketFor, talk } from "../../relay/test/visit.ts"
import { pair, type Paired } from "../../sealed/src/browser.ts"
import { newSigning, signEntry } from "../../sealed/src/sign.ts"
import { hash } from "../../engine/src/crypto.ts"
import type { Body, Entry, Signer } from "../../engine/src/types.ts"
import { COMMANDS, VIEWS } from "../src/reach.ts"
import { control, entries, kinds, number, pact, pretendHands, puppet, type Page } from "./scripted.ts"

let local: Local
before(async () => { local = await startLocal() })
after(async () => { await local.stop(); local.remove() })

const SHOP = "https://shop.example/lamp"
const lamp = (price: string): Page => ({
  title: "Desk lamp C",
  controls: [control("button", "Pay now", { at: [200, 300, 120, 40] })],
  words: ["Lamp C", "Order total", price],
})

const until = async <T>(what: () => T, why: string): Promise<NonNullable<T>> => {
  for (const end = Date.now() + 8000; ; await new Promise(done => setTimeout(done, 10))) {
    const got = what()
    if (got) return got
    assert.ok(Date.now() < end, `never: ${why}`)
  }
}

async function world(t: TestContext, o: { pretendPush?: string } = {}) {
  const ai = puppet()
  let price = "$31.00"
  const hands = pretendHands({ [SHOP]: () => lamp(price) })
  const mac = await pact(t, { brains: [ai.brain], hands, portal: local.at, pretendPush: o.pretendPush })
  await mac.window.ask("limits", { currency: "USD", oneCents: 3000, monthCents: 100_000 })

  /** A browser scans a code, the person says yes on the Mac, and its page is on the line. */
  async function invite(visit: { what: "mine" } | { what: "second"; cents: number; name: string }) {
    const { code } = await mac.window.ask("code", visit)
    const paired = pair(local.at, code.split("#pair=")[1]!, { name: "Phone" }, { socket: socketFor(local.at), words: () => {} })
    paired.catch(() => {})
    const { asks } = await mac.window.view("browsers", view => view?.asks?.length)
      .then(view => view!) as { asks: { id: string }[] }
    await mac.window.ask("pair", { id: asks[0]!.id, yes: true })
    return browser(await paired)
  }

  async function browser(kept: Paired) {
    const port = talk({ ...kept, at: local.at }, local.at)
    t.after(() => port.close())
    await port.until(() => port.lines.length)
    const heard = () => port.got.map(one => JSON.parse(one))
    let id = 0
    const say = (message: unknown) => port.say(JSON.stringify(message))
    say({ hello: { paired: true } })
    await until(() => heard().some(one => one.welcome), "welcomed")
    const watching: Record<string, number> = {}
    /** The view as it is now. It asks for it whole each time, so that no patches have to be put together. */
    async function view(name: string, ready: (value: any) => unknown = () => true): Promise<any> {
      for (const end = Date.now() + 8000; ; await new Promise(done => setTimeout(done, 50))) {
        const from = port.got.length
        say({ watch: {} })
        say({ watch: { ...watching, [name]: 0 } })
        const got = await until(() => heard().slice(from).find(one => one.view === name && "all" in one), name)
        if (got.all !== undefined && ready(got.all)) return got.all
        assert.ok(Date.now() < end, `never ready: ${name} ${JSON.stringify(got.all)}`)
      }
    }
    async function ask(command: string, details: unknown) {
      const n = ++id
      say({ id: n, do: command, with: details })
      return until(() => heard().find(one => one.id === n), command) as Promise<{ ok: boolean; why?: string }>
    }
    return { kept, port, view, ask, heard }
  }

  async function job() {
    const { job } = await mac.window.ask("ask", { words: "Buy me a desk lamp" })
    const got = await ai.call("open", { address: SHOP, say: "Opening the shop" })
    const press = () => ai.call("press", { number: number(got, 'button "Pay now"'), say: "Paying" })
    const question = async (kind: "yes" | "second") => (await mac.window.view(`job/${job}`, j => j.questions.some(q => q.kind === kind))).questions[0]!
    return { job, press, question, paid: () => hands.acts().length }
  }
  return { ...mac, ai, hands, invite, browser, job, price: (to: string) => { price = to; for (const one of hands.windows.values()) one.words = lamp(to).words } }
}

type World = Awaited<ReturnType<typeof world>>
type Phone = Awaited<ReturnType<World["browser"]>>

/** What Mia's page does when a button is pressed. */
async function says(mia: Phone, yes: boolean, o: { change?: (body: any) => void; key?: ReturnType<typeof newSigning> } = {}) {
  const second = await mia.view("second", view => view.asks.length)
  const { entry, id } = second.asks[0] as { entry: Entry; id: string }
  const { n, prev, at, event } = entry
  const body = { kind: "action.seconded" as const, action: (event.body as Extract<Body, { kind: "action.asked" }>).action.id, asked: hash({ n, prev, at, event }), yes }
  o.change?.(body)
  const signed = signEntry(o.key ?? mia.kept.sign, event.log, { as: "guest", id: second.guest } as Signer, body)
  return { answer: await mia.ask("second", { ask: id, yes, signed }), id, signed }
}

/** The owner has said yes to $31.00, and Pact waits for Mia. */
async function waiting(t: TestContext, w: World) {
  const mia = await w.invite({ what: "second", cents: 3000, name: "Mia" })
  const j = await w.job()
  const call = j.press()
  const first = await j.question("yes")
  await w.window.ask("answer", { question: first.id, yes: true })
  const held = await j.question("second")
  return { mia, ...j, call, held }
}

test("over the amount, the owner's yes isn't enough: nothing is bought until Mia says yes as well", async t => {
  const w = await world(t), s = await waiting(t, w)
  assert.deepEqual([s.held.title, s.held.yes, s.held.no, s.paid()], ["Waiting for Mia", "", "Take it back", 0])
  const seen = await s.mia.view("second", view => view.asks.length)
  assert.equal(seen.asks[0].entry.event.body.action.money.cents, 3100)
  assert.equal(seen.asks[0].entry.event.body.action.where.site, "shop.example")
  assert.equal(seen.asks[0].thing, "Buy me a desk lamp")
  assert.ok(!JSON.stringify(seen).includes("Lamp C"), "nothing of the page or the AI's words")
  assert.equal((await says(s.mia, true)).answer.ok, true)
  await s.call
  assert.equal(s.paid(), 1)
  const kept = kinds(entries(w.home, s.job))
  assert.ok(kept.indexOf("guest.added") < kept.indexOf("action.seconded"))
  const done = await w.window.view(`job/${s.job}`, j => j.why.some(one => one.words.includes("Mia")))
  assert.equal(done.line, "Paying", "no longer waiting for her")
  assert.ok(done.proof.ok, "the record checks out")
})

test("Mia's no is a no: nothing is bought, the owner reads it, and the AI may not try again", async t => {
  const w = await world(t), s = await waiting(t, w)
  await says(s.mia, false)
  const got = await s.call
  assert.equal(s.paid(), 0)
  const job = await w.window.view(`job/${s.job}`, j => !j.questions.length)
  assert.ok(job.steps.some(step => step.reason === "Mia said no"), JSON.stringify(job.steps))
  assert.equal((await s.press()).words, got.words, "the same again is refused")
  assert.equal(s.paid(), 0)
})

test("the owner can take it back, or stop, while it waits, and can't say yes for Mia", async t => {
  const w = await world(t), s = await waiting(t, w)
  await assert.rejects(w.window.ask("answer", { question: s.held.id, yes: true }), /Only Mia/)
  await w.window.ask("answer", { question: s.held.id, yes: false })
  await s.call
  assert.equal(s.paid(), 0)
  assert.deepEqual((await s.mia.view("second")).asks, [])
})

test("a second yes counts only for this entry, with her key, once, and after the owner's", async t => {
  const w = await world(t), s = await waiting(t, w)
  assert.equal((await says(s.mia, true, { change: body => (body.asked = "0".repeat(64)) })).answer.ok, false)
  assert.equal((await says(s.mia, true, { change: body => (body.action = "another") })).answer.ok, false)
  assert.equal((await says(s.mia, true, { key: newSigning() })).answer.ok, false)
  assert.equal(s.paid(), 0)
  const good = await says(s.mia, true)
  assert.equal(good.answer.ok, true)
  await s.call
  assert.equal((await s.mia.ask("second", { ask: good.id, yes: true, signed: good.signed })).ok, false, "twice")
  assert.equal(s.paid(), 1)
})

test("before the owner has said yes, there is nothing for Mia to say yes to", async t => {
  const w = await world(t)
  const mia = await w.invite({ what: "second", cents: 3000, name: "Mia" })
  const j = await w.job()
  void j.press()
  const first = await j.question("yes")
  assert.deepEqual((await mia.view("second")).asks, [])
  assert.equal((await mia.ask("second", { ask: first.id, yes: true, signed: {} })).ok, false)
})

test("if what was agreed to has changed by the time Mia says yes, both are asked again", async t => {
  const w = await world(t), s = await waiting(t, w)
  w.price("$35.00")
  const said = await says(s.mia, true)
  assert.equal(said.answer.ok, true)
  const again = await w.window.view(`job/${s.job}`, j => j.questions.some(q => q.kind === "yes" && q.id !== s.held.id))
  assert.match(again.questions[0]!.title, /35\.00/)
  assert.equal(s.paid(), 0)
})

test("her browser is given its own view and command, notices and leaving, and nothing else", async t => {
  const w = await world(t)
  const mia = await w.invite({ what: "second", cents: 3000, name: "Mia" })
  for (const name of [...Object.keys(VIEWS), "job/x", "recipe/x", "draft/x/steps"].filter(name => name !== "second" && !name.endsWith("/"))) {
    assert.equal(await mia.view(name), null, name)
  }
  for (const command of Object.keys(COMMANDS).filter(command => !["second", "notices", "browser"].includes(command))) {
    assert.deepEqual(await mia.ask(command, {}).then(said => [said.ok, said.why]), [false, "You can do that only on your Mac."], command)
  }
  const list = (await w.window.view("browsers", view => view?.list.length))!.list
  assert.equal((await mia.ask("browser", { id: "somebody", end: true })).ok, false)
  void mia.ask("browser", { id: list[0]!.id, end: true }).catch(() => {}) // the line is cut as it goes
  await w.window.view("me", me => me.lost === "Mia")
})

test("the owner's own phone signs its yes, and a yes it didn't sign doesn't count", async t => {
  const w = await world(t)
  const phone = await w.invite({ what: "mine" })
  const j = await w.job()
  const call = j.press()
  await j.question("yes")
  const asked = (await phone.view("now", now => now.asks.length)).asks[0]
  const signer = (await phone.view("browsers")).signer
  const by = { as: "person" as const, id: signer.person, device: signer.device }
  const body = { kind: "action.answered" as const, action: asked.sign.action, yes: true, ...(asked.sign.over && { over: true }) }
  assert.equal((await phone.ask("answer", { question: asked.id, yes: true })).ok, false, "unsigned")
  assert.equal((await phone.ask("answer", { question: asked.id, yes: true, signed: signEntry(newSigning(), asked.sign.log, by, body) })).ok, false, "another key")
  assert.equal((await phone.ask("answer", { question: asked.id, yes: true, signed: signEntry(phone.kept.sign, asked.sign.log, by, { ...body, yes: false }) })).ok, false, "a signed no")
  assert.equal(j.paid(), 0)
  assert.equal((await phone.ask("answer", { question: asked.id, yes: true, signed: signEntry(phone.kept.sign, asked.sign.log, by, body) })).ok, true)
  await call
  assert.equal(j.paid(), 1)
  const written = entries(w.home, j.job).find(entry => entry.event.body.kind === "action.answered")!
  assert.equal(written.event.by.as === "person" && written.event.by.device, signer.device)
  assert.ok((await w.window.view(`job/${j.job}`, job => job.steps.some(step => step.state === "done"))).proof.ok)
})

test("the owner's phone changes it as the Mac does, and what loosens it is written down with that phone", async t => {
  const w = await world(t)
  const mia = await w.invite({ what: "second", cents: 3000, name: "Mia" })
  const phone = await w.invite({ what: "mine" })
  const { second } = await phone.view("limits")
  const hers = (await phone.view("browsers")).list.find((one: { what: string }) => one.what === "second").id
  // what the Mac's own window would be refused is refused here too
  for (const details of [{ second: { ...second, key: "0".repeat(64) } }, { second: { ...second, from: "another" } }]) {
    assert.equal((await phone.ask("limits", details)).ok, false, JSON.stringify(details))
  }
  assert.equal((await phone.ask("second", { ask: "x", yes: true, signed: {} })).ok, false)
  assert.deepEqual((await w.window.view("limits")).second, second)
  const wider = () => {
    const db = new DatabaseSync(join(w.home, "record.sqlite"), { readOnly: true })
    try {
      return (db.prepare("SELECT entry FROM entries ORDER BY rowid").all() as { entry: string }[]).map(row => (JSON.parse(row.entry) as Entry).event.body).filter(body => body.kind === "wider.asked")
    } finally { db.close() }
  }
  assert.equal((await phone.ask("limits", { second: { ...second, cents: 100 } })).ok, true)
  await w.window.view("limits", limits => limits.second?.cents === 100)
  assert.deepEqual(wider(), [], "stricter is nothing to write down")
  assert.equal((await phone.ask("limits", { second: { ...second, cents: 3001 } })).ok, true)
  await w.window.view("limits", limits => limits.second?.cents === 3001)
  assert.equal((await phone.ask("browser", { id: hers, end: true })).ok, true)
  assert.equal((await w.window.view("limits", limits => !limits.second)).second, undefined)
  const written = wider() as { what: string; from: string }[]
  assert.deepEqual(written.map(one => one.what), ["limits", "second"])
  const mine = (await phone.view("browsers")).list.find((one: { what: string }) => one.what === "mine").id
  assert.ok(written.every(one => one.from === mine), "from which browser")
  assert.ok(mia)
})

test("when her browser is ended on the Mac, the owner alone is asked from then on", async t => {
  const w = await world(t), s = await waiting(t, w)
  const list = (await w.window.view("browsers", view => view?.list.length))!.list
  await w.window.ask("browser", { id: list[0]!.id, end: true })
  assert.equal((await w.window.view("limits", limits => !limits.second)).second, undefined)
  const again = await w.window.view(`job/${s.job}`, j => j.questions.some(q => q.kind === "yes"))
  await w.window.ask("answer", { question: again.questions[0]!.id, yes: true })
  await s.call
  assert.equal(s.paid(), 1)
})

test("when she leaves by herself, what is above the amount waits until the owner decides on the Mac", async t => {
  const w = await world(t), s = await waiting(t, w)
  const list = (await w.window.view("browsers", view => view?.list.length))!.list
  void s.mia.ask("browser", { id: list[0]!.id, end: true }).catch(() => {})
  await w.window.view(`job/${s.job}`, j => j.questions[0]?.title === "Mia no longer answers for you. Change it in Limits.")
  assert.equal(s.paid(), 0)
  await w.window.view("me", me => me.lost === "Mia")
  const refusals = entries(w.home, s.job).filter(entry => entry.event.body.kind === "action.decided" && (entry.event.body as { outcome: string }).outcome === "refuse")
  assert.deepEqual(refusals, [], "it is still held, not given up")
})

test("the owner's phone can take it back, which needs no signature", async t => {
  const w = await world(t), s = await waiting(t, w)
  const phone = await w.invite({ what: "mine" })
  assert.equal((await phone.ask("answer", { question: s.held.id, yes: true })).ok, false, "not say yes for her")
  assert.equal((await phone.ask("answer", { question: s.held.id, yes: false })).ok, true)
  await s.call
  assert.equal(s.paid(), 0)
})

test("she is told as the owner is, with a notice that says nothing, and only of what waits for her", async t => {
  const got: { path: string; bytes: number }[] = []
  const service = createServer((request, response) => {
    let bytes = 0
    request.on("data", part => { bytes += part.length })
    request.on("end", () => { got.push({ path: request.url!, bytes }); response.writeHead(201).end() })
  })
  await new Promise<void>(done => service.listen(0, "127.0.0.1", done))
  t.after(() => void service.close())
  const at = `http://127.0.0.1:${(service.address() as AddressInfo).port}`
  const w = await world(t, { pretendPush: at })
  const mia = await w.invite({ what: "second", cents: 3000, name: "Mia" })
  await mia.view("second") // her page asks for it, and is given the key to sign up with
  assert.equal((await mia.ask("notices", { endpoint: `${at}/mia` })).ok, true)
  mia.port.say(JSON.stringify({ watch: {}, hidden: true })) // and she puts her phone away
  const j = await w.job()
  void j.press()
  const first = await j.question("yes")
  assert.deepEqual(got, [], "nothing while it is the owner who is asked")
  await w.window.ask("answer", { question: first.id, yes: true })
  await until(() => got.length, "a notice")
  assert.deepEqual(got, [{ path: "/mia", bytes: 0 }])
})
