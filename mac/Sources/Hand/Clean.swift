// The clean windows, as the hands keep them: one PactClean for each part of somebody else's job, started when the service
// first asks for an address there, and gone with the part. It is told where to go by its input, never typed at, and its
// windows are those of "pact.clean" whatever program they seem to belong to.
import Foundation
import os

public final class Cleans: @unchecked Sendable {
  static let bundle = "pact.clean", name = "Clean window"

  private static let running = OSAllocatedUnfairLock(initialState: Set<pid_t>())
  static func has(_ pid: pid_t) -> Bool { running.withLock { $0.contains(pid) } }
  static func note(_ pid: pid_t, _ there: Bool) {
    running.withLock { if there { $0.insert(pid) } else { $0.remove(pid) } }
  }

  private final class One: @unchecked Sendable {
    let process = Process(), input = Pipe(), output = Pipe()
    var rest = Data() // only the reading queue touches it

    /// By its input: what a program was started with, anybody on the Mac can list.
    func go(_ url: String) throws {
      var line = try JSONSerialization.data(withJSONObject: ["open": url], options: .withoutEscapingSlashes)
      line.append(0x0A)
      try input.fileHandleForWriting.write(contentsOf: line)
    }
  }

  private let program: URL
  private let say: @Sendable (Told) -> Void
  private let parts = OSAllocatedUnfairLock(initialState: [String: One]())

  init(program: URL = Cleans.beside, say: @escaping @Sendable (Told) -> Void) { (self.program, self.say) = (program, say) }

  /// PactClean lies beside whatever program this is, in the app and in a build.
  static var beside: URL {
    (Bundle.main.executableURL ?? URL(fileURLWithPath: CommandLine.arguments[0])).deletingLastPathComponent().appendingPathComponent("PactClean")
  }

  /// What a program that has gone, however it went, left behind: downloads that never became whole, which PactClean
  /// keeps under this name until they are (the same word is in its main.swift), and what AppKit kept of a program of
  /// that name for its next start. In the app there is no such thing: there its preferences are the app's own.
  static func clear(_ folder: String) {
    for name in (try? FileManager.default.contentsOfDirectory(atPath: folder)) ?? [] where name.hasPrefix(".pact-coming-") {
      try? FileManager.default.removeItem(atPath: "\(folder)/\(name)")
    }
    UserDefaults.standard.removePersistentDomain(forName: "PactClean")
  }

  func part(of pid: pid_t) -> String? { parts.withLock { $0.first { $0.value.process.processIdentifier == pid }?.key } }

  /// The part's program on its way to the address.
  func open(_ ask: Ask.Clean, url: String) throws -> pid_t {
    guard let address = URLComponents(string: url), ["http", "https"].contains(address.scheme?.lowercased() ?? ""), address.host?.isEmpty == false
    else { throw Sorry("Pact can only open web addresses.") }
    guard (1...65535).contains(ask.door), ask.folder.hasPrefix("/") else { throw Sorry("Pact couldn't make a clean window.") }
    return try parts.withLock { parts in
      if let one = parts[ask.part], one.process.isRunning {
        try one.go(url)
        return one.process.processIdentifier
      }
      let one = One()
      one.process.executableURL = program
      one.process.arguments = ["--door", String(ask.door), "--folder", ask.folder]
      one.process.standardInput = one.input
      one.process.standardOutput = one.output
      one.process.standardError = FileHandle.nullDevice
      // A program that has gone is an error to whoever writes to it, not the end of this one.
      _ = fcntl(one.input.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
      one.output.fileHandleForReading.readabilityHandler = { [say, part = ask.part] handle in
        let bytes = handle.availableData
        guard !bytes.isEmpty else { return handle.readabilityHandler = nil }
        one.rest.append(bytes)
        while let end = one.rest.firstIndex(of: 0x0A) {
          let line = one.rest[one.rest.startIndex..<end]
          if let got = try? JSONDecoder().decode([String: String].self, from: line), let file = got["downloaded"], let from = got["from"] {
            say(.downloaded(part: part, file: file, from: String(from.prefix(2000))))
          }
          one.rest.removeSubrange(one.rest.startIndex...end)
        }
      }
      one.process.terminationHandler = { [folder = ask.folder] in
        Self.note($0.processIdentifier, false)
        Self.clear(folder)
      }
      do { try one.process.run() } catch { throw Sorry("Pact couldn't make a clean window.") }
      Self.note(one.process.processIdentifier, true)
      parts[ask.part] = one
      try one.go(url)
      return one.process.processIdentifier
    }
  }

  /// Back within a second, with the program gone: asked by ending its input, and made to after that.
  func end(part: String) async {
    guard let one = parts.withLock({ $0.removeValue(forKey: part) }) else { return }
    try? one.input.fileHandleForWriting.close()
    for step in 0..<45 where one.process.isRunning {
      if step == 30 { kill(one.process.processIdentifier, SIGKILL) }
      try? await Task.sleep(for: .milliseconds(20))
    }
    Self.note(one.process.processIdentifier, false)
  }

  func end() async {
    await withTaskGroup(of: Void.self) { group in
      for part in parts.withLock({ Array($0.keys) }) { group.addTask { await self.end(part: part) } }
    }
  }
}
