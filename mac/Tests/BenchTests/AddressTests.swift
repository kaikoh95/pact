import ApplicationServices
import Foundation
import Testing
@testable import Bench
@testable import Hand

extension OnScreen {
  /// What opening an address behind other windows is made of. In Chromium, which is a browser.
  struct AddressTests {
    @Test func aNewWindowAndAnAddressInIt() async throws {
      try await Stage.with(.chromium) { stage in
        let first = try stage.seen
        _ = try await Tree.read(first, all: false)
        func windows() -> [CGWindowID] {
          Windows.order().filter { id in (try? Windows.find(Int(id))).map { $0.pid == first.pid && $0.frame.height > 200 } ?? false }
        }
        let before = Set(windows())
        try Presence.check()
        #expect(Menu.press(first.pid, "n", shift: false) == .did(.press))
        var new: CGWindowID?
        for _ in 0..<50 where new == nil {
          try await Task.sleep(for: .milliseconds(100))
          new = windows().first { !before.contains($0) }
        }
        let window = try Windows.find(Int(try #require(new, "no new window within 5 s")))
        try await Task.sleep(for: .milliseconds(500))
        let me = "address-\(stage.me)"
        try Presence.check()
        let did = try await Address.go("http://127.0.0.1:\(stage.server.port)/?me=\(me)", in: window)
        #expect(did == .did(.value))
        for _ in 0..<50 where try await stage.server.events(me).isEmpty { try await Task.sleep(for: .milliseconds(100)) }
        #expect(try await !stage.server.events(me).isEmpty, "the page didn't arrive")
        #expect(try Windows.describe(Int(window.id)).url?.contains(me) == true)
      }
    }
  }
}
