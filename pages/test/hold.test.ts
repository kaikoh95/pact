import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { openSound } from "../src/sound/call.ts"

async function open(t: TestContext, hold?: boolean) {
  const track = { enabled: true, readyState: "live", muted: false, addEventListener() {}, stop() {} }
  const microphone = { getTracks: () => [track], getAudioTracks: () => [track] }
  const node = class { port = {}; connect() {} }
  const fakes: Record<string, unknown> = {
    navigator: { mediaDevices: { getUserMedia: async () => microphone } },
    AudioContext: class { state = "running"; audioWorklet = { addModule: async () => {} }; destination = {}; async resume() {} addEventListener() {} createMediaStreamSource() { return new node() } async close() {} },
    AudioWorkletNode: node,
    AudioEncoder: class { state = "configured"; configure() {} close() {} },
  }
  for (const [name, value] of Object.entries(fakes)) {
    const was = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => { if (was) Object.defineProperty(globalThis, name, was); else delete (globalThis as Record<string, unknown>)[name] })
  }
  const sound = openSound({ send() {}, loud() {}, ...(hold && { hold }) })
  await sound.start()
  return { sound, on: () => track.enabled }
}

test("with Hold to talk the microphone gives nothing from the start, and sound only while it is held and not muted", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { sound, on } = await open(t, true)
  assert.equal(on(), false)
  sound.talk(true)
  assert.equal(on(), true)
  sound.mute(true)
  assert.equal(on(), false)
  sound.mute(false)
  sound.talk(false)
  assert.equal(on(), true, "the last word still gets through")
  t.mock.timers.tick(250)
  assert.equal(on(), false)
})

test("without it the microphone is on until it is muted", async t => {
  const { sound, on } = await open(t)
  assert.equal(on(), true)
  sound.talk(false)
  assert.equal(on(), true)
  sound.mute(true)
  assert.equal(on(), false)
})
