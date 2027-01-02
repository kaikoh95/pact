import CoreGraphics
import Testing
@testable import Hand

struct ShortcutTests {
  @Test @MainActor func aShortcutForEveryAppNeedsMoreThanAPlainKey() throws {
    for good in ["alt+space", "cmd+shift+p", "f6", "shift+f6", "ctrl+1"] { #expect(throws: Never.self, "\(good)") { try HotKey.keys(good) } }
    for bad in ["p", "shift+p", "space", "return"] { #expect(throws: Sorry.self, "\(bad)") { try HotKey.keys(bad) } }
    #expect(HotKey.carbon([.maskCommand, .maskShift]) == 0x300 && HotKey.carbon([.maskAlternate, .maskControl]) == 0x1800)
  }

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
