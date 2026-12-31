import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import type { Handlers } from "../src/line.ts"
import { start } from "../src/main.ts"
import { onlyReal, ONLY_REAL } from "../src/only-real.ts"
import { openPrivate } from "../src/private.ts"
import { COMMANDS, PRACTICE } from "../src/reach.ts"

test("every command that names Practice is refused, and a real room reaches its own command", async () => {
  const reached: string[] = [], names = [...Object.keys(COMMANDS), "somethingNew"]
  const real = Object.fromEntries(names.map(name => [name, async () => { reached.push(name) }])) as Partial<Handlers>
  const commands = onlyReal(real, id => id === "old-job") as Record<string, (details: unknown) => Promise<unknown>>
  for (const name of names) {
    for (const details of [{ id: PRACTICE, leave: true }, { circle: PRACTICE }, { room: "practice-asked" }, { job: "practice-job" }, { circle: "family", from: PRACTICE }]) await assert.rejects(commands[name]!(details), { message: ONLY_REAL }, name)
    if (name !== "stop" && name !== "forget") await assert.rejects(commands[name]!({ job: "old-job" }), { message: ONLY_REAL }, name)
  }
  assert.deepEqual(reached, [])
  for (const name of names) await commands[name]!({ id: "family", room: "their-room", job: "their-job", words: PRACTICE })
  await commands.stop!({ job: "old-job" })
  await commands.forget!({ job: "old-job" })
  assert.deepEqual(reached, [...names, "stop", "forget"])
})

test("opening on the Practice room and job of 0.1.34 clears the room and stops the job, and leaves a real room alone", async t => {
  const home = mkdtempSync(join(tmpdir(), "pact-practice-"))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  mkdirSync(join(home, "practice"))
  let store = openPrivate(home)
  for (const [id, circle] of [["old-room", PRACTICE], ["real-room", "family"]] as const) {
    const terms = { circle, rule: { by: "all" }, opened: 1, join: 2, until: 2, members: ["me", "mo"].map(one => ({ id: one, devices: [], pact: { id: `${one}-pact`, key: "" } })) }
    store.put("room", id, { id, circle, me: "me", who: {}, chat: [], outbox: [] })
    store.put("entry", `${id}-1`, { got: 1, entry: { n: 1, at: 1, prev: "", hash: "", event: { log: id, nonce: id, by: { as: "person", id: "me", device: "mac" }, body: { kind: "room.opened", terms, gate: "" }, sig: "" } } } as never, id)
  }
  store.put("job", "old-job", { id: "old-job", title: "Lamps", line: "", wish: "Lamps", state: "waiting", control: "pact", resumes: false, plan: [], started: 1, circle: PRACTICE, room: "old-room" } as never, "old-job")
  store.close()
  await (await start({ home, brains: [] })).close()
  store = openPrivate(home)
  assert.deepEqual([store.get("job", "old-job")?.state, store.list("room").map(room => room.id), existsSync(join(home, "practice"))], ["stopped", ["real-room"], false])
  store.close()
})
