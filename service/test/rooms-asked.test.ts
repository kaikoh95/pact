import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { WebSocketServer } from "ws"
import limits from "../../limits.json" with { type: "json" }
import { readCircleWay } from "../../sealed/src/invite.ts"
import { b64, newKeys } from "../../sealed/src/seal.ts"
import { openCircles } from "../src/circles.ts"
import type { Look } from "../src/invites.ts"
import { openPrivate } from "../src/private.ts"

const TIE = "00000000-0000-4000-8000-000000000001", THEM = "a".repeat(64)

/** A meeting point that knows every code it is told of. */
async function world(t: TestContext) {
  const point = new WebSocketServer({ port: 0, host: "127.0.0.1" })
  point.on("connection", socket => {
    socket.send(JSON.stringify({ lines: [] }))
    socket.on("message", data => {
      const print = String(data).startsWith("{") && (JSON.parse(String(data)) as { once?: { print: string } }).once?.print
      if (print) socket.send(JSON.stringify({ once: print }))
    })
  })
  await new Promise(done => point.once("listening", done))
  const home = mkdtempSync(join(tmpdir(), "pact-rooms-")), store = openPrivate(home)
  const circles = openCircles({ home, at: `http://127.0.0.1:${(point.address() as { port: number }).port}`, private: store, now: () => Date.now() })
  t.after(() => {
    circles.close()
    store.close()
    for (const socket of point.clients) socket.terminate()
    point.close()
    rmSync(home, { recursive: true, force: true })
  })
  const pair = newKeys(), me = { secret: b64(pair.secret), public: b64(pair.public) }, left: (string | null)[] = []
  return {
    circles, me, left,
    room: async (name: string) => (await circles.handlers.newCircle!({ name, me: { name: "Mia", avatar: "fire" } })).circle,
    ask: (circle: string) => circles.invited.reserve({ circle, them: THEM, tie: TIE, to: "sam@example.com", name: "Sam" }),
    look: (way: boolean) => circles.invited.looked({ invitations: [], ties: [{ id: TIE, them: THEM, devices: [{ use: "circle", key: me.public, way, seen: 1 }] }] } satisfies Look, async (_them, _key, sealed) => { left.push(sealed); return true }),
  }
}

test("someone asked into several rooms is handed all of them in one message, and each room once", async t => {
  const w = await world(t), rooms: string[] = []
  for (const name of ["Hikers", "Bikers", "Family", "Not asked"]) rooms.push(await w.room(name))
  for (const circle of rooms.slice(0, 3)) w.ask(circle)
  await w.look(false)
  assert.equal(w.left.length, 1, "a second message to the key would take the place of the first")
  const got = readCircleWay(w.me, TIE, w.left[0]!)!
  for (const name of ["Hikers", "Bikers", "Family"]) assert.ok(got.circle.includes(name), got.circle)
  assert.ok(!got.circle.includes("Not asked"))
  assert.equal(new Set(got.codes).size, 3)
  await w.look(true)
  assert.equal(w.left.length, 1, "what was handed over isn't handed over again")
})

test("as many rooms as one invitation takes fit in the message that the place in between lets through", async t => {
  const w = await world(t)
  for (let i = 0; i < limits.room.perInvitation; i++) w.ask(await w.room(`${i} ${"🥾".repeat(50)}`))
  await w.look(false)
  assert.equal(readCircleWay(w.me, TIE, w.left[0]!)?.codes.length, limits.room.perInvitation)
  assert.ok(w.left[0]!.length <= 2048, `${w.left[0]!.length} letters`)
})
