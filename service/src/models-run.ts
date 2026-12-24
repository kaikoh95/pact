// An open model's own process: node models-run.ts <model> <folder> <language>. It is given the person's samples, 16 bits
// at 16,000 a second, and says the words of each stretch when it is ended, as PactVoice does. It decides nothing, and
// its memory goes back when the call ends and nobody talks to it any more.
import { createRequire } from "node:module"
import { join } from "node:path"

type Stream = { acceptWaveform(sound: { samples: Float32Array; sampleRate: number }): void }
type Recognizer = { createStream(): Stream; decode(stream: Stream): void; getResult(stream: Stream): { text: string } }

const [id, folder, language] = process.argv.slice(2) as [string, string, string]
const { OfflineRecognizer } = createRequire(import.meta.url)("sherpa-onnx-node") as { OfflineRecognizer: new (config: object) => Recognizer }
const tokens = join(folder, "tokens.txt")
const model = id === "sense-voice"
  ? { senseVoice: { model: join(folder, "model.int8.onnx"), language, useInverseTextNormalization: 1 } }
  : { transducer: { encoder: join(folder, "encoder.int8.onnx"), decoder: join(folder, "decoder.int8.onnx"), joiner: join(folder, "joiner.int8.onnx") }, modelType: "nemo_transducer" }
const recognizer = new OfflineRecognizer({ featConfig: { sampleRate: 16_000, featureDim: 80 }, modelConfig: { ...model, tokens, numThreads: 2, provider: "cpu", debug: 0 } })

const KEPT = 8 // stretches whose sound is kept, to be heard again as one
let now: Int16Array[] = [] // the stretch that is going on
const stretches = new Map<number, Int16Array[]>()

function words(pieces: Int16Array[]): string {
  const length = pieces.reduce((all, one) => all + one.length, 0)
  if (!length) return ""
  const samples = new Float32Array(length)
  let at = 0
  for (const piece of pieces) for (const sample of piece) samples[at++] = sample / 32768
  const stream = recognizer.createStream()
  stream.acceptWaveform({ samples, sampleRate: 16_000 })
  recognizer.decode(stream)
  return recognizer.getResult(stream).text.trim()
}

process.on("message", (message: { samples?: Int16Array; end?: number; again?: number[] }) => {
  if (message.samples) now.push(message.samples)
  else if (message.end !== undefined) {
    stretches.set(message.end, now)
    for (const old of stretches.keys()) if (stretches.size > KEPT) stretches.delete(old)
    process.send!({ heard: message.end, words: words(now) })
    now = []
  } else if (message.again?.length) {
    process.send!({ heard: message.again.at(-1)!, words: words(message.again.flatMap(stretch => stretches.get(stretch) ?? [])) })
  }
})
process.on("disconnect", () => process.exit(0))
process.send!({ ready: true })
