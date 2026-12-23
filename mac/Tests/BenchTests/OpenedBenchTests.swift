// Which new windows of a watched browser are told: only a real one that follows from an act of Pact's.
import ApplicationServices
import os
import Testing
@testable import Bench
@testable import Hand

extension OnScreen {
  struct OpenedBenchTests {
    @Test func onlyWhatFollowsFromPact() async throws {
      let person = Borrow.front()
      try await Stage.with(.chromium, "n=3&tricks=1&pop=1") { stage in
        let told = OSAllocatedUnfairLock(initialState: [Int]())
        let hands = Hands(say: { one in if case .opened(let window) = one { told.withLock { $0.append(window.id) } } })
        let pid = try stage.seen.pid
        func ask(_ does: String, _ with: [String: Any]) async throws {
          try Presence.check()
          let answer = try await hands.answer(Request.read(JSONSerialization.data(withJSONObject: ["id": 1, "do": does, "with": with])).1)
          if let did = answer as? Did { print("OPENED \(does) \(did)") }
        }
        func mark(_ name: String) async throws -> String {
          let line = try JSONSerialization.data(withJSONObject: ["id": 1, "do": "see", "with": ["window": stage.id, "blank": [String](), "settle": 0, "all": true]])
          let sight = try #require(try await hands.answer(Request.read(line).1) as? Sight)
          return try #require(sight.controls.first { $0.name == name }).mark
        }
        func back() async throws {
          try await Task.sleep(for: .seconds(2))
          if Borrow.front() != person { await Borrow.bringBack(person) }
        }
        try await back()
        try await ask("watch", ["windows": [stage.id]])

        // The person's own new window, with no act of Pact's before it.
        try Presence.check()
        _ = Menu.press(pid, "n", shift: false)
        try await back()
        #expect(told.withLock { $0 } == [], "their window was told")

        // A window that `open` makes, although an open is an act.
        try await ask("open", ["url": "http://127.0.0.1:\(stage.server.port)/?n=3&me=made", "bundle": OpenBenchTests.browser])
        try await back()
        #expect(told.withLock { $0 } == [], "the window open made was told")

        // A bubble, which follows from a press.
        try await ask("press", ["window": stage.id, "mark": try await mark("View site information")])
        try await back()
        #expect(told.withLock { $0 } == [], "a bubble was told")

        // A window the page opens when Pact presses.
        let before = Screen.windows(of: pid)
        try await ask("press", ["window": stage.id, "mark": try await mark("Sign in")])
        try await back()
        let new = Screen.windows(of: pid).subtracting(before).map(Int.init)
        print("OPENED new \(new) told \(told.withLock { $0 })")
        #expect(told.withLock { $0 }.count == 1 && new.contains(told.withLock { $0 }.first ?? 0))
        try await ask("watch", ["windows": [Int]()])
      }
      if Borrow.front() != person { await Borrow.bringBack(person) }
    }
  }
}
