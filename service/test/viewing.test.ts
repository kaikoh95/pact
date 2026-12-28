import assert from "node:assert/strict"
import test from "node:test"
import type { Hands } from "../src/hands.ts"
import type { Wire } from "../src/line.ts"
import { everything } from "../src/reach.ts"
import { bundle, unbundle, writePacket } from "../src/sound.ts"
import { macPicture, macSeen, openViewing, pictureFor, type Picture, type Who } from "../src/viewing.ts"

const still = {
  window: (): number | undefined => undefined, shared: (): number | undefined => undefined, desktop: () => false, narrow: () => false, locked: () => false, unlocking: () => false,
  onWindow: () => () => {}, onEnded: () => () => {}, onUnlocking: () => () => {}, onLocked: () => () => {}, onDesktop: () => () => {},
}

function world() {
  const told: { do: string; with: any }[] = [], shots: ((p: Buffer) => void)[] = []
  const hands = { here: true, onPicture: (l: (p: Buffer) => void) => (shots.push(l), () => {}), onHere: () => () => {}, async ask(what: string, details: unknown) { told.push({ do: what, with: details }) } } as unknown as Hands
  let window: number | undefined = 7
  const moved = new Set<(job: string, window: number) => void>(), ended = new Set<(job: string, outcome: never) => void>()
  const at = (job: string) => (job === "lamp" ? window : undefined)
  const jobs = { ...still, window: at, shared: at, desktop: (job: string) => job === "lamp" && window !== undefined, onWindow: (l: (job: string, window: number) => void) => (moved.add(l), () => void moved.delete(l)), onEnded: (l: (job: string, outcome: never) => void) => (ended.add(l), () => void ended.delete(l)) }
  const viewing = openViewing({ hands, jobs })
  const sent: Uint8Array[] = [], signals: string[] = []
  const wire = { behind: false, picture: (piece: Uint8Array) => void sent.push(piece), signal: (text: string) => void signals.push(text) } as unknown as Wire
  return {
    told, sent, signals, wire, viewing, moved, ended,
    last: (what: string) => told.filter((one) => one.do === what).at(-1)?.with,
    shoot(at = 7) {
      const picture = Buffer.alloc(100)
      picture[0] = 1
      picture.writeUInt32BE(at, 2)
      for (const listen of shots) listen(picture)
    },
    move(next: number | undefined) { window = next; for (const listen of moved) listen("lamp", next!) },
    end() { window = undefined; for (const listen of ended) listen("lamp", "done" as never) },
  }
}
const number = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }
const guest = { ...everything, whole: () => false }

test("who sees the whole screen and who the job's window", () => {
  const open = { desktop: true, narrow: false, window: true, locked: false, unlocking: false }, locked = { ...open, locked: true }, unlocking = { ...locked, unlocking: true }
  const none = { ...open, window: false }, queued = { ...open, desktop: false }, narrow = { ...open, narrow: true }
  const rows: [Who, Parameters<typeof pictureFor>[1], Picture, string][] = [
    ["you", open, "screen", "their own job, at the Mac's window or a browser of their own"],
    ["guest", open, "window", "a friend, or whoever gives a second yes"],
    ["shown", open, "screen", "a friend they show the whole screen for this visit"],
    ["you", locked, "window", "a locked Mac shows nobody its screen"],
    ["shown", locked, "window", "nor a friend who was shown it"],
    ["guest", locked, "window", "and a friend keeps the window"],
    ["you", unlocking, "lock", "unlocking it themself, they see the locked screen"],
    ["shown", unlocking, "window", "which no friend sees"],
    ["guest", unlocking, "window", "shown the screen or not"],
    ["you", none, "screen", "a job that has opened nothing yet is still about the screen"],
    ["guest", none, "nothing", "of which a friend sees nothing"],
    ["you", queued, "nothing", "a job that waits its turn: the screen is about another one"],
    ["shown", queued, "nothing", "for a friend too"],
    ["guest", queued, "window", "who keeps the window it worked in"],
    ["you", narrow, "window", "a part, and a shared job's, keep to one window"],
    ["you", { ...narrow, window: false }, "nothing", "and show nothing without it"],
    ["guest", narrow, "window", "for a friend too"],
    ["you", { ...unlocking, window: false }, "lock", "the locked screen needs no window"],
  ]
  for (const [who, at, picture, why] of rows) assert.equal(pictureFor(who, at), picture, why)
  assert.deepEqual([macPicture("you", false), macPicture("you", true), macPicture("shown", false), macPicture("guest", false)], ["screen", "lock", "nothing", "nothing"], "their Mac with no job is theirs alone")
})

