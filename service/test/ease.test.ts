import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { NO_END } from "../../engine/src/state.ts"
import { answers } from "../src/brief.ts"
import type { Ais } from "../src/ais.ts"
import type { Brain, Use } from "../src/brains/brain.ts"
import { NOTICE } from "../src/desktop.ts"
import type { Sight } from "../src/hand.ts"
import type { Hands } from "../src/hands.ts"
import { openJobs, type Floor } from "../src/jobs.ts"
import { openKeys } from "../src/keys.ts"
import { openPrivate } from "../src/private.ts"
import { openRecord } from "../src/record.ts"
import { didOf } from "../src/recipes.ts"
import { openViews, storeViews } from "../src/views.ts"

const T = new Date(2026, 11, 1, 9, 0).getTime(), DAY = 24 * 3600_000
const TICK = "Allow ordinary presses on this site for this job. Pact still asks before anything sensitive, like paying, sending, deleting or signing in."
const GEAR = "¤" // what is read off a picture of a gear

function world(t: TestContext) {
  let now = T
  const home = mkdtempSync(join(tmpdir(), "pact-ease-"))
  mkdirSync(join(home, "files"))
  const store = openPrivate(home), views = openViews(), keys = openKeys(home, "Mac"), record = openRecord(home, keys, () => now)
  store.put("limits", "limits", { currency: "USD", freeCents: 0, oneCents: 10_000, monthCents: 50_000, messages: "ask", people: [], off: [], free: [] })
  store.put("me", "me", { name: "Ana", avatar: "fire", pact: "Ember", setUp: "done", paused: false })
  const uses: Use[] = [], pressed: string[] = []
  const brain: Brain = { id: "ai", name: "An AI", local: true, look: async () => ({}) as never, run: ({ use }) => { uses.push(use); return { tell() {}, stop: async () => {} } } }
  const ais: Ais = { handlers: {} as Ais["handlers"], look: async () => {}, list: () => [], why: () => "", onOff: () => () => {}, pick: () => ({ brain }), heard() {}, onRoom: () => () => {}, close() {} }
  const page = { name: "Settings", drawn: GEAR, words: ["Level 1-1"], url: "https://game.example/", at: [10, 10, 40, 20] as [number, number, number, number], did: { did: true, how: "press" } as object, next: undefined as (() => void) | undefined }
  const fields: Sight["controls"] = []
  const sight = (): Sight => ({
    window: { id: 1, app: "Safari", bundle: "com.apple.Safari", title: "Game", url: page.url, frame: [0, 0, 800, 600], front: true },
    scale: 1, controls: [{ mark: "1", role: "button", name: page.name, at: page.at, after: 0 }, ...fields], words: page.words, more: { up: false, down: false },
  })
  const mac = { field: false, prompt: "open" as "open" | "shut", says: "“Blender” is an app downloaded from the Internet. Are you sure you want to open it?", over: undefined as Sight["over"] }
  /** A prompt of the Mac itself, as a window of its own. */
  const prompt = (): Sight => ({
    window: { id: 9, app: "CoreServicesUIAgent", bundle: "com.apple.coreservices.uiagent", title: "", frame: [100, 100, 200, 100], front: false },
    scale: 1, controls: mac.prompt === "shut" ? [] : [
      { mark: "90", role: "button", name: "Open", at: [120, 60, 60, 24], after: 1 }, ...(mac.field ? [{ mark: "91", role: "field" as const, name: "Name", at: [10, 60, 60, 20] as [number, number, number, number], after: 1 }] : []),
    ],
    words: mac.prompt === "shut" ? [] : [mac.says], more: { up: false, down: false }, prompt: mac.prompt,
  })
  const hands: Hands = {
    here: true, mac: undefined, onTold: () => () => {}, onHere: () => () => {}, onPicture: () => () => {}, close() {},
    ask: async (what: string, details: unknown) => {
      const window = (details as { window?: number } | undefined)?.window
      if (what === "press" || what === "point" || what === "keys") pressed.push(window === 9 ? "Open" : page.name), page.next?.()
      return (what === "apps" ? { apps: [], browser: "com.apple.Safari" } : what === "see" ? window === 9 ? prompt() : { ...sight(), ...(mac.over && { over: mac.over }) }
        : what === "under" ? (details as { at: number[] }).at[1]! > 200 ? { window: 1 } : { window: 9, system: true } : what === "screenLook" ? { picture: "seen", scale: 1, windows: [sight().window] } : what === "glance" ? { words: page.drawn }
        : what === "windows" ? { windows: [sight().window] } : what === "press" ? page.did : {}) as never
    },
  }
  const later = (ms: number, done: () => void) => {
    let on = ms === NOTICE
    if (on) setImmediate(() => { if (on) done() })
    return () => { on = false }
  }
  const jobs = openJobs({ home, record, private: store, hands, views, keys, ais, now: () => now, later, looked: Promise.resolve(), onPause: () => () => {} })
  t.after(() => { jobs.close(); views.close(); record.close(); store.close(); rmSync(home, { recursive: true, force: true }) })
  const floor = (jobs as unknown as { floor: Floor }).floor
  const quiet = async (is: () => boolean) => { for (let i = 0; i < 400 && !is(); i++) await new Promise(setImmediate) }
  const done = new Set<string>()
  const asked = () => store.list("question").find(one => one.kind === "yes" && !done.has(one.id))
  jobs.promises({ brief: () => undefined, tool: async () => ({ words: "", ended: true }) })
  return {
    why: (job: string) => storeViews(openViews(), { record, private: store, files: { address: (file: string) => file } as never }).job(job)!.why.map(line => line.words),
    mac, page, pressed, fields, jobs, floor, store, record, quiet, asked, uses, at: (then: number) => { now = then },
    async promise() {
      const id = jobs.startPromise({ words: "Message Sam Lee" }, { what: "Message Sam Lee", until: NO_END, asleep: "Waiting" })
      /** One run of it, with the hands already on the page. */
      const run = async () => {
        jobs.sleep(id, "Waiting")
        const had = uses.length
        jobs.look(id)
        await quiet(() => uses.length > had)
        Object.assign(floor.job(id)!, { sight: sight(), at: 1 })
        return uses.at(-1)!
      }
      return { id, run }
    },
    async job() {
      const had = uses.length, { job } = await jobs.handlers.ask({ words: "Play the game" })
      await quiet(() => uses.length > had)
      Object.assign(floor.job(job)!, { sight: sight(), at: 1 })
      return { id: job, use: uses.at(-1)!, end: () => jobs.handlers.stop({ job }) }
    },
    /** One press. The tick it was asked with, or undefined where it went without a question. */
    async press(use: Use, tick = false, ordinary?: boolean, keys?: string): Promise<{ ahead: string | undefined } | undefined> {
      const signal = new AbortController().signal, before = pressed.length
      let over = false
      const going = use("look", {}, signal).then(() => use(keys ? "keys" : "press", { ...(keys ? { keys } : { number: 1 }), say: "Opening it", ...(ordinary !== undefined && { ordinary }) }, signal)).finally(() => { over = true })
      await quiet(() => over || !!asked())
      const question = asked()
      if (question) done.add(question.id)
      if (question) await jobs.handlers.answer({ question: question.id, yes: true, ...(tick && { ahead: true }) })
      await going
      assert.equal(pressed.length, before + 1, "it was pressed")
      return question && { ahead: question.ahead }
    },
  }
}

