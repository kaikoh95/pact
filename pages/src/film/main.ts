// Draws a job's one video, in a web view that nobody sees (mac/Sources/Voice/Filming.swift gives it what it asks for).
import { ALL_FORMATS, AudioSampleSink, CanvasSource, CustomSource, EncodedAudioPacketSource, EncodedPacketSink, Input, Mp4OutputFormat, Output, StreamTarget, type VideoSample, VideoSampleSink } from "mediabunny"
import type { FilmPlan } from "../../../service/src/filming.ts"
import { openStage, H, W } from "./stage.ts"

type Native = { postMessage(message: Record<string, unknown>): Promise<unknown> }
const native = (globalThis as unknown as { webkit: { messageHandlers: { film: Native } } }).webkit.messageHandlers.film
const say = (message: Record<string, unknown>) => native.postMessage(message)

const source = async (path: string) => {
  const size = Number(await (await fetch(path)).text())
  return size > 0 ? new Input({ formats: ALL_FORMATS, source: new CustomSource({ getSize: () => size, read: async (from, to) => new Uint8Array(await (await fetch(`${path}?from=${from}&to=${to}`)).arrayBuffer()) }) }) : undefined
}

const text64 = (bytes: Uint8Array) => {
  let text = ""
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}
const into = (name: string) => new StreamTarget(new WritableStream({ write: async ({ data, position }: { data: Uint8Array; position: number }) => void (await say({ write: name, at: position, data: text64(data) })) }), { chunked: true })

const LEVELS = 30
async function loudness(input: Input | undefined) {
  const track = await input?.getPrimaryAudioTrack(), levels: number[] = []
  if (!track) return () => 0
  let sum = 0, count = 0
  const each = track.sampleRate / LEVELS
  for await (const sample of new AudioSampleSink(track).samples()) {
    const heard = new Float32Array(sample.numberOfFrames)
    sample.copyTo(heard, { planeIndex: 0, format: "f32-planar" })
    sample.close()
    for (const one of heard) {
      sum += one * one
      if (++count >= each) {
        levels.push(Math.sqrt(sum / count))
        sum = count = 0
      }
    }
  }
  const top = Math.max(0.02, levels.toSorted((a, b) => a - b)[Math.floor(levels.length * 0.98)] ?? 0)
  const at = (i: number) => Math.min(1, ((levels[i - 1] ?? 0) + 2 * (levels[i] ?? 0) + (levels[i + 1] ?? 0)) / 4 / top)
  return (t: number) => { const f = t * LEVELS, i = Math.floor(f); return at(i) + (at(i + 1) - at(i)) * (f - i) }
}

/** The picture of a film at a moment. Asked for in order, each picture is unpacked once. */
async function openFilm(n: string) {
  const input = (await source(`/take/${n}`))!, track = (await input.getPrimaryVideoTrack())!
  const pictures = new VideoSampleSink(track).samples()
  let now: VideoSample | undefined, next = await pictures.next()
  return {
    shape: track.displayWidth / track.displayHeight,
    async at(t: number) {
      while (!next.done && (!now || next.value.timestamp <= t + 0.001)) {
        now?.close()
        now = next.value
        next = await pictures.next()
      }
      return now
    },
    async end() {
      now?.close()
      if (!next.done) next.value.close()
      await pictures.return(undefined)
      input.dispose()
    },
  }
}

async function make() {
  const plan = await (await fetch("/plan")).json() as FilmPlan
  const sound = await source("/sound"), level = await loudness(sound), stage = await openStage(plan, level)
  const small = new OffscreenCanvas(640, 400), copy = small.getContext("2d")!
  copy.imageSmoothingQuality = "high"
  const voice = await sound?.getPrimaryAudioTrack(), config = voice && (await voice.getDecoderConfig())!
  const outs = await Promise.all(([["full", stage.canvas, 2_500_000], ["small", small, 400_000]] as const).map(async ([name, canvas, bitrate]) => {
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: into(name) })
    const video = new CanvasSource(canvas, { codec: "avc", bitrate, keyFrameInterval: 2 }), audio = voice && new EncodedAudioPacketSource(voice.codec!)
    output.addVideoTrack(video)
    if (audio) output.addAudioTrack(audio)
    await output.start()
    return { output, video, audio }
  }))
  const packets = voice && new EncodedPacketSink(voice).packets()
  let packet = await packets?.next(), heard = false
  const soundUpTo = async (t: number) => {
    for (; packet && !packet.done && packet.value.timestamp <= t; packet = await packets!.next()) {
      const one = packet.value
      if (one.timestamp < 0 || one.timestamp >= plan.seconds) continue
      await Promise.all(outs.map(({ audio }) => audio!.add(one, heard ? undefined : { decoderConfig: config! })))
      heard = true
    }
  }

  const films = plan.scenes.filter((scene) => scene.what === "film")
  let open: { of: (typeof films)[number]; film: Awaited<ReturnType<typeof openFilm>> } | undefined
  let told = 0
  for (let t = 0; t < plan.seconds - 0.01; ) {
    // Before the first film its first picture is on the screen already, and after one its last stays there.
    const of = films.findLast((scene) => scene.at <= t + 0.001) ?? films[0]!
    if (open?.of !== of) {
      await open?.film.end()
      open = { of, film: await openFilm(of.file) }
    }
    const picture = await open.film.at(Math.max(0, Math.min(of.seconds, t - of.at)))
    const long = Math.min(stage.draw(t, picture, open.film.shape), plan.seconds - t)
    copy.drawImage(stage.canvas, 0, 0, W, H, 0, 0, 640, 400)
    await Promise.all(outs.map(({ video }) => video.add(t, long)))
    await soundUpTo(t)
    t += long
    if (t / plan.seconds - told >= 0.01) await say({ share: (told = Math.min(0.99, t / plan.seconds)) })
  }
  await open?.film.end()
  await soundUpTo(Infinity)
  for (const { output } of outs) await output.finalize()
  await say({ done: true })
}

make().catch((error: unknown) => say({ failed: error instanceof Error ? `${error.name}: ${error.message}` : "unknown" }))
