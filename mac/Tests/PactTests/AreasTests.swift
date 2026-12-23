import AppKit
import Hand
import Testing
@testable import Pact

struct AreasTests {
  let areas = Areas(frames: [Frame(x: 10, y: 20, w: 100, h: 30), Frame(x: 200, y: 0, w: 64, h: 64)])

  @Test func aPointInAnAreaOrOnItsEdgeIsTaken() {
    for point in [CGPoint(x: 50, y: 30), CGPoint(x: 10, y: 20), CGPoint(x: 110, y: 50), CGPoint(x: 264, y: 64)] {
      #expect(areas.takes(point), "\(point)")
    }
  }
  @Test func anywhereElseIsNot() {
    for point in [CGPoint(x: 9.5, y: 30), CGPoint(x: 111, y: 30), CGPoint(x: 50, y: 51), CGPoint(x: 150, y: 10)] {
      #expect(!areas.takes(point), "\(point)")
    }
    #expect(!Areas(frames: []).takes(.zero))
  }

  @Test func aClickIsInThePageOutsideOrTheLayersOwn() {
    #expect(areas.clicked(CGPoint(x: 150, y: 100), inWindow: true) == .page)
    #expect(areas.clicked(CGPoint(x: 150, y: 100), inWindow: false) == .outside)
    #expect(areas.clicked(CGPoint(x: 50, y: 30), inWindow: true) == nil)
    // Another window lies over the layer there, so the click wasn't the layer's.
    #expect(areas.clicked(CGPoint(x: 50, y: 30), inWindow: false) == .outside)
  }

  @Test func pointsAreFromTheWindowsTopLeft() {
    // A window 200 from the top of a screen 1000 high. AppKit counts from the bottom.
    let window = CGRect(x: 100, y: 200, width: 400, height: 300)
    #expect(Screen.cocoa(window, tall: 1000) == NSRect(x: 100, y: 500, width: 400, height: 300))
    #expect(Screen.inside(NSPoint(x: 110, y: 790), of: window, tall: 1000) == CGPoint(x: 10, y: 10))
    #expect(Screen.inside(NSPoint(x: 99, y: 790), of: window, tall: 1000) == nil)
    #expect(Screen.inside(NSPoint(x: 110, y: 499), of: window, tall: 1000) == nil)
  }
}

struct PointingTests {
  func ms(_ n: Int) -> Duration { .milliseconds(n) }

  @Test func thePointerIsToldAtMostThirtyTimesASecond() {
    var pointing = Pointing(), told = 0
    for n in 0..<1000 { if case .tell = pointing.saw(CGPoint(x: n, y: 0), at: ms(n)) { told += 1 } }
    #expect(told <= 30 && told >= 28)
  }
  @Test func oneThatCameTooSoonIsAskedForAgain() {
    var pointing = Pointing()
    #expect(pointing.saw(CGPoint(x: 1, y: 1), at: ms(0)) == .tell(CGPoint(x: 1, y: 1)))
    #expect(pointing.saw(CGPoint(x: 2, y: 2), at: ms(10)) == .later(Pointing.gap - ms(10)))
    #expect(pointing.saw(CGPoint(x: 2, y: 2), at: ms(40)) == .tell(CGPoint(x: 2, y: 2)))
    #expect(pointing.saw(CGPoint(x: 2, y: 2), at: ms(90)) == .nothing) // it hasn't moved
  }
  @Test func leavingIsToldOnceAndAtOnce() {
    var pointing = Pointing()
    #expect(pointing.saw(nil, at: ms(0)) == .nothing) // never said to be there
    _ = pointing.saw(CGPoint(x: 1, y: 1), at: ms(5))
    #expect(pointing.saw(nil, at: ms(6)) == .tell(nil))
    #expect(pointing.saw(nil, at: ms(100)) == .nothing)
    #expect(pointing.saw(CGPoint(x: 1, y: 1), at: ms(200)) == .tell(CGPoint(x: 1, y: 1)))
  }
}
