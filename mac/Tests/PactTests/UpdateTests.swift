import Foundation
import Testing
@testable import Pact

struct UpdateTests {
  @Test func theNoteCountsOnlyWhileItsInstallerRuns() {
    #expect(Update.waits("4242\n") { $0 == 4242 })
    #expect(!Update.waits("4242\n") { _ in false })
    for odd in [nil, "", "soon", "0", "1", "-5"] as [String?] { #expect(!Update.waits(odd) { _ in true }, "\(odd ?? "nil")") }
  }

  @Test func aNoticeIsLeftOutOnlyWhereTheWindowInFrontShowsIt() {
    let room = Notice(["id": "1", "title": "Trip", "body": "Ben wrote", "thread": "room-abc", "go": "/circles/abc", "here": ["/circles/abc"]])!
    #expect(room.shown(at: "/circles/abc") && !room.shown(at: "/circles/abd") && !room.shown(at: "/") && !room.shown(at: nil))
    let ask = Notice(["id": "2", "title": "Pact needs you", "thread": "needs", "go": "/job/j", "here": ["/", "/job/j"]])!
    #expect(ask.shown(at: "/") && ask.shown(at: "/job/j") && ask.shown(at: "/job/j/replay") && !ask.shown(at: "/promises"))
    #expect(Notice(["id": "3", "title": "x", "thread": "t", "go": "https://evil.example/"]) == nil)
  }
}
