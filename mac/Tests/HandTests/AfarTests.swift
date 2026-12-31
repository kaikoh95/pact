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

  @Test func modifiers() throws {
    #expect(try Shortcut.flags("") == [] && Shortcut.flags("cmd+shift") == [.maskCommand, .maskShift])
    #expect(throws: (any Error).self) { try Shortcut.flags("cmd+x") }
  }
}
