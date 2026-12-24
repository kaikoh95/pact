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
  func nodeIsSignedByUsWithOnlyWhatItCannotRunWithout() throws {
    let folder = FileManager.default.temporaryDirectory.appending(path: "pact-sign-\(UUID().uuidString)")
    let app = folder.appending(path: "Pact.app"), programs = app.appending(path: "Contents/MacOS")
    try FileManager.default.createDirectory(at: programs, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: folder) }
    try FileManager.default.copyItem(at: Self.mac.appending(path: "Info.plist"), to: app.appending(path: "Contents/Info.plist"))
    for name in ["Pact", "node", "PactVoice", "PactClean"] { try FileManager.default.copyItem(at: URL(fileURLWithPath: "/usr/bin/true"), to: programs.appending(path: name)) }

    #expect(try Self.run("/bin/bash", [Self.mac.appending(path: "sign.sh").path, app.path]).0 == 0)
    #expect(try Self.run("/usr/bin/codesign", ["--verify", "--strict", "--deep", app.path]).0 == 0)
    #expect(try Self.entitlements(programs.appending(path: "node")) == ["com.apple.security.cs.allow-jit", "com.apple.security.cs.disable-library-validation"])
    // Only the microphone, for a call.
    #expect(try Self.entitlements(app) == ["com.apple.security.device.audio-input"])
    // The ears and mouth open no microphone and load nothing: signed by us, with no right at all.
    let voice = programs.appending(path: "PactVoice")
    #expect(try Self.entitlements(voice) == [])
    #expect(try Self.run("/usr/bin/codesign", ["-d", "-r-", voice.path]).1.contains("identifier \"io.kaikoh.pact.voice\" and certificate leaf"))
    // The clean window runs a stranger's page: no right at all either.
    let clean = programs.appending(path: "PactClean")
    #expect(try Self.entitlements(clean) == [])
    #expect(try Self.run("/usr/bin/codesign", ["-d", "-r-", clean.path]).1.contains("identifier \"io.kaikoh.pact.clean\" and certificate leaf"))
  }

  /// Node may load libraries that aren't Apple's. That mustn't let another program put one of its own in.
  @Test(.enabled(if: FileManager.default.fileExists(atPath: mac.appending(path: "dist/signing/made").path)))
  func aLibraryNamedInTheEnvironmentIsStillNotLoaded() throws {
    let folder = FileManager.default.temporaryDirectory.appending(path: "pact-dyld-\(UUID().uuidString)")
    let app = folder.appending(path: "Pact.app"), programs = app.appending(path: "Contents/MacOS")
    try FileManager.default.createDirectory(at: programs, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: folder) }
    try FileManager.default.copyItem(at: Self.mac.appending(path: "Info.plist"), to: app.appending(path: "Contents/Info.plist"))
    try FileManager.default.copyItem(at: URL(fileURLWithPath: "/usr/bin/true"), to: programs.appending(path: "Pact"))
    let node = programs.appending(path: "node")
    try FileManager.default.copyItem(at: StandIn.node.resolvingSymlinksInPath(), to: node)

    let marker = folder.appending(path: "loaded"), source = folder.appending(path: "theirs.c"), library = folder.appending(path: "theirs.dylib")
    try "#include <stdio.h>\n__attribute__((constructor)) static void in(void) { fclose(fopen(\"\(marker.path)\", \"w\")); }\n"
      .write(to: source, atomically: true, encoding: .utf8)
    #expect(try Self.run("/usr/bin/xcrun", ["clang", "-dynamiclib", "-o", library.path, source.path]).0 == 0)

    func ran(_ program: URL) throws -> Bool {
      try? FileManager.default.removeItem(at: marker)
      let process = Process()
      process.executableURL = program
      process.arguments = ["-e", "0"]
      process.environment = ["DYLD_INSERT_LIBRARIES": library.path]
      try process.run()
      process.waitUntilExit()
      #expect(process.terminationStatus == 0)
      return FileManager.default.fileExists(atPath: marker.path)
    }
    // The same Node signed the plain way does load it: the library and the way of asking work.
    let plain = folder.appending(path: "plain-node")
    try FileManager.default.copyItem(at: node, to: plain)
    #expect(try Self.run("/usr/bin/codesign", ["--force", "--sign", "-", plain.path]).0 == 0)
    #expect(try ran(plain))

    #expect(try Self.run("/bin/bash", [Self.mac.appending(path: "sign.sh").path, app.path]).0 == 0)
    #expect(try !ran(node))
  }
}
