// The group's yes, from end to end: a whole service for each person, with its own page, pretend hands and AI, and the
// meeting point between them in Cloudflare's local tool.
import assert from "node:assert/strict"
import { after, before, test, type TestContext } from "node:test"
import { startLocal, type Local } from "../../relay/test/local.ts"
import { pact, pretendHands, puppet, type Page } from "./scripted.ts"

let meeting: Local
before(async () => { meeting = await startLocal() })
after(async () => {
  await meeting?.stop()
  meeting?.remove()
})

export const SHOP = "https://shop.example/lamp"

/** These people, each on a Mac of their own, in one circle that the first started. */
export async function friends(t: TestContext, names: string[], pages: Record<string, () => Page> = {}) {
  const people = []
  for (const name of names) {
    const ai = puppet(), hands = pretendHands(pages)
    const it = await pact(t, { brains: [ai.brain], hands, portal: meeting.at, name: false })
    await it.window.ask("me", { name })
    await it.window.ask("limits", { currency: "USD", oneCents: 10_000, monthCents: 50_000 })
    people.push({ ...it, ai, name })
  }
  const [starter] = people
  const { circle } = await starter!.window.ask("newCircle", { name: "Friends", me: { name: names[0]!, avatar: "fire" } })
  const mine = () => starter!.window.view("circles", all => all.some(c => c.id === circle))
  await mine()
  const ids: Record<string, string> = {}
  for (const [i, who] of people.entries()) {
    if (!i) continue
    const { code } = await starter!.window.ask("invite", { circle })
    await who.window.ask("joinCircle", { code, me: { name: who.name, avatar: "fire" } })
    const asking = await starter!.window.view("circles", all => all[0]!.asks?.length)
    await starter!.window.ask("letIn", { circle, id: asking[0]!.asks![0]!.id, yes: true })
    for (const one of people.slice(0, i + 1)) await one.window.view("circles", all => all[0]?.people.length === i + 1)
  }
  for (const one of (await starter!.window.view("circles"))[0]!.people) ids[one.name] = one.id
  return { circle, people, ids }
}

/** The first of them opens a room with everyone, and everyone joins. */
export async function open(f: Awaited<ReturnType<typeof friends>>, rule: { by: "all" } | { by: "most" } | { by: "leader"; leader: string } = { by: "all" }) {
  const [opener, ...others] = f.people
  const { room } = await opener!.window.ask("openRoom", { circle: f.circle, words: "A lamp for the hall", people: others.map(p => f.ids[p.name]!), rule, minutes: 120 })
  for (const who of others) {
    await who.window.view(`room/${room}`)
    await who.window.ask("room", { id: room, join: true })
  }
  for (const who of f.people) await who.window.view(`room/${room}`, r => r.people.every(p => p.state === "in"))
  return room
}

test("a job asked for in a room is one's own, and the room's view shows it to nobody else", { timeout: 60_000 }, async t => {
  const f = await friends(t, ["Ana", "Ben"])
  const [ana, ben] = f.people
  const room = await open(f)
  await assert.rejects(ana!.window.ask("ask", { words: "Find a lamp", room: "no-such" }), /Join that room first/)
  const { job } = await ana!.window.ask("ask", { words: "Find a lamp", room })
  const view = await ana!.window.view(`room/${room}`, r => r.mine.jobs.length)
  assert.deepEqual([view.mine.jobs[0]!.id, view.mine.jobs[0]!.room], [job, room])
  assert.deepEqual((await ben!.window.view(`room/${room}`)).mine, { jobs: [], shares: {} })
  await ben!.window.ask("room", { id: room, leave: true })
  await assert.rejects(ben!.window.ask("ask", { words: "Find a lamp", room }), /Join that room first|over/)
})
