// A finger's acts from a phone on a real Chromium window of ours, asked of the hands as the service asks them, with
// the live picture running. Prints how long each takes.
import ApplicationServices
import Foundation
import os
import Testing
@testable import Bench
@testable import Hand

extension OnScreen {
  struct FingersBenchTests {
    /// The page's server, our Chromium with the page, and hands that watch it.
    private struct Phone {
      let server: Child, browser: Child, port: Int, window: Int, hands: Hands, front: String
      /// The time of the last live picture, which is what a finger is on.
      let drawn = OSAllocatedUnfairLock(initialState: 0.0)
      var origin = CGPoint.zero

      func events(_ type: String) async throws -> [[String: Any]] {
        let (data, _) = try await URLSession.shared.data(from: URL(string: "http://127.0.0.1:\(port)/events")!)
        return (try JSONSerialization.jsonObject(with: data) as? [[String: Any]] ?? []).filter { $0["type"] as? String == type }
      }

      /// The events of a type once one of them fits, or all there are after 3 s.
      func wait(_ type: String, _ fits: ([String: Any]) -> Bool = { _ in true }) async throws -> [[String: Any]] {
        for _ in 0..<150 {
          if try await events(type).contains(where: fits) { break }
          try await Task.sleep(for: .milliseconds(20))
        }
        return try await events(type)
      }

      /// A place of the page as the window's own points.
      func at(_ x: Double, _ y: Double) -> [Double] { [Double(origin.x) + x, Double(origin.y) + y] }

      @discardableResult
      func ask(_ what: String, _ with: [String: Any], as name: String) async throws -> String {
        try Presence.check()
        var with = with
        with["window"] = window
        let (_, request) = try Request.read(JSONSerialization.data(withJSONObject: ["id": 1, "do": what, "with": with]))
        let began = ContinuousClock().now
        let got = try await hands.answer(request)
        let took = (ContinuousClock().now - began).components
        let answer = String(decoding: try JSONEncoder().encode(got), as: UTF8.self)
        print("FINGER \(name): \(took.seconds * 1000 + took.attoseconds / 1_000_000_000_000_000) ms \(answer)")
        return answer
      }

      /// A picture that shows the page as it has become.
      func rest() async throws { try await Task.sleep(for: .milliseconds(700)) }

