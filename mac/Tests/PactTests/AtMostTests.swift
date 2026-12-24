import Testing
@testable import Pact

struct AtMostTests {
  @Test func waitsForTheWorkButNotLongerThanItWasTold() async {
    let flag = Flag()
    var began = ContinuousClock.now
    await atMost(.seconds(30)) { await flag.raise() }
    #expect(await flag.up && ContinuousClock.now - began < .seconds(15))
    began = .now
    // Work that never ends, and doesn't care that it was given up on.
    await atMost(.milliseconds(300)) { await withCheckedContinuation { (_: CheckedContinuation<Void, Never>) in } }
    #expect(ContinuousClock.now - began >= .milliseconds(300)) // and it came back at all
  }
}
