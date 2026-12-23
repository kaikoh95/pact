import ApplicationServices
import Foundation
import Testing
@testable import Hand

extension OnScreen {
  struct ActTests {
    /// Behind the person's windows, or also under an opaque one of ours.
    func on(_ engine: Engine, covered: Bool, _ work: (inout Asking) async throws -> Void) async throws {
      try await Stage.with(engine) { stage in
        var asking = Asking(stage)
        try await asking.see()
        let cover = covered ? try await stage.cover() : nil
        defer { cover?.end() }
        try await work(&asking)
      }
    }

    @Test(arguments: Engine.allCases, [false, true])
    func presses(_ engine: Engine, covered: Bool) async throws {
      try await on(engine, covered: covered) { page in
        let which = "\(engine)\(covered ? " covered" : "")"
        for (name, id) in [("Pay $24.00", "a"), ("Gift wrap", "tick"), ("Black", "r1"), ("Custom", "custom"), ("Privacy policy", "link"), ("Sort", "menu")] {
          let did = try await page.act("press", name)
          #expect(did == .did(.press), "\(which) \(name): \(did)")
          #expect(page.count("click", id, in: try await page.events()) == 1, "\(which) \(name)")
        }
        try await page.see()
        let price = try await page.act("press", "Price")
        let chose = try await page.events().filter { $0["type"] as? String == "chose" }.count
        // Where the open menu lies over words of the page, Chromium's hit test answers with those words, however often
        // it is asked. Saying `covered` presses nothing, so it errs on the safe side.
        withKnownIssue("Chromium calls a menu item over text covered") {
          #expect(price == .did(.press) && chose == 1, "\(which): \(price)")
        } when: { engine == .chromium }

        let down = try await page.act("press", "Filter")
        var events = try await page.events()
        print("\(which): a menu that opens on pointerdown: \(down), clicks \(page.count("click", "downmenu", in: events)), pointerdowns \(page.count("pointerdown", "downmenu", in: events))")
        #expect(down == (engine == .webkit ? .did(.pointer) : .did(.press)))
        try await page.see()
        #expect(page.sight?.controls.contains { $0.name == "Colour" } == true, "\(which): it didn't open")

        #expect(try await page.act("press", "Pay in frame") == .did(.press))
        #expect(try await page.act("press", "Not yet") == .not(.off))
        #expect(try await page.act("press", "Size") == .not(.off)) // the Mac's own menu would bring the window up
        events = try await page.events()
        #expect(events.filter { $0["type"] as? String == "framePaid" && $0["trusted"] as? Bool == true }.count == 1)
        #expect(page.count("click", "off", in: events) == 0 && page.count("mousedown", "size", in: events) == 0)
      }
    }

