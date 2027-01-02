// Stands in for PactVoice: a packet that begins with 1 is a voice, and what was said is always the same.
import { vowel } from "./vowel.ts"

const STEP = 320, SAID = 0, PACKET = 1, SAMPLES = 2
export const SAYS = "Find a brass lamp"

const send = (kind: number, body: Uint8Array) => {
  const head = Buffer.alloc(5)
  head.writeUInt32BE(1 + body.length)
  head[4] = kind
  process.stdout.write(Buffer.concat([head, body]))
}
const tell = (message: object) => send(SAID, Buffer.from(JSON.stringify(message)))

let kept = Buffer.alloc(0), at = 0
if (import.meta.main) process.stdin.on("end", () => process.exit()).on("data", (data: Buffer) => {
  kept = Buffer.concat([kept, data])
  while (kept.length >= 4 && kept.length >= 4 + kept.readUInt32BE(0)) {
    const end = 4 + kept.readUInt32BE(0), kind = kept[4], body = kept.subarray(5, end)
    kept = kept.subarray(end)
    if (kind === PACKET) {
      at = at + STEP > vowel.length ? 0 : at
      const sound = body[5] === 1 ? vowel.slice(at, at += STEP) : new Int16Array(STEP)
      send(SAMPLES, Buffer.concat([body.subarray(0, 5), new Uint8Array(sound.buffer)]))
    }
    if (kind !== SAID) continue
    const asked = JSON.parse(body.toString())
    if (asked.languages) tell({ voices: { hears: [{ language: "en", state: "ready" }], speaks: [{ language: "en", voice: "Ava", better: true }] } })
    if (asked.hear) tell({ ready: true })
    if (asked.end) tell({ heard: asked.end, words: SAYS })
    if (!asked.speak) continue
    send(PACKET, Uint8Array.of(0, 0, 0, 0, 0, 1))
    tell({ spoken: asked.speak })
  }
})
