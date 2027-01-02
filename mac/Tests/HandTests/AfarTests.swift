import CoreGraphics
import Foundation
import Testing
import os
@testable import Hand

struct AfarTests {
  private func afar(quiet: Duration = .seconds(30)) -> (Afar, @Sendable () -> [CGEventType]) {
    let posted = OSAllocatedUnfairLock<[CGEventType]>(initialState: [])
    return (Afar(quiet: quiet) { one in posted.withLock { $0.append(one.type) } }, { posted.withLock { $0 } })
  }
  private let a = CGPoint(x: 10, y: 10), b = CGPoint(x: 90, y: 40)

  @Test func movesAloneAndDragsWhileHeld() {
    let (afar, posted) = afar()
    #expect(!afar.leads)
    afar.move(to: a)
    #expect(afar.leads)
    afar.press(at: a, right: false, count: 1, flags: [])
    afar.move(to: b)
    afar.lift(at: b)
    afar.move(to: a)
    #expect(posted() == [.mouseMoved, .mouseMoved, .leftMouseDown, .leftMouseDragged, .leftMouseDragged, .leftMouseUp, .mouseMoved])
  }

  @Test func theHandAtTheMacLetsGoOnce() {
    let (afar, posted) = afar()
    afar.press(at: a, right: true, count: 1, flags: [])
    afar.yield()
    afar.yield()
    #expect(posted() == [.mouseMoved, .rightMouseDown, .rightMouseUp] && !afar.leads)
  }

  @Test(.timeLimit(.minutes(1))) func aLineThatDropsLetsGo() async throws {
    let (afar, posted) = afar(quiet: .milliseconds(50))
    afar.press(at: a, right: false, count: 1, flags: [])
    while posted().last != .leftMouseUp { try await Task.sleep(for: .milliseconds(10)) }
  }

  @Test func theEdgesAreOnTheScreenAndArePushedAgainst() {
    let screen = CGRect(x: 0, y: 0, width: 1728, height: 1117)
    #expect(Whole.place([1, 1], on: screen) == CGPoint(x: 1727, y: 1116) && Whole.place([0.5, 0], on: screen) == CGPoint(x: 864, y: 0))
    let low = CGPoint(x: 864, y: 1116), middle = CGPoint(x: 864, y: 500)
    #expect(Whole.push(from: low, to: low, on: screen) == (0, 20))
    #expect(Whole.push(from: middle, to: low, on: screen) == (0, 616))
    #expect(Whole.push(from: middle, to: CGPoint(x: 860, y: 503), on: screen) == (-4, 3))
    #expect(Whole.push(from: middle, to: CGPoint(x: 864, y: 0), on: screen) == (0, -500))
  }

  @Test func modifiers() throws {
    #expect(try Shortcut.flags("") == [] && Shortcut.flags("cmd+shift") == [.maskCommand, .maskShift])
    #expect(throws: (any Error).self) { try Shortcut.flags("cmd+x") }
  }
}
