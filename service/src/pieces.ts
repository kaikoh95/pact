// Cuts a recording, an ordinary .mp4, into pieces that a browser can start from anywhere, without making the
// pictures again. A piece runs from one fresh picture to the next and plays by itself.
import {
  ALL_FORMATS, BufferTarget, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource, FilePathSource, Input, Mp4OutputFormat, Output,
  type EncodedPacket,
} from "mediabunny"

export type Pieces = {
  type: string // with the codecs, as a browser is asked whether it can play them
  seconds: number
  keys: number[] // where each piece starts
  piece(i: number): Promise<Uint8Array>
  first(i: number): Promise<Uint8Array> // the fresh picture a piece starts with, by itself, as the live picture sends them
  close(): void
}

// A browser can show what has arrived of a piece once one of these is whole, so a slow line starts sooner.
const FRAGMENT = 0.25

/** H.264 as it stands in an mp4, made to stand alone: with the two parts that say how to read it, and 4-byte marks. */
function alone(description: Uint8Array, data: Uint8Array): Uint8Array {
  const mark = Uint8Array.of(0, 0, 0, 1), out: Uint8Array[] = []
  let at = 5
  for (const mask of [31, 255]) {
    let count = description[at++]! & mask
    while (count--) {
      const size = description[at]! << 8 | description[at + 1]!
      out.push(mark, description.subarray(at + 2, at + 2 + size))
      at += 2 + size
    }
  }
  const view = new DataView(data.buffer, data.byteOffset)
  for (let k = 0; k + 4 <= data.length;) {
    const size = view.getUint32(k)
    if ((data[k + 4]! & 31) !== 6) out.push(mark, data.subarray(k + 4, k + 4 + size)) // 6: notes that nobody here reads
    k += 4 + size
  }
  return Buffer.concat(out)
}

export async function openPieces(file: string): Promise<Pieces> {
  const input = new Input({ formats: ALL_FORMATS, source: new FilePathSource(file) })
  try {
    const video = (await input.getPrimaryVideoTrack())!, audio = await input.getPrimaryAudioTrack()
    const pictures = new EncodedPacketSink(video), sounds = audio && new EncodedPacketSink(audio)
    const how = (await video.getDecoderConfig())!, howSound = audio && (await audio.getDecoderConfig())!
    const keys: number[] = []
    for (let p = await pictures.getFirstPacket(); p; p = await pictures.getNextKeyPacket(p)) if (p.type === "key") keys.push(p.timestamp)
    if (!keys.length) throw new Error("no picture to start at")
    const seconds = await input.computeDuration()

    return {
      type: `video/mp4; codecs="${[how.codec, howSound?.codec].filter(Boolean).join(",")}"`,
      seconds,
      keys,
      async first(i) {
        const picture = (await pictures.getKeyPacket(keys[i]!))!
        return alone(new Uint8Array(how.description as ArrayBuffer), picture.data)
      },
      async piece(i) {
        const from = keys[i]!, to = keys[i + 1] ?? Infinity
        const target = new BufferTarget()
        const out = new Output({ format: new Mp4OutputFormat({ fastStart: "fragmented", minimumFragmentDuration: FRAGMENT }), target })
        const seen = new EncodedVideoPacketSource(video.codec!), heard = audio && new EncodedAudioPacketSource(audio.codec!)
        out.addVideoTrack(seen)
        if (heard) out.addAudioTrack(heard)
        await out.start()

        // The sound of this stretch: from where the picture starts, and nothing from before the film itself.
        let sound: EncodedPacket | null = null
        if (sounds) {
          sound = await sounds.getPacket(from) ?? await sounds.getFirstPacket()
          while (sound && sound.timestamp < from) sound = await sounds.getNextPacket(sound)
        }
        let soundFirst = true
        const soundUpTo = async (until: number) => {
          while (sound && sound.timestamp < Math.min(to, until)) {
            await heard!.add(sound, soundFirst ? { decoderConfig: howSound! } : undefined)
            soundFirst = false
            sound = await sounds!.getNextPacket(sound)
          }
        }

        let first = true
        for (let p = await pictures.getKeyPacket(from); p && p.timestamp < to; p = await pictures.getNextPacket(p)) {
          await seen.add(p, first ? { decoderConfig: how } : undefined)
          first = false
          await soundUpTo(p.timestamp)
        }
        await soundUpTo(to)
        await out.finalize()
        return new Uint8Array(target.buffer!)
      },
      close: () => input.dispose(),
    }
  } catch (error) {
    input.dispose()
    throw error
  }
}
