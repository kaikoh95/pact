// Keys for a window that isn't the app's focused one, on two windows of our own, with another app's window (the cover)
// over both and the person's app in front of that.
import AppKit
import os
import Testing
@testable import Bench
@testable import Hand

extension OnScreen {
  struct BorrowBenchTests {
    static func rows() -> [(id: Int, pid: pid_t)] {
      (CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? [])
        .filter { $0[kCGWindowLayer as String] as? Int == 0 && (($0[kCGWindowBounds as String] as? [String: Double])?["Height"] ?? 0) > 100 }
        .map { ($0[kCGWindowNumber as String] as! Int, $0[kCGWindowOwnerPID as String] as! pid_t) }
    }
    static func element(_ window: Int) throws -> Element { Element(try #require(Windows.element(try Windows.find(window)))) }
    static func move(_ window: Int, to point: CGPoint) throws {
      var point = point
      try element(window).set(kAXPositionAttribute, AXValueCreate(.cgPoint, &point)!)
    }

    @Test(arguments: Engine.allCases)
    func theOtherWindowOfAnApp(_ engine: Engine) async throws {
      let person = Borrow.front()
      try await Stage.with(engine, "kinds=1") { stage in
        let pid = try stage.seen.pid, w1 = stage.id
        let told = OSAllocatedUnfairLock(initialState: [Told]())
        let hands = Hands(say: { news in told.withLock { $0.append(news) } })
        func ask(_ does: String, _ with: [String: Any], borrowing: Bool = false, idle: Double? = nil) async throws -> Did {
          try Presence.check()
          var with = with
          if borrowing { with["borrow"] = true }
          let line = try JSONSerialization.data(withJSONObject: ["id": 1, "do": does, "with": with])
          let request = try Request.read(line).1
          let answer: any Sendable
          if let idle { answer = try await Borrow.$idleSince.withValue({ idle }) { try await hands.answer(request) } }
          else { answer = try await hands.answer(request) }
          return try #require(answer as? Did)
        }
        func field(_ window: Int, _ id: String) async throws -> Element {
          for all in [false, true] {
            if let node = try await Tree.read(try Windows.find(window), all: all).first(where: { $0.id == id }) { return node.element }
          }
          throw Sorry("no \(id) in \(window)")
        }
        func mark(_ window: Int, _ name: String) async throws -> String {
          let line = try JSONSerialization.data(withJSONObject: ["id": 1, "do": "see", "with": ["window": window, "blank": [String](), "settle": 0, "all": true]])
          var names: [String] = []
          // A window's page reaches the accessibility tree a moment after it has loaded.
          for _ in 0..<25 {
            let sight = try #require(try await hands.answer(Request.read(line).1) as? Sight)
            if let found = sight.controls.first(where: { $0.name == name }) { return found.mark }
            names = sight.controls.map(\.name)
            try await Task.sleep(for: .milliseconds(200))
          }
          throw Sorry("no \(name) among \(names)")
        }
        func focusedWindow() -> Element? { Element.app(pid).element(kAXFocusedWindowAttribute) }

        // A second window, beside the first. Chromium makes itself the front app as it starts, so here the person is
        // "in the browser": ⌘N waits, and their window is the main one again afterwards.
        let second = "http://127.0.0.1:\(stage.server.port)/?me=two-\(stage.me)&kinds=1"
        let times = OSAllocatedUnfairLock(initialState: [String: ContinuousClock.Instant]())
        @Sendable func note(_ what: String) { times.withLock { $0[what] = .now } }
        var real = Opening.Mac.this
        real.running = { _ in pid }
        real.start = { _ in throw Sorry("The bench starts nothing.") }
        let base = real
        real.newWindow = { note("new"); return await base.newWindow($0) }
        real.makeMain = { base.makeMain($0); note("main") }
        real.bringBack = { await base.bringBack($0); note("back") }
        let ours = real
        func openAnother() async throws -> Int {
          try Presence.check()
          times.withLock { $0 = [:] }
          let json = #"{"url":"\#(second)","bundle":"com.google.chrome.for.testing"}"#
          return try await Opening.open(try JSONDecoder().decode(Ask.Open.self, from: Data(json.utf8)), on: ours).id
        }
        let w2: Int
        if engine == .chromium {
          let active = Borrow.isActive(pid)
          print("BORROW front: pid \(pid), front() \(Borrow.front()), main \(base.mainWindow(pid).map(String.init) ?? "-"), w1 \(w1)")
          w2 = try await openAnother()
          let at = times.withLock { $0 }
          print("BORROW \(engine): active \(active); ⌘N with the person in the browser: theirs main again \(at["main"].map { "\($0 - at["new"]!)" } ?? "no") after ⌘N")
          let one = try Self.element(w1)
          #expect(!active || focusedWindow() == one, "their window is the main one again")
        } else {
          stage.child.say("second \(second) 300 340")
          w2 = try #require(try await stage.child.next("second")["second"] as? Int)
        }
        for _ in 0..<50 where try await stage.server.events("two-\(stage.me)").isEmpty { try await Task.sleep(for: .milliseconds(100)) }
        try await Task.sleep(for: .milliseconds(600))
        try Self.move(w2, to: CGPoint(x: 280, y: 340))
        try await Task.sleep(for: .milliseconds(500))
        _ = await Tree.wake(try Windows.find(w2))
        print("BORROW \(engine): W2 loaded \(try await stage.server.events("two-\(stage.me)").count) events, at \(try Windows.find(w2).frame), nodes \(try await Tree.read(try Windows.find(w2), all: true).count), ws front \(NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0) lsapp \(try frontApp().trimmingCharacters(in: .newlines))")
        let words = "Zoë's 3rd order: 12 ½ lamps"
        let rich = try await mark(w2, "Comment")

        // With the person in the app: nothing is sent. With their yes, it is, and their window comes back.
        if engine == .chromium, Borrow.isActive(pid) {
          try Self.element(w1).set(kAXMainAttribute, kCFBooleanTrue)
          try await Task.sleep(for: .milliseconds(300))
          let before = try await field(w2, "k-textbox").get(kAXValueAttribute, as: String.self) ?? ""
          let refused = try await ask("type", ["window": w2, "mark": rich, "words": words], idle: 5)
          #expect(refused == .not(.busy))
          #expect(try await ask("keys", ["window": w2, "keys": "Tab"], idle: 5) == .not(.busy))
          #expect((try await field(w2, "k-textbox").get(kAXValueAttribute, as: String.self) ?? "") == before)
          let one = try Self.element(w1)
          #expect(focusedWindow() == one)
          let yes = try await ask("type", ["window": w2, "mark": rich, "words": "yes", "clear": true], borrowing: true, idle: 5)
          print("BORROW \(engine): in the app: \(refused); with their yes: \(yes)")
          #expect(yes == .did(.keys))
          let again = try Self.element(w1)
          #expect(focusedWindow() == again)
        }

        // Behind: the person's app in front, the cover over the browser, W1 the focused window with a caret in it.
        if Borrow.front() != person { await Borrow.bringBack(person) }
        try #require(Borrow.front() == person)
        try await Task.sleep(for: .milliseconds(500))
        if engine == .chromium {
          #expect(told.withLock { $0 }.filter { if case .usable = $0 { true } else { false } } == [.usable(window: w2)], "usable once, after the app was left")
        }
        try Self.element(w1).set(kAXMainAttribute, kCFBooleanTrue)
        let caret = try await field(w1, "k-textbox")
        #expect(try await ask("type", ["window": w1, "mark": try await mark(w1, "Comment"), "words": "mine", "clear": true]).isDone)
        let at = caret.get(kAXSelectedTextRangeAttribute, as: AXValue.self).map { "\($0)".components(separatedBy: "value = ").last ?? "" }
        let cover = try Child(mac.appending(path: ".build/debug/Bench").path, ["cover", "250", "250", "1220", "700", "40"])
        defer { cover.end() }
        let coverID = try #require(try await cover.next("window")["window"] as? Int)
        try await Task.sleep(for: .milliseconds(700))
        func others() -> [Int] { Self.rows().map(\.id).filter { $0 != w1 && $0 != w2 } }
        func theirs() -> Bool { // the front app's first window stays above both of ours
          let all = Self.rows()
          guard let top = all.firstIndex(where: { $0.pid == person }) else { return true }
          return all.firstIndex { $0.id == w1 || $0.id == w2 }.map { top < $0 } ?? true
        }
        let order = others()
        let first = try Self.element(w1)
        func isOne() -> Bool { focusedWindow() == first }
        let did = try await ask("type", ["window": w2, "mark": rich, "words": words, "clear": true])
        let arrived = try await field(w2, "k-textbox").get(kAXValueAttribute, as: String.self) ?? ""
        print("BORROW \(engine): behind: \(did); W2 holds [\(arrived)]; front same \(Borrow.front() == person), others same \(others() == order), theirs on top \(theirs()), W1 focused again \(isOne())")
        #expect(did.isDone && arrived.trimmingCharacters(in: .newlines) == words)
        #expect(Borrow.front() == person && others() == order && theirs())
        #expect(others().contains(coverID))
        if engine == .webkit {
          let one = try Self.element(w1)
          #expect(focusedWindow() == one)
          #expect(Self.rows().map(\.id).filter { $0 == w1 || $0 == w2 } == [w1, w2])
          let now = caret.get(kAXSelectedTextRangeAttribute, as: AXValue.self).map { "\($0)".components(separatedBy: "value = ").last ?? "" }
          #expect(now == at && caret.get(kAXFocusedAttribute, as: Bool.self) == true, "caret \(at ?? "-") then \(now ?? "-")")
        }
        #expect((caret.get(kAXValueAttribute, as: String.self) ?? "").trimmingCharacters(in: .newlines) == "mine")

        if engine == .chromium {
          _ = try await openAnother()
          let at = times.withLock { $0 }
          print("BORROW \(engine): ⌘N behind: the front app was back \(at["back"].map { "\($0 - at["new"]!)" } ?? "(never taken)") after ⌘N")
          #expect(Borrow.front() == person && theirs())
        }
      }
      if Borrow.front() != person { await Borrow.bringBack(person) }
      #expect(Borrow.front() == person)
    }
  }
}

extension Did {
  var isDone: Bool { if case .did = self { true } else { false } }
}
