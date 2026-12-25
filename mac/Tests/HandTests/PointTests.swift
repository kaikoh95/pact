import Testing
@testable import Hand

struct PointTests {
  private func isThere(_ around: [String], role: String = "AXStaticText", words: String? = nil, named: String = "Gift wrap", title: String? = nil) -> Bool {
    Acts.isThere(around, "box", named: named, title: title, group: "label", role: role, words: words)
  }

  @Test func theThingItselfOrSomethingInsideIt() {
    #expect(isThere(["box", "label", "window"], role: "AXCheckBox"))
    #expect(isThere(["picture", "box", "label", "window"], role: "AXImage", title: "caption"))
  }

  @Test func theWordsOfItsOwnLabel() {
    #expect(isThere(["text", "label", "page"], words: " gift WRAP "))
    #expect(isThere(["text", "inner", "label"], words: "Gift wrap"))
    #expect(isThere(["text", "caption", "page"], words: "Gift", title: "caption"))
    #expect(isThere(["caption", "page"], words: "Gift wrap", title: "caption"))
  }

  @Test func theLabelOfANeighbour() {
    #expect(!isThere(["text", "label", "page"], words: "Gift wrap", named: "Gift wrap, premium"))
    #expect(!isThere(["text", "label", "page"], words: "Gift wrap", named: "Gift wrap, premium", title: "caption"))
    #expect(!isThere(["text", "label", "page"], words: "Gift wrap", title: "caption"))
  }

  @Test func aLabelInPieces() {
    #expect(!isThere(["text", "label"], words: "Gift"))
    #expect(!isThere(["text", "label"], words: "wrap"))
  }

  @Test func nothingElse() {
    #expect(!isThere(["other", "label", "window"], role: "AXButton", words: "Gift wrap"))
    #expect(!isThere(["other", "caption"], role: "AXButton", words: "Gift wrap", title: "caption"))
    #expect(!isThere(["text", "label"], words: "Place order"))
    #expect(!isThere(["text", "far", "away", "label"], words: "Gift wrap"))
    #expect(!isThere(["text", "label"], words: "  "))
    #expect(!isThere(["text", "label"]))
  }
}
