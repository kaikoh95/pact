import Foundation
import Hand
import Network
import Testing
@testable import Pact

@Suite(.timeLimit(.minutes(1)))
struct OwnLineTests {
  static let repository = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appending(path: "../../..").standardizedFileURL

  /// The real service, with a folder of its own.
  func withService(_ work: (URL, String) async throws -> Void) async throws {
    let home = FileManager.default.temporaryDirectory.appending(path: "pact-home-\(UUID().uuidString)")
    let service = Service(node: StandIn.node, folder: Self.repository, home: home)
    let at = try await service.start()
    do { try await work(at.address, at.secret) } catch { await service.end(); throw error }
    await service.end()
  }

  @Test func stopEverythingPausesPact() async throws {
    try await withService { address, secret in
      let line = OwnLine(address: address, secret: secret)
      let before = try #require(await line.view("me") as? [String: Any])
      #expect(before["paused"] as? Bool == false)
      #expect(await line.stopEverything())
      let after = try #require(await line.view("me") as? [String: Any])
      #expect(after["paused"] as? Bool == true)
      #expect(await line.jobRuns() == false)
    }
  }

  @Test func aWrongSecretStopsNothing() async throws {
    try await withService { address, _ in
      #expect(await OwnLine(address: address, secret: "not the secret at all").stopEverything() == false)
    }
  }

  @Test func noAnswerInASecondIsNo() async throws {
    let silent = try NWListener(using: .tcp, on: .any)
    silent.newConnectionHandler = { $0.start(queue: .global()) }
    await withCheckedContinuation { ready in
      silent.stateUpdateHandler = { if case .ready = $0 { ready.resume() } }
      silent.start(queue: .global())
    }
    silent.stateUpdateHandler = nil
    defer { silent.cancel() }
    let line = OwnLine(address: URL(string: "http://127.0.0.1:\(silent.port!.rawValue)")!, secret: "s3cret-s3cret-s3cret")
    let began = ContinuousClock.now
    #expect(await line.stopEverything() == false)
    #expect(ContinuousClock.now - began >= .seconds(1) && ContinuousClock.now - began < .seconds(15))
    #expect(await line.jobRuns() == nil)
  }

  @Test func itNeverGoesThroughAProxy() {
    #expect(OwnLine.configuration.connectionProxyDictionary?.isEmpty == true)
  }

  @Test func aJobRunsUntilItHasEnded() {
    func now(_ states: String...) -> [String: Any] { ["jobs": states.map { ["state": $0] }, "asks": []] }
    for state in ["working", "asking", "yours", "waiting"] { #expect(OwnLine.busy(now("done", state)), "\(state)") }
    #expect(!OwnLine.busy(now("done", "stopped", "failed")))
    #expect(!OwnLine.busy(now()))
    #expect(!OwnLine.busy(NSNull())) // this service keeps no jobs
  }
}