test("a press Pact is unsure of can be allowed for the rest of the job, on that site, and never where money or a confirmation is", async t => {
  const w = world(t), first = await w.job()
  assert.deepEqual(await w.press(first.use), { ahead: TICK })
  assert.ok(await w.press(first.use, true), "a yes without the tick allows nothing more")
  assert.equal(await w.press(first.use), undefined, "then it isn't asked")
  Object.assign(w.page, { name: "Map" })
  assert.equal(await w.press(first.use), undefined, "nor is another button there")

  Object.assign(w.page, { name: "Confirm" })
  assert.deepEqual(await w.press(first.use), { ahead: undefined })
  Object.assign(w.page, { name: "Settings", words: ["Card number", "Total $12.00"] })
  assert.deepEqual(await w.press(first.use), { ahead: undefined })
  Object.assign(w.page, { words: ["Level 1-1"], url: "https://other.example/" })
  assert.ok((await w.press(first.use))?.ahead, "another site asks")
  Object.assign(w.page, { name: "Delete", drawn: "Delete", url: "https://game.example/" })
  assert.deepEqual(await w.press(first.use, true), { ahead: undefined }, "deleting has no tick")
  assert.deepEqual(await w.press(first.use), { ahead: undefined }, "and asks every time")

  await first.end()
  Object.assign(w.page, { name: "Map", drawn: GEAR })
  assert.ok((await w.press((await w.job()).use))?.ahead, "and the next job asks")
})

