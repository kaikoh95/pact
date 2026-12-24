// The open models, for a Mac where Apple has nothing to hear a language with: macOS 15, and what Apple hasn't got.
// One is downloaded only after the person has said yes, with its size on the button. It is checked against the
// fingerprints below, and it hears in a process of its own, so that its memory goes back when the call ends.
import { fork, spawn, type ChildProcess } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs"
import { totalmem } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { Hearing } from "./contract.ts"
import type { FromVoice, ToVoice, Voice } from "./voice.ts"

const FROM = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/"
const MB = 1e6

export type Model = {
  id: "sense-voice" | "parakeet"
  name: string
  archive: string // at FROM
  folder: string // what the archive unpacks to
  bytes: number // to download
  memory: number // while a call is on
  languages: string[]
  /** What is inside and has to be exactly this. The SHA-256 of each is the plan's, taken from the first download. */
  files: { name: string; sha256?: string }[]
  licence: string
}

export const MODELS: Model[] = [
  {
    id: "sense-voice", name: "SenseVoice", archive: "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2",
    folder: "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17", bytes: 163 * MB, memory: 600 * MB,
    languages: ["zh", "yue", "ja", "ko"],
    files: [{ name: "model.int8.onnx", sha256: "c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51" }, { name: "tokens.txt" }],
    licence: "FunASR Model Open Source License",
  },
  {
    id: "parakeet", name: "Parakeet v3", archive: "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2",
    folder: "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8", bytes: 488 * MB, memory: 1200 * MB,
    // the 25 European languages it was made for
    languages: ["bg", "hr", "cs", "da", "nl", "en", "et", "fi", "fr", "de", "el", "hu", "it", "lv", "lt", "mt", "pl", "pt", "ro", "sk", "sl", "es", "sv", "ru", "uk"],
    files: [{ name: "encoder.int8.onnx", sha256: "269c3819b33395c9a85b68afa6378d76cb52ccb2f38cb9e657285c23e0a1ebe8" }, { name: "decoder.int8.onnx" }, { name: "joiner.int8.onnx" }, { name: "tokens.txt" }],
    licence: "CC BY 4.0",
  },
]

/** The open model that hears this language. Nothing: none that was tried does, such as for Indonesian. */
export const modelFor = (language: string): Model | undefined => MODELS.find(model => model.languages.includes(language))

/** Only GitHub is asked: the address the plan names, and the place its releases are kept at, which it sends on to. */
export function allowedHost(address: string): boolean {
  try {
    const { protocol, hostname } = new URL(address)
    return protocol === "https:" && (hostname === "github.com" || hostname.endsWith(".githubusercontent.com"))
  } catch { return false }
}

/** A download goes on where it stopped: what to ask for when this much is here already. */
export const rangeFrom = (have: number): Record<string, string> => (have > 0 ? { range: `bytes=${have}-` } : {})

/** What a Mac with little memory is told before it downloads: a model that takes more than an eighth of it says so. */
export const memoryNote = (model: Pick<Model, "memory">, total: number): number | undefined => (model.memory * 8 > total ? model.memory : undefined)

const NOT_FINISHED = "The download didn't finish. Nothing of it was kept. Try again."
const NO_ROOM = "Your disk is nearly full, so the download stopped. Nothing of it was kept."
const WRONG = "What came isn't the model Pact expected, so nothing of it was kept."
const LOST = "The download stopped. It goes on from there when you try again."

async function sha256(file: string): Promise<string> {
  const hash = createHash("sha256")
  for await (const piece of createReadStream(file)) hash.update(piece as Buffer)
  return hash.digest("hex")
}

type Hears = { samples(samples: Int16Array): void; end(stretch: number): void; again(stretches: number[]): void; close(): void }

