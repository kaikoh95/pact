// Films for tests, made from one short committed one (40 s, 10 pictures a second with a fresh one every 2 s, and sound)
// by copying its pictures and sound, without making them again.
import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import {
  ALL_FORMATS, BufferSource, BufferTarget, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource, FilePathSource, Input, Mp4OutputFormat, Output,
} from "mediabunny"

export const FILM = fileURLToPath(new URL("film.mp4", import.meta.url))

export async function remake(to: string, o: { seconds?: number; sound?: boolean; fragments?: boolean; times?: number; soundFrom?: number; soundUntil?: number } = {}) {
  const input = new Input({ formats: ALL_FORMATS, source: new FilePathSource(FILM) })
  const video = (await input.getPrimaryVideoTrack())!, audio = o.sound === false ? null : await input.getPrimaryAudioTrack()
  const target = new BufferTarget()
  const out = new Output({ format: new Mp4OutputFormat({ fastStart: o.fragments ? "fragmented" : "in-memory" }), target })
  const pictures = new EncodedVideoPacketSource(video.codec!), sounds = audio && new EncodedAudioPacketSource(audio.codec!)
  out.addVideoTrack(pictures)
  if (sounds) out.addAudioTrack(sounds)
  await out.start()
  const until = o.seconds ?? Infinity
  const config = (await video.getDecoderConfig())!, sound = audio && (await audio.getDecoderConfig())!
  const length = await input.computeDuration()
  let first = true, start = true
  for (let turn = 0; turn < (o.times ?? 1); turn++) {
    const at = turn * length
    for await (const packet of new EncodedPacketSink(video).packets()) {
      if (packet.timestamp >= until) break
      await pictures.add(packet.clone({ timestamp: packet.timestamp + at }), first ? { decoderConfig: config } : undefined)
      first = false
    }
    if (!audio) continue
    for await (const packet of new EncodedPacketSink(audio).packets()) {
      if (packet.timestamp >= Math.min(until, length, o.soundUntil ?? Infinity)) break
      if (packet.timestamp < 0) continue
      await sounds!.add(packet.clone({ timestamp: packet.timestamp + at + (o.soundFrom ?? 0) }), start ? { decoderConfig: sound! } : undefined)
      start = false
    }
  }
  await out.finalize()
  input.dispose()
  writeFileSync(to, new Uint8Array(target.buffer!))
  return to
}

/** As a crash leaves it: fragments, cut off in the middle of one. */
export async function cutOff(to: string) {
  await remake(to, { fragments: true })
  const whole = readFileSync(to)
  writeFileSync(to, whole.subarray(0, Math.round(whole.length * 0.6)))
  return to
}

/** What is in a piece, read back. */
export async function inside(bytes: Uint8Array) {
  const input = new Input({ formats: ALL_FORMATS, source: new BufferSource(bytes) })
  const video = (await input.getPrimaryVideoTrack())!, audio = await input.getPrimaryAudioTrack()
  const pictures: number[] = [], sounds: number[] = []
  for await (const packet of new EncodedPacketSink(video).packets()) pictures.push(packet.timestamp)
  if (audio) for await (const packet of new EncodedPacketSink(audio).packets()) sounds.push(packet.timestamp)
  return { pictures, sounds }
}
