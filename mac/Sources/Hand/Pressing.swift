// AXPress first: it can't land anywhere else. The real pointer only where there is no other way, and only when the
// press will hit the window the act names.
import ApplicationServices

extension Acts {
  /// Pressing a list opens the Mac's own menu, which brings the window up.
  private static func isList(_ node: Node) -> Bool { node.role == "AXPopUpButton" && node.value?.isEmpty == false }
  private static func isField(_ role: String?) -> Bool { role == "AXTextField" || role == "AXTextArea" || role == "AXComboBox" }

  /// Only a menu that opened nothing is worth a second press. A dialog may only be slow, and a second press could pay twice.
  static func opensMenu(role: String?, pops: String?, expanded: Bool?) -> Bool {
    (["menu", "true", "listbox"].contains(pops ?? "") || role == "AXMenuButton") && expanded != true
  }

  static func press(_ ask: Ask.Press, marks: Marks) async throws -> Did {
    let target = try await target(ask.window, mark: ask.mark, marks: marks)
    if isList(target.node) { return .not(.off) }
    let opens = opensMenu(role: target.node.role, pops: target.node.pops, expanded: target.node.expanded)
    let before = opens ? try await pressable(target.window) : []
    let did = try await press(target.element, role: target.node.role, at: target.middle, of: target.window)
    // In WebKit a menu that opens on the pointer going down gets no such event from a press.
    if did == .did(.press), opens, try await !opened(target, since: before) {
      return try await click(target.window, at: target.middle)
    }
    return did
  }

  private static func press(_ element: Element, role: String?, at middle: CGPoint, of window: Seen) async throws -> Did {
    switch element.perform(kAXPressAction) {
    case .success: return .did(.press)
    case .actionUnsupported:
      if isField(role) { return try await focus(element, of: window) ? .did(.press) : .not(.gone) }
      return try await click(window, at: middle)
    default: return .not(.unsure)
    }
  }

  /// `.some(nil)`: one of the Mac's own prompts, which only the person answers. Nil: nothing lies over the place.
  static func over(_ seen: Seen, at: CGPoint) -> Seen?? {
    guard let above = Windows.over(seen).first(where: { $0.entry.frame.contains(at) }) else { return nil }
    return .some(above.system ? nil : Seen(id: above.entry.id, pid: above.entry.pid, bundle: seen.bundle, frame: above.entry.frame))
  }

  private static func press(in window: Seen, at: CGPoint, times: Int, right: Bool, again: Bool) async throws -> Did {
    if times > 1 || right || again { return try await click(window, at: at, times: times, right: right, again: again) }
    if let hit = try await element(at: at, of: window), let top = chain(hit).last, Windows.number(of: top) == window.id {
      for element in chain(hit).prefix(while: { $0.role != kAXWindowRole }) {
        guard let role = element.role, Naming.hasRole(role) else { continue }
        if element.get(kAXEnabledAttribute, as: Bool.self) == false { return .not(.off) }
        if isField(role) { break }
        switch element.perform(kAXPressAction) {
        case .success: return .did(.press)
        case .actionUnsupported: return try await click(window, at: at)
        default: return .not(.unsure)
        }
      }
    }
    return try await click(window, at: at)
  }

  /// The far end may lie anywhere: only where the press begins has to be in the window named.
  static func drag(_ ask: Ask.Drag) async throws -> Did {
    let seen = try await ready(ask.window)
    guard ask.from.count == 2, ask.to.count == 2 else { throw Sorry("That isn't a place in the window.") }
    let from = CGPoint(x: seen.frame.minX + ask.from[0], y: seen.frame.minY + ask.from[1])
    let to = CGPoint(x: seen.frame.minX + ask.to[0], y: seen.frame.minY + ask.to[1])
    try await Touch.drag(Plan.drag(from: from, to: to, hold: ask.hold ?? 0)) { try await reaches(seen, at: from) }
    return .did(.pointer)
  }

  private static func click(_ window: Seen, at: CGPoint, times: Int = 1, right: Bool = false, again: Bool = false) async throws -> Did {
    try await Touch.click(at: at, times: times, right: right, again: again) { try await reaches(window, at: at) }
    return .did(.pointer)
  }

  private static func pressable(_ window: Seen) async throws -> Set<Element> {
    let nodes = try await Tree.read(window, all: false)
    return Set(Naming.controls(nodes, in: window.frame).map { nodes[$0.node].element })
  }

  private static func opened(_ target: Target, since before: Set<Element>) async throws -> Bool {
    for _ in 0..<6 {
      try await Task.sleep(for: .milliseconds(50))
      if target.element.get(kAXExpandedAttribute, as: Bool.self) == true { return true }
      if try await !pressable(target.window).subtracting(before).isEmpty { return true }
    }
    return false
  }

  static func isThere<E: Equatable>(_ around: [E], _ meant: E, named: String, title: E?, group: E?, role: String?, words: String?) -> Bool {
    if around.contains(meant) { return true }
    guard role == "AXStaticText", let words = words?.trimmingCharacters(in: .whitespacesAndNewlines), !words.isEmpty else { return false }
    if let title { return around.contains(title) }
    guard let group, around.prefix(3).contains(group) else { return false }
    return words.caseInsensitiveCompare(named.trimmingCharacters(in: .whitespacesAndNewlines)) == .orderedSame
  }

  static func point(_ ask: Ask.Point, marks: Marks) async throws -> Did {
    let seen = try await ready(ask.window)
    guard ask.at.count == 2 else { throw Sorry("That isn't a place in the window.") }
    let at = CGPoint(x: seen.frame.minX + ask.at[0], y: seen.frame.minY + ask.at[1])
    if ask.mark == nil, let above = over(seen, at: at) {
      guard let window = above else { return .not(.secret) }
      return try await press(in: window, at: at, times: ask.times ?? 1, right: ask.right ?? false, again: ask.again ?? false)
    }
    // Found before the look at the place, so that nothing lies between that look and the press.
    var meant: (node: Node, name: String)?
    if let mark = ask.mark {
      guard let node = try await marks.find(mark, window: seen) else { return .not(.gone) }
      meant = (node, await marks.kept(mark, window: ask.window)?.was.name ?? "")
    }
    guard seen.frame.contains(at), let hit = try await element(at: at, of: seen) else { return .not(.gone) }
    if inAnotherWindow(chain(hit), than: seen) { return .not(.gone) }
    let around = chain(hit)
    guard let window = Windows.element(seen).map(Element.init), around.contains(window) else { return .not(.gone) }
    if let meant, !isThere(around, meant.node.element, named: meant.name,
                           title: meant.node.element.element(kAXTitleUIElementAttribute), group: meant.node.element.element(kAXParentAttribute),
                           role: hit.role, words: hit.get(kAXValueAttribute, as: String.self)) { return .not(.gone) }
    let within = around.prefix { !["AXWebArea", "AXScrollArea", "AXWindow"].contains($0.role ?? "") }
    let times = ask.times ?? 1, right = ask.right ?? false, again = ask.again ?? false
    if times > 1 || right || again { return try await click(seen, at: at, times: times, right: right, again: again) }
    for element in within {
      guard let role = element.role, Naming.hasRole(role) else { continue }
      if element.get(kAXEnabledAttribute, as: Bool.self) == false { return .not(.off) }
      if role == "AXPopUpButton", element.get(kAXValueAttribute, as: String.self)?.isEmpty == false { return .not(.off) }
      return try await press(element, role: role, at: at, of: seen)
    }
    return try await click(seen, at: at)
  }
}
