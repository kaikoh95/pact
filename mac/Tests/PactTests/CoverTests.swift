import AppKit
import Testing
@testable import Pact

@MainActor struct CoverTests {
  func hex(_ colour: NSColor, _ look: NSAppearance.Name) -> String {
    var out = ""
    NSAppearance(named: look)!.performAsCurrentDrawingAppearance {
      let c = colour.usingColorSpace(.sRGB)!
      out = String(format: "%02x%02x%02x", Int((c.redComponent * 255).rounded()), Int((c.greenComponent * 255).rounded()), Int((c.blueComponent * 255).rounded()))
    }
    return out
  }

  /// --page of pages/src/look/look.css.
  @Test func itsBackgroundIsThePagesOwn() {
    #expect(hex(Cover.paper, .aqua) == "fdf6f3")
    #expect(hex(Cover.paper, .darkAqua) == "141016")
  }

  @Test func theMarkWhileItStartsAndASentenceWithAButtonWhenItCannot() {
    _ = NSApplication.shared // a button sends its action through it
    var tried = 0
    let cover = Cover(mark: NSImage(size: NSSize(width: 8, height: 8))) { tried += 1 }
    cover.show(nil)
    #expect(!cover.picture.isHidden && cover.words.isHidden && cover.button.isHidden)
    cover.show((words: "Pact couldn't start.", button: "Try again"))
    #expect(!cover.picture.isHidden && !cover.words.isHidden && cover.words.stringValue == "Pact couldn't start.")
    #expect(!cover.button.isHidden && cover.button.title == "Try again" && cover.button.keyEquivalent == "\r")
    cover.button.performClick(nil)
    #expect(tried == 1)
    #expect(cover.picture.accessibilityLabel() == "Pact")
  }
}

@MainActor struct MenuTests {
  func keys(_ menu: NSMenu) -> [String] {
    menu.items.flatMap { item in item.submenu.map(keys) ?? (item.keyEquivalent.isEmpty ? [] : ["\(item.title) \(item.keyEquivalent)"]) }
  }

  @Test func copyAndPasteAndTheRestWork() {
    let all = keys(Menus.main())
    for one in ["Undo z", "Redo Z", "Cut x", "Copy c", "Paste v", "Select All a", "Close w", "Minimise m", "Hide Pact h", "Quit Pact q"] {
      #expect(all.contains(one), "\(one)")
    }
  }

  @Test func theMenuBarOpensStopsAndQuits() {
    let menu = Menus.bar(target: nil, open: #selector(NSApplication.hide(_:)), stop: #selector(NSApplication.hide(_:)))
    #expect(menu.items.filter { !$0.isSeparatorItem }.map(\.title) == ["Open Pact", "Stop everything", "Quit Pact"])
  }
}
