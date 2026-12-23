// What sign.sh lets the app and its Node do. Tried on a small app of its own, with the signing files this folder
// already has: without them there is nothing to try, since a test makes none.
import Foundation
import Testing
@testable import Pact

@Suite(.timeLimit(.minutes(1)))
struct SignTests {
  static let mac = OwnLineTests.repository.appending(path: "mac")

  /// The status and what it wrote.
  static func run(_ program: String, _ arguments: [String]) throws -> (Int32, String) {
    let process = Process(), output = Pipe()
    process.executableURL = URL(fileURLWithPath: program)
    process.arguments = arguments
    process.standardOutput = output
    process.standardError = FileHandle.nullDevice
    try process.run()
    let said = output.fileHandleForReading.readDataToEndOfFile()
    process.waitUntilExit()
    return (process.terminationStatus, String(decoding: said, as: UTF8.self))
  }

  static func entitlements(_ path: URL) throws -> [String] {
    let (_, xml) = try run("/usr/bin/codesign", ["-d", "--entitlements", "-", "--xml", path.path])
    let all = xml.isEmpty ? [:] : try PropertyListSerialization.propertyList(from: Data(xml.utf8), format: nil) as! [String: Any]
    return all.keys.sorted()
  }

  @Test(.enabled(if: FileManager.default.fileExists(atPath: mac.appending(path: "dist/signing/made").path)))
  func nodeIsSignedByUsAndMayOnlyCompileAsItRuns() throws {
    let folder = FileManager.default.temporaryDirectory.appending(path: "pact-sign-\(UUID().uuidString)")
    let app = folder.appending(path: "Pact.app"), programs = app.appending(path: "Contents/MacOS")
    try FileManager.default.createDirectory(at: programs, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: folder) }
    try FileManager.default.copyItem(at: Self.mac.appending(path: "Info.plist"), to: app.appending(path: "Contents/Info.plist"))
    for name in ["Pact", "node"] { try FileManager.default.copyItem(at: URL(fileURLWithPath: "/usr/bin/true"), to: programs.appending(path: name)) }

    #expect(try Self.run("/bin/bash", [Self.mac.appending(path: "sign.sh").path, app.path]).0 == 0)
    #expect(try Self.run("/usr/bin/codesign", ["--verify", "--strict", "--deep", app.path]).0 == 0)
    #expect(try Self.entitlements(programs.appending(path: "node")) == ["com.apple.security.cs.allow-jit"])
    // Nothing yet: the microphone comes back with calls.
    #expect(try Self.entitlements(app) == [])
  }
}