test("the person's own picture is the whole screen, whichever window the job is at, and a friend's goes with the window", async () => {
  const w = world()
  const own = w.viewing(w.wire, everything)
  await own.live({ job: "lamp", on: true })
  assert.deepEqual([w.last("live").window, w.last("live").whole], [0, true])
  const asked = w.told.length
  w.move(9)
  assert.equal(w.told.filter(one => one.do === "live").length, w.told.slice(0, asked).filter(one => one.do === "live").length, "the screen is asked for once")
  own.close()
  const shown = w.viewing(w.wire, { ...everything, whole: () => true })
  await shown.live({ job: "lamp", on: true })
  assert.deepEqual([w.last("live").window, w.last("live").whole], [0, true], "a friend who is shown it")
  shown.close()
  const friend = w.viewing(w.wire, guest)
  await friend.live({ job: "lamp", on: true })
  assert.deepEqual([w.last("live").window, w.last("live").whole], [9, undefined])
  friend.close()
})

test("live on sends the pictures of the job's window, and off stops them", async () => {
  const w = world()
  const one = w.viewing(w.wire, guest)
  await one.live({ job: "lamp", on: true })
  assert.equal(w.last("live").window, 7)
  w.shoot()
  assert.equal(w.sent.length, 1)
  one.heard(number(1))
  await one.live({ job: "lamp", on: false })
  assert.equal(w.last("live").window, null)
  one.close()
})

