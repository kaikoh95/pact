import Foundation
import Testing
@testable import Pact

@MainActor @Suite(.timeLimit(.minutes(1)))
struct KeeperTests {
  final class Seen { var all: [Keeper.State] = [] }

  func keeper(_ after: String) throws -> (Keeper, Seen, URL) {
    let folder = try StandIn.folder(after)
    let service = Service(node: StandIn.node, folder: folder, home: nil, waits: .init(ready: .seconds(5), grace: .milliseconds(200)))
    let keeper = Keeper(service: service, restarts: Restarts(waits: [.milliseconds(50), .milliseconds(50)]))
    let seen = Seen()
    keeper.changed = { seen.all.append($0) }
    return (keeper, seen, folder)
  }

  func until(_ done: () -> Bool) async throws {
    for _ in 0..<500 where !done() { try await Task.sleep(for: .milliseconds(10)) }
    #expect(done())
  }

  func isUp(_ state: Keeper.State) -> Bool { if case .up = state { true } else { false } }

  @Test func startingThenUp() async throws {
    let (keeper, seen, _) = try keeper("lines.on('close', () => process.exit(0)); ready(); setInterval(() => {}, 1000)")
    keeper.start()
    #expect(keeper.state == .starting)
    try await until { isUp(keeper.state) }
    #expect(seen.all.count == 2)
    await keeper.end()
    #expect(seen.all.count == 2)
  }

  @Test func aServiceThatKeepsEndingIsStartedAgainAndThenSaidWithAButton() async throws {
    let (keeper, seen, _) = try keeper("ready(); setTimeout(() => process.exit(1), 100)")
    keeper.start()
    try await until { keeper.state == .sorry("Pact keeps stopping.", button: "Try again") }
    #expect(seen.all.filter(isUp).count == 3) // the first start and two more
    await keeper.end()
  }

  @Test func oneThatCannotStartSaysWhyWithAButtonThatTriesAgain() async throws {
    let (keeper, _, folder) = try keeper("""
      import("node:fs").then(fs => { const again = new URL('../../again', import.meta.url)
        if (!fs.existsSync(again)) { writeFileSync(again, ''); process.exit(1) }
        lines.on('close', () => process.exit(0)); ready(); setInterval(() => {}, 1000) })
      """)
    keeper.start()
    try await until { keeper.state == .sorry("Pact couldn't start.", button: "Try again") }
    keeper.start()
    try await until { isUp(keeper.state) }
    #expect(FileManager.default.fileExists(atPath: folder.appending(path: "again").path))
    await keeper.end()
  }

  @Test func aServiceThatCannotBeStartedAgainSaysWhyIfItSaysSomethingForThePerson() async throws {
    let (keeper, _, _) = try keeper("""
      import("node:fs").then(fs => { const again = new URL('../../again', import.meta.url)
        if (!fs.existsSync(again)) { writeFileSync(again, ''); ready(); setTimeout(() => process.exit(1), 100) }
        else { console.log(JSON.stringify({ sorry: "This Mac's disk is full." })); process.exit(1) } })
      """)
    keeper.start()
    try await until { keeper.state == .sorry("This Mac's disk is full.", button: "Try again") }
    await keeper.end()
  }

  /// The stand-in has no line, so it can't say that it paused.
  @Test func stopEverythingEndsAServiceThatDoesNotAnswerAndDoesNotStartIt() async throws {
    let (keeper, _, folder) = try keeper("lines.on('close', () => process.exit(0)); ready(); setInterval(() => {}, 1000)")
    keeper.start()
    try await until { isUp(keeper.state) }
    await keeper.stopEverything()
    #expect(!StandIn.running(folder))
    try await Task.sleep(for: .milliseconds(200))
    #expect(keeper.state == .sorry("Pact stopped everything.", button: "Start Pact again"))
  }
}
