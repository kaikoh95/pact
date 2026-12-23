// A browser's address field, and going somewhere with it: no Apple events, and the window stays behind.
import ApplicationServices

enum Address {
  /// The text field in the window's toolbar, whatever the person's language calls it.
  static func field(of window: Seen) -> Element? {
    var queue = Windows.element(window).map { [(Element($0), false)] } ?? [], next = 0
    while next < queue.count, next < 500 {
      let (element, inToolbar) = queue[next]
      next += 1
      let role = element.role
      if inToolbar, role == "AXTextField" || role == "AXComboBox" { return element }
      if role != "AXWebArea" { queue += element.children.map { ($0, inToolbar || role == "AXToolbar") } }
    }
    return nil
  }

  /// Sets the field to the address and presses Return.
  static func go(_ url: String, in window: Seen, asked: Bool = false) async throws -> Did {
    guard let field = field(of: window) else { return .not(.gone) }
    do {
      return try await Acts.withKeys(window, asked: asked) { gate in
        guard try await Acts.focus(field, of: window) else { return .not(.covered) }
        guard field.set(kAXValueAttribute, url as CFString) == .success else { return .not(.off) }
        try await Task.sleep(for: .milliseconds(50))
        guard field.get(kAXValueAttribute) == url else { return .not(.unsure) }
        try gate.pass()
        try await Touch.key(window.pid, 36)
        return .did(.value)
      }
    } catch Refused.no(let why) {
      return why
    }
  }
}