test("a job with no window, or words that aren't the command's, are said plainly", async () => {
  const w = world()
  const one = w.viewing(w.wire, everything)
  await assert.rejects(one.live({ job: "other", on: true }), { message: "There is nothing of this job to see just now." })
  await assert.rejects(one.live({ job: 3 as never, on: true }), /couldn't use that/)
  assert.equal(w.told.length, 0)
})

test("it follows the job to another window with the numbers going on, and stops when the job ends or the line does", async () => {
  const w = world()
  const one = w.viewing(w.wire, guest)
  await one.live({ job: "lamp", on: true })
  w.shoot()
  w.move(9)
  assert.equal(w.last("live").window, 9)
  w.shoot(7)
  w.shoot(9)
  assert.deepEqual(w.sent.map((p) => new DataView(p.buffer, p.byteOffset).getUint32(1)), [1, 2], "nothing of the old window")
  w.end()
  assert.equal(w.last("live").window, null)
  await w.viewing(w.wire, guest).live({ job: "lamp", on: true }).catch(() => {})
  w.move(7)
  await one.live({ job: "lamp", on: true })
  one.close()
  assert.equal(w.last("live").window, null)
  assert.equal(w.moved.size, 0, "and nothing is left listening")
})

test("when there is nothing to show for a moment, the picture goes on by itself once there is", async () => {
  const w = world()
  const one = w.viewing(w.wire, guest)
  await one.live({ job: "lamp", on: true })
  w.move(undefined)
  w.shoot()
  assert.equal(w.sent.length, 0, "nothing meanwhile")
  w.move(7)
  assert.equal(w.last("live").window, 7)
  w.shoot()
  assert.equal(w.sent.length, 1)
  one.close()
})

test("whoever may no longer see it gets nothing more", async () => {
  const w = world()
  let may = true
  const one = w.viewing(w.wire, { ...guest, may: () => may })
  await one.live({ job: "lamp", on: true })
  may = false
  w.shoot()
  assert.equal(w.sent.length, 0)
  one.close()
})

test("asked whether it is there, it answers with nothing", async () => {
  const w = world()
  const one = w.viewing(w.wire, everything)
  await one.live({ job: "lamp", on: true })
  one.heard(Buffer.alloc(0))
  assert.deepEqual(w.sent.map((p) => p.length), [0])
  one.close()
})

const sound = (number: number) => writePacket({ voice: 0, number, opus: new Uint8Array([number, 1, 2]) })

test("sound goes to a window over its line, three to a message from a browser away, and what comes back is heard", () => {
  const w = world()
  const messages: Uint8Array[] = []
  const one = w.viewing({ ...w.wire, sound: (message: Uint8Array) => void messages.push(message), together: 3 } as Wire, everything)
  for (const n of [1, 2, 3]) one.speak(sound(n))
  assert.deepEqual(messages.map(unbundle), [[sound(1), sound(2), sound(3)]])
  const heard: Uint8Array[] = []
  one.listen(packet => heard.push(packet))
  one.sounded(bundle([sound(4), sound(5)]))
  one.sounded(new Uint8Array([9, 9]))
  assert.deepEqual(heard, [sound(4), sound(5)])
  one.close()
})
test("while a call is on the window's line is kept to a pace, with a picture or without, and let go after", async () => {
  const w = world()
  const spread: number[] = []
  const one = w.viewing({ ...w.wire, spread: (bits: number) => void spread.push(bits) } as Wire, everything)
  one.call(true)
  assert.equal(spread.at(-1), 600_000)
  await one.live({ job: "lamp", on: true })
  assert.equal(spread.at(-1), 600_000)
  await one.live({ job: "lamp", on: false })
  assert.equal(spread.at(-1), 600_000, "the call goes on")
  one.call(false)
  assert.equal(spread.at(-1), 0)
  one.close()
})

test("says when the picture of a number sent to this window was captured", async () => {
  const w = world()
  const one = w.viewing(w.wire, guest)
  await one.live({ job: "lamp", on: true })
  w.shoot()
  assert.equal(one.drawn(1), 0)
  assert.equal(one.drawn(2), undefined)
  assert.equal(one.drawn("1"), undefined)
  await one.live({ job: "lamp", on: false })
  assert.equal(one.drawn(1), undefined)
})

test("their Mac's whole screen with no job is for its person's own windows alone, and is the locked screen while it is locked", async () => {
  const { reachOf, YOUR_MAC } = await import("../src/reach.ts")
  const { openFingers } = await import("../src/fingers.ts")
  const w = world()
  let locked = false
  const lockings = new Set<() => void>()
  const jobs = { ...still, locked: () => locked, onLocked: (l: () => void) => (lockings.add(l), () => void lockings.delete(l)) }
  const hands = { here: true, onPicture: () => () => {}, onHere: () => () => {}, async ask(what: string, details: unknown) { w.told.push({ do: what, with: details }); return { did: true } } } as unknown as Hands
  const viewing = openViewing({ hands, jobs })
  const browser = (what: "mine" | "friend" | "second") => ({ id: "b", name: "A phone", what, here: true, seen: 0 })
  const friend = { ...everything, whole: () => true, may: (_: string, details: unknown) => (details as { job?: string }).job === "lamp" }
  for (const [who, reach] of [["a friend", friend], ["a friend without a visit", reachOf(browser("friend"))], ["a second yes", reachOf(browser("second"))]] as const) {
    await assert.rejects(viewing(w.wire, reach).live({ job: YOUR_MAC, on: true }), /Only you can see your Mac's whole screen/, who)
  }
  assert.equal(w.told.length, 0, "and the hands hear nothing of it")

  const mine = viewing(w.wire, reachOf(browser("mine")))
  await mine.live({ job: YOUR_MAC, on: true })
  assert.deepEqual([w.last("live").window, w.last("live").whole], [0, true])
  assert.ok(w.last("wake"), "a sleeping display is turned on")
  locked = true
  for (const listen of lockings) listen()
  assert.deepEqual([w.last("live").window, w.last("live").whole], [0, undefined], "locked: its locked screen, to unlock")
  mine.close()
  assert.equal(lockings.size, 0, "and nothing is left listening")

  const used: string[] = []
  const own = openFingers({ hands, jobs: { seen: () => macSeen(jobs, "you"), holds: job => job === YOUR_MAC, used: job => void used.push(job) } })
  await own.keys({ job: YOUR_MAC, words: "a" })
  assert.equal(w.told.at(-1)!.do, "unlock")
  locked = false
  await own.touch({ job: YOUR_MAC, picture: 1, finger: { tap: [0.5, 0.5] } }, 40)
  assert.deepEqual(w.told.at(-1), { do: "screen", with: { at: [0.5, 0.5], seen: 40 } })
  await assert.rejects(own.touch({ job: YOUR_MAC, picture: 1, finger: { tap: [0.5, 0.5] } }), /has changed there/, "a tap on a picture nobody knows of")
  assert.equal(used.length, 3, "each is their hand on the Mac, which a job waits for")
  const theirs = openFingers({ hands, jobs: { seen: () => macSeen(jobs, "guest"), holds: () => false } })
  await assert.rejects(theirs.touch({ job: YOUR_MAC, picture: 1, finger: { tap: [0.5, 0.5] } }), { message: "Take over first." })
  for (const command of ["live", "touch", "keys", "enter", "copy", "paste"] as const) {
    assert.ok(reachOf(browser("mine")).may(command, { job: YOUR_MAC }), command)
    assert.ok(!reachOf(browser("second")).may(command, { job: YOUR_MAC }) && !reachOf(browser("friend")).may(command, { job: YOUR_MAC }) && !friend.may(command, { job: YOUR_MAC }), command)
  }
})
