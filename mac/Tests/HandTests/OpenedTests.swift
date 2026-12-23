import CoreGraphics
import Testing
@testable import Hand

/// Which new windows of a watched app the service hears of. A person's own must never become Pact's.
struct OpenedTests {
  func tells(_ sinceAct: Double?, front: Bool = false, theirs: Double = 100, browser: Bool = true, subrole: String? = "AXStandardWindow") -> Bool {
    Watch.tells(sinceAct: sinceAct, front: front, sinceTheirs: theirs, browser: browser, subrole: subrole)
  }

  @Test func onlyWhatFollowsFromAnAct() {
    #expect(tells(0.2) && tells(5))
    #expect(!tells(nil) && !tells(5.1))
  }

  @Test func inFrontNotOnceTheyHaveTouchedAKeyOrTheMouse() {
    #expect(tells(2, front: true, theirs: 3))
    #expect(!tells(2, front: true, theirs: 1.5))
    #expect(tells(2, front: false, theirs: 0.1)) // behind, their keys go elsewhere
  }

  @Test func inABrowserOnlyARealWindow() {
    #expect(!tells(1, subrole: "AXUnknown")) // a bubble, such as "Save card?" (measured)
    #expect(!tells(1, subrole: nil))
    #expect(tells(1, browser: false, subrole: "AXDialog"))
  }

  @Test func whatOpenMadeIsNeverNews() {
    let deeds = Deeds()
    deeds.opening(7, true)
    #expect(deeds.isOpening(7) && !deeds.isOpening(8))
    deeds.made(31)
    deeds.opening(7, false)
    #expect(deeds.wasMade(31) && !deeds.wasMade(32) && !deeds.isOpening(7))
  }

  @Test func theLastActOfEachApp() {
    let deeds = Deeds()
    #expect(deeds.since(7) == nil)
    deeds.acted(7, window: 31)
    #expect((deeds.since(7) ?? 9) < 1 && deeds.since(8) == nil)
    #expect(deeds.lastAct(31) != nil && deeds.lastAct(32) == nil)
  }
}