test("the AI that sees the page says whether a press is ordinary, and never where money or a confirmation is", async t => {
  const w = world(t), { use } = await w.job()
  assert.equal(await w.press(use, false, true), undefined, "an icon it calls ordinary isn't asked")
  Object.assign(w.page, { name: "I agree", drawn: "I agree" })
  assert.ok(await w.press(use, false, false), "what it says agrees to something is")
  for (const [name, words] of [["Confirm", ["Level 1-1"]], ["Send", ["Level 1-1"]], ["Map", ["Card number", "Total $12.00"]]] as const) {
    Object.assign(w.page, { name, drawn: name === "Map" ? GEAR : name, words })
    assert.ok(await w.press(use, false, true), `${name}: whatever it says`)
  }
  Object.assign(w.page, { name: "Map", drawn: "", words: ["Level 1-1"], at: [10, 900, 40, 20] })
  assert.ok((await w.press(use, false, true))?.ahead, "nor does its word count for what Pact can't look at, though theirs does")
})

test("Return in a field can be allowed like a press, by them or by the AI, and never where it could send, sign in, confirm or pay", async t => {
  const w = world(t), first = await w.job()
  const into = (name: string, button = "Settings", words = ["Level 1-1"]) => {
    w.fields.splice(0, w.fields.length, { ...field("2", name, "chrome://extensions"), focused: true })
    Object.assign(w.page, { name: button, words })
  }
  const enter = (use: Use, tick = false, ordinary?: boolean) => w.press(use, tick, ordinary, "Return")
  into("Address")
  assert.deepEqual(await enter(first.use, true), { ahead: TICK })
  assert.equal(await enter(first.use), undefined, "then it isn't asked")
  const ways: Parameters<typeof into>[] = [["To", "Send"], ["Message", ""], ["Email", "Sign in"], ["Name of the project", "Delete project"], ["Name", "Confirm"], ["Name", "Map", ["Card number", "Total $12.00"]]]
  for (const [name, button, words] of ways) {
    into(name, button, words)
    assert.deepEqual(await enter(first.use, false, true), { ahead: undefined }, `${button || "a button with no name"}: whatever was allowed or the AI says`)
  }
  await first.end()
  const { use } = await w.job()
  into("Street")
  assert.ok(await enter(use, false, false), "what the AI doesn't call ordinary is asked about")
  into("Town")
  assert.equal(await enter(use, false, true), undefined, "what it does isn't")
  into("To", "Send")
  assert.deepEqual(await enter(use, true, true), { ahead: TICK }, "the tick is on every question about a press")
  assert.ok(await enter(use, false, true), "and what is sensitive is asked about even so")
})

test("after two yeses the same press isn't asked again, in another job too, also when Pact couldn't tell what it did", async t => {
  const w = world(t), first = await w.job()
  Object.assign(w.page, { name: "One more creature", did: { did: false, why: "unsure" } })
  assert.ok(await w.press(first.use))
  assert.ok(await w.press(first.use))
  assert.equal(await w.press(first.use), undefined)
  await first.end()
  const { use } = await w.job()
  assert.equal(await w.press(use), undefined)
  Object.assign(w.page, { name: "Confirm" })
  for (let i = 0; i < 3; i++) assert.ok(await w.press(use), "a confirmation always asks")
})

