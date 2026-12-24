// Watch and Control in a room: three Macs of one test with lines inside it, a clock the test holds, and a made-up
// camera. No meeting point, no window, no real time.
import assert from "node:assert/strict"
import test from "node:test"
import type { Acted, Wanted } from "../src/act.ts"
import type { Between, Card } from "../src/between.ts"
import type { JobLine, Room } from "../src/contract.ts"
import type { From, Mesh } from "../src/mesh.ts"
import { LINES, openShares, type Shares } from "../src/shares.ts"

const CIRCLE = "friends", ROOM = "room1", HOUR = 3_600_000
type Mac = { id: string; shares: Shares; did: Wanted[]; pieces: Uint8Array[]; cams: { may(): boolean; meeting(piece: Uint8Array): void; stopped: boolean }[]; job: JobLine; holds: boolean; recording: boolean }

/** Ana, Ben and Chi in one room of one circle. What each Mac is told to do in its window is kept in `did`. */
function world() {
  let now = 1_000_000
  const timers: { at: number; done(): void; off: boolean }[] = []
  const later = (ms: number, done: () => void) => { const timer = { at: now + ms, done, off: false }; timers.push(timer); return () => { timer.off = true } }
  const names = ["Ana", "Ben", "Chi"], ids = names.map(name => name.toLowerCase())
  const ai: Record<string, string> = { ana: "", ben: "Claude Code", chi: "" }
  const state: Record<string, "asked" | "in" | "left"> = { ana: "in", ben: "in", chi: "in" }
  const gone = new Set<string>(), cut = new Set<string>() // out of the circle, and without a line
  let over = false
  const heard = new Map<string, Set<(from: From, m: Between) => void>>(), seen = new Map<string, Set<(from: From, b: Uint8Array) => void>>()
  const cards = (): Record<string, Card> => Object.fromEntries(ids.filter(id => !gone.has(id)).map((id, i) => [id, {
    circle: CIRCLE, member: id, v: 1, name: names[ids.indexOf(id)]!, avatar: "fire", pact: { id: `${id}-pact`, key: "", name: `${names[i]}'s Pact`, ai: ai[id]! }, macs: [{ id: `${id}-mac`, key: "", line: "", meet: "" }], phones: [],
  } satisfies Card]))
  const sent: { from: string; to: string; m: Between }[] = []
  const mesh = (me: string): Mesh => ({
    here: member => !cut.has(member) && !cut.has(me),
    open: () => () => {},
    send(member, m) {
      for (const to of member === "all" ? ids.filter(id => id !== me) : [member]) {
        if (cut.has(to) || cut.has(me)) continue
        sent.push({ from: me, to, m })
        for (const listen of [...heard.get(to) ?? []]) listen({ member: me, mac: `${me}-mac` }, JSON.parse(JSON.stringify(m)) as Between)
      }
    },
    pour: () => {},
    pictures(to, b) { if (!cut.has(to.member) && !cut.has(me)) for (const listen of [...seen.get(to.member) ?? []]) listen({ member: me, mac: `${me}-mac` }, b) },
    on(listen) { heard.set(me, (heard.get(me) ?? new Set()).add(listen)); return () => { heard.get(me)!.delete(listen) } },
    onPictures(listen) { seen.set(me, (seen.get(me) ?? new Set()).add(listen)); return () => { seen.get(me)!.delete(listen) } },
  })
  const macs: Record<string, Mac> = {}
  const room = (me: string): Room => ({
    id: ROOM, circle: CIRCLE, title: "A lamp", state: over || state[me] === "left" ? "over" : state[me] === "in" ? "in" : "asked", rule: { by: "all" }, opener: "ana", until: 1_000_000 + 2 * HOUR,
    people: ids.map((id, i) => ({ id, name: names[i]!, avatar: "fire" as const, pact: "", here: true, macs: 1, state: state[id]!, ...id === me && { you: true as const } })),
    steps: [], chat: [], mine: { jobs: [macs[me]!.job], shares: {} }, lists: [], shares: [], usedCents: 0,
  })
  for (const id of ids) {
    const it: Mac = { id, did: [], pieces: [], cams: [], holds: false, recording: false, shares: undefined!, job: { id: `${id}-job`, title: "Lamp", line: "Paying $83.50 at lamps.example", state: "working", started: 0, room: ROOM } }
    const meshOf = mesh(id)
    macs[id] = it
    it.shares = openShares({
      now: () => now, later,
      circles: { list: () => [{ id: CIRCLE }], of: () => { if (gone.has(id)) throw new Error("out"); return { me: id, mesh: meshOf, cards: cards() } }, onChange: () => () => {} },
      rooms: { list: () => [room(id)], onChange: () => () => {} },
      window: () => 7, holds: () => it.holds, recording: () => it.recording,
      live(watch) {
        const cam = { ...watch, stopped: false }
        it.cams.push(cam)
        return { arrived() {}, fresh() {}, to() {}, stop() { cam.stopped = true } }
      },
      async act(_job, wanted): Promise<Acted> {
        it.did.push(wanted)
        await Promise.resolve()
        return { how: "done", words: "Pressed.", sight: { secret: "what the window shows" } as never }
      },
      frame: async () => [1000, 500],
      changed: () => {},
    })
  }
  const [ana, ben, chi] = ids.map(id => macs[id]!)
  /** The camera of Ana's Mac takes a picture: it goes to whoever may have it. How many got through. */
  const picture = () => {
    let through = 0
    for (const cam of ana!.cams) if (!cam.stopped && cam.may()) { cam.meeting(new Uint8Array(20)); through++ }
    return through
  }
  const watching = (who: Mac) => who.shares.watch(ROOM, "ana", piece => who.pieces.push(piece))
  return {
    ana: ana!, ben: ben!, chi: chi!, ai, state, gone, cut, sent, picture, watching,
    on: (ms: number) => { now += ms; for (const timer of timers.splice(0)) { if (timer.off) continue; if (timer.at <= now) timer.done(); else timers.push(timer) } },
    close: () => { over = true },
    look: () => { for (const id of ids) macs[id]!.shares.look() },
    share: (person: string, what: { watch?: boolean; control?: boolean; minutes?: number }) => ana!.shares.handlers.share({ room: ROOM, person, ...what }),
  }
}
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

