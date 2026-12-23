import CoreGraphics
import Testing
@testable import Bench

struct PresenceTests {
  @Test func nobodyOnlyWhenEveryReadingIsLongAgo() {
    #expect(Presence.nobodyThere([601, 10_000, 600.5]))
    #expect(!Presence.nobodyThere([601, 599, 10_000]))
    #expect(!Presence.nobodyThere([601, 600])) // over ten minutes
  }

  @Test func whatCannotBeReadCountsAsSomebody() {
    #expect(!Presence.nobodyThere([]))
    #expect(!Presence.nobodyThere([601, nil]))
    #expect(!Presence.nobodyThere([601, -1]))
    #expect(!Presence.nobodyThere([601, .nan]))
  }

  @Test func bothTablesAndEveryKind() {
    #expect(Presence.tables == [.hidSystemState, .combinedSessionState])
    let kinds: [CGEventType] = [.keyDown, .keyUp, .flagsChanged, .leftMouseDown, .leftMouseUp, .rightMouseDown, .rightMouseUp, .otherMouseDown,
      .otherMouseUp, .mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged, .scrollWheel, .tabletPointer, .tabletProximity]
    #expect(Presence.kinds == kinds)
    #expect(Presence.readings().count == 32)
  }
}
