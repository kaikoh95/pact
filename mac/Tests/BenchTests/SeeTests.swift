import ApplicationServices
import Foundation
import Testing
@testable import Hand

extension OnScreen {
  struct SeeTests {
    @Test(arguments: Engine.allCases)
    func see(_ engine: Engine) async throws {
      try await Stage.with(engine) { try await check($0) }
    }

    func check(_ stage: Stage) async throws {
      let clock = ContinuousClock()
      let window = try stage.seen
      var began = clock.now
      _ = try await Tree.read(window, all: false)
      print("\(stage.engine): waking and first read \(clock.now - began)")
      var took: [Duration] = []
      var nodes: [Node] = []
      for _ in 0..<3 {
        began = clock.now
        nodes = try await Tree.read(window, all: false)
        took.append(clock.now - began)
      }
      print("\(stage.engine): in view \(nodes.count) nodes in \(took)")
      #expect(took.min()! < .milliseconds(150))

      let controls = Naming.controls(nodes, in: window.frame)
      for one in controls where one.control.name.isEmpty { print("unnamed", nodes[one.node].role ?? "", nodes[one.node].subrole ?? "-", one.control.at, one.node) }
      let by = Dictionary(controls.map { ($0.control.name, $0.control) }, uniquingKeysWith: { a, _ in a })
      print("\(stage.engine): \(controls.count) controls:", controls.map { "\($0.control.role.rawValue) \($0.control.name)" + ($0.control.near.map { " [\($0)]" } ?? "") })
      for name in ["Pay $24.00", "Cancel", "Show photos", "Not yet", "Password", "Card number", "Help", "Half shown"] {
        #expect(by[name] != nil, "\(name) isn't listed")
      }
      #expect(by["Not yet"]?.off == true)
      #expect(by["Password"]?.secret == true && by["Password"]?.value == nil)
      #expect(by["Card number"]?.secret == nil)
      #expect(Naming.more(nodes, in: window.frame) == More(up: false, down: true))
      let words = Naming.words(nodes, in: window.frame)
      print("\(stage.engine): words", words.prefix(12))
      #expect(words.contains("Lamp shop"))

      var all: [Node] = []
      var allTook: [Duration] = []
      for _ in 0..<2 {
        began = clock.now
        all = try await Tree.read(window, all: true)
        allTook.append(clock.now - began)
      }
      let every = Naming.controls(all, in: window.frame, all: true)
      print("\(stage.engine): all \(all.count) nodes, \(every.count) controls in \(allTook)")
      #expect(allTook.min()! < .milliseconds(500))
      #expect(every.contains { $0.control.name == "Add 40" })

      // Marks
      let marks = Marks()
      func look(all: Bool = false) async throws -> (marks: [String: String], elements: [String: Element]) {
        let nodes = try await Tree.read(window, all: all)
        let named = Naming.controls(nodes, in: window.frame, all: all)
        let given = await marks.keep(named, nodes: nodes, window: stage.id, all: all)
        return (Dictionary(zip(named.map(\.control.name), given), uniquingKeysWith: { a, _ in a }),
                Dictionary(named.map { ($0.control.name, nodes[$0.node].element) }, uniquingKeysWith: { a, _ in a }))
      }
      let first = try await look()
      let again = try await look()
      #expect(first.marks == again.marks)
      let whole = try await look(all: true)
      let moved = first.marks.filter { whole.marks[$0.key] != $0.value }
      #expect(moved.isEmpty, "these got another mark in a look at all of it: \(moved.keys.sorted())")

      let pay = try #require(first.marks["Pay $24.00"]), payElement = try #require(first.elements["Pay $24.00"])
      let buy = try #require(first.marks["Buy lamp"]), buyElement = try #require(first.elements["Buy lamp"])
      _ = try #require(first.elements["swap"]).perform(kAXPressAction)
      try await Task.sleep(for: .milliseconds(500))
      let swapped = try #require(try await marks.find(pay, window: window))
      #expect(Tree.title(swapped.element) == "Pay $24.00")
      #expect(swapped.element != payElement)
      #expect(Tree.title(payElement) == "Cancel")
      let after = try await look()
      #expect(after.marks["Pay $24.00"] != pay && after.marks["Cancel"] != first.marks["Cancel"])

      _ = try #require(after.elements["remount"]).perform(kAXPressAction)
      try await Task.sleep(for: .milliseconds(500))
      let remounted = try #require(try await marks.find(buy, window: window))
      #expect(Tree.title(remounted.element) == "Buy lamp")
      #expect(remounted.element != buyElement)
      #expect(buyElement.isAlive == false)
      #expect(try await look().marks["Buy lamp"] == buy, "made anew, it keeps its mark")
      #expect(try await marks.find("made up", window: window) == nil)
    }
  }
}
