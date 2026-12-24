// Someone else, from end to end: a real service, the local meeting point, a friend's paired browser, and pretend hands.
// No real time: the clock is the test's own.
import assert from "node:assert/strict"
import { after, before, test, type TestContext } from "node:test"
import { startLocal, type Local } from "../../relay/test/local.ts"
import { socketFor, talk } from "../../relay/test/visit.ts"
import { pair, type Paired } from "../../sealed/src/browser.ts"
import { signEntry } from "../../sealed/src/sign.ts"
import type { Body, Signer } from "../../engine/src/types.ts"
import { touchPrint } from "../src/friends.ts"
import { control, entries, pact, pretendHands, puppet, type Page } from "./scripted.ts"

let local: Local
before(async () => { local = await startLocal() })
after(async () => { await local.stop(); local.remove() })

const SHOP = "https://shop.example/lamp"
const lamp = (): Page => ({
  title: "Desk lamp C",
  controls: [control("field", "Gift note", { at: [200, 200, 300, 40], focused: true }), control("button", "Pay now", { at: [200, 300, 120, 40] })],
  words: ["Lamp C", "Order total", "$31.00"],
})
const PAY: [number, number] = [260 / 800, 320 / 600] // on "Pay now", as shares of the window

const until = async <T>(what: () => T, why: string): Promise<NonNullable<T>> => {
  for (const end = Date.now() + 8000; ; await new Promise(done => setTimeout(done, 10))) {
    const got = what()
    if (got) return got
    assert.ok(Date.now() < end, `never: ${why}`)
  }
}

