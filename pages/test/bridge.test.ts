import assert from "node:assert/strict"
import test from "node:test"

test("telling the Mac app something gives nothing back, though WebKit answers with a promise", async () => {
  const told: unknown[] = []
  Object.assign(globalThis, { webkit: { messageHandlers: { pact: { postMessage: (message: unknown) => (told.push(message), Promise.resolve()) } } } })
  const { tell } = await import("../src/bridge.ts")
  assert.equal(tell({ at: "/settings" }), undefined)
  assert.deepEqual(told, [{ at: "/settings" }])
})
