import Foundation
import Testing
@testable import Hand

struct RunningTests {
  /// It happened in the middle of a purchase, and Pact took the window for closed.
  @Test func anAppThatMacOSForgetsForAMomentIsAskedForAgain() {
    var answers: [Int?] = [nil, nil, 7], pauses = 0
    #expect(Running.steady({ answers.removeFirst() }, alive: { true }, pause: { pauses += 1 }) == 7)
    #expect(pauses == 2)
  }

  @Test func onlyWhileItsProcessIsThereAndNeverForLong() {
    var asked = 0, pauses = 0
    #expect(Running.steady({ asked += 1; return nil as Int? }, alive: { false }, pause: { pauses += 1 }) == nil)
    #expect(asked == 1 && pauses == 0)
    #expect(Running.steady({ asked += 1; return nil as Int? }, alive: { true }, pause: { pauses += 1 }) == nil)
    #expect(asked == 6 && pauses == 5)
  }

  @Test func nobodyAsksMacOSPastIt() throws {
    let sources = URL(fileURLWithPath: #filePath).appendingPathComponent("../../../Sources/Hand").standardized
    let past = try FileManager.default.contentsOfDirectory(at: sources, includingPropertiesForKeys: nil).filter { file in
      try file.lastPathComponent != "Running.swift" && String(contentsOf: file, encoding: .utf8).contains("NSRunningApplication(processIdentifier")
    }
    #expect(past.map(\.lastPathComponent) == [])
  }
}
