import Testing
@testable import Hand

struct UnderTests {
  func clear(_ role: String, _ words: String, overlapped: Bool = false, dialog: Bool = false) -> Bool {
    Acts.nothingOver(role: role, words: words, overlapped: overlapped, dialog: dialog)
  }

  @Test func aControlThatDrawsNoNameNeedsNothingElseOverIt() {
    for role in ["AXTextField", "AXTextArea", "AXComboBox", "AXCheckBox", "AXRadioButton", "AXPopUpButton", "AXSlider"] {
      #expect(clear(role, "whatever is written in it"), "\(role)")
      #expect(!clear(role, "", overlapped: true) && !clear(role, "", dialog: true), "\(role)")
    }
    #expect(clear("AXButton", "") && clear("AXButton", "×"))
  }

  @Test func wordsThatAreNotItsNameLieOnIt() {
    #expect(!clear("AXButton", "Accept all cookies"))
    #expect(!clear("AXLink", "We value your privacy"))
  }
}
