// Starts Pact's service with Node, gives it the secret through its input, reads where it listens, and ends it.
import Foundation
import Hand
import os

struct Waits: Sendable { var ready = Duration.seconds(15), grace = Duration.seconds(2) }

/// Whether one start of the service is still running. Its end is told on whatever thread hears of it, so nothing
/// that has to stop then waits for the main thread.
final class Life: @unchecked Sendable {
  private let lock = NSLock()
  private var over = false
  private var then: [@Sendable () -> Void] = []

  var isOver: Bool { lock.withLock { over } }

  /// `act` runs when it ends, or now if it has.
  func whenOver(_ act: @escaping @Sendable () -> Void) {
    let now = lock.withLock {
      if !over { then.append(act) }
      return over
    }
    if now { act() }
  }

  func end() {
    let all = lock.withLock {
      over = true
      defer { then = [] }
      return then
    }
    for act in all { act() }
  }
}

actor Service {
  private static let log = Logger(subsystem: "io.kaikoh.pact", category: "service")
  private static let failed = Sorry("Pact couldn't start.")
  private static let late = Sorry("Pact took too long to start.")

  private let node, folder: URL
  private let home: URL?
  private let waits: Waits
  private var onEnd: (@Sendable () -> Void)?

  private(set) var life: Life? // of the last start
  private var process: Process?
  private var input: FileHandle?
  private var ready = false
  private var exitWaiters: [UUID: CheckedContinuation<Bool, Never>] = [:]
  private var ending: Task<Void, Never>?

  /// `folder` holds service/src/main.ts. `home` is PACT_HOME, when it isn't the usual folder.
  init(node: URL, folder: URL, home: URL?, waits: Waits = Waits()) {
    (self.node, self.folder, self.home, self.waits) = (node, folder, home, waits)
  }

  /// Called when it ends by itself, after it was ready.
  func whenEnded(_ then: @escaping @Sendable () -> Void) { onEnd = then }

  func start() async throws -> (address: URL, secret: String) {
    await end()
    ending = nil
    let process = Process(), input = Pipe(), output = Pipe(), errors = Pipe()
    process.executableURL = node
    // SIGUSR1 would open Node's inspector to any program of the same person. And it looks for packages in the app only.
    process.arguments = ["--disable-sigusr1", "--no-global-search-paths", folder.appending(path: "service/src/main.ts").path, "--app"]
    process.currentDirectoryURL = folder
    process.environment = Surroundings.of(ProcessInfo.processInfo.environment, home: Surroundings.accountHome, pactHome: home)
    process.standardInput = input
    process.standardOutput = output
    process.standardError = errors
    // A service that has gone must not end the app when it is written to.
    _ = fcntl(input.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
    let life = Life()
    process.terminationHandler = { [weak self] gone in
      life.end()
      Task { await self?.exited(gone) }
    }

    let (events, event) = AsyncStream<Event>.makeStream()
    do { try process.run() } catch { throw Self.failed }
    self.process = process
    self.life = life
    self.input = input.fileHandleForWriting

    Self.lines(of: output.fileHandleForReading) { line in
      guard line.hasPrefix("{") else { return } // reading each as JSON would hold up a service that says a lot
      if let address = Self.address(in: line) { event.yield(.ready(address)) }
      if let words = Self.sorry(in: line) { event.yield(.sorry(words)) }
    } end: { event.yield(.over) }
    // What it says when something is wrong could hold what the person wrote, so the log keeps it to this Mac's owner.
    Self.lines(of: errors.fileHandleForReading) { line in
      Self.log.error("\(line, privacy: .private)")
    } end: { event.yield(.saidAll) }

    var numbers = SystemRandomNumberGenerator()
    let secret = Data((0..<32).map { _ in UInt8.random(in: .min ... .max, using: &numbers) }).base64EncodedString()
      .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    try? input.fileHandleForWriting.write(contentsOf: Data("{\"secret\":\"\(secret)\"}\n".utf8))

    let timer = Task { [ready = waits.ready] in
      try await Task.sleep(for: ready)
      event.yield(.late)
    }
    defer { timer.cancel() }
    var over = false, saidAll = false
    var failure = Self.failed
    var sorry: Sorry?
    reading: for await one in events {
      switch one {
      case .ready(let address):
        guard let address else { break reading }
        ready = true
        // It may be gone already, and its end heard of before this line was read.
        if life.isOver {
          ready = false
          onEnd?()
        }
        return (address, secret)
      // Both streams end with the process: wait for both, so that its last words are here.
      case .sorry(let words): sorry = Sorry(words)
      case .over: over = true
      case .saidAll: saidAll = true
      case .late:
        if !over { failure = Self.late }
        break reading
      }
      if over && saidAll { break }
    }
    await end()
    throw sorry ?? failure
  }

  /// Closes its input, which it takes as the end. One that stays is terminated, and then killed.
  func end() async {
    if let ending { return await ending.value }
    guard let process else { return }
    life?.end() // nothing more is said to one that is being ended
    ready = false
    let ending = Task {
      try? input?.close()
      if await gone(process, within: waits.grace) { return }
      process.terminate()
      if await gone(process, within: waits.grace) { return }
      kill(process.processIdentifier, SIGKILL)
      _ = await gone(process, within: waits.grace)
    }
    self.ending = ending
    await ending.value
    if self.process === process { self.process = nil; input = nil }
  }

  private func gone(_ process: Process, within time: Duration) async -> Bool {
    guard process.isRunning else { return true }
    let id = UUID()
    return await withCheckedContinuation { waiter in
      exitWaiters[id] = waiter
      Task {
        try? await Task.sleep(for: time)
        exitWaiters.removeValue(forKey: id)?.resume(returning: false)
      }
    }
  }

  private func exited(_ gone: Process) {
    guard gone === process else { return }
    for waiter in exitWaiters.values { waiter.resume(returning: true) }
    exitWaiters = [:]
    guard ready else { return }
    ready = false
    onEnd?()
  }

  private enum Event: Sendable { case ready(URL?), sorry(String), over, saidAll, late }

  /// The sentence in a `{"sorry":…}` line.
  private static func sorry(in line: String) -> String? {
    struct Said: Decodable { let sorry: String }
    let words = try? JSONDecoder().decode(Said.self, from: Data(line.utf8)).sorry
    return words.flatMap { $0.isEmpty || $0.count > 300 ? nil : $0 }
  }

  /// The address in a `{"ready":…}` line. Nil inside: it named somewhere that isn't this Mac, so the secret mustn't go there.
  private static func address(in line: String) -> URL?? {
    struct Ready: Decodable { struct Where: Decodable { let address: String }; let ready: Where }
    guard let said = try? JSONDecoder().decode(Ready.self, from: Data(line.utf8)) else { return nil }
    guard let url = URL(string: said.ready.address), url.scheme == "http", url.host() == "127.0.0.1", url.port != nil else { return .some(nil) }
    return .some(url)
  }

  /// Reads until the end on a thread of its own, so that a full pipe never holds the service up.
  private static func lines(of pipe: FileHandle, _ line: @escaping @Sendable (String) -> Void, end: @escaping @Sendable () -> Void) {
    Thread.detachNewThread {
      var rest = Data()
      while true {
        let read = pipe.availableData
        if read.isEmpty { break }
        rest += read
        while let at = rest.firstIndex(of: 10) {
          line(String(decoding: rest[rest.startIndex..<at], as: UTF8.self))
          rest = Data(rest[rest.index(after: at)...])
        }
        if rest.count > 1_000_000 { rest = Data() }
      }
      end()
    }
  }
}