export function openModels(o: {
  folder: string
  changed(): void
  fetch?: typeof fetch
  total?: number // this Mac's memory
  /** Unpacks an archive into a folder. Rejects if it can't all be read. */
  unpack?(archive: string, into: string): Promise<void>
}) {
  const get = o.fetch ?? fetch
  const loading = new Map<Model["id"], { done: number; stop: AbortController }>()
  const notes = new Map<Model["id"], string>()
  const running = new Set<ChildProcess>()
  const at = (model: Model) => join(o.folder, model.folder)
  const ready = (model: Model) => model.files.every(file => existsSync(join(at(model), file.name)))

  const unpack = o.unpack ?? ((archive, into) => new Promise<void>((done, fail) => {
    const tar = spawn("/usr/bin/tar", ["-xjf", archive, "-C", into], { stdio: "ignore" })
    tar.once("error", fail)
    tar.once("close", code => (code === 0 ? done() : fail(new Error("tar"))))
  }))

  /** Everything of a model that isn't whole goes: the archive, what was unpacked, and the model's own folder. */
  function nothingLeft(model: Model, part = true) {
    if (part) rmSync(join(o.folder, `${model.archive}.part`), { force: true })
    rmSync(join(o.folder, `${model.id}.unpacking`), { recursive: true, force: true })
    if (!ready(model)) rmSync(at(model), { recursive: true, force: true })
  }

  async function download(model: Model, stop: AbortSignal) {
    mkdirSync(o.folder, { recursive: true, mode: 0o700 })
    const part = join(o.folder, `${model.archive}.part`)
    let have = statSync(part, { throwIfNoEntry: false })?.size ?? 0
    const said = (done: number) => { loading.get(model.id)!.done = done; o.changed() }
    try {
      // Each address is looked at before it is asked: nothing goes to any other host.
      let address = FROM + model.archive, answer: Response | undefined
      for (let hops = 0; hops < 5; hops++) {
        if (!allowedHost(address)) throw new Error(WRONG)
        answer = await get(address, { headers: rangeFrom(have), redirect: "manual", signal: stop })
        const next = answer.status >= 300 && answer.status < 400 ? answer.headers.get("location") : null
        if (!next) break
        address = new URL(next, address).href
        answer = undefined
      }
      if (!answer || !answer.body || (answer.status !== 200 && answer.status !== 206)) throw new Error(LOST)
      if (answer.status === 200) have = 0 // it sends all of it again
      const total = have + Number(answer.headers.get("content-length") ?? model.bytes - have)
      const file = createWriteStream(part, { flags: have ? "a" : "w", mode: 0o600 })
      try {
        for await (const piece of answer.body as unknown as AsyncIterable<Uint8Array>) {
          if (!file.write(piece)) await new Promise<void>((done, fail) => { file.once("drain", done); file.once("error", fail) })
          have += piece.length
          said(Math.min(0.99, have / total))
        }
      } finally {
        await new Promise<void>(done => file.end(done))
      }
      if (have < total) throw new Error(LOST)
    } catch (error) {
      const full = (error as NodeJS.ErrnoException).code === "ENOSPC"
      if (full || (error as Error).message === WRONG) nothingLeft(model)
      throw new Error(full ? NO_ROOM : (error as Error).message === WRONG ? WRONG : LOST)
    }
    // All of it is here. A part missing in the middle shows when it is unpacked, and a wrong one by its fingerprint.
    const into = join(o.folder, `${model.id}.unpacking`)
    try {
      rmSync(into, { recursive: true, force: true })
      mkdirSync(into, { recursive: true, mode: 0o700 })
      await unpack(part, into)
      for (const file of model.files) {
        const path = join(into, model.folder, file.name)
        if (!existsSync(path)) throw new Error(NOT_FINISHED)
        if (file.sha256 && await sha256(path) !== file.sha256) throw new Error(WRONG)
      }
      rmSync(at(model), { recursive: true, force: true })
      renameSync(join(into, model.folder), at(model))
      nothingLeft(model)
    } catch (error) {
      nothingLeft(model)
      const message = (error as Error).message
      throw new Error((error as NodeJS.ErrnoException).code === "ENOSPC" ? NO_ROOM : message === WRONG ? WRONG : NOT_FINISHED)
    }
  }

  /** The model's own process, which hears samples and says their words. It ends with the call. */
  function run(model: Model, language: string, heard: (message: FromVoice) => void): Hears {
    const child = fork(fileURLToPath(new URL("./models-run.ts", import.meta.url)), [model.id, at(model), language], { serialization: "advanced", stdio: "ignore" })
    running.add(child)
    let gone = false
    child.on("message", message => { if (!gone) heard(message as FromVoice) })
    child.once("error", () => {})
    child.once("exit", () => {
      running.delete(child)
      if (!gone) heard({ failed: "Pact can't hear right now. You can type." })
    })
    const tell = (message: object) => { if (child.connected) child.send(message, () => {}) }
    return {
      samples: samples => tell({ samples }),
      end: stretch => tell({ end: stretch }),
      again: stretches => tell({ again: stretches }),
      close() { gone = true; if (child.connected) child.disconnect() }, // it goes when nobody talks to it
    }
  }

  return {
    /** What the open models hear, each with its size before anything is downloaded. */
    hears(): Hearing[] {
      return MODELS.flatMap(model => model.languages.map((language): Hearing => {
        const now = loading.get(model.id), note = notes.get(model.id), memory = memoryNote(model, o.total ?? totalmem())
        return {
          language, by: "pact", bytes: model.bytes, state: ready(model) ? "ready" : now ? "downloading" : "download",
          ...(now && { done: now.done }), ...(memory !== undefined && { memory }), ...(note !== undefined && !now && !ready(model) && { note }),
        }
      }))
    },
    /** Downloads the model for this language, only because the person asked. False: no open model hears it. */
    load(language: string): boolean {
      const model = modelFor(language)
      if (!model) return false
      if (ready(model) || loading.has(model.id)) return true
      const stop = new AbortController()
      loading.set(model.id, { done: 0, stop })
      notes.delete(model.id)
      void download(model, stop.signal).catch(error => notes.set(model.id, (error as Error).message)).finally(() => {
        loading.delete(model.id)
        o.changed()
      })
      return true
    },
    /**
     * The same ears and mouth, but with an open model for the hearing where `mac` says that the Mac has nothing for
     * the language and a model for it is here. PactVoice still decodes, speaks and records.
     */
    hearing(open: (listener: { heard(message: FromVoice): void; samples(voice: number, number: number, samples: Int16Array): void; packet(body: Uint8Array): void }) => Voice, mac: (language: string) => boolean) {
      return (listener: Parameters<typeof open>[0]): Voice => {
        let ears: Hears | undefined
        const voice = open({
          ...listener,
          samples(from, number, samples) {
            if (from === 0) ears?.samples(samples)
            listener.samples(from, number, samples)
          },
          heard(message) {
            // With a model listening, what PactVoice says about hearing isn't the call's: the Mac has no ears for it.
            if (ears && ("ready" in message || "draft" in message || "heard" in message || ("failed" in message && /hear/i.test(message.failed)))) return
            listener.heard(message)
          },
        })
        return {
          get pid() { return voice.pid },
          packet: voice.packet, hear: voice.hear,
          say(message: ToVoice) {
            if ("hear" in message) {
              const model = modelFor(message.hear)
              ears?.close()
              ears = model && ready(model) && !mac(message.hear) ? run(model, message.hear, listener.heard) : undefined
            }
            if (ears && "end" in message) return ears.end(message.end)
            if (ears && "again" in message) return ears.again(message.again)
            voice.say(message)
          },
          close() {
            ears?.close()
            return voice.close()
          },
        }
      }
    },
    close() {
      for (const one of loading.values()) one.stop.abort()
      for (const child of running) if (child.connected) child.disconnect()
    },
  }
}
export type Models = ReturnType<typeof openModels>
