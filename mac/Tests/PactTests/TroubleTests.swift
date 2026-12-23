// What happens when a page won't load or keeps crashing, and when an app doesn't answer as the layer arrives.
import AppKit
import Hand
import Testing
import WebKit
@testable import Pact

@MainActor @Suite(.serialized, .timeLimit(.minutes(1))) struct TroubleTests {
  @Test func aPageThatCrashesIsLoadedAgainThreeTimesInAMinute() async throws {
    let site = try await Site(PageTests.html)
    let (page, seen) = try await PageTests().page(.window, site)
    var gaveUp = 0, lost = 0
    page.gaveUp = { gaveUp += 1 }
    page.lost = { lost += 1 }
    let began = ContinuousClock.now
    for second in 0..<3 { page.crashed(at: began + .seconds(second)) }
    #expect(gaveUp == 0 && lost == 3)
    page.crashed(at: began + .seconds(30))
    #expect(gaveUp == 1 && lost == 4)
    // A minute on, the old ones no longer count.
    page.crashed(at: began + .seconds(100))
    #expect(gaveUp == 1)
    try await PageTests().until { seen.loaded > 1 }
    _ = site // it answers only while somebody holds it
  }

  @Test func theWindowSaysInOneLineThatItKeepsStoppingAndTriesAgainWhenTold() async throws {
    let window = MainWindowTests().window()
    var tried = 0
    window.trouble("Pact's window keeps stopping.") { tried += 1 }
    let cover = try #require(window.window.contentView?.subviews.compactMap { $0 as? Cover }.first)
    #expect(!cover.isHidden && cover.words.stringValue == "Pact's window keeps stopping." && cover.button.title == "Try again")
    cover.button.performClick(nil)
    #expect(tried == 1 && cover.words.isHidden)
  }

  /// The layer has nothing of its own to say it on, so it is tried again by itself first, and then said in the window.
  @Test func theLayersPageThatCannotLoadIsTriedAgainAndThenSaid() async throws {
    var said: [String] = []
    let page = Page(.stage, address: URL(string: "http://127.0.0.1:49151")!, secret: PageTests.secret, open: { _ in })
    var failures = 0
    let mac = FakeDesk() // its desk doesn't hold it
    let stage = Stage.of(page, panel: Panel.make(), desk: mac.desk, quiet: true, go: { _ in },
                         waits: [.milliseconds(20), .milliseconds(20), .milliseconds(20)], trouble: { words, _ in said.append(words) })
    let failed = page.failed
    page.failed = { failures += 1; failed() }
    for _ in 0..<500 where said.isEmpty { try await Task.sleep(for: .milliseconds(10)) }
    #expect(said == ["What Pact shows over other windows couldn't load."] && failures == 4)
    _ = (stage, mac)
  }

  @Test func whatAnAppDidNotAnswerIsAskedAgainAFewTimes() async throws {
    var asked = 0
    let one = Asking(times: 3, every: .milliseconds(20)) { asked += 1; return asked == 3 }
    try await Task.sleep(for: .milliseconds(200))
    #expect(asked == 3) // answered the third time
    var never = 0
    let other = Asking(times: 3, every: .milliseconds(20)) { never += 1; return false }
    try await Task.sleep(for: .milliseconds(300))
    #expect(never == 4) // at once, and three times more
    var dropped = 0
    Asking(times: 3, every: .milliseconds(20)) { dropped += 1; return false }.stop()
    try await Task.sleep(for: .milliseconds(100))
    #expect(dropped == 1)
    _ = (one, other)
  }
}