    @Test(arguments: Engine.allCases, [false, true])
    func types(_ engine: Engine, covered: Bool) async throws {
      try await on(engine, covered: covered) { page in
        let which = "\(engine)\(covered ? " covered" : "")"
        let words = "Zoë 😀 你好"
        let name = try await page.act("type", "Name", ["words": words])
        print("\(which): into a plain field \(name)")
        #expect(name == .did(.value))
        #expect(page.value("name", in: try await page.events()) == words)

        let rich = try await page.act("type", "Note", ["words": words])
        print("\(which): into a rich field \(rich)")
        #expect(rich == .did(engine == .chromium ? .keys : .value))
        #expect(page.value("rich", in: try await page.events()) == words)

        let lines = try await page.act("type", "Message", ["words": "two\nthree"])
        var events = try await page.events()
        print("\(which): two lines \(lines), \(page.value("chat", in: events)?.debugDescription ?? "nothing")")
        #expect(page.value("chat", in: events) == "two\nthree")
        #expect(events.allSatisfy { $0["type"] as? String != "SENT" })
        #expect(try await page.act("keys", nil, ["keys": "Return"]) == .did(.keys))
        events = try await page.events()
        #expect(events.filter { $0["type"] as? String == "SENT" }.count == 1, "\(which): Return sends once")

        // Added after what is there, without and with a clear.
        _ = try await page.act("type", "Name", ["words": "!"])
        #expect(page.value("name", in: try await page.events()) == words + "!")
        _ = try await page.act("type", "Name", ["words": "Kim", "clear": true])
        #expect(page.value("name", in: try await page.events()) == "Kim")
        #expect(try await page.act("type", "Password", ["words": "x"]) == .not(.secret))

        // Keys into the focused field, cleared with keys.
        let there = try await page.act("type", nil, ["words": "Lee", "clear": true])
        print("\(which): where the caret is \(there)")
        #expect(page.value("name", in: try await page.events()) == "Lee")

        let chosen = try await page.act("choose", "Country", ["option": "South Korea"])
        events = try await page.events()
        #expect(chosen == .did(.keys), "\(which): \(chosen)")
        #expect(events.last { $0["id"] as? String == "land" && $0["type"] as? String == "change" }?["value"] as? String == "South Korea")
        let none = try await page.act("choose", "Country", ["option": "Peru"])
        print("\(which): a choice that isn't there \(none)")
        if case .not(.gone, let options) = none { #expect(options?.isEmpty == false) } else { Issue.record("\(which): \(none)") }
      }
    }

    @Test(arguments: Engine.allCases)
    func pointsAndScrolls(_ engine: Engine) async throws {
      try await on(engine, covered: false) { page in
        try await page.see(all: false)
        func middle(_ name: String) throws -> [Double] {
          let at = try page.control(name).at
          return [at.x + at.w / 2, at.y + at.h / 2]
        }
        #expect(try await page.act("point", nil, ["at": middle("Pay $24.00")]) == .did(.press))
        #expect(page.count("click", "a", in: try await page.events()) == 1)
        #expect(try await page.act("point", nil, ["at": middle("Custom"), "times": 2]) == .did(.pointer))
        #expect(page.count("dblclick", "custom", in: try await page.events()) == 1)
        #expect(try await page.act("point", nil, ["at": middle("Privacy policy"), "times": 2]) == .not(.off)) // never a link

        func scrolled() async throws -> Double? { try await page.events().last { $0["type"] as? String == "scrolled" }?["y"] as? Double }
        let down = try await page.act("scroll", nil, ["by": [0, 1]])
        let y = try await scrolled()
        print("\(engine): scrolled down \(down) to \(y ?? -1)")
        #expect(down == .did(.scroll) && (y ?? 0) > 200)
        _ = try await page.act("scroll", nil, ["by": [0, -3]])
        #expect(try await scrolled() == 0)
        let further = try await page.act("scroll", nil, ["by": [0, -1]])
        #expect(further == .not(.off), "\(further) at the very top")
      }
    }

    /// A dialog covers what is under it wherever it is written in the page.
    @Test(arguments: Engine.allCases, ["modal", "early"])
    func underTheDialog(_ engine: Engine, opens: String) async throws {
      try await on(engine, covered: false) { page in
        #expect(try await page.act("press", opens) == .did(.press))
        try await Task.sleep(for: .milliseconds(300))
        let did = try await page.act("press", "Buy lamp")
        #expect(did == .not(.covered), "\(engine) \(opens): \(did)")
        #expect(page.count("click", "keyed", in: try await page.events()) == 0, "\(engine) \(opens)")
      }
    }

    /// Keys without a mark go where the caret is. Never into a password field.
    @Test(arguments: Engine.allCases)
    func neverIntoAPasswordField(_ engine: Engine) async throws {
      try await on(engine, covered: false) { page in
        let nodes = try await Tree.read(try page.stage.seen, all: false)
        let password = try #require(Naming.controls(nodes, in: try page.stage.seen.frame).first { $0.control.name == "Password" })
        nodes[password.node].element.set(kAXFocusedAttribute, kCFBooleanTrue)
        try await Task.sleep(for: .milliseconds(200))
        let typed = try await page.act("type", nil, ["words": "x"])
        let key = try await page.act("keys", nil, ["keys": "x"])
        #expect(typed == .not(.secret) && key == .not(.secret), "\(engine): \(typed) \(key)")
        #expect(page.value("pw", in: try await page.events()) == nil)
      }
    }

    /// Chromium once lost what was typed after a click in another site's frame.
    @Test(arguments: Engine.allCases)
    func afterAClickInTheFrame(_ engine: Engine) async throws {
      try await on(engine, covered: false) { page in
        try await page.see(all: false)
        let at = try page.control("Card").at
        _ = try await page.act("point", nil, ["at": [at.x + at.w / 2, at.y + at.h / 2], "times": 2])
        try await page.see()
        let did = try await page.act("type", "Name", ["words": "Kim"])
        let arrived = page.value("name", in: try await page.events()) == "Kim"
        print("\(engine): after a click in the frame \(did), arrived \(arrived)")
        #expect(arrived ? did != .not(.unsure) : did == .not(.unsure))
      }
    }
  }
}
