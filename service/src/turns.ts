import { createRequire } from "node:module"

export type Turn = { began: number } | { paused: number[] } | { done: number[] } | { nothing: number }

const RATE = 16_000
const FRAME = 512 // 32 ms, which is what the detector looks at
const VOICE = 0.1 // seconds of voice before it is one
const PAUSE = 0.3 // seconds of quiet for `paused`
const DONE = 1 // and for `done`

type Detector = {
  acceptWaveform(samples: Float32Array): void
  isDetected(): boolean
  isEmpty(): boolean
  pop(): void
  reset(): void
}
const { Vad } = createRequire(import.meta.url)("sherpa-onnx-node") as { Vad: new (config: object, keptSeconds: number) => Detector }

export function openTurns(o: { model: string; turn(t: Turn): void }) {
  const vad = new Vad({
    sileroVad: { model: o.model, threshold: 0.5, minSilenceDuration: PAUSE, minSpeechDuration: VOICE, windowSize: FRAME, maxSpeechDuration: 60 },
    sampleRate: RATE, numThreads: 1, provider: "cpu", debug: 0,
  }, 60)
  const frame = new Float32Array(FRAME)
  let filled = 0
  let stretch = 0
  let speaking = false
  let turn: number[] = []
  let quiet = 0
  let held: boolean | undefined
  let closed = false
  const heard = new Map<number, string>()
  let ended: number[] = []

  const empty = (ids: number[]) => ids.every(id => heard.get(id) === "")

  function finish() {
    const ids = turn
    if (speaking) o.turn({ paused: [...ids] })
    turn = []
    speaking = false
    if (empty(ids)) return o.turn({ nothing: ids.at(-1)! })
    ended = ids
    o.turn({ done: ids })
  }

  function look() {
    vad.acceptWaveform(frame)
    while (!vad.isEmpty()) vad.pop()
    const voice = vad.isDetected()
    if (voice && !speaking) {
      speaking = true
      turn.push(++stretch)
      for (const id of heard.keys()) if (!turn.includes(id) && !ended.includes(id)) heard.delete(id)
      o.turn({ began: stretch })
    } else if (!voice && speaking) {
      speaking = false
      quiet = PAUSE * RATE
      o.turn({ paused: [...turn] })
    } else if (!voice && turn.length) {
      quiet += FRAME
      if (held === undefined && quiet >= DONE * RATE) finish()
    }
  }

  return {
    hear(samples: Int16Array): void {
      if (closed || held === false) return
      for (const sample of samples) {
        frame[filled++] = sample / 32768
        if (filled < FRAME) continue
        filled = 0
        look()
      }
    },

    words(id: number, words: string): void {
      heard.set(id, words.trim())
      if (ended.includes(id) && empty(ended)) {
        const last = ended.at(-1)!
        ended = []
        o.turn({ nothing: last })
      }
    },

    press(down: boolean): void {
      if (closed || down === held) return
      held = down
      if (down) {
        vad.reset()
        filled = 0
        speaking = false
      } else if (turn.length) finish()
    },

    close(): void {
      closed = true
    },
  }
}
