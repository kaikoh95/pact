import Foundation
import Hand
import Testing
@testable import Pact

/// Set once something happened.
actor Flag {
  var up = false
  func raise() { up = true }
}

final class Told: @unchecked Sendable {
  private let lock = NSLock()
  private var up = false
  var value: Bool { lock.withLock { up } }
  func set() { lock.withLock { up = true } }
}

@Suite(.timeLimit(.minutes(1)))
struct ServiceTests {
  let stays = "lines.on('close', () => process.exit(0)); ready(); setInterval(() => {}, 1000)"

  func service(_ folder: URL, home: URL? = nil, ready: Duration = .seconds(15), grace: Duration = .seconds(2)) -> Service {
    Service(node: StandIn.node, folder: folder, home: home, waits: .init(ready: ready, grace: grace))
  }

  /// How long `work` took.
  func time(_ work: () async throws -> Void) async rethrows -> Duration {
    let began = ContinuousClock.now
    try await work()
    return ContinuousClock.now - began
  }

  @Test func isReadySoonAndKnowsTheSecretOnlyByItsInput() async throws {
    let folder = try StandIn.folder(stays)
    let service = service(folder, home: URL(fileURLWithPath: "/tmp/a pact home"))
    var got: (address: URL, secret: String)?
    let took = try await time { got = try await service.start() }
    #expect(took < .seconds(10)) // it goes on at the line, not after the 15 seconds it would wait for one
    #expect(got?.address.absoluteString == "http://127.0.0.1:4190")
    let seen = try StandIn.seen(folder)
    #expect(got?.secret == seen.secret)
    // 32 bytes in base64url.
    #expect(seen.secret.count == 43 && seen.secret.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") })
    #expect(seen.argv.allSatisfy { !$0.contains(seen.secret) })
    #expect(seen.env.values.allSatisfy { !$0.contains(seen.secret) })
    #expect(seen.argv.last == "--app")
    // Another program of the same person can't open Node's inspector, and Node looks for packages in no home folder.
    #expect(seen.execArgv.contains("--disable-sigusr1") && seen.execArgv.contains("--no-global-search-paths"))
    #expect(seen.env["PACT_HOME"] == "/tmp/a pact home")
    #expect(seen.env["PATH"]?.split(separator: ":").contains("/opt/homebrew/bin") == true)
    await service.end()
  }

  @Test func everyStartHasASecretOfItsOwn() async throws {
    let folder = try StandIn.folder(stays)
    let first = service(folder), second = service(folder)
    let a = try await first.start().secret
    let b = try await second.start().secret
    #expect(a != b)
    await first.end()
    await second.end()
  }

  @Test func noLineInTimeIsAPlainSentenceAndNothingIsLeft() async throws {
    let folder = try StandIn.folder("setInterval(() => {}, 1000)")
    let service = service(folder, ready: .milliseconds(700), grace: .milliseconds(200))
    await #expect(throws: Sorry("Pact took too long to start.")) { try await service.start() }
    try await Task.sleep(for: .milliseconds(100))
    #expect(!StandIn.running(folder))
  }

  @Test func oneThatEndsBeforeItIsReadyIsAPlainSentence() async throws {
    let service = service(try StandIn.folder("console.error('secret stack'); process.exit(1)"))
    await #expect(throws: Sorry("Pact couldn't start.")) { try await service.start() }
  }

  /// The service marks the sentences that are meant for the person. Whatever else it says stays here.
  @Test func aSentenceMarkedForThePersonIsShownToThem() async throws {
    let full = "This Mac's disk is full. Make some room, then try again."
    let marked = service(try StandIn.folder("console.log(JSON.stringify({ sorry: \"\(full)\" })); process.exit(1)"))
    await #expect(throws: Sorry(full)) { try await marked.start() }
    let unmarked = service(try StandIn.folder("console.error('TypeError: x is undefined'); console.log('some words'); process.exit(1)"))
    await #expect(throws: Sorry("Pact couldn't start.")) { try await unmarked.start() }
  }

  /// A window that asks something holds the main thread. The line to the hands mustn't wait for it: another program
  /// could take the port the service left, and be told the secret.
  @MainActor @Test func itsEndIsKnownAtOnceAlsoWhileTheMainThreadIsHeld() async throws {
    let folder = try StandIn.folder(stays)
    let service = service(folder)
    _ = try await service.start()
    let life = try #require(await service.life)
    let told = Told()
    life.whenOver { told.set() }
    #expect(!life.isOver && !told.value)
    let pid = try #require(pid_t(try String(contentsOf: folder.appending(path: "pid"), encoding: .utf8)))
    kill(pid, SIGKILL)
    usleep(1_500_000)
    #expect(life.isOver && told.value)
    let late = Told()
    life.whenOver { late.set() } // somebody who comes too late hears it at once
    #expect(late.value)
  }

