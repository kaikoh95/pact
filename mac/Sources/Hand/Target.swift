import AppKit
import ApplicationServices

struct Target {
  let window: Seen
  let node: Node
  let name: String
  let shown: CGRect
  var middle: CGPoint { CGPoint(x: shown.midX, y: shown.midY) }
  var element: Element { node.element }
}

enum Refused: Error { case no(Did) }

extension Acts {
  static func refusal(session: [String: Any]?, trusted: Bool, mayPost: Bool) -> WhyNot? {
    if session?["CGSSessionScreenIsLocked"] as? Bool == true { return .locked }
    return trusted && mayPost ? nil : .notAllowed
  }

  /// The window is brought to the front, from the Dock or another Space if need be, and found again where it then is.
  static func ready(_ window: Int) async throws -> Seen {
    if let why = refusal(session: CGSessionCopyCurrentDictionary() as? [String: Any], trusted: AXIsProcessTrusted(), mayPost: CGPreflightPostEventAccess()) {
      throw Refused.no(.not(why))
    }
    try Mine.pass()
    guard window > 0, let id = CGWindowID(exactly: window), let there = Windows.there(id), !Front.isPact(there.pid) else { throw Refused.no(.not(.gone)) }
    let prompt = Windows.prompt(there)
    if prompt == .secret { throw Refused.no(.not(.secret)) }
    // A prompt is pressed through accessibility, so its agent isn't brought forward.
    let shown: Seen? = if prompt == nil { try await Front.shown(there) } else { try? Windows.find(window) }
    guard let seen = shown else { throw Refused.no(.not(.gone)) }
    return seen
  }

  static func target(_ window: Int, mark: String, marks: Marks, typing: Bool = false) async throws -> Target {
    let seen = try await ready(window)
    for scrolled in [false, true] {
      guard let node = try await marks.find(mark, window: seen) else { throw Refused.no(.not(.gone)) }
      if !node.enabled { throw Refused.no(.not(.off)) }
      if typing, node.subrole == "AXSecureTextField" || node.subrole == Node.unread { throw Refused.no(.not(.secret)) }
      let shown = visible(node.element, in: seen)
      if shown.width >= 2, shown.height >= 2 {
        let target = Target(window: seen, node: node, name: await marks.kept(mark, window: window)?.was.name ?? "", shown: shown)
        guard try await onTop(target) else { throw Refused.no(.not(.gone)) }
        return target
      }
      if !scrolled {
        node.element.perform("AXScrollToVisible")
        try await Task.sleep(for: .milliseconds(200))
      }
    }
    throw Refused.no(.not(.gone))
  }

  static func chain(_ element: Element) -> [Element] {
    var all = [element]
    while let parent = all.last?.element(kAXParentAttribute), all.count < Tree.deepest {
      all.append(parent)
      if parent.role == kAXWindowRole { break }
    }
    return all
  }

  private static let surroundings: Set<String> = ["AXWebArea", "AXScrollArea", "AXWindow"]

  static func visible(_ element: Element, in window: Seen) -> CGRect {
    var rect = (element.frame ?? .zero).intersection(window.frame)
    for around in chain(element).dropFirst() where surroundings.contains(around.role ?? "") && around.role != "AXWindow" {
      rect = rect.intersection(around.frame ?? rect)
    }
    return rect.isNull ? .zero : rect
  }

  /// Asked twice: Chromium's first answer can be the one from before.
  static func element(at point: CGPoint, of window: Seen) async throws -> Element? {
    let app = Element.app(window.pid)
    var hit: AXUIElement?
    for attempt in 0..<2 {
      if attempt > 0 { try await Task.sleep(for: .milliseconds(50)) }
      hit = nil
      AXUIElementCopyElementAtPosition(app.ref, Float(point.x), Float(point.y), &hit)
    }
    return hit.map(Element.init)
  }

  private static func onTop(_ target: Target) async throws -> Bool {
    guard let hit = try await element(at: target.middle, of: target.window) else { return false }
    let above = chain(hit)
    if above.contains(target.element) { return true }
    if inAnotherWindow(above, than: target.window) { return try await shownInItsOwnWindow(target) }
    let around = chain(target.element)
    if around.contains(hit) { return !surroundings.contains(hit.role ?? "") }
    if above.contains(where: { !around.contains($0) && Naming.hasRole($0.role ?? "") }) { return false }
    // WebKit answers with the words of a label, which lie beside their tick box rather than inside it.
    if hit.role == "AXStaticText", let words = hit.frame, let frame = target.element.frame, around.count > 1,
       frame.insetBy(dx: -2, dy: -2).contains(words), above.contains(around[1]) { return true }
    return try await drawn(target, hit: hit, above: above)
  }

