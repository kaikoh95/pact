import CoreGraphics
import Testing
@testable import Hand

struct ShortcutTests {
  @Test func keys() throws {
    let table: [(String, CGKeyCode, CGEventFlags)] = [
      ("Return", 36, []), ("shift+Tab", 48, .maskShift), ("cmd+a", 0, .maskCommand), ("cmd+f", 3, .maskCommand),
      ("Cmd+Shift+T", 17, [.maskCommand, .maskShift]), ("cmd+Return", 36, .maskCommand), ("cmd+ArrowDown", 125, .maskCommand),
      ("ctrl+alt+Escape", 53, [.maskControl, .maskAlternate]), ("PageDown", 121, []), ("escape", 53, []), ("j", 38, []),
    ]
    for (words, code, flags) in table { #expect(try Shortcut(words) == Shortcut(code: code, flags: flags), "\(words)") }
  }

  @Test(arguments: ["hyper+x", "", "cmd+", "Returns", "cmd+é"])
  func whatIsNotAKeyThrows(words: String) {
    #expect(throws: Sorry.self) { try Shortcut(words) }
  }
}