      func close() async {
        _ = try? await hands.answer(Request.read(Data(#"{"id":2,"do":"live","with":{"longest":1280,"rate":2000000,"blank":[]}}"#.utf8)).1)
        await hands.end()
        browser.say("quit")
        let changed = try? await browser.next("frontChanged")["frontChanged"] as? Bool
        browser.end()
        server.end()
        #expect(changed == false, "The front app changed, as Bench saw it.")
        #expect((try? frontApp()) == front, "The front app changed.")
      }
    }

    private static func open() async throws -> Phone {
      try #require(AXIsProcessTrusted(), "This process may not use accessibility. The bench never asks for it.")
      try Presence.check()
      let server = try Child("/usr/bin/env", ["node", mac.appending(path: "bench/fingers.mjs").path])
      let port = try #require(try await server.next("port")["port"] as? Int)
      let front = try frontApp()
      let browser = try Child(mac.appending(path: ".build/debug/Bench").path,
                              ["chromium", "http://127.0.0.1:\(port)/", "700", "200", "560", "640", "120"])
      let pid = pid_t(try #require(try await browser.next("pid")["pid"] as? Int))
      var id: Int?
      for _ in 0..<100 where id == nil {
        try await Task.sleep(for: .milliseconds(100))
        id = Stage.windows(of: pid).first
      }
      var phone = Phone(server: server, browser: browser, port: port, window: try #require(id), hands: Hands(say: { _ in }), front: front)
      let ready = try #require(try await phone.wait("ready").first)
      phone.origin = CGPoint(x: ready["left"] as? Double ?? 0, y: try #require(ready["top"] as? Double))
      let drawn = phone.drawn, hands = phone.hands
      await hands.onPicture { data in
        let bits = data.dropFirst(6).prefix(8).reduce(UInt64(0)) { $0 << 8 | UInt64($1) }
        drawn.withLock { $0 = Double(bitPattern: bits) }
        _ = try? await hands.answer(.liveNext)
      }
      try await phone.ask("live", ["longest": 1280, "rate": 2_000_000, "blank": ["password", "card"]], as: "the live picture starts")
      for _ in 0..<4 { _ = try await hands.answer(.liveNext) }
      for _ in 0..<500 where drawn.withLock({ $0 }) == 0 { try await Task.sleep(for: .milliseconds(20)) }
      #expect(drawn.withLock { $0 } > 0, "no live picture came")
      try await phone.rest()
      print("FINGER the page begins \(phone.origin.y) points down")
      return phone
    }

    @Test func whatAFingerDoesOnARealWindow() async throws {
      let phone = try await Self.open()
      var failure: (any Error)?
      do { try await Self.act(phone) } catch { failure = error }
      await phone.close()
      if let failure { throw failure }
    }

    private static func act(_ phone: Phone) async throws {
      func seen() -> Double { phone.drawn.withLock { $0 } }

      // Two taps on a button are two presses.
      try await phone.ask("point", ["at": phone.at(90, 35), "seen": seen()], as: "tap on a button")
      try await phone.ask("point", ["at": phone.at(90, 35), "seen": seen(), "again": true], as: "second tap on it")
      try await phone.rest()
      let added = try await phone.wait("add") { $0["count"] as? Int == 2 }
      #expect(added.map { $0["count"] as? Int } == [1, 2], "\(added)")

      // Two taps on a word select it.
      try await phone.ask("point", ["at": phone.at(240, 35), "seen": seen()], as: "tap on a word")
      try await phone.ask("point", ["at": phone.at(240, 35), "seen": seen(), "again": true], as: "second tap on it")
      let word = try await phone.wait("selection") { $0["words"] as? String == "quickly" }
      #expect(word.last?["words"] as? String == "quickly", "\(word)")

      try await phone.rest()
      try await phone.ask("drag", ["from": phone.at(28, 95), "to": phone.at(260, 95), "seen": seen()], as: "drag a slider")
      let slid = try await phone.wait("slider") { ($0["value"] as? Int ?? 0) > 70 }
      #expect((slid.last?["value"] as? Int ?? 0) > 70, "\(slid)")

      try await phone.rest()
      try await phone.ask("drag", ["from": phone.at(21, 140), "to": phone.at(300, 140), "seen": seen()], as: "drag over text")
      let chosen = try await phone.wait("selection") { ($0["words"] as? String ?? "").hasPrefix("select these") }
      #expect((chosen.last?["words"] as? String ?? "").hasPrefix("select these"), "\(chosen)")

      try await phone.ask("scroll", ["at": phone.at(170, 250), "by": [0.0, 0.2]], as: "scroll inside a list")
      let listed = try await phone.wait("list") { ($0["top"] as? Double ?? 0) > 50 }
      #expect((listed.last?["top"] as? Double ?? 0) > 50, "\(listed)")
      #expect(try await phone.events("page").isEmpty, "the page scrolled too")

      let secret = "4000 0566 5566 5556"
      try await phone.rest()
      try await phone.ask("point", ["at": phone.at(240, 355), "seen": seen()], as: "tap the private field")
      try await phone.ask("type", ["words": secret, "secret": true, "blank": ["password", "card"]], as: "type into the private field")
      let card = try await phone.wait("card") { $0["value"] as? String == secret }
      #expect(card.last?["value"] as? String == secret, "the private field doesn't hold what was typed")

      try await phone.rest()
      try await phone.ask("point", ["at": phone.at(200, 400), "seen": seen()], as: "tap a field that isn't private")
      let refused = try await phone.ask("type", ["words": secret, "secret": true, "blank": ["password", "card"]], as: "type a secret into it")
      #expect(refused.contains("secret"), "\(refused)")
      try await phone.rest()
      #expect(try await phone.events("name").isEmpty, "something was typed into a field that isn't private")

      try await phone.rest()
      let old = seen()
      _ = try await URLSession.shared.data(from: URL(string: "http://127.0.0.1:\(phone.port)/swap")!)
      try await phone.rest()
      let late = try await phone.ask("point", ["at": phone.at(90, 35), "seen": old], as: "tap on an old picture")
      #expect(late.contains("gone"), "\(late)")
      try await phone.rest()
      #expect(try await phone.events("add").count == 2, "the button that wasn't seen was pressed")
    }
  }
}
