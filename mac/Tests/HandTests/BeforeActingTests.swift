import ApplicationServices
import Testing
@testable import Hand

/// What is checked before anything is pressed or typed.
struct BeforeActingTests {
  @Test func nothingIsDoneWhileTheMacIsLockedOrPactMayNotClick() {
    #expect(Acts.refusal(session: ["CGSSessionScreenIsLocked": true], trusted: true, mayPost: true) == .locked)
    #expect(Acts.refusal(session: ["CGSSessionScreenIsLocked": true], trusted: false, mayPost: false) == .locked)
    #expect(Acts.refusal(session: [:], trusted: false, mayPost: true) == .notAllowed)
    #expect(Acts.refusal(session: nil, trusted: true, mayPost: false) == .notAllowed)
    #expect(Acts.refusal(session: ["CGSSessionScreenIsLocked": false], trusted: true, mayPost: true) == nil)
  }

  /// Without a mark, words go where the caret is. A field that can't be read may be a password field.
  @Test func wordsGoOnlyIntoAFieldThatSaysItIsNoPasswordField() {
    func may(_ error: AXError, _ subrole: String? = nil) -> Did? { Acts.mayNotWrite(found: true, error: error, subrole: subrole) }
    #expect(may(.success, "AXSecureTextField") == .not(.secret))
    #expect(may(.success, "AXSearchField") == nil)
    #expect(may(.noValue) == nil && may(.attributeUnsupported) == nil) // it has none
    for error in [AXError.cannotComplete, .invalidUIElement, .failure, .apiDisabled] { #expect(may(error) == .not(.gone), "\(error.rawValue)") }
    #expect(Acts.mayNotWrite(found: false, error: .success, subrole: nil) == .not(.gone)) // no telling where they would go
  }
}
