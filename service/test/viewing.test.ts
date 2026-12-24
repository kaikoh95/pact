// One window's part in the live picture: what it asks for on its line, and what it is sent. Hands, jobs and line pretend.
import assert from "node:assert/strict"
import test from "node:test"
import type { Hands } from "../src/hands.ts"
import type { Wire } from "../src/line.ts"
import { everything } from "../src/reach.ts"
import { openViewing } from "../src/viewing.ts"

function world() {
  const told: { do: string; with: any }[] = [], shots: ((p: Buffer) => void)[] = []
  const hands = { here: true, onPicture: (l: (p: Buffer) => void) => (shots.push(l), () => {}), onHere: () => () => {}, async ask(what: string, details: unknown) { told.push({ do: what, with: details }) } } as unknown as Hands
  let window: number | undefined = 7
  const moved = new Set<(job: string, window: number) => void>(), ended = new Set<(job: string, outcome: never) => void>()
  const jobs = { window: (job: string) => (job === "lamp" ? window : undefined), onWindow: (l: (job: string, window: number) => void) => (moved.add(l), () => void moved.delete(l)), onEnded: (l: (job: string, outcome: never) => void) => (ended.add(l), () => void ended.delete(l)) }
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

test("live on sends the pictures of the job's window, and off stops them", async () => {
  const w = world()
  const one = w.viewing(w.wire, everything)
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
  await assert.rejects(one.live({ job: "other", on: true }), { message: "This job has no window open." })
  await assert.rejects(one.live({ job: 3 as never, on: true }), /couldn't use that/)
  assert.equal(w.told.length, 0)
})

test("it follows the job to another window with the numbers going on, and stops when the job ends or the line does", async () => {
  const w = world()
  const one = w.viewing(w.wire, everything)
  await one.live({ job: "lamp", on: true })
  w.shoot()
  w.move(9)
  assert.equal(w.last("live").window, 9)
  w.shoot(7)
  w.shoot(9)
  assert.deepEqual(w.sent.map((p) => new DataView(p.buffer, p.byteOffset).getUint32(1)), [1, 2], "nothing of the old window")
  w.end()
  assert.equal(w.last("live").window, null)
  await w.viewing(w.wire, everything).live({ job: "lamp", on: true }).catch(() => {})
  w.move(7)
  await one.live({ job: "lamp", on: true })
  one.close()
  assert.equal(w.last("live").window, null)
  assert.equal(w.moved.size, 0, "and nothing is left listening")
})

test("whoever may no longer see it gets nothing more", async () => {
  const w = world()
  let may = true
  const one = w.viewing(w.wire, { ...everything, may: () => may })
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

test("says when the picture of a number sent to this window was captured", async () => {
  const w = world()
  const one = w.viewing(w.wire, everything)
  await one.live({ job: "lamp", on: true })
  w.shoot()
  assert.equal(one.drawn(1), 0) // the stand-in's pictures carry no time
  assert.equal(one.drawn(2), undefined)
  assert.equal(one.drawn("1"), undefined)
  await one.live({ job: "lamp", on: false })
  assert.equal(one.drawn(1), undefined)
})