  @Test func theSecretGoesToThisMacOnly() async throws {
    for address in ["http://192.168.1.9:4180", "https://example.com", "http://localhost.example.com:1", "file:///x"] {
      let folder = try StandIn.folder("ready('\(address)'); setInterval(() => {}, 1000)")
      let service = service(folder, grace: .milliseconds(200))
      await #expect(throws: Sorry("Pact couldn't start."), "\(address)") { try await service.start() }
    }
  }

  @Test func closingItsInputEndsIt() async throws {
    let folder = try StandIn.folder(stays)
    let service = service(folder, grace: .seconds(30)), ended = Flag()
    await service.whenEnded { Task { await ended.raise() } }
    _ = try await service.start()
    let took = await time { await service.end() }
    #expect(took < .seconds(15) && !StandIn.running(folder))
    try await Task.sleep(for: .milliseconds(100))
    #expect(await !ended.up) // we ended it, so nobody starts it again
  }

  @Test func oneThatStaysIsTerminated() async throws {
    let folder = try StandIn.folder("ready(); setInterval(() => {}, 1000)")
    let service = service(folder, grace: .seconds(2))
    _ = try await service.start()
    let took = await time { await service.end() }
    #expect(took >= .seconds(2) && took < .seconds(4) && !StandIn.running(folder)) // after 4 it would have been killed
  }

  @Test func oneThatWillNotBeTerminatedIsKilled() async throws {
    let folder = try StandIn.folder("process.on('SIGTERM', () => {}); ready(); setInterval(() => {}, 1000)")
    let service = service(folder, grace: .milliseconds(300))
    _ = try await service.start()
    let took = await time { await service.end() }
    #expect(took >= .milliseconds(600))
    #expect(!StandIn.running(folder))
  }

  @Test func saysWhenItEndsByItself() async throws {
    let folder = try StandIn.folder("ready(); setTimeout(() => process.exit(1), 200)")
    let service = service(folder), ended = Flag()
    await service.whenEnded { Task { await ended.raise() } }
    _ = try await service.start()
    try await Task.sleep(for: .milliseconds(600))
    #expect(await ended.up)
  }

  /// It may be gone again before the app has read that it was ready. Twenty of them, so that the order varies.
  @Test func oneThatEndsAsSoonAsItIsReadyIsStillSaidToHaveEnded() async throws {
    let folder = try StandIn.folder("process.stdout.write(JSON.stringify({ ready: { address: 'http://127.0.0.1:4190', code: 'c' } }) + '\\n', () => process.exit(1))")
    for round in 0..<20 {
      let service = service(folder), ended = Flag()
      await service.whenEnded { Task { await ended.raise() } }
      _ = try await service.start()
      for _ in 0..<200 where await !ended.up { try await Task.sleep(for: .milliseconds(10)) }
      #expect(await ended.up, "round \(round)")
    }
  }

  @Test func muchOutputDoesNotStallIt() async throws {
    let folder = try StandIn.folder("""
      ready(); lines.on('close', () => process.exit(0))
      let left = 4000
      const more = () => { while (left > 0) { left--; process.stderr.write('e'.repeat(1000) + '\\\\n'); if (!process.stdout.write('o'.repeat(1000) + '\\\\n')) return void process.stdout.once('drain', more) } writeFileSync(new URL('../../wrote', import.meta.url), '') }
      more(); setInterval(() => {}, 1000)
      """)
    let service = service(folder)
    _ = try await service.start()
    for _ in 0..<50 where !FileManager.default.fileExists(atPath: folder.appending(path: "wrote").path) { try await Task.sleep(for: .milliseconds(100)) }
    #expect(FileManager.default.fileExists(atPath: folder.appending(path: "wrote").path))
    await service.end()
  }

  @Test func aNodeThatIsNotThereIsAPlainSentence() async throws {
    let service = Service(node: URL(fileURLWithPath: "/nowhere/node"), folder: try StandIn.folder(stays), home: nil)
    await #expect(throws: Sorry("Pact couldn't start.")) { try await service.start() }
  }
}
