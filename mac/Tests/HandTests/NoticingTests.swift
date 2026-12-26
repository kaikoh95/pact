import CoreGraphics
import Testing
@testable import Hand

struct NoticingTests {
  private typealias Heard = Noticing.Heard
  private let here = CGPoint(x: 100, y: 100)
  private func ms(_ value: Int) -> Duration { .milliseconds(value) }

  @Test func whatPactPostedIsNobodysTouch() {
    var noticing = Noticing()
    for kind in [Noticing.Kind.button, .key, .wheel, .move] {
      #expect(noticing.heard(kind, mine: true, at: here, time: ms(0)) { false } == Heard())
    }
  }

  @Test func thePointerHasToTravelBeforeItCounts() {
    var noticing = Noticing()
    #expect(noticing.heard(.move, mine: false, at: here, time: ms(0)) { false } == Heard())
    #expect(noticing.heard(.move, mine: false, at: CGPoint(x: 102, y: 102), time: ms(10)) { false } == Heard())
    #expect(noticing.heard(.move, mine: false, at: CGPoint(x: 103, y: 103), time: ms(20)) { false } == Heard(stops: true, tells: .move))
    #expect(noticing.heard(.move, mine: false, at: CGPoint(x: 104, y: 104), time: ms(30)) { false } == Heard())
  }

  @Test func itIsMeasuredFromWherePactLeftThePointer() {
    var noticing = Noticing()
    _ = noticing.heard(.move, mine: false, at: here, time: ms(0)) { false }
    _ = noticing.heard(.move, mine: true, at: CGPoint(x: 500, y: 500), time: ms(10)) { false }
    #expect(noticing.heard(.move, mine: false, at: CGPoint(x: 501, y: 501), time: ms(20)) { false } == Heard())
    #expect(noticing.heard(.move, mine: false, at: CGPoint(x: 505, y: 500), time: ms(30)) { false } == Heard(stops: true, tells: .move))
  }

  @Test func aButtonOrAKeyOutsidePactIsUse() {
    var noticing = Noticing()
    #expect(noticing.heard(.button, mine: false, at: here, time: ms(0)) { false } == Heard(stops: true, tells: .use))
    #expect(noticing.heard(.key, mine: false, at: here, time: ms(300)) { false } == Heard(stops: true, tells: .use))
  }

  @Test func insidePactsOwnWindowsAndTheWheelOnlyPause() {
    var noticing = Noticing()
    #expect(noticing.heard(.button, mine: false, at: here, time: ms(0)) { true } == Heard(stops: true, tells: .move))
    #expect(noticing.heard(.key, mine: false, at: here, time: ms(300)) { true } == Heard(stops: true, tells: .move))
    #expect(noticing.heard(.wheel, mine: false, at: here, time: ms(600)) { false } == Heard(stops: true, tells: .move))
  }

  @Test func theSameNewsIsNotSaidAgainAtOnceButPactStillStops() {
    var noticing = Noticing()
    #expect(noticing.heard(.key, mine: false, at: here, time: ms(0)) { false }.tells == .use)
    #expect(noticing.heard(.key, mine: false, at: here, time: ms(100)) { false } == Heard(stops: true))
    #expect(noticing.heard(.wheel, mine: false, at: here, time: ms(120)) { false } == Heard(stops: true, tells: .move))
    #expect(noticing.heard(.button, mine: false, at: here, time: ms(250)) { false } == Heard(stops: true, tells: .use))
  }
}
