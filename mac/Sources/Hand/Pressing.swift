// press and point. AXPress first: it needs no pointer and no focus. The pointer only where there is no other way.
import ApplicationServices

extension Acts {
  /// A list to choose from shows what is chosen; a button that opens a menu has no value. Pressing a list opens the
  /// Mac's own menu, which brings the window up.
  private static func isList(_ node: Node) -> Bool { node.role == "AXPopUpButton" && node.value?.isEmpty == false }
  private static func isLink(_ element: Element) -> Bool { chain(element).contains { $0.role == "AXLink" } }
  private static func isField(_ role: String?) -> Bool { role == "AXTextField" || role == "AXTextArea" || role == "AXComboBox" }

  /// Whether a press should have opened a menu, so that one that opened nothing is worth a second try. Never for a
  /// dialog or anything else: that may only be slow, and a second press could pay twice.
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
    if did == .did(.press), opens, try await !opened(target, since: before), !isLink(target.element) {
      return try await click(target.window, at: target.middle)
    }
    return did
  }

  private static func press(_ element: Element, role: String?, at middle: CGPoint, of window: Seen) async throws -> Did {
    switch element.perform(kAXPressAction) {
    case .success: return .did(.press)
    case .actionUnsupported:
      if isField(role) { return try await focus(element, of: window) ? .did(.press) : .not(.covered) }
      return isLink(element) ? .not(.off) : try await click(window, at: middle)
    default: return .not(.unsure) // it may have happened
    }
  }

  /// What lies over a window at a place and belongs with it, the nearest first: a sheet, a bubble or a dialog of the
  /// same app, as a window to press in. `.some(nil)`: one of the Mac's own prompts, which only the person answers, at
  /// the Mac or on the whole screen. Nil: nothing does, and the place is the window's own.
  static func over(_ seen: Seen, at: CGPoint) -> Seen?? {
    guard let above = Windows.over(seen).first(where: { $0.entry.frame.contains(at) }) else { return nil }
    return .some(above.system ? nil : Seen(id: above.entry.id, pid: above.entry.pid, bundle: seen.bundle, frame: above.entry.frame))
  }

  /// A press in a window that lies over ours: its own control there if it names one, else the pointer, which goes to
  /// that window's number.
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
        default: return .not(.unsure) // it may have happened
        }
      }
    }
    return try await click(window, at: at)
  }

  /// A finger held and moved. Both ends are in the window, and what lies at the start is this window's.
  static func drag(_ ask: Ask.Drag) async throws -> Did {
    let seen = try ready(ask.window)
    guard ask.from.count == 2, ask.to.count == 2 else { throw Sorry("That isn't a place in the window.") }
    let from = CGPoint(x: seen.frame.minX + ask.from[0], y: seen.frame.minY + ask.from[1])
    let to = CGPoint(x: seen.frame.minX + ask.to[0], y: seen.frame.minY + ask.to[1])
    if let above = over(seen, at: from) {
      guard let window = above else { return .not(.secret) }
      guard Touch.hasPointer else { return .not(.notAllowed) }
      try await Touch.drag(window, from: from, to: to)
      return .did(.pointer)
    }
    guard seen.frame.contains(from), seen.frame.contains(to), var hit = try await element(at: from, of: seen) else { return .not(.covered) }
    if inAnotherWindow(chain(hit), than: seen) {
      guard let own = try await ownElement(at: from, of: seen) else { return .not(.covered) }
      hit = own
    }
    guard let window = Windows.element(seen).map(Element.init), chain(hit).contains(window) else { return .not(.covered) }
    guard Touch.hasPointer else { return .not(.notAllowed) }
    // A page sees no button held while we move (the system says none is), so a slider is only pressed where the finger
    // was lifted, which takes it there.
    if chain(hit).contains(where: { $0.role == "AXSlider" }) { return try await click(seen, at: to) }
    try await Touch.drag(seen, from: from, to: to)
    return .did(.pointer)
  }

  /// A link never gets a mouse event: the page would see ⌘ and open it in a new tab.
  private static func click(_ window: Seen, at: CGPoint, times: Int = 1, right: Bool = false, again: Bool = false) async throws -> Did {
    guard Touch.hasPointer else { return .not(.notAllowed) }
    try await Touch.click(window, at: at, times: times, right: right, again: again)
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

  /// The deepest thing of the window at a place, the last of them in the page. None under an open dialog.
  private static func ownElement(at: CGPoint, of window: Seen) async throws -> Element? {
    let nodes = try await Tree.read(window, all: false)
    guard let found = nodes.filter({ $0.frame.contains(at) }).enumerated()
      .max(by: { ($0.element.depth, $0.offset) < ($1.element.depth, $1.offset) })?.element.element else { return nil }
    return hasDialog(nodes, without: chain(found), over: at) ? nil : found
  }

  /// Whether what lies at a place is the thing meant: it, something inside it, or the words of its own label, which
  /// may lie beside it (a tick box). `around`: what is there and everything around it. Where the thing names the element
  /// that titles it, only words inside that one are its label. Else they must be its whole name, under the same parent:
  /// a part of it may be a neighbour's label.
  static func isThere<E: Equatable>(_ around: [E], _ meant: E, named: String, title: E?, group: E?, role: String?, words: String?) -> Bool {
    if around.contains(meant) { return true }
    guard role == "AXStaticText", let words = words?.trimmingCharacters(in: .whitespacesAndNewlines), !words.isEmpty else { return false }
    if let title { return around.contains(title) }
    guard let group, around.prefix(3).contains(group) else { return false }
    return words.caseInsensitiveCompare(named.trimmingCharacters(in: .whitespacesAndNewlines)) == .orderedSame
  }

  /// Presses what is there.
  static func point(_ ask: Ask.Point, marks: Marks) async throws -> Did {
    let seen = try ready(ask.window)
    guard ask.at.count == 2 else { throw Sorry("That isn't a place in the window.") }
    let at = CGPoint(x: seen.frame.minX + ask.at[0], y: seen.frame.minY + ask.at[1])
    // What lies over the window there is in its picture, so that is what was meant.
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
    guard seen.frame.contains(at), var hit = try await element(at: at, of: seen) else { return .not(.covered) }
    // Under another window of the app, our own tree says what is there. The pointer reaches it all the same, since it
    // goes to our window's number (measured).
    if inAnotherWindow(chain(hit), than: seen) {
      guard let own = try await ownElement(at: at, of: seen) else { return .not(.covered) }
      hit = own
    }
    let around = chain(hit)
    // Another window of the same app may lie over this one.
    guard let window = Windows.element(seen).map(Element.init), around.contains(window) else { return .not(.covered) }
    if let meant, !isThere(around, meant.node.element, named: meant.name,
                           title: meant.node.element.element(kAXTitleUIElementAttribute), group: meant.node.element.element(kAXParentAttribute),
                           role: hit.role, words: hit.get(kAXValueAttribute, as: String.self)) { return .not(.gone) }
    let within = around.prefix { !["AXWebArea", "AXScrollArea", "AXWindow"].contains($0.role ?? "") }
    let link = within.contains { $0.role == "AXLink" }
    let times = ask.times ?? 1, right = ask.right ?? false, again = ask.again ?? false
    if times > 1 || right || again { return link ? .not(.off) : try await click(seen, at: at, times: times, right: right, again: again) }
    // The nearest control. Only a drawing or a map, which is none, gets the pointer at this very place.
    for element in within {
      guard let role = element.role, Naming.hasRole(role) else { continue }
      if element.get(kAXEnabledAttribute, as: Bool.self) == false { return .not(.off) }
      if role == "AXPopUpButton", element.get(kAXValueAttribute, as: String.self)?.isEmpty == false { return .not(.off) }
      return try await press(element, role: role, at: at, of: seen)
    }
    return link ? .not(.unsure) : try await click(seen, at: at)
  }
}
