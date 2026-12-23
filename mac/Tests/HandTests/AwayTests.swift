// A window that is minimised or on another Space is away, not gone.
import Testing
@testable import Hand

struct AwayTests {
  /// Measured: a closed window of Chromium stays in the window server's list of all windows, and on a Space. Only
  /// accessibility and the Space tell it from a minimised one.
  @Test func whatIsAwayAndWhatIsGone() {
    func away(_ exists: Bool, inApp: Bool, on: [Int], shown: Set<Int> = [1]) -> Bool {
      Windows.away(exists: exists, inAppsList: inApp, spaces: on, shown: shown)
    }
    #expect(away(true, inApp: true, on: [1])) // minimised, or its app hidden
    #expect(away(true, inApp: false, on: [4])) // another Space: accessibility doesn't list it
    #expect(!away(true, inApp: false, on: [1])) // closed
    #expect(!away(true, inApp: false, on: []))
    #expect(!away(false, inApp: false, on: [4]))
  }

  /// Said once, when it is on the screen again. Nothing while it is away.
  @Test func usableWhenItIsBack() async {
    let there = Box(false), said = Box([Told]())
    let waits = Usable(say: { told in said.change { $0.append(told) } })
    await waits.waitForReturn(7) { there.value }
    await waits.something(7)
    #expect(said.value == [])
    there.change { $0 = true }
    await waits.something(7)
    await waits.something(7)
    #expect(said.value == [.usable(window: 7)])
  }
}
