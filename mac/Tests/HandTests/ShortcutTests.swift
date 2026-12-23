import CoreGraphics
import Testing
@testable import Hand

struct ShortcutTests {
  @Test func keys() throws {
    #expect(try Shortcut("Return") == .key(36, []))
    #expect(try Shortcut("shift+Tab") == .key(48, .maskShift))
    #expect(try Shortcut("cmd+a") == .selectAll)
    #expect(try Shortcut("cmd+f") == .menu("f", shift: false))
    #expect(try Shortcut("Cmd+Shift+T") == .menu("t", shift: true))
    #expect(try Shortcut("cmd+Return") == .key(36, .maskCommand))
    #expect(try Shortcut("cmd+ArrowDown") == .key(125, .maskCommand))
    #expect(try Shortcut("ctrl+alt+Escape") == .key(53, [.maskControl, .maskAlternate]))
    #expect(try Shortcut("PageDown") == .key(121, []))
    #expect(try Shortcut("escape") == .key(53, []))
    #expect(try Shortcut("j") == .key(38, []))
  }

  @Test(arguments: ["hyper+x", "", "cmd+", "Returns", "cmd+é"])
  func whatIsNotAKeyThrows(words: String) {
    #expect(throws: Sorry.self) { try Shortcut(words) }
  }
}
