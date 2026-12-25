import assert from "node:assert/strict"
import test from "node:test"
import { aiName } from "../src/ai-name.ts"
import { farWanted, whose } from "../src/far-tool.ts"
import { far } from "../src/far.ts"
import type { Between } from "../src/between.ts"
import { goesOut, lineFor, LINES } from "../src/share-rules.ts"

test("each of the ten lines comes from what the job is doing, and none holds a name or a price", () => {
  const working = { state: "working", line: "Comparing Lamp B at $31.00" }
  const cases: [Parameters<typeof lineFor>[0], Parameters<typeof lineFor>[1], string][] = [
    [working, [], "Reading"],
    [working, [{ act: "press", place: "a.example" }, { act: "scroll", place: "a.example" }], "Reading"],
    [working, [{ act: "press", place: "a.example" }, { act: "press", place: "b.example" }], "Comparing"],
    [working, [{ act: "press", place: "a.example" }, { act: "type", place: "b.example" }], "Filling something in"],
    [working, [{ act: "choose", place: "a.example" }], "Choosing"],
    [working, [{ act: "open", place: "a.example" }], "Opening something"],
    [{ state: "asking", line: "Waiting for 2 of 5" }, [], "Asking the group"],
    [{ state: "asking", line: "Pay $31.00?" }, [], "Waiting for a yes"],
    [{ state: "waiting", line: "Waiting for Sam" }, [], "Waiting"],
    [{ state: "yours", line: "Enter your card" }, [], "Yours now"],
    [{ state: "done", line: "Bought" }, [], "Resting"],
    [undefined, [], "Resting"],
  ]
  for (const [job, doing, line] of cases) assert.equal(lineFor(job, doing), line)
  assert.deepEqual(new Set(cases.map(one => one[2])), new Set(LINES), "all ten, and nothing else")
})

test("a window its owner uses goes out only if they keep it showing, and never while they type something private", () => {
  assert.equal(goesOut({ holds: false, keeps: false, typing: false }), true)
  assert.equal(goesOut({ holds: true, keeps: false, typing: false }), false)
  assert.equal(goesOut({ holds: true, keeps: true, typing: false }), true)
  assert.equal(goesOut({ holds: true, keeps: true, typing: true }), false)
})

test("a card names the AI in use, plain, or nothing", () => {
  assert.equal(aiName([{ name: "Codex", state: "ready" }, { name: " Claude\nCode ", state: "in use" }]), "Claude Code")
  assert.equal(aiName([{ name: "Codex", state: "signed out" }]), "")
  assert.equal(aiName([{ name: "x".repeat(80), state: "in use" }]).length, 60)
})

test("what a Pact asks of somebody else's window, and whose it is", () => {
  assert.deepEqual(farWanted({ do: "press", number: 4, say: "Going  on" }), { act: "press", on: 4, say: "Going on" })
  assert.deepEqual(farWanted({ do: "type", words: "brass", number: 2 }), { act: "type", words: "brass", on: 2 })
  assert.equal(farWanted({ do: "look" }), "look")
  assert.equal(farWanted({ do: "press" }), undefined)
  assert.equal(farWanted({ do: "open" }), undefined, "opening something there is its owner's")
  const two = [{ id: "ana", name: "Ana" }, { id: "chi", name: "Chi" }]
  assert.equal(whose(two, "ana "), "ana")
  assert.equal(whose([two[0]!], undefined), "ana")
  assert.match(whose(two, undefined), /Ana's and Chi's/)
  assert.match(whose([], "Ana"), /Nobody/)
})

test("told what to sign with, a touch is sent once more, signed for it", async () => {
  const sent: Between[] = []
  const line = far({
    mesh: { send: (_, m) => void sent.push(m) }, owner: "ana", room: "room1", as: "pact", later: () => () => {},
    sign: (signing, wanted, pact) => ({ touch: { signing, wanted, pact } } as never),
  })
  const acting = line.act({ act: "press", on: 3 })
  const first = sent[0] as { do: number; with: { signed?: unknown } }
  assert.equal(first.with.signed, undefined)
  line.heard({ did: first.do, got: { how: "not done", why: "refused", sign: { log: "job1", guest: "g1" } } })
  for (let turn = 0; turn < 5; turn++) await Promise.resolve()
  const second = sent[1] as { do: number; with: { signed?: unknown } }
  assert.deepEqual(second.with.signed, { touch: { signing: { log: "job1", guest: "g1" }, wanted: { act: "press", on: 3 }, pact: true } })
  line.heard({ did: second.do, got: { how: "done" } })
  assert.deepEqual(await acting, { how: "done" })
  assert.equal(sent.length, 2)
})
