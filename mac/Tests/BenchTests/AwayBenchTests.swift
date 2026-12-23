// A window of ours that is minimised is away, not gone. Another Space and full screen aren't tried: they take over
// what is on the screen.
import ApplicationServices
import os
import Testing
@testable import Bench
@testable import Hand

extension OnScreen {
  struct AwayBenchTests {
    @Test(arguments: Engine.allCases)
    func aMinimisedWindowIsAwayUntilItIsBack(_ engine: Engine) async throws {
      try await Stage.with(engine, "n=3&tricks=1") { stage in
        let id = stage.id, told = OSAllocatedUnfairLock(initialState: [Told]())
        func news() -> [Told] { told.withLock { $0 }.filter { switch $0 { case .usable, .gone: true; default: false } } }
        let hands = Hands(say: { one in told.withLock { $0.append(one) } })
        func ask(_ does: String, _ with: [String: Any]) async throws -> any Sendable {
          try Presence.check()
          return try await hands.answer(Request.read(JSONSerialization.data(withJSONObject: ["id": 1, "do": does, "with": with])).1)
        }
        /// The words it failed with.
        func failed(_ does: String, _ with: [String: Any]) async -> String {
          do { _ = try await ask(does, with); return "answered" } catch { return (error as? Sorry)?.words ?? "\(error)" }
        }
        let see: [String: Any] = ["window": id, "blank": [String](), "settle": 0]
        let sight = try #require(try await ask("see", see) as? Sight)
        let button = try #require(sight.controls.first { $0.name == "Cancel" }).mark
        let element = Element(try #require(Windows.element(try stage.seen)))

        try Presence.check()
        #expect(element.set(kAXMinimizedAttribute, kCFBooleanTrue) == .success)
        try await Task.sleep(for: .seconds(1.5))
        #expect(!Windows.isOnScreen(CGWindowID(id)))
        #expect(await failed("see", see) == "away")
        let glanced = await failed("glance", ["window": id, "at": [1, 1, 20, 20]])
        #expect(glanced == "away", "\(glanced)")
        #expect(await failed("still", ["window": id, "longest": 300, "blank": [String]()]) == "away")
        #expect(await failed("open", ["window": id]) == "away")
        #expect(await failed("open", ["window": id, "url": "http://127.0.0.1:\(stage.server.port)/?me=away"]) == "away")
        #expect(try await ask("press", ["window": id, "mark": button]) as? Did == .not(.away))
        #expect(try await ask("keys", ["window": id, "keys": "Tab"]) as? Did == .not(.away))
        _ = try await ask("watch", ["windows": [id]])
        #expect(news() == [], "not gone, and not usable while it is away")

        // `front` takes it out of the Dock. Activating is left out: the bench never takes the keyboard.
        try Presence.check()
        var activated: [pid_t] = []
        let pid = try #require(Screen.away(CGWindowID(id))).pid
        #expect(try Acts.front(Ask.OneWindow(window: id), activate: { activated.append($0); return true }) == .did(.press))
        #expect(activated == [pid])
        try await Task.sleep(for: .seconds(2))
        #expect(news() == [.usable(window: id)])
        #expect(try await ask("press", ["window": id, "mark": button]) as? Did == .did(.press))
        // Closed is gone, though Chromium leaves it in the window server's list. Another window first, so that it stays.
        if engine == .chromium {
          let person = Borrow.front()
          try Presence.check()
          _ = Menu.press(pid, "n", shift: false)
          try await Task.sleep(for: .seconds(1))
          if Borrow.front() != person { await Borrow.bringBack(person) }
          let window = Element(try #require(Windows.element(try stage.seen)))
          let found: Element? = window.element(kAXCloseButtonAttribute)
          let close = try #require(found)
          #expect(close.perform(kAXPressAction) == .success)
          try await Task.sleep(for: .seconds(2))
          #expect(await failed("see", see) == Windows.gone.words)
          #expect(try await ask("press", ["window": id, "mark": button]) as? Did == .not(.gone))
        }
        _ = try await ask("watch", ["windows": [Int]()])
      }
    }
  }
}