  /// The app answers for what is in front, so a hit in another window of the app says nothing about ours.
  static func inAnotherWindow(_ above: [Element], than window: Seen) -> Bool {
    guard let own = Windows.element(window).map(Element.init), let top = above.last, top.role == kAXWindowRole else { return false }
    return top != own
  }

  private static func shownInItsOwnWindow(_ target: Target) async throws -> Bool {
    let place = target.shown.offsetBy(dx: -target.window.frame.minX, dy: -target.window.frame.minY)
    let words = try await Picture.words(target.window, at: Frame(x: place.minX, y: place.minY, w: place.width, h: place.height), around: 0)
    if reads(words, as: target.name) { return true }
    let nodes = try await Tree.read(target.window, all: false)
    let around = chain(target.element)
    let overlapped = nodes.contains { node in
      Naming.hasRole(node.role ?? "") && node.frame.contains(target.middle) && !around.contains(node.element)
        && !chain(node.element).contains(target.element)
    }
    return nothingOver(role: target.node.role ?? "", words: words, overlapped: overlapped, dialog: hasDialog(nodes, without: around, over: target.middle))
  }

  /// The app's bars, which Chromium also calls dialogs, hold up nothing elsewhere.
  static func hasDialog(_ nodes: [Node], without around: [Element], over place: CGPoint) -> Bool {
    func inPage(_ node: Node) -> Bool {
      var up = node.parent
      while let at = up, nodes[at].role != "AXWebArea" { up = nodes[at].parent }
      return up != nil
    }
    return nodes.contains { node in
      (node.role == "AXSheet" || node.subrole?.contains("Dialog") == true && (inPage(node) || node.frame.contains(place)))
        && !around.contains(node.element)
    }
  }

  private static let nameless: Set<String> = ["AXTextField", "AXTextArea", "AXComboBox", "AXCheckBox", "AXRadioButton", "AXPopUpButton", "AXSlider"]

  static func nothingOver(role: String, words: String, overlapped: Bool, dialog: Bool) -> Bool {
    !overlapped && !dialog && (nameless.contains(role) || words.filter { !$0.isWhitespace }.count <= 2)
  }

  /// Chromium can answer with words or a box that lie under the control, such as below an open menu: its guess takes no
  /// account of what is painted over what. Then what is drawn decides.
  private static func drawn(_ target: Target, hit: Element, above: [Element]) async throws -> Bool {
    guard hit.role == "AXStaticText" || hit.role == "AXGroup",
          let window = Windows.element(target.window).map(Element.init), above.contains(window) else { return false }
    let place = target.shown.offsetBy(dx: -target.window.frame.minX, dy: -target.window.frame.minY)
    let words = try await Picture.words(target.window, at: Frame(x: place.minX, y: place.minY, w: place.width, h: place.height), around: 0)
    return reads(words, as: target.name)
  }

  static func reads(_ words: String, as name: String) -> Bool {
    func plain(_ text: String) -> String {
      text.precomposedStringWithCompatibilityMapping.lowercased().split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }
    return !plain(name).isEmpty && plain(words) == plain(name)
  }

  static func isFocused(_ window: Seen) -> Bool {
    guard let element = Windows.element(window).map(Element.init),
          let focused = Element.app(window.pid).element(kAXFocusedWindowAttribute) else { return false }
    if focused == element { return true }
    guard let id = Windows.number(of: focused) else { return false }
    return Windows.over(window).contains { !$0.system && $0.entry.id == id }
  }

  static func focus(_ element: Element, of window: Seen) async throws -> Bool {
    element.set(kAXFocusedAttribute, kCFBooleanTrue)
    for attempt in 0..<10 {
      // A covered Chromium doesn't say that it has the focus until it is asked for it again (measured).
      if attempt % 3 == 2 { element.set(kAXFocusedAttribute, kCFBooleanTrue) }
      let app = Element.app(window.pid)
      let has = element.get(kAXFocusedAttribute, as: Bool.self) == true || app.element(kAXFocusedUIElementAttribute).map { chain($0).contains(element) } == true
      if has && isFocused(window) { return true }
      try await Task.sleep(for: .milliseconds(20))
    }
    return false
  }
}