test("an answer to a prompt of the Mac itself is asked about each time, whatever was allowed, and one that isn't shown is refused", async t => {
  const w = world(t), { use } = await w.job(), id = w.store.list("job")[0]!.id, job = w.floor.job(id)!
  const signal = new AbortController().signal, title = "Should I press “Open”?"
  job.eased = new Set(["com.apple.coreservices.uiagent"])
  const seen = new Set<string>()
  const question = (kind = "yes") => w.store.list("question").find(one => one.kind === kind && !seen.has(one.id))
  const point = async (at: [number, number] = [250, 170]) => {
    await use("look", { picture: true }, signal)
    let over = false
    const going = use("point", { x: at[0], y: at[1], say: "Opening it", ordinary: true }, signal).finally(() => { over = true })
    return { going, waits: (kind?: string) => w.quiet(() => over || !!question(kind)) }
  }
  const answer = async (yes: boolean, kind?: string) => {
    const one = question(kind)!
    seen.add(one.id)
    await w.jobs.handlers.answer({ question: one.id, yes })
  }

  for (let times = 1; times <= 4; times++) {
    const { going, waits } = await point()
    await waits()
    assert.equal(question()!.title, title)
    assert.equal(question()!.ahead, undefined)
    assert.ok(question()!.lines.some(line => line.startsWith("Your Mac says: “")))
    assert.equal(w.pressed.length, times - 1, "not before the yes")
    await answer(true)
    await going
    assert.equal(w.pressed.length, times)
  }
  assert.ok(w.why(id).some(line => line.includes("Pressing “Open” in a prompt from your Mac")))
  const decided = w.floor.record.entries(id).flatMap(({ event: { body } }) => body.kind === "action.decided" && body.outcome === "ask" ? [body.reason] : [])
  assert.deepEqual(decided, Array(4).fill("needs_yes"), "the gate was told that it always asks")
  assert.deepEqual(didOf({ record: w.floor.record, private: w.store }, id), [], "no recipe replays a yes to a prompt")

  /** Only a plain press of a button gets as far as a question. */
  const refusedAs = async (tool: string, details: object) => {
    await use("look", { picture: true }, signal)
    let over = false
    const going = use(tool, details, signal).finally(() => { over = true })
    await w.quiet(() => over || !!question())
    assert.equal(question(), undefined, `${tool} ${JSON.stringify(details)}`)
    assert.equal((await going).words.split("\n")[0], answers.promptPress, `${tool} ${JSON.stringify(details)}`)
  }
  await refusedAs("drag", { from_x: 250, from_y: 170, to_x: 260, to_y: 175, say: "Moving it" })
  await refusedAs("drag", { from_x: 250, from_y: 400, to_x: 250, to_y: 170, say: "Moving it" })
  await refusedAs("point", { x: 250, y: 170, double: true, say: "Opening it" })
  await refusedAs("point", { x: 250, y: 170, right: true, say: "Opening it" })
  w.mac.field = true
  await refusedAs("point", { x: 120, y: 170, say: "Opening it" })
  w.mac.field = false
  assert.equal(w.pressed.length, 4)

  const changed = await point()
  await changed.waits()
  w.mac.says = "Allow it to use your files?"
  await answer(true)
  await changed.waits()
  assert.equal(w.pressed.length, 4, "what was agreed to isn't there any more")
  assert.ok(question()!.lines.some(line => line.includes("use your files")), "so it asks again")
  await answer(false)
  await changed.going

  w.mac.prompt = "shut"
  const shut = await (await point()).going
  assert.ok(shut.words.includes(answers.private))
  assert.equal(question(), undefined)
  assert.equal(w.pressed.length, 4)

  Object.assign(w.mac, { prompt: "open", says: "Are you sure?", over: [{ app: "CoreServicesUIAgent", title: "", system: true, at: [100, 100, 200, 100], words: ["Are you sure?"], window: 9 }] })
  job.kept.room = "r"
  job.spot = [0.1, 0.1, 0.1, 0.1] as never
  w.floor.group = () => ({ stopped: () => undefined }) as never
  const inOneWindow = async () => {
    await use("look", {}, signal)
    job.pictured = { window: 1, scale: 1 }
    let over = false
    const going = use("point", { x: 250, y: 170, say: "Opening it" }, signal).finally(() => { over = true })
    await w.quiet(() => over || !!question("room"))
    return going
  }
  const going = inOneWindow()
  await w.quiet(() => !!question("room"))
  assert.equal(question("room")!.title, title)
  assert.equal(question("room")!.lines[0], "A prompt from your Mac")
  await answer(false, "room")
  await going

  await use("look", {}, signal)
  const finger = await w.jobs.act(id, { act: "point", at: [150, 170], touch: { id: "t1", grant: "g1" } }, signal)
  assert.equal(finger.words, answers.private, "a guest's finger never answers a prompt")

  delete w.mac.over![0]!.window
  assert.ok((await inOneWindow()).words.includes(answers.private))
  assert.equal(question("room"), undefined)
  assert.equal(w.pressed.length, 4)
  await w.jobs.handlers.stop({ job: id })
})

