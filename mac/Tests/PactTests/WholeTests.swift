// Whether the app is still as it was made: what is in it against what its signature says.
import Foundation
import Testing
@testable import Pact

@Suite(.timeLimit(.minutes(1)))
struct WholeTests {
  /// A small app signed for this Mac only, with a resource and a program inside.
  func app() throws -> URL {
    let app = FileManager.default.temporaryDirectory.appending(path: "pact-whole-\(UUID().uuidString)/Pact.app")
    let contents = app.appending(path: "Contents")
    for folder in ["MacOS", "Resources/service"] { try FileManager.default.createDirectory(at: contents.appending(path: folder), withIntermediateDirectories: true) }
    try FileManager.default.copyItem(at: SignTests.mac.appending(path: "Info.plist"), to: contents.appending(path: "Info.plist"))
    for name in ["Pact", "node"] { try FileManager.default.copyItem(at: URL(fileURLWithPath: "/usr/bin/true"), to: contents.appending(path: "MacOS/\(name)")) }
    try "one".write(to: contents.appending(path: "Resources/service/main.ts"), atomically: true, encoding: .utf8)
    // One kind of processor only, so that a changed byte is a byte of what is checked.
    let node = contents.appending(path: "MacOS/node"), thin = contents.deletingLastPathComponent().deletingLastPathComponent().appending(path: "thin")
    #expect(try SignTests.run("/usr/bin/lipo", ["-thin", "arm64e", node.path, "-output", thin.path]).0 == 0)
    _ = try FileManager.default.replaceItemAt(node, withItemAt: thin)
    for path in [contents.appending(path: "MacOS/node"), app] { #expect(try SignTests.run("/usr/bin/codesign", ["--force", "--sign", "-", path.path]).0 == 0) }
    return app
  }

  /// macOS waits, inside the check, for work of its own. Asked many times at once on the threads of Swift's tasks,
  /// that work never got its turn.
  @Test func askedFromManyPlacesAtOnceItStillAnswers() async throws {
    let app = try app()
    let all = await withTaskGroup(of: Bool.self) { group in
      for _ in 0..<32 { group.addTask { await Whole.holds(app) } }
      return await group.reduce(into: []) { $0.append($1) }
    }
    #expect(all == [Bool](repeating: true, count: 32))
  }

  @Test func holdsAsItWasSigned() async throws {
    #expect(await Whole.holds(try app()))
  }

  @Test(arguments: ["a changed file", "a file more", "a file less", "another program inside", "a byte of the program inside"])
  func doesNotHoldAfter(_ change: String) async throws {
    let app = try app()
    let resources = app.appending(path: "Contents/Resources"), main = resources.appending(path: "service/main.ts")
    switch change {
    case "a changed file": try "two".write(to: main, atomically: true, encoding: .utf8)
    case "a file more": try "x".write(to: resources.appending(path: "bufferutil.js"), atomically: true, encoding: .utf8)
    case "a file less": try FileManager.default.removeItem(at: main)
    case "a byte of the program inside": // without signing it again
      let node = app.appending(path: "Contents/MacOS/node")
      var bytes = try Data(contentsOf: node)
      bytes[4000] ^= 1 // in its code, not in the signature behind it
      try bytes.write(to: node)
    default:
      let node = app.appending(path: "Contents/MacOS/node")
      try FileManager.default.removeItem(at: node)
      try FileManager.default.copyItem(at: URL(fileURLWithPath: "/usr/bin/false"), to: node)
    }
    #expect(await !Whole.holds(app))
  }
}
