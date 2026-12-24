// `open` on the bench's own Chromium. The browser it finds is that one only: no other app on this Mac is looked at,
// and nothing is started.
import CoreGraphics
import Foundation
import Testing
@testable import Bench
@testable import Hand

extension OnScreen {
  struct OpenBenchTests {
    static let browser = "com.google.chrome.for.testing"

    @Test func anAddressAndAnApp() async throws {
      try await Stage.with(.chromium) { stage in
        let first = try stage.seen
        #expect(first.bundle == Self.browser)
        _ = try await Tree.read(first, all: false)
        var mac = Opening.Mac.this
        let pid = first.pid
        mac.running = { _ in pid }
        mac.start = { _ in throw Sorry("The bench starts nothing.") }
        let ours = mac
        let clock = ContinuousClock()
        func address(_ me: String) -> String { "http://127.0.0.1:\(stage.server.port)/?me=\(me)" }
        func arrived(_ me: String) async throws -> Duration {
          let began = clock.now
          for _ in 0..<50 where try await stage.server.events(me).isEmpty { try await Task.sleep(for: .milliseconds(100)) }
          #expect(try await !stage.server.events(me).isEmpty, "\(me) didn't arrive")
          return clock.now - began
        }
        func open(_ ask: String) async throws -> (window: Window, took: Duration) {
          try Presence.check()
          let decoded = try JSONDecoder().decode(Ask.Open.self, from: Data(ask.utf8))
          let began = clock.now
          let window = try await Opening.open(decoded, on: ours)
          return (window, clock.now - began)
        }

        // 1. No window: a new one, behind.
        let one = "open-new-\(stage.me)"
        let new = try await open(#"{"url":"\#(address(one))","bundle":"\#(Self.browser)"}"#)
        print("OPEN a new window: \(new.took), the page \(try await arrived(one)) later, url \(new.window.url ?? "-")")
        #expect(new.window.id != stage.id && !new.window.front)
        #expect(new.window.url?.contains(one) == true)

        // 2. Into the window just opened, which is the app's focused one.
        let two = "open-same-\(stage.me)"
        let same = try await open(#"{"url":"\#(address(two))","window":\#(new.window.id)}"#)
        print("OPEN into the focused window: \(same.took), the page \(try await arrived(two)) later")
        #expect(same.window.id == new.window.id && same.window.url?.contains(two) == true)

        // 3. Into the first window, while the new one is the app's focused one.
        let three = "open-other-\(stage.me)"
        do {
          let other = try await open(#"{"url":"\#(address(three))","window":\#(stage.id)}"#)
          print("OPEN into a window that isn't focused: \(other.took), the page \(try await arrived(three)) later")
          #expect(other.window.id == stage.id && other.window.url?.contains(three) == true)
        } catch let sorry as Sorry {
          print("OPEN into a window that isn't focused: \(sorry.words)")
          #expect(try await stage.server.events(three).isEmpty)
          #expect(try Windows.describe(new.window.id).url?.contains(two) == true) // nothing went elsewhere
        }

        // 4. An app: the window it has in front, and nothing is opened.
        let count = Screen.windows(of: pid).count
        let app = try await open(#"{"bundle":"\#(Self.browser)"}"#)
        print("OPEN the app: \(app.took)")
        // Which one that is depends on step 3: borrowed, it stays the main one of a Chromium that is behind.
        #expect([new.window.id, stage.id].contains(app.window.id) && Screen.windows(of: pid).count == count)
      }
    }

    /// What `see` waits by, for a watched window and for another.
    @Test func settlesByTheStreamOfAWatchedWindow() async throws {
      try await Stage.with(.webkit) { stage in
        let watching = Watching(person: false, say: { _ in })
        let clock = ContinuousClock()
        var began = clock.now
        #expect(await watching.settle(CGWindowID(stage.id), most: .seconds(3)) == false) // not watched
        try Presence.check()
        await watching.watch([stage.id])
        try await Task.sleep(for: .seconds(1))
        began = clock.now
        let streamed = await watching.settle(CGWindowID(stage.id), most: .seconds(3))
        let still = clock.now - began
        // As after a press of Pact's: the quiet counts from there, and what it set going is waited for.
        Deeds.shared.acted(try stage.seen.pid, window: CGWindowID(stage.id))
        stage.child.say("js let n = 0; const t = setInterval(() => { document.querySelector('h1').textContent = 'n' + n; if (++n > 14) clearInterval(t) }, 100)")
        try await Task.sleep(for: .milliseconds(100))
        began = clock.now
        _ = await watching.settle(CGWindowID(stage.id), most: .seconds(5))
        let moving = clock.now - began
        print("SETTLE still \(still), after 1.5 s of changes \(moving)")
        #expect(streamed && still < .milliseconds(100)) // it has been still for a second: nothing to wait for
        #expect(moving > .milliseconds(1400) && moving < .milliseconds(2300))
        await watching.end()
      }
    }
  }
}

extension OnScreen {
  struct FirstOpenBenchTests {
    /// Nothing of the browser has been read yet and the person's app is in front: it took 6.8 s.
    @Test func theFirstOpenFromBehindIsQuick() async throws {
      let person = Borrow.front()
      try await Stage.with(.chromium, "n=3") { stage in
        try await Task.sleep(for: .seconds(1))
        if Borrow.front() != person { await Borrow.bringBack(person) }
        try await Task.sleep(for: .seconds(1))
        var mac = Opening.Mac.this
        let pid = try stage.seen.pid
        mac.running = { _ in pid }
        mac.start = { _ in throw Sorry("The bench starts nothing.") }
        try Presence.check()
        let json = #"{"url":"http://127.0.0.1:\#(stage.server.port)/?n=3&me=first","bundle":"\#(OpenBenchTests.browser)"}"#
        let began = ContinuousClock.now
        _ = try await Opening.open(try JSONDecoder().decode(Ask.Open.self, from: Data(json.utf8)), on: mac)
        let took = ContinuousClock.now - began
        print("OPEN first, from behind: \(took)")
        #expect(took < .seconds(2))
        for _ in 0..<50 where try await stage.server.events("first").isEmpty { try await Task.sleep(for: .milliseconds(100)) }
        #expect(try await !stage.server.events("first").isEmpty)
      }
      if Borrow.front() != person { await Borrow.bringBack(person) }
    }
  }
}
