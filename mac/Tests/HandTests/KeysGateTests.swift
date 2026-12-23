import Testing
@testable import Hand

struct KeysGateTests {
  /// Keys go to whatever window is focused when they arrive, so it is asked before each one.
  @Test func nothingSentIsBusy() {
    var gate = Gate { false }
    #expect { try gate.pass() } throws: { if case Refused.no(.not(.busy, _)) = $0 { true } else { false } }
  }

  @Test func afterSomeWentItMayHaveHappened() async throws {
    var focused = true, sent: [Int] = []
    var gate = Gate { focused }
    await #expect {
      try await Touch.each([1, 2, 3], check: { try gate.pass() }) { sent.append($0); focused = $0 < 2 }
    } throws: { if case Refused.no(.not(.unsure, _)) = $0 { true } else { false } }
    #expect(sent == [1, 2]) // the third never went: the person had taken their window back
  }
}