const field = (mark: string, name: string, value: string) => ({ mark, role: "field" as const, name, value, at: [10, 100, 400, 20] as [number, number, number, number], after: 0 })

test("a message a promise was allowed goes without asking once each time, to that person only, and never with money or where messages are off", async t => {
  const w = world(t), { id, run } = await w.promise()
  const to = (name: string) => w.fields.splice(0, w.fields.length, field("2", "To", name), field("3", "Message", "The price is $162"))
  const allowed = "Always allow messages to Sam Lee for this promise"
  Object.assign(w.page, { name: "Send", drawn: "Send" })
  to("Sam Lee")

  let use = await run()
  assert.deepEqual(await w.press(use, true), { ahead: allowed })
  assert.deepEqual(w.store.get("job", id)!.sends!.map(one => one.name), ["Sam Lee"])
  assert.ok(await w.press(use), "a second one in the same run is asked about")

  use = await run()
  assert.deepEqual(await w.press(use), { ahead: allowed }, "nor does another run before the next time send it")
  w.at(T + DAY)
  use = await run()
  assert.equal(await w.press(use), undefined, "the next time sends it")
  assert.deepEqual(await w.press(use), { ahead: allowed }, "once")
  assert.equal(w.store.get("job", id)!.sends![0]!.until, T + 2 * DAY, "kept, so that a restart knows it too")

  w.at(T + 2 * DAY)
  use = await run()
  to("Kit Ray")
  assert.ok(await w.press(use), "somebody else is asked about")
  to("Sam Lee")
  Object.assign(w.page, { name: "Pay $12.00", drawn: "Pay $12.00", words: ["Total $12.00"] })
  assert.ok(await w.press(use), "what pays is asked about")
  Object.assign(w.page, { name: "Send", drawn: "Send", words: ["Level 1-1"] })
  w.fields.push(field("4", "Bcc", "Kit Ray"))
  assert.ok(await w.press(use), "so is a hidden copy")
  to("Sam Lee")
  assert.equal(await w.press(use), undefined, "none of those used up that time's one")

  w.at(T + 3 * DAY)
  use = await run()
  w.floor.job(id)!.kept.circle = "family"
  assert.ok((await w.press(use))?.ahead !== allowed, "a room's promise has no such allowance")
  delete w.floor.job(id)!.kept.circle
  delete w.floor.job(id)!.kept.sends
  assert.ok(await w.press(use), "forgotten, it asks again")
})

test("an extra look at the end date doesn't send the day's message again", async t => {
  const w = world(t), { id, run } = await w.promise(), friday = new Date(2026, 11, 4)
  w.store.put("promise", id, { every: { each: "day", minute: 540 } } as never, id)
  Object.assign(w.page, { name: "Send", drawn: "Send" })
  w.fields.push(field("2", "To", "Sam Lee"), field("3", "Message", "Good morning"))
  await w.press(await run(), true)
  w.at(friday.setHours(9, 2))
  assert.equal(await w.press(await run()), undefined)
  w.at(friday.setHours(23, 59))
  assert.ok(await w.press(await run()))
  w.at(new Date(2026, 11, 5, 9, 0).getTime())
  assert.equal(await w.press(await run()), undefined, "and a time a little earlier in the day than the last isn't held back")
})

