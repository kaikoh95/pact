import ApplicationServices

enum Address {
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

  static func go(_ url: String, in window: Seen) async throws -> Did {
    guard let field = field(of: window) else { return .not(.gone) }
    do {
      guard try await Acts.focus(field, of: window) else { return .not(.gone) }
      guard field.set(kAXValueAttribute, url as CFString) == .success else { return .not(.off) }
      try await Task.sleep(for: .milliseconds(50))
      guard field.get(kAXValueAttribute) == url else { return .not(.unsure) }
      var gate = Acts.keysGate(window, into: field)
      try gate.pass()
      try await Touch.key(36)
      return .did(.value)
    } catch Refused.no(let why) {
      return why
    }
  }
}
