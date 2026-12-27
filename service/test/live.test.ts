import assert from "node:assert/strict"
import test from "node:test"
import type { Hands } from "../src/hands.ts"
import { HEAD, openLive } from "../src/live.ts"

function world(o: { size?: number; leaveOut?: (asked: number) => boolean } = {}) {
  let now = 0, owed = 0, asks = 0, fresh = true
  const told: { do: string; with: any }[] = [], shots: ((p: Buffer) => void)[] = [], ticks = new Set<() => void>(), later: [number, () => void][] = []
  const hands = {
    onPicture: (listen: (p: Buffer) => void) => (shots.push(listen), () => {}),
    onHere: () => () => {},
    async ask(what: string, details: any) {
      told.push({ do: what, with: details })
      if (what === "live") owed = 0
      if (what === "liveChange" && details.fresh) fresh = true
      if (what === "liveNext" && !o.leaveOut?.(++asks)) owed++
    },
  } as unknown as Hands
  const clock = {
    now: () => now, every: (_: number, tick: () => void) => (ticks.add(tick), () => void ticks.delete(tick)),
    after: (ms: number, done: () => void) => { const one: [number, () => void] = [now + Math.ceil(ms), done]; later.push(one); return () => { const at = later.indexOf(one); if (at >= 0) later.splice(at, 1) } },
  }
  function shoot(window = 7, bare = false) {
    if (!owed) return false
    owed--
    const picture = Buffer.alloc(14 + (o.size ?? 2000))
    picture[0] = fresh ? 1 : 0
    picture[1] = bare ? 1 : 0
    picture.writeUInt32BE(window, 2)
    picture.writeDoubleBE(now, 6)
    fresh = false
    for (const listen of shots) listen(picture)
    return true
  }
  function viewer(options: { there?: number; may?: () => boolean; behind?: () => boolean; window?: number; own?: boolean; spread?: (bits: number) => void; piece?: (length: number) => void } = {}) {
    const got: { n: number; flags: number; bytes: number; at: number; over: string }[] = [], moved: string[] = []
    const state = { deaf: false, pieces: 0 }
    const take = (over: string) => (piece: Uint8Array) => {
      const view = new DataView(piece.buffer, piece.byteOffset), flags = piece[0]!, n = view.getUint32(1)
      state.pieces++
      options.piece?.(piece.length)
      assert.ok(piece.length <= 32_768, `a piece of ${piece.length}`)
      if (got.at(-1)?.n !== n) got.push({ n, flags, bytes: 0, at: now, over })
      got.at(-1)!.bytes += piece.length - HEAD
      if (flags & 2 && !state.deaf) later.push([now + (options.there ?? 40), () => live.arrived(n)])
    }
    const live = openLive({ hands, window: options.window ?? 7, may: options.may ?? (() => true), ...(options.own && { own: true }), meeting: take("meeting"), ...(options.behind && { behind: options.behind }), ...(options.spread && { spread: options.spread }), moved: (way) => moved.push(way), ...clock })
    return { live, got, moved, state, direct: () => live.direct(take("direct")) }
  }
  function pass(ms: number, camera = true) {
    for (const end = now + ms; now < end; ) {
      now += 1
      for (let i = later.length - 1; i >= 0; i--) if (later[i]![0] <= now) later.splice(i, 1)[0]![1]()
      if (now % 50 === 0) for (const tick of ticks) tick()
      if (camera && now % 67 === 0) shoot()
    }
  }
  return { now: () => now, hands, told, viewer, pass, shoot, asked: (what: string) => told.filter((one) => one.do === what), owed: () => owed }
}

test("a picture goes out in pieces with its number and time, and no more are asked for than may be on their way", () => {
  const w = world({ size: 90_000 })
  const one = w.viewer()
  assert.deepEqual([w.told[0]!.do, w.told[0]!.with.window, w.told[0]!.with.longest], ["live", 7, 1280])
  assert.ok(w.told[0]!.with.blank.length > 20, "told what a private field is called")
  assert.ok(w.asked("liveNext").length >= 1 && w.asked("liveNext").length <= 2)
  w.shoot()
  assert.deepEqual([one.got[0]!.n, one.got[0]!.flags & 1, one.got[0]!.bytes, one.state.pieces], [1, 1, 90_000, 3])
  w.pass(2000)
  assert.ok(one.got.length > 20, `${one.got.length} in 2 s`)
  assert.deepEqual(one.got.map((p) => p.n), one.got.map((_, i) => i + 1))
})

test("a picture that was left out doesn't stop the line, over 1,000 pictures", () => {
  const w = world({ leaveOut: (asked) => asked % 9 === 0 })
  const one = w.viewer()
  w.pass(200_000)
  assert.ok(one.got.length >= 1000, `${one.got.length}`)
})

test("may() is asked before each picture, and once it says no, no byte leaves", () => {
  let yes = true, behind = false
  const w = world({ size: 90_000 })
  const one = w.viewer({ may: () => yes, behind: () => behind })
  w.pass(1000)
  behind = true
  w.pass(200)
  yes = false
  behind = false
  const before = one.state.pieces
  one.live.drained()
  w.pass(3000)
  assert.equal(one.state.pieces, before)
})

