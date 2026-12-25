import Testing
@testable import Hand

struct SettledTests {
  func settled(at now: Int, changed: Int, acted: Int? = nil) -> Bool {
    Watch.settled(now: .milliseconds(now), newest: .milliseconds(changed), acted: acted.map { .milliseconds($0) }, quiet: .milliseconds(300))
  }

  @Test func aWindowThatHasBeenStillIsNotWaitedFor() {
    #expect(settled(at: 60_000, changed: 1_000))
    #expect(settled(at: 60_000, changed: 1_000, acted: 2_000))
  }

  @Test func theQuietCountsFromTheLaterOfTheChangeAndTheAct() {
    #expect(!settled(at: 1_200, changed: 1_000))
    #expect(!settled(at: 5_100, changed: 1_000, acted: 5_000))
    #expect(settled(at: 5_300, changed: 1_000, acted: 5_000))
  }
}
