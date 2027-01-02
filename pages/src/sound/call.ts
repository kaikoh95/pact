import { eachOnce, readPacket, writePacket } from "../../../service/src/sound.ts"

const troubles = {
  refused: "Pact isn't allowed to use your microphone. Allow it in your browser, or type instead.",
  none: "There's no microphone here. Type instead.",
  ended: "Your microphone stopped. Type instead.",
}

const RATE = 48_000
const LAST_WORD = 250 // ms
const LASTS = 20_000 // microseconds of sound in a packet
const opus = { codec: "opus", sampleRate: RATE, numberOfChannels: 1 }

type Voice = { decoder: AudioDecoder; newest: number; hushed: number }

export function openSound(o: {
  send(packet: Uint8Array): void
  loud(voice: number, level: number): void
  trouble?(words: string): void
  /** Hold to talk: the microphone gives nothing until `talk(true)`. */
  hold?: boolean
  taken?(on: boolean): void
}) {
  let context: AudioContext | undefined
  let mouth: AudioWorkletNode | undefined
  let microphone: MediaStream | undefined
  let encoder: AudioEncoder | undefined
  let number = 0
  let time = 0
  let before: Uint8Array | undefined
  let muted = false
  let talks = !o.hold
  let stopped = false
  let letsGo: ReturnType<typeof setTimeout> | undefined
  let rings: ReturnType<typeof setInterval> | undefined, ringing: GainNode | undefined
  const voices = new Map<number, Voice>()
  const fresh = eachOnce()

  const hears = () => microphone?.getAudioTracks().forEach(track => (track.enabled = !muted && talks))

  async function listen(context: AudioContext) {
    try {
      microphone = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
    } catch (error) {
      return o.trouble?.((error as Error).name === "NotFoundError" ? troubles.none : troubles.refused)
    }
    if (stopped) return microphone.getTracks().forEach(track => track.stop())
    hears()
    const track = microphone.getAudioTracks()[0]!
    track.addEventListener("ended", () => o.trouble?.(troubles.ended))
    track.addEventListener("mute", () => { if (!stopped) o.taken?.(true) })
    track.addEventListener("unmute", () => { if (!stopped) o.taken?.(false) })
    context.addEventListener("statechange", () => { if (!stopped && (context.state as string) === "interrupted") o.taken?.(true) })
    encoder = new AudioEncoder({
      error: () => o.trouble?.(troubles.ended),
      output(chunk) {
        const packet = new Uint8Array(chunk.byteLength)
        chunk.copyTo(packet)
        o.send(writePacket({ voice: 0, number: number++, opus: packet, ...(before && { before }) }))
        before = packet
      },
    })
    encoder.configure({ ...opus, bitrate: 24_000, latencyMode: "realtime", opus: { frameDuration: LASTS, application: "voip" } } as AudioEncoderConfig)
    const ear = new AudioWorkletNode(context, "pact-ear")
    ear.port.onmessage = ({ data }: MessageEvent<Float32Array<ArrayBuffer>>) => {
      if (encoder?.state !== "configured") return
      const sound = new AudioData({ format: "f32", sampleRate: RATE, numberOfFrames: data.length, numberOfChannels: 1, timestamp: time, data })
      time += LASTS
      encoder.encode(sound)
      sound.close()
    }
    context.createMediaStreamSource(microphone).connect(ear)
    ear.connect(context.destination) // it gives silence out, and is only run while it is connected
  }

  function voiceOf(id: number): Voice {
    let voice = voices.get(id)
    if (voice) return voice
    const decoder = new AudioDecoder({
      error: () => void voices.delete(id),
      output(sound) {
        const samples = new Float32Array(sound.numberOfFrames)
        sound.copyTo(samples, { planeIndex: 0, format: "f32-planar" })
        mouth?.port.postMessage({ voice: id, number: Math.round(sound.timestamp / LASTS), samples }, [samples.buffer])
        sound.close()
      },
    })
    decoder.configure(opus)
    voices.set(id, (voice = { decoder, newest: -1, hushed: -1 }))
    return voice
  }

  function decode(voice: Voice, number: number, packet: Uint8Array) {
    if (number <= voice.hushed) return
    voice.newest = Math.max(voice.newest, number)
    voice.decoder.decode(new EncodedAudioChunk({ type: "key", timestamp: number * LASTS, duration: LASTS, data: packet.slice() }))
  }

  function hush(id: number, upTo?: number) {
    const voice = voices.get(id)
    if (!voice) return
    voice.hushed = Math.max(voice.hushed, voice.newest, upTo ?? -1)
    mouth?.port.postMessage({ voice: id, hush: voice.hushed })
  }

  return {
    /** To be called from the tap on Call: Safari allows neither the microphone nor the sound without one. */
    async start(): Promise<void> {
      context = new AudioContext({ sampleRate: RATE, latencyHint: "interactive" })
      void context.resume()
      try {
        await Promise.all([context.audioWorklet.addModule(new URL("./ear.js", import.meta.url)), context.audioWorklet.addModule(new URL("./mouth.js", import.meta.url))])
      } catch (error) {
        if (!stopped) throw error
      }
      if (stopped) return
      mouth = new AudioWorkletNode(context, "pact-mouth", { outputChannelCount: [1] })
      mouth.port.onmessage = ({ data }: MessageEvent<{ voice: number; level: number }>) => o.loud(data.voice, data.level)
      mouth.connect(context.destination)
      await listen(context)
    },

    take(b: Uint8Array): void {
      const packet = mouth && readPacket(b)
      if (!packet) return
      if (!packet.opus.length) return hush(packet.voice, packet.number - 1)
      const voice = voiceOf(packet.voice)
      for (const [number, opus] of fresh(packet)) decode(voice, number, opus)
    },

    hush: (voice: number) => hush(voice),
    async resume(): Promise<boolean> {
      await context?.resume().catch(() => {})
      return !!context && context.state === "running" && (!microphone || microphone.getAudioTracks().some(track => track.readyState === "live" && !track.muted))
    },
    /** Two soft notes, again and again until the Mac answers. Only where the page may play sound already. */
    ring(on: boolean): void {
      clearInterval(rings)
      ringing?.gain.cancelScheduledValues(0)
      ringing?.gain.setTargetAtTime(0, context?.currentTime ?? 0, 0.02)
      ringing = undefined
      if (!on || stopped || context?.state !== "running") return
      const at = context, out = ringing = at.createGain()
      out.connect(at.destination)
      const notes = () => [587.33, 783.99].forEach((pitch, i) => {
        const from = at.currentTime + i * 0.16, note = at.createOscillator(), loud = at.createGain()
        note.frequency.value = pitch
        loud.gain.setValueAtTime(0, from)
        loud.gain.linearRampToValueAtTime(0.045, from + 0.02)
        loud.gain.exponentialRampToValueAtTime(0.0005, from + 0.42)
        note.connect(loud).connect(out)
        note.start(from)
        note.stop(from + 0.45)
      })
      notes()
      rings = setInterval(notes, 2200)
    },
    tone: () => mouth?.port.postMessage({ tone: true }),

    mute(on: boolean): void {
      muted = on
      hears()
    },

    talk(on: boolean): void {
      clearTimeout(letsGo)
      talks = on || !o.hold || talks
      hears()
      // People let go while they finish their last word.
      if (!on && o.hold) letsGo = setTimeout(() => { talks = false; hears() }, LAST_WORD)
    },

    stop(): void {
      stopped = true
      clearInterval(rings)
      microphone?.getTracks().forEach(track => track.stop())
      if (encoder?.state === "configured") encoder.close()
      encoder = undefined
      for (const voice of voices.values()) if (voice.decoder.state === "configured") voice.decoder.close()
      voices.clear()
      mouth = undefined
      void context?.close()
    },
  }
}
