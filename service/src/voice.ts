// A frame is a u32 length of what follows, a u8 kind, and bytes. All numbers are big endian but the samples, which are
// in the Mac's own order. Kind 0 is JSON, a ToVoice or a FromVoice. Kinds 1 and 2 begin with whose voice (u8) and a
// number (u32): 1 is then one Opus packet of 20 ms, 2 is samples, 16 bits at 16,000 a second. Samples to be heard as
// they are go to PactVoice as kind 2 with nothing in front.

import { spawn, type ChildProcess } from "node:child_process"

export type Hearing = { language: string; state: "ready" | "download" | "downloading" | "none"; bytes?: number; done?: number }
export type Voices = { hears: Hearing[]; speaks: { language: string; voice: string | null; better: boolean }[] }

export type ToVoice =
  | { languages: true } | { load: string }
  | { hear: string } | { end: number } | { again: number[] }
  | { speak: number; words: string; language: string; speed: number; voice?: number } | { hush: true }
  | { record: string } | { recordEnd: true }
export type FromVoice =
  | { voices: Voices } | { loading: string; done: number } | { ready: true }
  | { draft: string } | { heard: number; words: string }
  | { speaking: number } | { spoken: number }
  | { recorded: { started: number; seconds: number; bytes: number } } | { failed: string }

const SAID = 0, PACKET = 1, SAMPLES = 2
export const CANT_HEAR = "Pact can't hear right now. You can type."

export type Voice = {
  readonly pid: number | undefined
  say(message: ToVoice): void
  packet(voice: number, number: number, opus: Uint8Array): void
  hear(samples: Int16Array): void
  close(): Promise<void>
}

type Listener = {
  program: string
  heard(message: FromVoice): void
  samples(voice: number, number: number, samples: Int16Array): void
  packet(body: Uint8Array): void
}

export function openVoice(o: Listener): Voice {
  let child: ChildProcess | undefined
  let closed = false, off = false
  const ends: number[] = []
  let language: string | undefined, asked = false, recording: { path: string; times: number } | undefined
  let speaking: Extract<ToVoice, { speak: number }> | undefined
  const stretches = new Set<number>()

  const frame = (kind: number, ...parts: Uint8Array[]) => {
    const head = Buffer.alloc(5)
    head.writeUInt32BE(1 + parts.reduce((all, part) => all + part.length, 0))
    head[4] = kind
    child?.stdin?.write(Buffer.concat([head, ...parts]))
  }
  const json = (message: ToVoice) => frame(SAID, Buffer.from(JSON.stringify(message)))

  const got = (kind: number, body: Buffer) => {
    if (kind === PACKET) return o.packet(body)
    // Copied, because 16 bit samples have to begin at an even place.
    if (kind === SAMPLES) return o.samples(body[0]!, body.readUInt32BE(1), new Int16Array(new Uint8Array(body.subarray(5)).buffer))
    const message = JSON.parse(body.toString()) as FromVoice
    if ("heard" in message) stretches.delete(message.heard)
    if ("spoken" in message && message.spoken === speaking?.speak) speaking = undefined
    if ("voices" in message) asked = false
    o.heard(message)
  }

  function start() {
    let kept: Buffer = Buffer.alloc(0)
    const one = child = spawn(o.program, [], { stdio: ["pipe", "pipe", "ignore"] })
    one.stdin!.on("error", () => {}) // it has gone; "close" says so
    one.stdout!.on("data", (data: Buffer) => {
      kept = Buffer.concat([kept, data])
      while (kept.length >= 4 && kept.length >= 4 + kept.readUInt32BE(0)) {
        const length = kept.readUInt32BE(0), body = kept.subarray(5, 4 + length), kind = kept[4]!
        kept = kept.subarray(4 + length)
        if (one === child) got(kind, body)
      }
    })
    one.on("error", () => {}) // it couldn't be started: "close" follows
    one.on("close", () => {
      if (one === child && !closed) ended()
    })
  }

  function ended() {
    child = undefined
    const now = performance.now()
    ends.push(now)
    while (ends[0]! < now - 60_000) ends.shift()
    // The sound of these was in the one that went, so their words can't be had any more.
    for (const number of stretches) o.heard({ heard: number, words: "" })
    stretches.clear()
    if (ends.length >= 3) {
      off = true
      return o.heard({ failed: CANT_HEAR })
    }
    start()
    if (asked) json({ languages: true })
    if (language) json({ hear: language })
    // A file can't be taken up again, so the rest of the call goes into one beside it.
    if (recording) json({ record: recording.path.replace(/(\.\w+)?$/, `-${++recording.times}$1`) })
    if (speaking) json(speaking)
  }

  start()
  return {
    get pid() { return child?.pid },
    say(message) {
      if (off || closed) return
      if ("hear" in message) language = message.hear
      if ("languages" in message) asked = true
      if ("speak" in message) speaking = message
      if ("hush" in message) speaking = undefined
      if ("end" in message) stretches.add(message.end)
      if ("record" in message) recording = { path: message.record, times: 1 }
      if ("recordEnd" in message) recording = undefined
      json(message)
    },
    packet(voice, number, opus) {
      const head = Buffer.alloc(5)
      head[0] = voice
      head.writeUInt32BE(number >>> 0, 1)
      frame(PACKET, head, opus)
    },
    hear(samples) {
      frame(SAMPLES, new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength))
    },
    close() {
      closed = true
      const one = child
      if (!one || one.exitCode !== null || one.signalCode !== null) return Promise.resolve()
      return new Promise(done => {
        const stuck = setTimeout(() => one.kill("SIGKILL"), 3000)
        one.once("close", () => { clearTimeout(stuck); child = undefined; done() })
        one.stdin!.end()
      })
    },
  }
}