test("pieces wait here while the line is behind, and leave one after the other as it takes them", () => {
  let room = 0
  const w = world({ size: 90_000 })
  const one = w.viewer({ behind: () => room-- <= 0 })
  w.shoot()
  assert.equal(one.state.pieces, 0)
  room = 1
  one.live.drained()
  assert.equal(one.state.pieces, 1)
  room = 5
  one.live.drained()
  assert.equal(one.state.pieces, 3)
})

test("several browsers share one stream, at the slower one's pace but never under 5 a second", () => {
  const w = world()
  const quick = w.viewer(), slow = w.viewer({ there: 40 })
  assert.equal(w.asked("live").length, 1)
  w.pass(2000)
  assert.ok(quick.got.length > 20 && slow.got.length === quick.got.length)
  slow.state.deaf = true
  const had = quick.got.length, behind = slow.got.length
  w.pass(3000)
  assert.ok(quick.got.length - had >= 15, `${quick.got.length - had} in 3 s beside one that takes nothing`)
  assert.ok(slow.got.length - behind <= 7)
  slow.state.deaf = false
  const fresh = w.asked("liveChange").filter((one) => one.with.fresh).length, missed = slow.got.length
  slow.live.arrived(slow.got.at(-1)!.n)
  w.pass(1000)
  assert.ok(w.asked("liveChange").filter((one) => one.with.fresh).length > fresh, "a fresh one is asked for")
  assert.equal(slow.got[missed]!.flags & 1, 1, "and the first it gets again can be shown by itself")
})

test("it moves to the direct line and back without repeating or losing a number, and is back within 2 s of silence", () => {
  const w = world()
  const one = w.viewer()
  w.pass(1000)
  one.direct()
  w.pass(1000)
  one.state.deaf = true
  w.pass(2000)
  one.state.deaf = false
  w.pass(1000)
  assert.deepEqual(one.moved, ["direct", "meeting"])
  assert.deepEqual(one.got.map((p) => p.n), one.got.map((_, i) => i + 1))
  const overs = one.got.map((p) => p.over)
  assert.equal(overs.at(-1), "meeting")
  for (const at of [overs.indexOf("direct"), overs.lastIndexOf("direct") + 1]) assert.equal(one.got[at]!.flags & 1, 1, "the first on a line is a fresh one")
  const lastDirect = one.got[overs.lastIndexOf("direct")]!, firstBack = one.got[overs.lastIndexOf("direct") + 1]!
  assert.ok(firstBack.at - lastDirect.at <= 2000, `${firstBack.at - lastDirect.at} ms`)
})

test("the hands are told when nobody watches, and whoever watched last has its window", () => {
  const w = world()
  const one = w.viewer(), two = w.viewer({ window: 8 })
  assert.equal(w.asked("live").at(-1)!.with.window, 8)
  two.live.stop()
  assert.equal(w.asked("live").at(-1)!.with.window, 7)
  one.live.stop()
  assert.equal(w.asked("live").at(-1)!.with.window, null)
})

test("while a call is on, pictures go in pieces of 4 KB, spread out at 60% of what the line can carry, and go back after", () => {
  for (const way of ["direct", "meeting"] as const) {
    const w = world({ size: 20_000 })
    const spread: number[] = [], sizes: number[] = [], times: number[] = []
    let calling = false
    const one = w.viewer({ spread: bits => spread.push(bits), piece: length => { if (calling) { sizes.push(length); times.push(w.now()) } } })
    if (way === "direct") one.direct()
    w.pass(3000)
    const before = one.live.rate()
    calling = true
    one.live.calling(true)
    w.pass(4000)
    assert.ok(sizes.length > 20 && Math.max(...sizes) <= 4096, `${way}: ${sizes.length} pieces of up to ${Math.max(...sizes)}`)
    assert.ok(spread.at(-1)! > 0 && spread.at(-1)! <= before * 0.6 + 1, `${way}: spread at ${spread.at(-1)} of ${before}`)
    assert.ok(w.asked("liveChange").some(c => c.with.rate <= spread.at(-1)!), "the pictures are made small enough to fit")
    assert.ok(one.live.rate() <= before, "and the line isn't taken to carry more than before the call")
    if (way === "direct") {
      const apart = times.slice(1).map((at, i) => at - times[i]!)
      assert.ok(Math.min(...apart) >= Math.floor(4096 * 8000 / spread.at(-1)!) - 1, `pieces ${Math.min(...apart)} ms apart`)
    }
    calling = false
    one.live.calling(false)
    assert.equal(spread.at(-1), 0)
    sizes.length = 0
    const got = one.got.length
    w.pass(2000)
    assert.ok(one.got.length > got + 10, `${one.got.length - got} pictures in 2 s after the call`)
    one.live.stop()
  }
})

test("a picture taken for the person alone, with nothing covered, never reaches somebody who came while it was on its way", () => {
  const w = world(), mine = w.viewer({ own: true })
  assert.equal(w.asked("live").at(-1)!.with.over, true, "alone, nothing is covered")
  w.shoot(7, true)
  assert.equal(mine.got.length, 1)
  const guest = w.viewer()
  assert.equal(w.asked("live").at(-1)!.with.over, undefined, "with somebody else there, it is")
  w.shoot(7, true)
  assert.deepEqual([mine.got.length, guest.got.length], [1, 0])
  w.pass(1000)
  assert.ok(mine.got.length > 5 && guest.got.length > 5, "and both go on with what is covered")
  assert.equal(guest.got[0]!.flags & 1, 1)
})
