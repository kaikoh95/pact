// Pact's window under another window of the same app, as when the person browses in theirs over it. The app's hit test
// answers with the person's page there, which says nothing about ours.
import ApplicationServices
import Testing
@testable import Bench
@testable import Hand

extension OnScreen {
  struct UnderBenchTests {
    @Test func worksUnderAnotherWindowOfItsApp() async throws {
      let person = Borrow.front()
      try await Stage.with(.chromium, "n=3&tricks=1&icon=1") { stage in
        var page = Asking(stage)
        try await page.see()
        let ours = try stage.seen, pid = ours.pid
        try Presence.check()
        _ = Menu.press(pid, "n", shift: false)
        var over: CGWindowID?
        for _ in 0..<30 where over == nil {
          try await Task.sleep(for: .milliseconds(100))
          over = Screen.windows(of: pid).first { $0 != ours.id }
        }
        let theirs = try Windows.find(Int(try #require(over)))
        try await Task.sleep(for: .milliseconds(500))
        let element = Element(try #require(Windows.element(theirs)))
        var origin = ours.frame.origin, size = ours.frame.size
        element.set(kAXSizeAttribute, AXValueCreate(.cgSize, &size)!)
        element.set(kAXPositionAttribute, AXValueCreate(.cgPoint, &origin)!)
        await Borrow.bringBack(person)
        try await Task.sleep(for: .seconds(1))
        try #require(Borrow.front() == person)
        #expect(Windows.order().filter { $0 == ours.id || $0 == theirs.id } == [theirs.id, ours.id], "theirs lies over ours")

        try await page.see()
        // Does the pointer, sent to our window's number, reach it under theirs? The events say which page heard it.
        let button = try page.control("Pay $24.00").at
        try Presence.check()
        let spot = CGPoint(x: ours.frame.minX + button.x + button.w / 2, y: ours.frame.minY + button.y + button.h / 2)
        try await Touch.click(ours, at: spot)
        let heard = try await page.events()
        print("UNDER pointer to our number: clicks on ours' page \(page.count("click", "a", in: heard)), pointerdowns \(heard.filter { $0["type"] as? String == "pointerdown" }.compactMap { $0["id"] as? String })")

        var answers: [String: Did] = [:]
        answers["press"] = try await page.act("press", "Cancel")
        answers["icon"] = try await page.act("press", "Favourite")
        answers["tick"] = try await page.act("press", "Gift wrap")
        answers["name"] = try await page.act("type", "Name", ["words": "Ana Tan", "clear": true])
        answers["choose"] = try await page.act("choose", "Country", ["option": "South Korea"])
        answers["message"] = try await page.act("type", "Message", ["words": "two lamps", "clear": true])
        print("UNDER \(answers.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: " "))")
        // A place in our window, under theirs: the nearest control there is pressed.
        let cancel = try page.control("Cancel").at
        answers["point"] = try await page.act("point", nil, ["at": [cancel.x + cancel.w / 2, cancel.y + cancel.h / 2]])
        print("UNDER point \(answers["point"]!)")
        for (what, did) in answers { #expect(did.isDone, "\(what): \(did)") }
        let events = try await page.events()
        #expect(page.count("click", "b", in: events) == 2 && page.count("click", "icon", in: events) == 1 && page.count("click", "tick", in: events) == 1)
        #expect(page.value("name", in: events) == "Ana Tan" && page.value("chat", in: events) == "two lamps")
        #expect(events.last { $0["id"] as? String == "land" && $0["type"] as? String == "change" }?["value"] as? String == "South Korea")
      }
      if Borrow.front() != person { await Borrow.bringBack(person) }
    }
  }
}
