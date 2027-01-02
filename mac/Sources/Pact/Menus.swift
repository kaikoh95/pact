// Without the Edit and Window menus, ⌘C, ⌘V and ⌘W don't work in a web view.
import AppKit

@MainActor enum Menus {
  private static func item(_ title: String, _ action: Selector, _ key: String = "", _ target: AnyObject? = nil) -> NSMenuItem {
    let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
    item.target = target
    return item
  }
  private static func menu(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
    let menu = NSMenu(title: title)
    items.forEach(menu.addItem)
    return menu
  }

  static func main() -> NSMenu {
    let others = item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h")
    others.keyEquivalentModifierMask = [.command, .option]
    let parts = [
      menu("Pact", [item("About Pact", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), .separator(),
                    item("Hide Pact", #selector(NSApplication.hide(_:)), "h"), others,
                    item("Show All", #selector(NSApplication.unhideAllApplications(_:))), .separator(),
                    item("Quit Pact", #selector(NSApplication.terminate(_:)), "q")]),
      menu("Edit", [item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "Z"), .separator(),
                    item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"),
                    item("Paste", #selector(NSText.paste(_:)), "v"), item("Select All", #selector(NSText.selectAll(_:)), "a")]),
      menu("Window", [item("Minimise", #selector(NSWindow.performMiniaturize(_:)), "m"), item("Zoom", #selector(NSWindow.performZoom(_:))),
                      item("Close", #selector(NSWindow.performClose(_:)), "w")]),
    ]
    let bar = NSMenu()
    for part in parts {
      let holder = NSMenuItem()
      holder.submenu = part
      bar.addItem(holder)
    }
    return bar
  }

  /// floating: whether it shows. Nil while Pact isn't up.
  static func bar(target: AnyObject?, open: Selector, floating: (shown: Bool, turn: Selector)? = nil, pause: (on: Bool, turn: Selector), call: (muted: Bool, mute: Selector, end: Selector)? = nil,
                  guests: (all: [(id: String, line: String)], end: Selector)? = nil) -> NSMenu {
    menu("Pact", callItems(call, target) + guestItems(guests, target) + [item("Open Pact", open, "", target)]
      + (floating.map { [item($0.shown ? "Hide Floating Pact" : "Show Floating Pact", $0.turn, "", target)] } ?? [])
      + [item(pause.on ? "Resume Pact" : "Pause Pact", pause.turn, "", target), .separator(),
                                           item("Quit Pact", #selector(NSApplication.terminate(_:)))])
  }

  private static func callItems(_ call: (muted: Bool, mute: Selector, end: Selector)?, _ target: AnyObject?) -> [NSMenuItem] {
    guard let call else { return [] }
    let says = NSMenuItem(title: titles(muted: call.muted)[0], action: nil, keyEquivalent: "")
    says.isEnabled = false
    return [says, item(titles(muted: call.muted)[1], call.mute, "", target), item(titles(muted: call.muted)[2], call.end, "", target), .separator()]
  }

  private static func guestItems(_ guests: (all: [(id: String, line: String)], end: Selector)?, _ target: AnyObject?) -> [NSMenuItem] {
    guard let guests, !guests.all.isEmpty else { return [] }
    return guests.all.flatMap { one -> [NSMenuItem] in
      let says = NSMenuItem(title: one.line, action: nil, keyEquivalent: "")
      says.isEnabled = false
      let end = item("End", guests.end, "", target)
      end.representedObject = one.id
      end.indentationLevel = 1
      return [says, end]
    } + [.separator()]
  }

  static func titles(muted: Bool) -> [String] { [muted ? "On a call, muted" : "On a call", muted ? "Unmute" : "Mute", "End"] }
}
