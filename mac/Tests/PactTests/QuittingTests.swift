// Quitting while a job runs: Pact asks without holding anything up, and goes on working until it is answered.
import AppKit
import Testing
@testable import Pact

@MainActor @Suite(.timeLimit(.minutes(1))) struct QuittingTests {
  @MainActor final class Seen {
    var asked: [(Bool) -> Void] = []
    var stopped = 0, replies: [Bool] = [], again = 0
    var busy = true
  }

  func quitting(_ seen: Seen) -> Quitting {
    Quitting(jobRuns: { seen.busy }, ask: { seen.asked.append($0) }, stop: { seen.stopped += 1 },
             reply: { seen.replies.append($0) }, again: { seen.again += 1 })
  }

  func settle() async throws { try await Task.sleep(for: .milliseconds(50)) }

  @Test func withNoJobItStopsWhatItRunsAndGoes() async throws {
    let seen = Seen()
    seen.busy = false
    #expect(quitting(seen).should() == .terminateLater)
    try await settle()
    #expect(seen.stopped == 1 && seen.replies == [true] && seen.asked.isEmpty)
  }

  @Test func withAJobItAnswersMacOSAtOnceAndAsksOnTheSide() async throws {
    let seen = Seen(), quit = quitting(seen)
    #expect(quit.should() == .terminateLater)
    try await settle()
    // Nothing waits for the person: macOS has its answer, and the question stands on its own.
    #expect(seen.replies == [false] && seen.asked.count == 1 && seen.stopped == 0)
    // Quit chosen again while it is asked: no second question.
    #expect(quit.should() == .terminateCancel)
    #expect(seen.asked.count == 1)

    seen.asked[0](false) // keep working
    #expect(seen.again == 0)
    #expect(quit.should() == .terminateLater)
    try await settle()
    #expect(seen.asked.count == 2)

    seen.asked[1](true) // quit
    #expect(seen.again == 1)
    #expect(quit.should() == .terminateLater)
    try await settle()
    #expect(seen.stopped == 1 && seen.replies == [false, false, true] && seen.asked.count == 2)
  }
}
