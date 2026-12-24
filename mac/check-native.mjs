// check-native.mjs <Resources>: run by the packed Node as it is signed. Each package with compiled parts that was
// packed is loaded from the app and does one small real thing, or the build stops: what macOS refuses to load, or a
// part left behind, would only show when somebody first needs it.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const resources = resolve(process.argv[2])
const require = createRequire(join(resources, "service/src/main.ts"))
const packed = name => existsSync(join(resources, "node_modules", name, "package.json"))
const done = []

if (packed("node-datachannel")) {
  // Imported as the service imports it: the app takes along only what that reads.
  const folder = join(resources, "node_modules/node-datachannel")
  const entry = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")).exports["."].import
  const { PeerConnection, cleanup } = await import(pathToFileURL(join(folder, entry)).href)
  // An offer of a line, from this Mac to nobody: it takes a key and a certificate of its own to write one.
  const peer = new PeerConnection("check", { iceServers: [], bindAddress: "127.0.0.1" })
  const offer = new Promise(done => peer.onLocalDescription(done))
  peer.createDataChannel("check")
  if (!(await offer).includes("fingerprint")) throw new Error("node-datachannel made no offer.")
  peer.close()
  cleanup()
  done.push("node-datachannel")
}

if (packed("sherpa-onnx-node")) {
  const sherpa = require("sherpa-onnx-node")
  const resampler = new sherpa.LinearResampler(48000, 16000)
  const out = resampler.flush(new Float32Array(4800))
  if (Math.abs(out.length - 1600) > 32) throw new Error("sherpa-onnx-node didn't resample.")
  const models = join(resources, "service/models")
  for (const model of existsSync(models) ? readdirSync(models).filter(name => name.includes("vad")) : []) {
    const detector = new sherpa.Vad({ sileroVad: { model: join(models, model), threshold: 0.5, windowSize: 512 }, sampleRate: 16000 }, 5)
    detector.acceptWaveform(new Float32Array(512))
    if (detector.isDetected()) throw new Error("The voice detector heard a voice in silence.")
  }
  done.push("sherpa-onnx-node")
}

console.log(`Compiled packages that load: ${done.join(", ") || "none packed"}`)
