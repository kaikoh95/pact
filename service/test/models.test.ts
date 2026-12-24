// The open models, for where Apple has nothing: which one hears a language, who is asked for it, and what is said
// before it is downloaded. Pure: nothing is downloaded and no model is run.
import assert from "node:assert/strict"
import { test } from "node:test"
import { allowedHost, memoryNote, modelFor, MODELS, rangeFrom } from "../src/models.ts"
import { heardBy } from "../src/voices.ts"

test("which open model hears a language, and that Indonesian has none", () => {
  for (const language of ["zh", "yue", "ja", "ko"]) assert.equal(modelFor(language)?.id, "sense-voice", language)
  for (const language of ["de", "fr", "en"]) assert.equal(modelFor(language)?.id, "parakeet", language)
  assert.equal(modelFor("id"), undefined)
  assert.equal(MODELS.find(model => model.id === "sense-voice")!.files[0]!.sha256, "c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51")
  assert.equal(MODELS.find(model => model.id === "parakeet")!.files[0]!.sha256, "269c3819b33395c9a85b68afa6378d76cb52ccb2f38cb9e657285c23e0a1ebe8")
})

test("nothing is asked of any other host, and a download goes on where it stopped", () => {
  assert.ok(allowedHost("https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/x.tar.bz2"))
  assert.ok(allowedHost("https://release-assets.githubusercontent.com/some/file"))
  for (const other of ["http://github.com/x", "https://github.com.example/x", "https://example.com/x", "https://evilgithubusercontent.com/x", "nothing"]) assert.ok(!allowedHost(other), other)
  assert.deepEqual(rangeFrom(0), {})
  assert.deepEqual(rangeFrom(1_000_000), { range: "bytes=1000000-" })
})

test("a Mac with 8 GB is told that Parakeet needs about 1.2 GB while calling", () => {
  const parakeet = MODELS.find(model => model.id === "parakeet")!, sense = MODELS.find(model => model.id === "sense-voice")!
  assert.equal(memoryNote(parakeet, 8e9), 1200e6)
  assert.equal(memoryNote(parakeet, 19e9), undefined)
  assert.equal(memoryNote(sense, 8e9), undefined)
})

test("Apple's ears come first, and an open model only where the Mac has nothing", () => {
  const mac = [{ language: "en", state: "ready" as const, by: "mac" as const }, { language: "zh", state: "none" as const, by: "mac" as const }]
  const open = [{ language: "en", state: "download" as const, by: "pact" as const }, { language: "zh", state: "download" as const, by: "pact" as const, bytes: 163e6 }, { language: "ko", state: "ready" as const, by: "pact" as const }]
  assert.deepEqual(heardBy(mac, open).map(one => `${one.language} ${one.by} ${one.state}`), ["en mac ready", "zh pact download", "ko pact ready"])
})