test("a promise that waits for a yes lets another job have the desktop, and presses once it has it back", async t => {
  const w = world(t), first = await w.promise()
  Object.assign(w.page, { name: "Send", drawn: "Send" })
  w.fields.push(field("2", "To", "Sam Lee"))
  const use = await first.run(), signal = new AbortController().signal
  const going = use("look", {}, signal).then(() => use("press", { number: 1, say: "Sending" }, signal))
  await w.quiet(() => !!w.asked())
  const question = w.asked()!
  const other = await w.promise()
  await other.run()
  await w.quiet(() => !!w.store.get("job", other.id)!.desktop)
  assert.equal(w.store.get("job", other.id)!.desktop, true)

  await w.jobs.handlers.answer({ question: question.id, yes: true })
  for (let i = 0; i < 50; i++) await new Promise(setImmediate)
  assert.deepEqual(w.pressed, [], "not while the other has it")
  w.jobs.sleep(other.id, "Waiting")
  await going
  assert.deepEqual(w.pressed, ["Send"])
})

test("a chat has no field that says whom it is to, so its own address tells it, and nothing less does", async t => {
  const w = world(t), { run } = await w.promise(), allowed = "Always allow messages in this chat for this promise"
  Object.assign(w.page, { name: "Send", drawn: "Send", url: "https://chat.example/messages/t/100200300/" })
  w.fields.push({ ...field("2", "Message", "The price is $162"), many: true })
  let use = await run()
  assert.deepEqual(await w.press(use, true), { ahead: allowed })
  assert.ok(await w.press(use), "a second one in the same run is asked about")
  w.at(T + DAY)
  use = await run()
  assert.equal(await w.press(use), undefined, "the next time sends it")

  w.at(T + 2 * DAY)
  for (const url of ["https://chat.example/messages/t/100200301/", "https://chat.example/groups/100200300/", "https://chat.example/messages/", "https://other.example/messages/t/100200300/"]) {
    w.page.url = url
    use = await run()
    const asked = await w.press(use)
    assert.ok(asked, `${url} is asked about`)
    assert.equal(asked.ahead === allowed, url.includes("/t/"), `${url}: offered only where the address has a chat's number`)
  }
  const channel = (n: number) => { w.page.url = `https://chat.example/channels/900800700/${n}` }
  channel(100200300)
  assert.deepEqual(await w.press(await run(), true), { ahead: allowed })
  w.at(T + 4 * DAY)
  channel(100200301)
  assert.ok(await w.press(await run()), "another channel of the same server is another chat")
  channel(100200300)
  assert.equal(await w.press(await run()), undefined)
  w.page.url = "https://chat.example/messages/t/100200300/"
  w.fields.push({ ...field("3", "Message", "Another box"), many: true })
  use = await run()
  assert.ok((await w.press(use))?.ahead !== allowed, "two boxes with words in them may be two chats")
  w.fields[1]!.value = ""
  assert.ok((await w.press(use))?.ahead !== allowed, "and so may an empty one beside it")
})

test("taking over and handing back are told as steps, and the covers only once a covered look was taken", async t => {
  const w = world(t), { use } = await w.job(), job = w.store.list("job")[0]!.id
  const signal = new AbortController().signal
  await use("look", {}, signal)
  const told = () => w.store.list("step", job).filter(step => /^(You took over|Privacy covers)/.test(step.words)).map(step => `${step.who}: ${step.words}`)
  await w.jobs.handlers.take({ job })
  const first = "you: You took over. Pact stopped seeing your screen", then = "pact: Privacy covers went up. Pact can see your screen again"
  assert.deepEqual(told(), [first])
  await w.jobs.handlers.back({ job })
  assert.deepEqual(told(), [first], "not before Pact has looked")
  await use("look", {}, signal)
  await use("look", {}, signal)
  assert.deepEqual(told(), [first, then])
  const shown = w.why(job)
  assert.deepEqual(shown.slice(shown.indexOf("You took over")), ["You took over", "You handed back", "Privacy covers went up. Pact can see your screen again"])
  await w.jobs.handlers.stop({ job })
})

