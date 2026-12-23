import Testing
@testable import Hand

struct ActsTests {
  /// A list that goes to the next option with the same first letter at each press of it.
  final class List {
    var value: String
    let options: [String]
    var presses = 0
    init(_ value: String, _ options: [String]) { (self.value, self.options) = (value, options) }
    func press(_ letter: Character) {
      presses += 1
      let like = options.filter { $0.first == letter }
      if !like.isEmpty { value = like[((like.firstIndex(of: value) ?? -1) + 1) % like.count] }
    }
  }
  func choose(_ option: String, from list: List) async throws -> Did {
    try await Acts.choose(option, value: { list.value }, press: { list.press($0) }, pause: {})
  }

  @Test func chooses() async throws {
    let list = List("Singapore", ["Singapore", "South Africa", "South Korea", "Spain"])
    #expect(try await choose("South Korea", from: list) == .did(.keys))
    #expect(list.value == "South Korea" && list.presses == 2)
    let there = List("Peru", ["Peru"])
    #expect(try await choose("Peru", from: there) == .did(.keys))
    #expect(there.presses == 0)
  }

  @Test func whatIsNotThereIsGoneWithWhatItWentBy() async throws {
    let list = List("Singapore", ["Singapore", "Poland", "Portugal"])
    #expect(try await choose("Peru", from: list) == .not(.gone, options: ["Singapore", "Poland", "Portugal"]))
    #expect(try await choose("Zambia", from: List("Spain", ["Spain"])) == .not(.gone, options: ["Spain"]))
    let many = List("P0", (0..<100).map { "P\($0)" })
    #expect(try await choose("Poland", from: many) == .not(.gone, options: (0...60).map { "P\($0)" }))
    #expect(many.presses == 60)
  }

  @Test func whatWasTypedIsReadBack() {
    #expect(Acts.arrived("Kim Lee", now: "Kim Lee", before: ""))
    #expect(Acts.arrived("one\ntwo", now: "one\r\ntwo\n", before: ""))
    #expect(!Acts.arrived("Kim Lee", now: "Kim", before: ""))
    #expect(!Acts.arrived("Kim", now: "Kim Lee", before: "")) // cleared first, so nothing else may be there
    #expect(Acts.arrived(" Lee", now: "Kim Lee", before: "Kim"))
    #expect(!Acts.arrived(" Lee", now: "Kim", before: "Kim"))
    #expect(!Acts.arrived("Kim", now: "Kim", before: "Kim")) // it was there already, and nothing was added
  }

  @Test func drawnWordsThatAreTheName() {
    #expect(Acts.reads("Price", as: "Price"))
    #expect(Acts.reads("  add  to\ncart ", as: "Add to cart"))
    #expect(Acts.reads("ＳＯＲＴ", as: "Sort")) // NFKC
    #expect(!Acts.reads("Press Send to continue", as: "Send"))
    #expect(!Acts.reads("Dismiss", as: "Send"))
    #expect(!Acts.reads("", as: ""))
    #expect(!Acts.reads("", as: "Star"))
  }

  @Test func onlyAMenuGetsASecondTry() {
    for pops in ["menu", "true", "listbox"] { #expect(Acts.opensMenu(role: "AXButton", pops: pops, expanded: false), "\(pops)") }
    for pops in ["dialog", "grid", "tree", "false", "", "other", nil] { #expect(!Acts.opensMenu(role: "AXButton", pops: pops, expanded: nil), "\(pops ?? "nil")") }
    #expect(Acts.opensMenu(role: "AXMenuButton", pops: nil, expanded: nil))
    #expect(!Acts.opensMenu(role: "AXMenuButton", pops: "menu", expanded: true))
  }

  @Test func inAPasswordFieldOnlyTheKeysThatLeaveIt() throws {
    for words in ["Return", "Tab", "shift+Tab", "Escape", "cmd+Return"] { #expect(try !Acts.changes(Shortcut(words)), "\(words)") }
    for words in ["x", "shift+x", "Space", "Backspace", "Delete", "cmd+a", "cmd+v", "ArrowUp"] { #expect(try Acts.changes(Shortcut(words)), "\(words)") }
  }

  @Test func theMenuCommandForALetter() {
    #expect(Menu.matches(letter: "n", shift: false, char: "N", modifiers: 0))
    #expect(!Menu.matches(letter: "n", shift: false, char: "N", modifiers: 1))
    #expect(Menu.matches(letter: "n", shift: true, char: "N", modifiers: 1))
    #expect(!Menu.matches(letter: "n", shift: false, char: "N", modifiers: 8)) // without ⌘
    #expect(!Menu.matches(letter: "n", shift: false, char: "M", modifiers: 0))
  }
}
