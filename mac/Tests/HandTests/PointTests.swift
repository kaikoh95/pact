import Testing
@testable import Hand

/// A place with a mark is pressed only while the thing meant lies there.
struct PointTests {
  /// Elements stand for themselves as words here.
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
    // With a title element, what is inside it counts, also a piece of the name.
    #expect(isThere(["text", "caption", "page"], words: "Gift", title: "caption"))
    #expect(isThere(["caption", "page"], words: "Gift wrap", title: "caption"))
  }

  /// "Gift wrap" stands beside the tick box "Gift wrap, premium".
  @Test func theLabelOfANeighbour() {
    #expect(!isThere(["text", "label", "page"], words: "Gift wrap", named: "Gift wrap, premium"))
    #expect(!isThere(["text", "label", "page"], words: "Gift wrap", named: "Gift wrap, premium", title: "caption"))
    #expect(!isThere(["text", "label", "page"], words: "Gift wrap", title: "caption")) // the same words, outside its title
  }

  /// With no title element to say so, a part of the name proves nothing.
  @Test func aLabelInPieces() {
    #expect(!isThere(["text", "label"], words: "Gift"))
    #expect(!isThere(["text", "label"], words: "wrap"))
  }

  @Test func nothingElse() {
    #expect(!isThere(["other", "label", "window"], role: "AXButton", words: "Gift wrap"))
    #expect(!isThere(["other", "caption"], role: "AXButton", words: "Gift wrap", title: "caption"))
    #expect(!isThere(["text", "label"], words: "Place order")) // other words beside it
    #expect(!isThere(["text", "far", "away", "label"], words: "Gift wrap")) // the same words elsewhere
    #expect(!isThere(["text", "label"], words: "  "))
    #expect(!isThere(["text", "label"]))
  }
}
