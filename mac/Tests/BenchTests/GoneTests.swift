import Foundation
import Testing
@testable import Hand

extension OnScreen {
  /// A window that closes while something is asked of it is `gone` or a plain sentence, never a hang.
  struct GoneTests {
    @Test func aClosedWindow() async throws {
      try await Stage.with(.webkit) { stage in
        var page = Asking(stage)
        try await page.see()
        stage.child.say("quit")
        try await Task.sleep(for: .seconds(1))
        let clock = ContinuousClock(), began = clock.now
        #expect(try await page.act("press", "Pay $24.00") == .not(.gone))
        #expect(try await page.act("keys", nil, ["keys": "Return"]) == .not(.gone))
        await #expect(throws: Sorry.self) { try await page.see() }
        #expect(clock.now - began < .seconds(3))
      }
    }
  }
}
