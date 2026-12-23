import Testing
@testable import Hand

/// Under another window of its app, only our own window can say whether a control shows.
struct UnderTests {
  func clear(_ role: String, _ words: String, overlapped: Bool = false, dialog: Bool = false) -> Bool {
    Acts.nothingOver(role: role, words: words, overlapped: overlapped, dialog: dialog)
  }

  @Test func aControlThatDrawsNoNameNeedsNothingElseOverIt() {
    for role in ["AXTextField", "AXTextArea", "AXComboBox", "AXCheckBox", "AXRadioButton", "AXPopUpButton", "AXSlider"] {
      #expect(clear(role, "whatever is written in it"), "\(role)")
      #expect(!clear(role, "", overlapped: true) && !clear(role, "", dialog: true), "\(role)")
    }
    #expect(clear("AXButton", "") && clear("AXButton", "×")) // an icon
  }

  @Test func wordsThatAreNotItsNameLieOnIt() {
    #expect(!clear("AXButton", "Accept all cookies"))
    #expect(!clear("AXLink", "We value your privacy"))
  }
}