test("what only opens the place to book, sign in or reply goes by itself: when the AI says so and the whole window agrees", async t => {
  const w = world(t), { use } = await w.job(), words = ["Lily Hair", "Our services", "Haircuts and colour"]
  const field = (name: string, more: object) => ({ mark: "2", role: "field" as const, name, at: [10, 60, 60, 20] as [number, number, number, number], after: 1, ...more })
  const asks = { ahead: undefined }
  for (const name of ["Book now", "Sign in", "Reply", "Share"]) {
    Object.assign(w.page, { name, drawn: name, url: "https://salon.example/", words })
    w.fields.length = 0
    assert.equal(await w.press(use, false, true), undefined, `${name}: both say it only opens something`)
    assert.deepEqual(await w.press(use), asks, `${name}: the AI doesn't say so`)
    assert.deepEqual(await w.press(use, false, false), asks, `${name}: the AI says it acts`)
    w.fields.push(field("Your name", { value: "Ana" }))
    assert.deepEqual(await w.press(use, false, true), asks, `${name}: something is filled in, whatever the AI says`)
    w.fields[0] = field("Password", { secret: true })
    assert.deepEqual(await w.press(use, false, true), asks, `${name}: a private field is there`)
  }
  w.fields.length = 0
  Object.assign(w.page, { name: "Book now", drawn: "Book now", words: [...words, "Monday 10:00"] })
  assert.deepEqual(await w.press(use, false, true), asks, "a time is there")
  for (const name of ["Delete", "Remove", "Allow", "Continue with Google"]) {
    Object.assign(w.page, { name, drawn: name, words })
    assert.deepEqual(await w.press(use, false, true), asks, `${name} is always asked`)
  }
})

test("what a button did is remembered: one that only opened the calendar isn't asked about again, one that booked always is", async t => {
  const w = world(t), words = ["Lily Hair", "Open 9:00 to 17:00", "Haircuts from $40"]
  const field = (mark: string, name: string, role: "field" | "button") => ({ mark, role, name, at: [10, 60, 60, 20] as [number, number, number, number], after: 1 })
  const front = (more: object = {}) => { w.fields.length = 0; Object.assign(w.page, { name: "Book", drawn: "Book", url: "https://salon.example/", words, next: undefined, ...more }) }
  const calendar = () => { Object.assign(w.page, { name: "Tuesday", words: ["Pick a day"], url: "https://salon.example/calendar" }); w.fields.push(field("2", "Confirm booking", "button")) }
  const first = await w.job()
  front({ next: calendar })
  assert.ok(await w.press(first.use, false, true), "times and prices are there and nothing is known: it asks")
  assert.deepEqual(w.store.list("pressed").map(one => [one.name, one.where, one.did]), [["Book", "salon.example", "opens"]])
  const met = (job: string) => storeViews(openViews(), { record: w.record, private: w.store, files: { address: (file: string) => file } as never }).job(job)!
  assert.deepEqual([met(first.id).path!.map(one => [one.kind, one.how]), met(first.id).met![0]!.where], [[["button", "new"]], "salon.example"], "it is on that run's path, as something new")
  await first.end()

  const second = await w.job()
  front({ words: ["Lily Hair", "Open 10:00 to 16:00", "Haircuts from $45"], next: calendar })
  assert.equal(await w.press(second.use, false, true), undefined, "it is known to only open the calendar, whatever the prices are today")
  assert.deepEqual(met(second.id).path!.map(one => [one.kind, one.how]), [["button", "given"]], "the next run used it")
  front({ next: calendar })
  assert.ok(await w.press(second.use, false, false), "never without the AI saying so too")
  front({ next: calendar })
  w.fields.push(field("3", "Choose Mia", "button"))
  assert.ok(await w.press(second.use, false, true), "the page looks different: it asks again")

  front({ url: "https://quick.example/", words: ["Quick Cuts", "Walk in any time"], next: () => Object.assign(w.page, { words: ["Booking confirmed"] }) })
  assert.equal(await w.press(second.use, false, true), undefined, "nothing on the page says it acts")
  front({ url: "https://quick.example/", words: ["Quick Cuts", "Walk in any time"] })
  assert.ok(await w.press(second.use, false, true), "but it booked at once, so from now on it is asked")

  w.store.put("learn", "learn", { on: false, removed: [] })
  front({ words: ["Lily Hair", "Open 9:00 to 17:00"] })
  assert.ok(await w.press(second.use, false, true), "with learning off nothing known is used")
})
