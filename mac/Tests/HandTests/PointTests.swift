import Testing
@testable import Hand

/// A place with a mark is pressed only while the thing meant lies there.
struct PointTests {
  /// Elements stand for themselves as words here.
  private func isThere(_ around: [String], role: String = "AXStaticText", words: String? = nil) -> Bool {
    Acts.isThere(around, "box", named: "Gift wrap", group: "label", role: role, words: words)
  }

  @Test func theThingItselfOrSomethingInsideIt() {
    #expect(isThere(["box", "label", "window"], role: "AXCheckBox"))
    #expect(isThere(["picture", "box", "label", "window"], role: "AXImage"))
  }

  @Test func theWordsOfItsOwnLabel() {
    #expect(isThere(["text", "label", "page"], words: " Gift wrap "))
    #expect(isThere(["text", "inner", "label"], words: "gift"))
  }

  @Test func nothingElse() {
    #expect(!isThere(["other", "label", "window"], role: "AXButton", words: "Gift wrap"))
    #expect(!isThere(["text", "label"], words: "Place order")) // other words beside it
    #expect(!isThere(["text", "far", "away", "label"], words: "Gift wrap")) // the same words elsewhere
    #expect(!isThere(["text", "label"], words: "  "))
    #expect(!isThere(["text", "label"]))
  }
}
