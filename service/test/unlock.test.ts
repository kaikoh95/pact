import assert from "node:assert/strict"
import { test } from "node:test"
import { openUnlock } from "../src/unlock.ts"

const PASSWORD = "made-up words"

function mac(answer: { did: true; how: "keys" } | { did: false; why: string } | "breaks", opens: boolean) {
  let locked = true, late = () => {}
  const listeners = new Set<() => void>(), given: unknown[] = []
  const { unlock } = openUnlock({
    hands: {
      ask: (async (what: string, details: unknown) => {
        given.push([what, details])
        if (answer === "breaks") throw new Error(PASSWORD)
        if (opens) queueMicrotask(() => { locked = false; for (const listen of listeners) listen() })
        else queueMicrotask(() => late())
        return answer
      }) as never,
    },
    locked: () => locked,
    onLocked: listen => (listeners.add(listen), () => void listeners.delete(listen)),
    later: (_, done) => ((late = done), () => { late = () => {} }),
  })
  return { unlock, given, listeners, open: () => { locked = false } }
}
const did = { did: true, how: "keys" } as const

test("the password goes to the Mac once, and the answer comes when it has opened", async () => {
  const one = mac(did, true)
  await one.unlock({ password: PASSWORD })
  assert.deepEqual(one.given, [["unlock", { password: PASSWORD }]])
  assert.equal(one.listeners.size, 0)
})

test("a Mac that stays locked is said to be, and can be tried again", async () => {
  const one = mac(did, false)
  await assert.rejects(one.unlock({ password: PASSWORD }), /still locked/)
  await assert.rejects(one.unlock({ password: PASSWORD }), /still locked/)
  assert.equal(one.listeners.size, 0)
})

test("no error holds the password, and two at once never mix", async () => {
  const broken = mac("breaks", false)
  const first = broken.unlock({ password: PASSWORD }), second = broken.unlock({ password: PASSWORD })
  await assert.rejects(second, /already/)
  await assert.rejects(first, (error: Error) => !String(error.message + error.stack + String(error.cause)).includes(PASSWORD))
})

test("nothing is typed into a Mac that is open", async () => {
  const one = mac(did, true)
  one.open()
  await one.unlock({ password: PASSWORD })
  assert.deepEqual(one.given, [])
  for (const password of ["", 5, undefined]) await assert.rejects(one.unlock({ password } as never), /password/)
})
