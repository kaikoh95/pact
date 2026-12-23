import ApplicationServices
import Testing
@testable import Hand

struct MarksTests {
  func was(_ name: String, beside: String = "Lamp 1") -> Was {
    Was(role: "AXButton", subrole: nil, name: name, link: nil, id: nil, beside: beside)
  }

  @Test func theKeptElementIsWhatItWas() {
    #expect(same(was("Pay $24.00"), kept: was("Pay $24.00"), now: [], then: 1) == .kept)
    #expect(same(was("Add"), kept: was("Add"), now: [was("Add"), was("Add")], then: 2) == .kept)
  }

  @Test func anotherThatIsTheSameInEverything() {
    let pay = was("Pay $24.00")
    #expect(same(pay, kept: nil, now: [was("Cancel"), pay], then: 1) == .other(1)) // the kept one is dead
    #expect(same(pay, kept: was("Cancel"), now: [was("Cancel"), pay], then: 1) == .other(1))
  }

  @Test func gone() {
    let pay = was("Pay $24.00")
    #expect(same(pay, kept: was("Cancel"), now: [was("Cancel")], then: 1) == .gone)
    #expect(same(pay, kept: was("Cancel"), now: [pay, pay], then: 1) == .gone)
    #expect(same(pay, kept: nil, now: [pay], then: 2) == .gone) // one is left of the two there were
    #expect(same(pay, kept: was("Pay $24.00", beside: "Lamp 2"), now: [was("Pay $24.00", beside: "Lamp 2")], then: 1) == .gone)
  }

  /// A page of named buttons in a row. Each element is told apart by its number.
  func page(_ buttons: [(element: Int, name: String)], extra: (inout Page, Int) -> Void = { _, _ in }) -> Page {
    var page = Page()
    let web = page.web()
    for (place, button) in buttons.enumerated() {
      let at = page.add("AXButton", in: web, at: CGRect(x: 60.0 * Double(place), y: 100, width: 50, height: 20)) { $0.title = button.name }
      page.nodes[at] = page.nodes[at].with(element: pid_t(1000 + button.element))
    }
    extra(&page, web)
    return page
  }
  func look(_ marks: Marks, _ page: Page, window: Int = 1, dead: [Int] = [], all: Bool = false) async -> [String] {
    let gone = dead.map { Element(AXUIElementCreateApplication(pid_t(1000 + $0))) }
    let named = Naming.controls(page.nodes, in: Page.window, all: all)
    return await marks.keep(named, nodes: page.nodes, window: window, all: all) { !gone.contains($0) }
  }

  @Test func theSameControlKeepsItsMark() async {
    let marks = Marks()
    // A heading above and something far below that only a look at all of it has.
    let shop = page([(1, "Add"), (2, "Pay")]) { page, web in page.add("AXHeading", in: web, at: CGRect(x: 0, y: 85, width: 90, height: 14)) { $0.title = "Lamp shop" } }
    var whole = shop
    whole.add("AXButton", in: 2, at: CGRect(x: 0, y: 900, width: 50, height: 20)) { $0.title = "Far" }
    let first = await look(marks, shop)
    #expect(await look(marks, shop) == first)
    #expect(await Array(look(marks, whole, all: true).prefix(2)) == first)
    #expect(await look(marks, shop) == first)
  }

  @Test func whatSaysSomethingElseNowGetsANewMark() async {
    let marks = Marks()
    let before = await look(marks, page([(1, "Pay $24.00"), (2, "Cancel")]))
    let after = await look(marks, page([(1, "Cancel"), (2, "Pay $24.00")])) // both elements still there
    #expect(Set(before + after).count == 4)
  }

  @Test func theOneMadeAnewKeepsItsMark() async {
    let marks = Marks()
    let before = await look(marks, page([(1, "Buy lamp")]))
    #expect(await look(marks, page([(2, "Buy lamp")]), dead: [1]) == before)
    #expect(await marks.kept(before[0], window: 1)?.element == Element(AXUIElementCreateApplication(1002)))
  }

  @Test func oneThatIsOnlyOutOfViewKeepsItsMarkForItself() async {
    let marks = Marks()
    let before = await look(marks, page([(1, "Buy lamp")]))
    #expect(await look(marks, page([(2, "Buy lamp")])) != before) // the first still answers, so this is another
  }

  @Test func withTwoOfTheSameOneMadeAnewGetsANewMark() async {
    let marks = Marks()
    let before = await look(marks, page([(1, "Add"), (2, "Add")]))
    let after = await look(marks, page([(1, "Add"), (3, "Add")]), dead: [2])
    #expect(after[0] == before[0])
    #expect(!before.contains(after[1]))
  }

  /// The AI is told that a thing keeps its number, so it is kept while others are looked at, such as what is off screen.
  @Test func aNumberIsKeptForAsLongAsTheThingIsThere() async {
    let marks = Marks()
    let two = page([(1, "Add"), (2, "Add")])
    let first = await look(marks, two)
    #expect(first == ["1", "2"])
    #expect(await marks.kept(first[0], window: 1)?.then == 2)
    #expect(await marks.kept(first[0], window: 2) == nil) // nor is it another window's
    #expect(await marks.kept("made up", window: 1) == nil)
    for _ in 0..<10 { _ = await look(marks, page([(3, "Other")])) }
    #expect(await look(marks, two) == first)
    #expect(await look(marks, page([(4, "New")])) == ["4"])
  }

  @Test func numbersStartAgainWhenAsked() async {
    let marks = Marks()
    _ = await look(marks, page([(1, "Add"), (2, "Pay")]))
    await marks.reset()
    #expect(await marks.kept("1", window: 1) == nil)
    #expect(await look(marks, page([(2, "Pay")])) == ["1"])
  }

  @Test func onlySoManyAreRemembered() async {
    let marks = Marks(most: 2)
    let first = await look(marks, page([(1, "One")]))
    _ = await look(marks, page([(2, "Two")]))
    _ = await look(marks, page([(3, "Three")]))
    #expect(await marks.kept(first[0], window: 1) == nil)
    #expect(await marks.kept("3", window: 1) != nil)
  }

  /// A mark stands for what the newest look that had it says, its count too.
  @Test func theNewestLookCounts() async {
    let marks = Marks()
    let first = await look(marks, page([(1, "Add")]))
    _ = await look(marks, page([(1, "Add"), (2, "Add")]))
    #expect(await marks.kept(first[0], window: 1)?.then == 2)
  }
}

extension Node {
  func with(element pid: pid_t) -> Node {
    var new = Node(element: Element(AXUIElementCreateApplication(pid)))
    new.role = role; new.title = title; new.frame = frame; new.parent = parent; new.depth = depth
    return new
  }
}