test("both switches are off until the owner turns one on, and Watch shows the window to that person only", async () => {
  const w = world()
  assert.deepEqual(Object.entries(w.ana.shares.view(ROOM)!.gave).map(([id, g]) => [id, g.watch, g.control]), [["ben", false, false], ["chi", false, false]])
  assert.equal(w.watching(w.ben), undefined, "nothing is shown, so there is nothing to ask for")
  await assert.rejects(w.ben.shares.handlers.reach({ room: ROOM, person: "ana", words: "hello" }), /can't use that window/)
  assert.equal(w.picture(), 0)

  await w.share("ben", { watch: true })
  assert.deepEqual(w.ben.shares.view(ROOM)!.got, { ana: { may: "watch", until: 1_000_000 + 2 * HOUR } })
  assert.deepEqual(w.chi.shares.view(ROOM)!.got, {})
  assert.ok(w.watching(w.ben))
  assert.equal(w.watching(w.chi), undefined)
  assert.equal(w.picture(), 1)
  assert.deepEqual([w.ben.pieces.length, w.chi.pieces.length], [1, 0])
  // watching is not using
  await assert.rejects(w.ben.shares.handlers.reach({ room: ROOM, person: "ana", words: "hello" }), /can't use that window/)
  assert.equal(w.ana.did.length, 0)
  // while the owner has the window themselves, nothing of it goes out
  w.ana.holds = true
  assert.equal(w.picture(), 0)
})

test("Control covers the person and their Pact, the sentence names their AI, and one hand has the window at a time", async () => {
  const w = world()
  assert.equal(w.ana.shares.view(ROOM)!.gave.ben!.says, "Ben and Ben’s Pact can click here. What this window shows then goes to Ben’s AI, Claude Code.")
  await w.share("ben", { control: true })
  await w.share("chi", { control: true })
  assert.deepEqual(w.ana.shares.view(ROOM)!.gave.ben, { watch: false, control: true, until: 1_000_000 + 2 * HOUR, says: w.ana.shares.view(ROOM)!.gave.ben!.says })
  assert.equal(w.ben.shares.view(ROOM)!.got.ana!.may, "control")

  // Ben, Ben's Pact and Chi at the same moment: exactly one has it
  const all = await Promise.all([
    w.ben.shares.handlers.reach({ room: ROOM, person: "ana", point: [0.5, 0.5] }).then(() => "done", (error: Error) => error.message),
    w.ben.shares.pact(ROOM, "ana")!.act({ act: "press", on: 3, say: "Next" }).then(acted => acted.how === "done" ? "done" : acted.words),
    w.chi.shares.handlers.reach({ room: ROOM, person: "ana", words: "hi" }).then(() => "done", (error: Error) => error.message),
  ])
  assert.deepEqual(all, ["done", "Ben is using it now.", "Ben is using it now."])
  assert.deepEqual(w.ana.did, [{ act: "point", at: [500, 250], say: "Ben: used the window" }])
  assert.deepEqual(w.ana.shares.view(ROOM)!.hand, { who: "ben", pact: false })

  // passing it on, and then his Pact: the owner reads whose hand it was, and only a Pact gets what the window shows
  await w.ben.shares.handlers.reach({ room: ROOM, person: "ana", pass: true })
  const acted = await w.ben.shares.pact(ROOM, "ana")!.act({ act: "press", on: 3, say: "Next" })
  assert.deepEqual([acted.how, acted.sight], ["done", { secret: "what the window shows" }])
  assert.equal(w.ana.did.at(-1)!.say, "Ben’s Pact: Next")
  assert.ok(!w.sent.some(one => one.to === "ben" && "did" in one.m && !!(one.m.got as Acted).sight && one !== w.sent.findLast(s => "did" in s.m)), "a person's own hand is sent no reading of the window")

  // a hand that does nothing loses its turn after five seconds
  w.on(5000)
  await w.chi.shares.handlers.reach({ room: ROOM, person: "ana", key: "Return" })
  assert.deepEqual(w.ana.shares.view(ROOM)!.hand, { who: "chi", pact: false })

  // the owner takes the window: nobody else's hand is in it from that moment
  w.ana.holds = true
  await assert.rejects(w.chi.shares.handlers.reach({ room: ROOM, person: "ana", key: "Return" }), /Ana is using it now/)
  w.look()
  assert.equal(w.ana.shares.view(ROOM)!.hand, undefined)
  w.ana.holds = false

  // Ben changes his AI: his Pact's hands stop until Ana has pressed Control again, with the new name before her
  w.ai.ben = "Codex"
  const before = w.ana.did.length
  assert.match((await w.ben.shares.pact(ROOM, "ana")!.act({ act: "press", on: 3 })).words!, /hasn't seen Ben's new AI/)
  assert.equal(w.ana.did.length, before)
  assert.equal(w.ana.shares.view(ROOM)!.gave.ben!.changed, "Codex")
  assert.match(w.ana.shares.view(ROOM)!.gave.ben!.says, /Codex/)
  await w.share("ben", { control: true })
  w.on(5000)
  assert.equal((await w.ben.shares.pact(ROOM, "ana")!.act({ act: "press", on: 3 })).how, "done")
})

test("it ends by time, End, the room closing, either leaving, removal from the circle and a lost line: no picture and no touch after", async () => {
  const ends: Record<string, (w: ReturnType<typeof world>) => unknown> = {
    "its time": w => w.on(10 * 60_000),
    End: w => w.share("ben", { watch: false, control: false }),
    "the room closing": w => w.close(),
    "Ben leaving": w => { w.state.ben = "left" },
    "Ana leaving": w => { w.state.ana = "left" },
    "removal from the circle": w => w.gone.add("ben"),
    "a lost line": w => w.cut.add("ben"),
  }
  for (const [name, end] of Object.entries(ends)) {
    const w = world()
    await w.share("ben", { watch: true, control: true, minutes: 10 })
    w.watching(w.ben)
    assert.equal(w.picture(), 1, name)
    await w.ben.shares.handlers.reach({ room: ROOM, person: "ana", words: "one" })
    const did = w.ana.did.length, got = w.ben.pieces.length
    await end(w)
    w.look()
    assert.equal(w.picture(), 0, `${name}: no picture`)
    assert.equal(w.ben.pieces.length, got, name)
    const far = w.ben.shares.pact(ROOM, "ana")
    if (far) void far.act({ act: "press", on: 1 })
    void w.ben.shares.handlers.reach({ room: ROOM, person: "ana", words: "two" }).catch(() => {})
    await settle()
    assert.equal(w.ana.did.length, did, `${name}: no touch`)
    assert.deepEqual(w.ana.shares.view(ROOM)?.gave.ben?.watch ?? false, false, name)
  }
})

test("Recording shows to all, and a room reads one of the ten lines unless the person lets their Pact's words through", () => {
  const w = world()
  w.ana.recording = true
  w.look()
  const seen = w.ben.shares.view(ROOM)!
  assert.deepEqual(seen.recording, ["ana"])
  assert.deepEqual(seen.signs.ana, { line: "Reading", mood: "working", recording: true })
  assert.ok((LINES as readonly string[]).includes(seen.signs.ana!.line))
  // nothing that left Ana's Mac holds her Pact's own words, with their price and place
  assert.ok(!JSON.stringify(w.sent).includes("83.50"))
  assert.ok(!JSON.stringify(w.sent).includes("lamps.example"))
  // her own page shows her own line, and the others' as they said
  assert.equal(w.ana.shares.view(ROOM)!.signs.ana!.line, "Paying $83.50 at lamps.example")
  assert.deepEqual(w.ana.shares.view(ROOM)!.recording, ["ana"])
  w.ana.recording = false
  w.look()
  assert.deepEqual(w.ben.shares.view(ROOM)!.recording, [])
})
