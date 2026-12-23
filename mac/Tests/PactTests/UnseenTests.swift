import AppKit
import Testing
@testable import Pact

/// Nothing is drawn for nobody: a locked Mac and a sleeping display stop the pages.
@MainActor struct UnseenTests {
  let workspace = NotificationCenter(), everywhere = NotificationCenter()

  @Test func saysWhenNobodyCanSeeTheScreenAndWhenSomebodyCanAgain() {
    var said: [Bool] = []
    let unseen = Unseen(workspace: workspace, everywhere: everywhere) { said.append($0) }
    workspace.post(name: NSWorkspace.screensDidSleepNotification, object: nil)
    workspace.post(name: NSWorkspace.screensDidWakeNotification, object: nil)
    everywhere.post(name: Unseen.locked, object: nil)
    everywhere.post(name: Unseen.unlocked, object: nil)
    workspace.post(name: NSWorkspace.sessionDidResignActiveNotification, object: nil)
    workspace.post(name: NSWorkspace.sessionDidBecomeActiveNotification, object: nil)
    #expect(said == [true, false, true, false, true, false])
    #expect(!unseen.now)
  }

  /// The display wakes to the lock screen, so it takes both to be seen again.
  @Test func aDisplayThatWakesOnALockedMacIsStillUnseen() {
    var said: [Bool] = []
    let unseen = Unseen(workspace: workspace, everywhere: everywhere) { said.append($0) }
    everywhere.post(name: Unseen.locked, object: nil)
    workspace.post(name: NSWorkspace.screensDidSleepNotification, object: nil)
    workspace.post(name: NSWorkspace.screensDidWakeNotification, object: nil)
    #expect(unseen.now && said == [true])
    everywhere.post(name: Unseen.unlocked, object: nil)
    #expect(!unseen.now && said == [true, false])
  }
}
