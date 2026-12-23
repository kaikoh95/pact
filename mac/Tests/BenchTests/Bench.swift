// What every bench test uses: our page's server and the windows that Bench opens. Nothing else is looked at or touched.
// The rules (nobody at the Mac, the front app unchanged) are kept by Bench itself and checked again here.
import ApplicationServices
import CoreGraphics
import Foundation
import Testing
@testable import Hand

/// Bench tests open windows one after another, never two tests at once.
@Suite(.enabled(if: ProcessInfo.processInfo.environment["PACT_BENCH"] == "1"), .serialized, .timeLimit(.minutes(3)))
enum OnScreen {}

enum Engine: String, CaseIterable, Sendable { case webkit, chromium }

let mac = URL(fileURLWithPath: #filePath).appendingPathComponent("../../..").standardized

/// A process of ours, talked to by lines.
final class Child: @unchecked Sendable {
  let process = Process()
  private let input = Pipe(), output = Pipe(), errors = Pipe()
  private let lock = NSLock()
  private var lines: [String] = []
  private var rest = Data()

  init(_ executable: String, _ arguments: [String]) throws {
    process.executableURL = URL(fileURLWithPath: executable)
    process.arguments = arguments
    process.standardInput = input
    process.standardOutput = output
    process.standardError = errors
    _ = fcntl(input.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1) // one that has ended must not end the tests
    output.fileHandleForReading.readabilityHandler = { [weak self] handle in
      let data = handle.availableData
      if data.isEmpty { handle.readabilityHandler = nil; return }
      self?.take(data)
    }
    try process.run()
  }

  private func take(_ data: Data) {
    lock.withLock {
      rest += data
      while let end = rest.firstIndex(of: 10) {
        lines.append(String(decoding: rest[rest.startIndex..<end], as: UTF8.self))
        rest = Data(rest[rest.index(after: end)...])
      }
    }
  }

  func say(_ line: String) { try? input.fileHandleForWriting.write(contentsOf: Data("\(line)\n".utf8)) }

  /// The next line that has this key, within 10 s.
  func next(_ key: String) async throws -> [String: Any] {
    for _ in 0..<1000 {
      let found = lock.withLock { () -> [String: Any]? in
        while !lines.isEmpty {
          let line = lines.removeFirst()
          if let value = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any], value[key] != nil { return value }
        }
        return nil
      }
      if let found { return found }
      if !process.isRunning {
        let said = String(decoding: errors.fileHandleForReading.availableData, as: UTF8.self)
        throw Sorry("It ended without saying \(key). \(said)")
      }
      try await Task.sleep(for: .milliseconds(10))
    }
    throw Sorry("Nothing with \(key) within 10 s.")
  }

  func end() {
    try? input.fileHandleForWriting.close()
    for _ in 0..<600 where process.isRunning { usleep(10_000) }
    if process.isRunning { process.terminate() }
    // Not waitUntilExit: on a test's thread it can wait for ever for a process that has ended.
    for _ in 0..<600 where process.isRunning { usleep(10_000) }
  }
}

struct Server {
  let child: Child
  let port: Int

  static func start() async throws -> Server {
    if !FileManager.default.fileExists(atPath: mac.appending(path: "bench/dist/app.js").path) {
      let build = try Child("/usr/bin/env", ["node", mac.appending(path: "bench/build.mjs").path])
      while build.process.isRunning { try await Task.sleep(for: .milliseconds(50)) }
    }
    let child = try Child("/usr/bin/env", ["node", mac.appending(path: "bench/serve.mjs").path])
    let port = try #require(try await child.next("port")["port"] as? Int)
    return Server(child: child, port: port)
  }

  /// What really happened on the page.
  func events(_ me: String) async throws -> [[String: Any]] {
    let url = URL(string: "http://127.0.0.1:\(port)/events?me=\(me)")!
    let (data, _) = try await URLSession.shared.data(from: url)
    return try JSONSerialization.jsonObject(with: data) as? [[String: Any]] ?? []
  }
}

func frontApp() throws -> String {
  let process = Process(), out = Pipe()
  process.executableURL = URL(fileURLWithPath: "/usr/bin/lsappinfo")
  process.arguments = ["front"]
  process.standardOutput = out
  try process.run()
  let data = out.fileHandleForReading.readDataToEndOfFile()
  return String(decoding: data, as: UTF8.self)
}

/// One window of ours with the bench page, in one engine, behind everything.
struct Stage {
  let engine: Engine
  let server: Server
  let child: Child
  let id: Int
  let me: String
  private let front: String

  static func open(_ engine: Engine, _ query: String = "n=300&tricks=1") async throws -> Stage {
    try #require(AXIsProcessTrusted(), "This process may not use accessibility. The bench never asks for it.")
    let server = try await Server.start()
    let me = "\(engine.rawValue)-\(UUID().uuidString.prefix(8))"
    let url = "http://127.0.0.1:\(server.port)/?me=\(me)&\(query)"
    let front = try frontApp()
    let bench = mac.appending(path: ".build/debug/Bench").path
    let at = engine == .webkit ? ["900", "480", "560", "420"] : ["900", "340", "560", "600"]
    let child = try Child(bench, [engine == .webkit ? "window" : "chromium", url] + at + ["90"])
    do {
      let said = try await child.next("pid")
      let pid = pid_t(try #require(said["pid"] as? Int))
      var id = said["window"] as? Int
      for _ in 0..<100 where id == nil {
        try await Task.sleep(for: .milliseconds(100))
        id = windows(of: pid).first
      }
      let stage = Stage(engine: engine, server: server, child: child, id: try #require(id), me: me, front: front)
      for _ in 0..<100 where try await server.events(me).isEmpty { try await Task.sleep(for: .milliseconds(100)) }
      try await Task.sleep(for: .milliseconds(400))
      return stage
    } catch {
      child.end()
      server.child.end()
      throw error
    }
  }

  /// Numbers of the large windows of a process we started.
  private static func windows(of pid: pid_t) -> [Int] {
    let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
    return all.filter { $0[kCGWindowOwnerPID as String] as? pid_t == pid && $0[kCGWindowLayer as String] as? Int == 0 }
      .filter { (($0[kCGWindowBounds as String] as? [String: Double])?["Height"] ?? 0) > 200 }
      .compactMap { $0[kCGWindowNumber as String] as? Int }
  }

  var seen: Seen { get throws { try Windows.find(id) } }

  /// An opaque window of ours over the whole of this one.
  func cover() async throws -> Child {
    let frame = try seen.frame.insetBy(dx: -4, dy: -4)
    let child = try Child(mac.appending(path: ".build/debug/Bench").path,
                          ["cover"] + [frame.minX, frame.minY, frame.width, frame.height, 90].map { "\(Int($0))" })
    _ = try await child.next("pid")
    try await Task.sleep(for: .milliseconds(600))
    return child
  }

  /// Opens a window, does the work, and closes it whatever happens.
  static func with(_ engine: Engine, _ query: String = "n=300&tricks=1", _ work: (Stage) async throws -> Void) async throws {
    let stage = try await open(engine, query)
    do { try await work(stage) } catch { await stage.close(); throw error }
    await stage.close()
  }

  /// Closes the window, and says if the front app changed while it was open.
  func close() async {
    child.say("quit")
    let changed = try? await child.next("frontChanged")["frontChanged"] as? Bool
    child.end()
    server.child.end()
    #expect(changed == false, "The front app changed, as Bench saw it.")
    #expect((try? frontApp()) == front, "The front app changed.")
  }
}
