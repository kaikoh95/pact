import Testing
@testable import Hand

/// A look before an act waits only for what is still moving, not for a length of time from the asking.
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
    #expect(!settled(at: 5_100, changed: 1_000, acted: 5_000)) // nothing has moved yet since the press
    #expect(settled(at: 5_300, changed: 1_000, acted: 5_000))
  }
}
