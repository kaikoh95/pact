import Foundation
import Testing
@testable import Pact

@Suite(.timeLimit(.minutes(1)))
struct PackTests {
  let files = FileManager.default

  func write(_ folder: URL, _ path: String, _ contents: String = "") throws {
    let file = folder.appending(path: path)
    try files.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
    try contents.write(to: file, atomically: true, encoding: .utf8)
  }

  func pack(_ repo: URL, _ out: URL) throws -> Int32 {
    let pack = Process()
    pack.executableURL = StandIn.node
    pack.arguments = [OwnLineTests.repository.appending(path: "mac/pack.mjs").path, repo.path, out.path]
    pack.standardError = FileHandle.nullDevice
    try pack.run()
    pack.waitUntilExit()
    return pack.terminationStatus
  }

  func all(_ folder: URL) -> [String] {
    (files.subpaths(atPath: folder.path) ?? []).filter { path in
      var isFolder: ObjCBool = false
      return files.fileExists(atPath: folder.appending(path: path).path, isDirectory: &isFolder) && !isFolder.boolValue
    }.sorted()
  }

  /// A package asked for with require is brought along too, and so are the models, where there are any.
  @Test func takesWhatIsRequiredAndTheModels() throws {
    let repo = try repository(), out = repo.appending(path: "out")
    try write(repo, "service/src/turns.ts", """
      import { createRequire } from "node:module"
      const { Vad } = createRequire(import.meta.url)("compiled") as { Vad: unknown }
      const require = createRequire(import.meta.url)
      require("asked-for")
      """)
    for name in ["compiled", "asked-for"] { try write(repo, "node_modules/\(name)/package.json", #"{"name":"\#(name)"}"#) }
    try write(repo, "service/models/detector.onnx", "model")
    #expect(try pack(repo, out) == 0)
    let packed = all(out)
    #expect(packed.contains("node_modules/compiled/package.json") && packed.contains("node_modules/asked-for/package.json"))
    #expect(packed.contains("service/models/detector.onnx"))
  }

  func repository() throws -> URL {
    let repo = files.temporaryDirectory.appending(path: "pact-repo-\(UUID().uuidString)")
    try write(repo, "service/src/main.ts", """
      import { join } from "node:path"
      import {
        one,
      } from "@scope/used/part.js"
      import type { Gone } from "types-only"
      export * from "plain"
      const later = () => import("later")
      const words = `what they got from "the shop"`
      """)
    try write(repo, "service/src/main.test.ts")
    try write(repo, "engine/src/a.ts", #"import "./b.ts""#)
    try write(repo, "sealed/src/seal.ts")
    try write(repo, "pages/dist/index.html")
    try write(repo, "pages/dist/stage.html")
    try write(repo, "pages/dist/assets/app.js")
    try write(repo, "pages/dist/assets/app.js.map")
    // As pnpm lays them out: a link to a folder that has its own dependencies beside it.
    let store = "node_modules/.pnpm/used/node_modules"
    try write(repo, "\(store)/@scope/used/package.json", #"{"name":"@scope/used","dependencies":{"under":"1"},"devDependencies":{"tool":"1"}}"#)
    for path in ["part.js", "part.d.ts", "part.js.map", "src/part.ts", "test/part.test.js", "README.md", "LICENSE"] { try write(repo, "\(store)/@scope/used/\(path)") }
    try write(repo, "\(store)/under/package.json", #"{"name":"under"}"#)
    try write(repo, "\(store)/tool/package.json", #"{"name":"tool"}"#)
    try files.createDirectory(at: repo.appending(path: "node_modules/@scope"), withIntermediateDirectories: true)
    try files.createSymbolicLink(at: repo.appending(path: "node_modules/@scope/used"), withDestinationURL: repo.appending(path: "\(store)/@scope/used"))
    for name in ["plain", "later", "types-only", "unused"] { try write(repo, "node_modules/\(name)/package.json", #"{"name":"\#(name)"}"#) }
    return repo
  }

  @Test func holdsWhatTheServiceNeedsAndNothingElse() throws {
    let repo = try repository(), out = repo.appending(path: "out")
    #expect(try pack(repo, out) == 0)
    #expect(all(out) == [
      "engine/src/a.ts",
      "node_modules/@scope/used/LICENSE", "node_modules/@scope/used/package.json", "node_modules/@scope/used/part.js",
      "node_modules/later/package.json", "node_modules/plain/package.json", "node_modules/under/package.json",
      "package.json",
      "pages/dist/assets/app.js", "pages/dist/index.html", "pages/dist/stage.html",
      "sealed/src/seal.ts", "service/src/main.ts",
    ])
    #expect(try String(contentsOf: out.appending(path: "package.json"), encoding: .utf8).contains(#""type":"module""#))
  }

  @Test func stopsWhenThePagesAreNotBuiltOrAPackageIsMissing() throws {
    let repo = try repository()
    try files.removeItem(at: repo.appending(path: "pages/dist/stage.html"))
    #expect(try pack(repo, repo.appending(path: "out")) != 0)
    try write(repo, "pages/dist/stage.html")
    try write(repo, "engine/src/b.ts", #"import x from "not-installed""#)
    #expect(try pack(repo, repo.appending(path: "out2")) != 0)
  }

  // As @scure/bip39 and @noble/curves each pin a version of @noble/hashes of their own.
  @Test func holdsBothWhereTwoVersionsOfAPackageAreNeeded() throws {
    let repo = try repository(), out = repo.appending(path: "out")
    let old = "node_modules/.pnpm/words/node_modules"
    try write(repo, "\(old)/words/package.json", #"{"name":"words","dependencies":{"plain":"1"}}"#)
    try write(repo, "\(old)/plain/package.json", #"{"name":"plain","version":"1"}"#)
    try files.createSymbolicLink(at: repo.appending(path: "node_modules/words"), withDestinationURL: repo.appending(path: "\(old)/words"))
    try write(repo, "engine/src/b.ts", #"import "words""#)
    #expect(try pack(repo, out) == 0)
    #expect(try String(contentsOf: out.appending(path: "node_modules/words/node_modules/plain/package.json"), encoding: .utf8).contains(#""version":"1""#))
    #expect(try !String(contentsOf: out.appending(path: "node_modules/plain/package.json"), encoding: .utf8).contains("version"))
  }

  // What the service shares with the pages and the relay lies beside it, with packages of its own.
  @Test func holdsTheSealedLineAndWhatItImports() throws {
    let repo = try repository(), out = repo.appending(path: "out")
    try write(repo, "sealed/src/seal.ts", #"import "noise""#)
    try write(repo, "node_modules/noise/package.json", #"{"name":"noise"}"#)
    #expect(try pack(repo, out) == 0)
    #expect(all(out).contains("sealed/src/seal.ts"))
    #expect(all(out).contains("node_modules/noise/package.json"))
  }
}