async function world(t: TestContext) {
  const ai = puppet()
  const hands = pretendHands({ [SHOP]: lamp })
  let skew = 0
  const mac = await pact(t, { brains: [ai.brain], hands, portal: local.at, now: () => Date.now() + skew })
  await mac.window.ask("limits", { currency: "USD", oneCents: 3000, monthCents: 100_000 })
  const { job } = await mac.window.ask("ask", { words: "Buy me a desk lamp" })
  await ai.call("open", { address: SHOP, say: "Opening the shop" })

  /** The owner makes a code for the job, the friend's browser scans it, the owner says yes, and its page is on the line. */
  async function invite(may: "watch" | "control", name: string) {
    const { code } = await mac.window.ask("code", { what: "friend", job, may, minutes: 10, name })
    const paired = pair(local.at, code.split("#pair=")[1]!, { name: "A phone" }, { socket: socketFor(local.at), words: () => {} })
    paired.catch(() => {})
    const { asks } = await mac.window.view("browsers", view => view?.asks?.length).then(view => view!) as { asks: { id: string }[] }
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
    async function view(name: string, ready: (value: any) => unknown = () => true): Promise<any> {
      for (const end = Date.now() + 8000; ; await new Promise(done => setTimeout(done, 50))) {
        const from = port.got.length
        say({ watch: {} })
        say({ watch: { [name]: 0 } })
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
    const me = (await view("visit", visit => visit)).id as string
    const signed = (body: Body) => signEntry(kept.sign, job, { as: "guest", id: me } as Signer, body)
    return { kept, port, view, ask, id: me, signed }
  }

  const record = () => entries(mac.home, job)
  const friends = (ready: (list: any[]) => unknown = () => true) => mac.window.view("friends", view => ready(view.list)).then(view => view.list as any[])
  return { ...mac, ai, hands, job, invite, record, friends, later: (ms: number) => { skew += ms } }
}

test("a friend who may watch is told only their visit, and may ask for the picture and to leave", async t => {
  const w = await world(t)
  const ben = await w.invite("watch", "Ben")
  const visit = await ben.view("visit")
  assert.deepEqual([visit.owner.name, visit.job, visit.may, visit.control, visit.shows], ["Ana", w.job, "watch", "pact", "picture"])
  assert.ok(!JSON.stringify(visit).includes("lamp"), "nothing of the wish or the page")
  for (const name of ["me", "now", "history", "limits", "browsers", "friends", "settings", "stage", `job/${w.job}`]) assert.equal(await ben.view(name), null, name)
  assert.deepEqual((await w.friends(list => list.length)).map(one => [one.name, one.may, one.control]), [["Ben", "watch", false]])

  const take = await ben.ask("take", { job: w.job, signed: ben.signed({ kind: "control.taken", why: "chose" }) })
  assert.equal(take.ok, false)
  for (const [command, details] of [["ask", { words: "Buy two" }], ["answer", { question: "x", yes: true }], ["stop", { job: w.job }], ["touch", { job: w.job, picture: 1, finger: { tap: PAY } }], ["enter", { job: w.job, what: "card", words: "4242" }]] as const) {
    assert.equal((await ben.ask(command, details)).ok, false, command)
  }
  assert.equal((await ben.ask("live", { job: "another", on: true })).ok, false, "another job")
  assert.equal((await ben.ask("live", { job: w.job, on: true })).ok, true)
  assert.equal(w.hands.acts().length, 0)
  const kinds = w.record().map(entry => entry.event.body.kind)
  assert.ok(kinds.includes("guest.added") && kinds.indexOf("guest.added") < kinds.lastIndexOf("grant.given"))

  // they leave, and are not remembered
  void ben.ask("browser", { id: ben.id, end: true }).catch(() => {})
  await w.friends(list => !list.length)
  const ended = w.record().find(entry => entry.event.body.kind === "guest.ended")!.event.body as Extract<Body, { kind: "guest.ended" }>
  assert.deepEqual([ended.guest, ended.why], [ben.id, "left"])
  assert.ok(!(await w.window.view("browsers")).list.some((one: { id: string }) => one.id === ben.id))
})

test("what a friend in control does is signed by them, goes through the gate, and the owner comes first", async t => {
  const w = await world(t)
  const ben = await w.invite("control", "Ben")
  const typed = (words: string, id: string) => ({ job: w.job, words, signed: ben.signed({ kind: "touch.made", touch: id, what: touchPrint({ keys: { back: 0, words } }) }) })
  const tapped = (id: string) => ({ job: w.job, picture: 1, finger: { tap: PAY }, signed: ben.signed({ kind: "touch.made", touch: id, what: touchPrint({ picture: 1, finger: { tap: PAY } }) }) })

  assert.equal((await ben.ask("keys", typed("too soon", "t0"))).ok, false, "before taking control")
  assert.equal((await ben.ask("take", { job: w.job, signed: ben.signed({ kind: "control.taken", why: "chose" }) })).ok, true)
  assert.equal((await ben.view("visit", visit => visit.control === "you")).control, "you")
  assert.equal((await w.friends(list => list[0]?.control))[0].name, "Ben")

  // typing is harmless: it is done, and written under Ben's key
  assert.deepEqual(await ben.ask("keys", typed("For Mum", "t1")), { id: 3, ok: true, got: null })
  assert.deepEqual(w.hands.acts().map(act => [act.do, act.with.words]), [["type", "For Mum"]])
  assert.equal((await ben.ask("keys", { ...typed("x", "t2"), key: "Return" })).why, "Only Ana can do that.")
  const made = w.record().find(entry => entry.event.body.kind === "touch.made")!
  assert.deepEqual(made.event.by, { as: "guest", id: ben.id })
  const asked = w.record().find(entry => entry.event.body.kind === "action.asked" && entry.event.body.action.touch === "t1")!
  assert.equal(asked.event.by.as, "gate")

  // paying asks the owner, and their no is a no
  const pay = ben.ask("touch", tapped("t3"))
  const question = (await w.window.view(`job/${w.job}`, job => job.questions.length)).questions[0]!
  assert.equal(question.title, "Let Ben pay $31.00?")
  await w.window.ask("answer", { question: question.id, yes: false })
  assert.deepEqual([(await pay).ok, (await pay).why], [false, "Ana said no."])
  assert.equal(w.hands.acts().length, 1, "nothing was pressed")

  // a touch on the Mac takes the window back at once, and only the owner gives it again
  w.hands.tell({ told: "touched", window: [...w.hands.windows.keys()][0]!, how: "click" } as never)
  const taken = await ben.view("visit", visit => visit.control === "owner")
  assert.deepEqual([taken.wait, taken.shows], [true, "owner"])
  assert.equal((await ben.ask("keys", typed("again", "t4"))).ok, false)
  assert.equal((await ben.ask("take", { job: w.job, signed: ben.signed({ kind: "control.taken", why: "chose" }) })).ok, false)
  await w.window.ask("give", { job: w.job, to: ben.id })
  assert.equal((await ben.view("visit", visit => visit.control === "you")).wait, false)
  assert.equal((await ben.ask("keys", typed("again", "t5"))).ok, true)

  // the owner ends it: the record says so, and the job's own check still holds
  await w.window.ask("browser", { id: ben.id, end: true })
  await w.friends(list => !list.length)
  const ended = w.record().find(entry => entry.event.body.kind === "guest.ended")!.event.body as Extract<Body, { kind: "guest.ended" }>
  assert.equal(ended.why, "owner")
  const job = await w.window.view(`job/${w.job}`, job => job.why.some((one: { words: string }) => one.words.includes("Ben")))
  assert.ok(job.proof.ok, "the record checks out")
  assert.equal(job.control, "you", "the Pact waits for its owner")
})

test("a visit ends when its time runs out", async t => {
  const w = await world(t)
  const ben = await w.invite("watch", "Ben")
  w.later(11 * 60_000)
  await w.window.ask("code", { what: "mine" }) // anything that looks at who is paired: the portal's own timer is real time
  await w.friends(list => !list.length)
  const ended = w.record().find(entry => entry.event.body.kind === "guest.ended")!.event.body as Extract<Body, { kind: "guest.ended" }>
  assert.deepEqual([ended.guest, ended.why], [ben.id, "time"])
})
