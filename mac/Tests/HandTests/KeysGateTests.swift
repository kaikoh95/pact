import Testing
@testable import Hand

struct KeysGateTests {
  private func refused(_ error: any Error, _ why: WhyNot) -> Bool {
    if case Refused.no(.not(let said, _)) = error { said == why } else { false }
  }

  @Test(arguments: [WhyNot.gone, .secret])
  func beforeAnythingWentTheReasonIsSaidAsItIs(why: WhyNot) {
    var gate = Gate { why }
    #expect { try gate.pass() } throws: { refused($0, why) }
  }

  @Test func afterSomeWentItMayHaveHappened() async throws {
    var focused = true, sent: [Int] = []
    var gate = Gate { focused ? nil : .gone }
    await #expect {
      try await Touch.each([1, 2, 3], check: { try gate.pass() }) { sent.append($0); focused = $0 < 2 }
    } throws: { refused($0, .unsure) }
    #expect(sent == [1, 2])
  }

  @Test func theirHandOnTheMacEndsAnActThatBeganBeforeIt() async throws {
    let mine = Mine()
    #expect(mine.turn == 0)
    mine.theirs(used: false)
    #expect(mine.turn == 1 && mine.sinceUsed() == .infinity)
    mine.theirs(used: true)
    #expect(mine.sinceUsed() < 5)
    try Mine.$act.withValue(Mine.shared.turn) { try Mine.pass() }
    #expect { try Mine.$act.withValue(Mine.shared.turn - 1) { try Mine.pass() } } throws: { refused($0, .theirs) }
    try Mine.pass()
  }
}
