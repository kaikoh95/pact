import Foundation
import Testing
@testable import Hand

struct BorrowTests {
  func way(_ app: Borrow.App, focused: Bool = false, active: Bool = false, asked: Bool = false, idle: Double = 5) -> Borrow.Way {
    Borrow.way(focused: focused, active: active, asked: asked, idle: idle, app: app)
  }

  /// Which kind an app is comes from what its page's tree says, never from its name.
  @Test func theKindIsReadFromThePage() {
    #expect(Borrow.App(pageSays: ["AXRole", "ChromeAXNodeId", "AXCaretBrowsingEnabled"]) == .chromium)
    #expect(Borrow.App(pageSays: ["AXRole", "AXCaretBrowsingEnabled"]) == .webkit)
    #expect(Borrow.App(pageSays: ["AXRole"]) == .other)
    #expect(Borrow.App(pageSays: nil) == .other)
  }

  @Test func theFocusedWindowNeedsNothing() {
    for app in [Borrow.App.webkit, .chromium, .other] { #expect(way(app, focused: true, active: true) == .direct) }
  }

  @Test func behindItIsBorrowedWhereThatMovesNothing() {
    #expect(way(.webkit) == .borrow)
    #expect(way(.chromium) == .borrow)
    #expect(way(.other) == .busy) // never by itself: making its window main may bring the app forward
  }

  @Test func whileThePersonUsesTheAppOnlyAYesOrNobodyForAMinute() {
    #expect(way(.webkit, active: true) == .busy)
    #expect(way(.webkit, active: true, idle: 59.9) == .busy)
    #expect(way(.webkit, active: true, idle: 60) == .borrow)
    #expect(way(.chromium, active: true, asked: true) == .borrow)
    #expect(way(.other, active: true, idle: 600) == .busy)
    #expect(way(.other, asked: true) == .borrow)
  }

  @Test func itStopsAsSoonAsThePersonComesBack() {
    func stop(active: Bool, startedActive: Bool, asked: Bool = false, idle: Double = 100) -> Bool {
      Borrow.stop(active: active, startedActive: startedActive, asked: asked, idle: idle)
    }
    #expect(!stop(active: false, startedActive: false, idle: 0))
    #expect(stop(active: true, startedActive: false))
    #expect(!stop(active: true, startedActive: true, idle: 61))
    #expect(stop(active: true, startedActive: true, idle: 1)) // nobody was there, and now somebody is
    #expect(!stop(active: true, startedActive: true, asked: true, idle: 0))
  }

  @Test func theFocusGoesBackUnlessThePersonChangedIt() {
    func back(_ app: Borrow.App, interrupted: Bool = false, stillOurs: Bool = true, previousThere: Bool = true) -> Bool {
      Borrow.givesBack(app: app, interrupted: interrupted, stillOurs: stillOurs, previousThere: previousThere)
    }
    #expect(back(.webkit))
    #expect(back(.other))
    #expect(!back(.chromium)) // that would lift their window over other apps
    #expect(back(.chromium, interrupted: true)) // unless they are there to use it
    #expect(!back(.webkit, stillOurs: false))
    #expect(!back(.webkit, previousThere: false))
  }

  /// After `busy`, the news comes once: when the app is left, the window is the focused one, or nobody is there.
  @Test func usableIsSaidOnce() async {
    let now = Box((focused: false, active: true, idle: 10.0)), said = Box([Told]()), slept = Box([Double]())
    let waits = Usable(say: { told in said.change { $0.append(told) } },
                       sleep: { seconds in slept.change { $0.append(seconds) }; try await Task.sleep(for: .seconds(3600)) })
    await waits.wait(for: 4, app: .webkit) { now.value }
    await waits.something(4)
    #expect(said.value == [])
    await Task.yield()
    now.change { $0.active = false }
    await waits.something(4)
    await waits.something(4)
    #expect(said.value == [.usable(window: 4)])
  }

  @Test func afterAQuietMinuteOneTimerTells() async throws {
    let idle = Box(10.0), said = Box([Told]()), slept = Box([Double]())
    let waits = Usable(say: { told in said.change { $0.append(told) } },
                       sleep: { seconds in slept.change { $0.append(seconds) }; idle.change { $0 += seconds } })
    await waits.wait(for: 4, app: .webkit) { (false, true, idle.value) }
    for _ in 0..<100 where said.value.isEmpty { try await Task.sleep(for: .milliseconds(5)) }
    #expect(said.value == [.usable(window: 4)])
    #expect(slept.value == [50]) // one, for the time that was left
  }
}

final class Box<Value: Sendable>: @unchecked Sendable {
  private let lock = NSLock()
  private var held: Value
  init(_ value: Value) { held = value }
  var value: Value { lock.withLock { held } }
  func change(_ work: (inout Value) -> Void) { lock.withLock { work(&held) } }
}
