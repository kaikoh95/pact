// The parts of watching that need no screen: what to tell, and when.
import CoreGraphics
import Foundation
import os
import Testing
@testable import Hand

struct WatchTests {
  func at(_ seconds: Double) -> Duration { .milliseconds(Int(seconds * 1000)) }
  func picture(_ value: UInt8) -> Patches { Patches(repeating: value, count: 2560) }

  @Test func onlyAWatchedWindowTellsThatItChanged() {
    let changes = Changes()
    changes.watch([1])
    for window in [1, 2] as [CGWindowID] {
      #expect(!changes.saw(window, picture(10), at: at(0)))
      #expect(!changes.saw(window, picture(90), at: at(1)))
    }
    #expect(!changes.saw(2, nil, at: at(5)))
    #expect(!changes.saw(1, nil, at: at(1.9)))
    #expect(changes.saw(1, nil, at: at(2))) // a stream with nothing new says that time passed
    #expect(!changes.saw(1, nil, at: at(3)))
  }

  @Test func whatStaysWatchedKeepsItsPast() {
    let changes = Changes()
    changes.watch([1])
    _ = changes.saw(1, picture(10), at: at(0))
    changes.watch([1, 2])
    _ = changes.saw(1, picture(90), at: at(1))
    #expect(changes.saw(1, nil, at: at(2)))
    changes.watch([2])
    changes.watch([1, 2])
    #expect(!changes.saw(1, picture(10), at: at(3))) // from the start again
  }

  /// macOS draws its "being shared" sign over the window's top left corner, a moment after the stream starts.
  /// These are the patches it changed in a window 640 by 472 on this Mac.
  @Test func theSharingSignIsNotAChange() {
    let changes = Changes()
    changes.watch([1])
    changes.shape(1, CGSize(width: 640, height: 472))
    func with(_ patches: [Int]) -> Patches {
      var all = picture(100)
      for one in patches { all[one] = 121 }
      return all
    }
    let sign = (0...1).flatMap { row in (5...10).map { row * 64 + $0 } }
    _ = changes.saw(1, with([]), at: at(0))
    _ = changes.saw(1, with(sign), at: at(1))
    #expect(!changes.saw(1, nil, at: at(3)))
    // A letter beside it, and below it, still counts.
    for (start, place) in [(4.0, 14), (8.0, 4 * 64 + 6)] {
      _ = changes.saw(1, with([place]), at: at(start))
      #expect(changes.saw(1, nil, at: at(start + 1)), "\(place)")
    }
  }

  /// A recording's stream makes slightly other patches than the one that only watched.
  @Test func anotherStreamStartsFromWhatItShows() {
    let changes = Changes()
    changes.watch([1])
    _ = changes.saw(1, picture(10), at: at(0))
    changes.restart(1)
    _ = changes.saw(1, picture(90), at: at(1))
    #expect(!changes.saw(1, nil, at: at(3)))
    _ = changes.saw(1, picture(30), at: at(4))
    #expect(changes.saw(1, nil, at: at(5)))
  }

  /// A stream may say little about a still page, so a change is told on time without another picture.
  @Test func aChangeIsToldASecondLaterEvenWithNothingAfterIt() async throws {
    let changes = Changes(), told = OSAllocatedUnfairLock(initialState: [(Told, ContinuousClock.Instant)]())
    changes.watch([1])
    let began = ContinuousClock.now
    let say: @Sendable (Told) -> Void = { news in told.withLock { $0.append((news, .now)) } }
    for light in [false, true] {
      Watch.look(1, .picture(FakeFrames.picture(1, light: light), .zero), changes, began, say)
    }
    let changed = ContinuousClock.now
    for _ in 0..<1000 where told.withLock({ $0.isEmpty }) { try await Task.sleep(for: .milliseconds(10)) }
    try await Task.sleep(for: .milliseconds(300)) // and only once
    let all = told.withLock { $0 }
    #expect(all.map(\.0) == [.changed(window: 1)])
    if let one = all.first { #expect(one.1 - changed >= .milliseconds(990) && one.1 - changed < .seconds(4)) } // later than a second only because the Mac is busy
  }

  @Test func settlingGoesByWhenSomethingNewLastCame() {
    let changes = Changes()
    changes.watch([1])
    #expect(changes.newest(1) == nil) // no stream yet
    _ = changes.saw(1, picture(10), at: at(1))
    #expect(changes.newest(1) == at(1))
    _ = changes.saw(1, picture(10), at: at(2))
    #expect(changes.newest(1) == at(1))
    _ = changes.saw(1, picture(90), at: at(3))
    #expect(changes.newest(1) == at(3))
  }

  @Test func theFrontIsToldOnlyWhenItIsAnother() {
    var front = FrontNews()
    #expect(front.saw(top: 5, watched: [1, 2]) == nil) // none was, none is
    #expect(front.saw(top: 1, watched: [1, 2]) == .front(window: 1))
    #expect(front.saw(top: 1, watched: [1, 2]) == nil)
    #expect(front.saw(top: 2, watched: [1, 2]) == .front(window: 2))
    #expect(front.saw(top: 5, watched: [1, 2]) == .front(window: nil))
    #expect(front.saw(top: nil, watched: [1, 2]) == nil)
    #expect(front.saw(top: 2, watched: []) == nil)
  }

  @Test func aWindowIsFollowedAtMostFourTimesASecond() {
    var pace = Pace(gap: .milliseconds(250))
    #expect(pace.ask(1, at: at(0)) == .zero)
    #expect(pace.ask(1, at: at(0.01)) == nil) // one is on its way, and will find the newest place
    pace.began(1, at: at(0.01))
    #expect(pace.ask(1, at: at(0.1)) == .milliseconds(160))
    #expect(pace.ask(2, at: at(0.1)) == .zero)
    pace.began(1, at: at(0.26))
    #expect(pace.ask(1, at: at(2)) == .zero)
  }

  @Test func sleepAndLockAreToldOnceEach() {
    var awake = Awake()
    #expect(awake.heard(.screenOff) == .awake(awake: false, locked: false))
    #expect(awake.heard(.sleeping) == nil)
    #expect(awake.heard(.locked) == .awake(awake: false, locked: true))
    #expect(awake.heard(.woke) == nil) // the display is still off
    #expect(awake.heard(.screenOn) == .awake(awake: true, locked: true))
    #expect(awake.heard(.unlocked) == .awake(awake: true, locked: false))
    #expect(awake.heard(.unlocked) == nil)
  }

  @Test func theStreamIsCutToTheWindowOnTheScreenThatHasMostOfIt() {
    let displays = [CGRect(x: 0, y: 0, width: 1440, height: 900), CGRect(x: -1920, y: -100, width: 1920, height: 1080)]
    let inside = WindowStream.cut(CGRect(x: 100, y: 50, width: 800, height: 600), displays: displays)
    #expect(inside?.display == 0 && inside?.source == CGRect(x: 100, y: 50, width: 800, height: 600))
    let mostly = WindowStream.cut(CGRect(x: -600, y: 0, width: 800, height: 600), displays: displays)
    #expect(mostly?.display == 1 && mostly?.source == CGRect(x: 1320, y: 100, width: 600, height: 600))
    #expect(WindowStream.cut(CGRect(x: 5000, y: 0, width: 800, height: 600), displays: displays) == nil)
  }
}
