// An app's menu commands, pressed by their ⌘ letter: its shortcuts don't arrive while it is behind.
import ApplicationServices

enum Menu {
  /// `modifiers` is the accessibility interface's own count: 0 is ⌘ alone, 1 adds ⇧, 8 means without ⌘.
  static func matches(letter: Character, shift: Bool, char: String, modifiers: Int) -> Bool {
    char.lowercased() == String(letter) && modifiers == (shift ? 1 : 0)
  }

  /// Presses it if it is there and on. It acts on the app's own focused window.
  static func press(_ pid: pid_t, _ letter: Character, shift: Bool) -> Did {
    guard let item = find(pid, letter, shift: shift), item.get(kAXEnabledAttribute, as: Bool.self) != false else { return .not(.off) }
    let error = item.perform(kAXPressAction)
    return error == .success ? .did(.press) : .not(.unsure)
  }

  private static func find(_ pid: pid_t, _ letter: Character, shift: Bool) -> Element? {
    guard let bar = Element.app(pid).element(kAXMenuBarAttribute) else { return nil }
    var queue = bar.children.map { ($0, 1) }, next = 0
    while next < queue.count, next < 2000 {
      let (item, depth) = queue[next]
      next += 1
      if let char = item.get(kAXMenuItemCmdCharAttribute, as: String.self),
         matches(letter: letter, shift: shift, char: char, modifiers: item.get(kAXMenuItemCmdModifiersAttribute) ?? 0) { return item }
      if depth < 4 { queue += item.children.map { ($0, depth + 1) } }
    }
    return nil
  }
}
