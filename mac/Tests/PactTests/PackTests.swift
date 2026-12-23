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

  @Test func twoVersionsOfAPackageEachStayWithWhoeverNeedsThem() throws {
    let repo = try repository()
    let out = files.temporaryDirectory.appending(path: "pact-packed-\(UUID().uuidString)")
    defer { try? files.removeItem(at: repo); try? files.removeItem(at: out) }
    let beside = "node_modules/.pnpm/older/node_modules"
    try write(repo, "service/src/more.ts", #"import "older""#)
    try write(repo, "node_modules/under/package.json", #"{"name":"under","version":"2"}"#)
    try write(repo, "service/src/newer.ts", #"import "under""#)
    try write(repo, "\(beside)/older/package.json", #"{"name":"older","dependencies":{"under":"1"}}"#)
    try write(repo, "\(beside)/under/package.json", #"{"name":"under","version":"1"}"#)
    try files.createSymbolicLink(at: repo.appending(path: "node_modules/older"), withDestinationURL: repo.appending(path: "\(beside)/older"))
    #expect(try pack(repo, out) == 0)
    let version = { (path: String) in try String(contentsOf: out.appending(path: path), encoding: .utf8) }
    #expect(try version("node_modules/under/package.json").contains(#""version":"2""#))
    #expect(try version("node_modules/older/node_modules/under/package.json").contains(#""version":"1""#))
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
      "service/src/main.ts",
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
}
