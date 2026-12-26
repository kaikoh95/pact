// Always read back; never a second try.
import ApplicationServices

private actor Lists {
  static let shared = Lists()
  private var last: [Element: ContinuousClock.Instant] = [:]
  func waitFor(_ element: Element) async throws {
    if let at = last[element] { try await Task.sleep(until: at + .milliseconds(1100)) }
  }
  func typed(in element: Element) { last[element] = .now }
}

extension Acts {
  private static func value(_ element: Element) -> String? { element.get(kAXValueAttribute) }
  private static func isSecret(_ element: Element) -> Bool { element.get(kAXSubroleAttribute, as: String.self) == "AXSecureTextField" }
  static func mayNotWrite(found: Bool, error: AXError, subrole: String?) -> Did? {
    if subrole == "AXSecureTextField" { return .not(.secret) }
    return found && [.success, .noValue, .attributeUnsupported].contains(error) ? nil : .not(.gone)
  }
  private static func mayNotWrite(_ element: Element?) -> Did? {
    guard let element else { return mayNotWrite(found: false, error: .success, subrole: nil) }
    var value: CFTypeRef?
    let error = AXUIElementCopyAttributeValue(element.ref, kAXSubroleAttribute as CFString, &value)
    return mayNotWrite(found: true, error: error, subrole: value as? String)
  }

  /// Shut when keys would go anywhere but the window named, into another control than the one meant, or into a
  /// password field that wasn't meant.
  static func keysGate(_ window: Seen, into meant: Element? = nil, secret: Bool = false) -> Gate {
    Gate {
      guard Desk.hasKeys(window) else { return .gone }
      let now = Element.app(window.pid).element(kAXFocusedUIElementAttribute)
      if let meant, meant.get(kAXFocusedAttribute, as: Bool.self) != true, now.map({ chain($0).contains(meant) }) != true { return .gone }
      return !secret && now.map(isSecret) == true ? .secret : nil
    }
  }

  static func choose(_ ask: Ask.Choose, marks: Marks) async throws -> Did {
    let target = try await target(ask.window, mark: ask.mark, marks: marks, typing: true)
    let element = target.element, window = target.window
    try await Lists.shared.waitFor(element)
    guard try await focus(element, of: window) else { return .not(.gone) }
    var gate = keysGate(window, into: element)
    return try await choose(ask.option, value: { value(element) ?? "" }, press: { letter in
      try gate.pass()
      try await Touch.key(0, words: Array(String(letter).utf16))
      await Lists.shared.typed(in: element)
    }, pause: { try await Task.sleep(for: .milliseconds(60)) })
  }

  /// Chromium changes a rich field's value without telling the page, and its rich and plain fields of several lines
  /// look the same.
  private static func isRich(_ element: Element, role: String?) -> Bool {
    guard role == "AXTextArea", let page = chain(element).first(where: { $0.role == "AXWebArea" }) else { return false }
    var names: CFArray?
    AXUIElementCopyAttributeNames(page.ref, &names)
    return (names as? [String])?.contains("ChromeAXNodeId") == true
  }

  private static func readBack(_ words: String, in element: Element, before: String) async throws -> Bool {
    for _ in 0..<20 {
      try await Task.sleep(for: .milliseconds(30))
      if arrived(words, now: value(element) ?? "", before: before) { return true }
    }
    return false
  }

  private static func focused(in window: Seen) async throws -> Element? {
    if let element = Element.app(window.pid).element(kAXFocusedUIElementAttribute) { return element }
    for all in [false, true] {
      if let node = try await Tree.read(window, all: all).first(where: \.focused) { return node.element }
    }
    return nil
  }

  static func changes(_ shortcut: Shortcut) -> Bool { ![36, 48, 53].contains(shortcut.code) } // Return, Tab, Escape

  /// Goes only into the field the caret is in, and only if that is a password field, or one whose name says so.
  /// Nothing is read back and nothing is said.
  private static func typeSecret(_ ask: Ask.Type_) async throws -> Did {
    let hidden = try Private(ask.blank ?? [])
    let seen = try await ready(ask.window)
    guard let element = try await focused(in: seen) else { return .not(.secret) }
    if !isSecret(element) {
      let nodes = try await Tree.read(seen, all: false)
      let named = Naming.controls(nodes, in: seen.frame, all: false).first { nodes[$0.node].element == element }
      guard let named, hidden.hides(named) else { return .not(.secret) }
    }
    var gate = keysGate(seen, into: element, secret: true)
    try await clearByKeys(&gate)
    try await Touch.type(ask.words) { try gate.pass() }
    return .did(.keys)
  }

  /// The value is set where the app takes one. Otherwise the words are typed in pieces, and before each piece the
  /// focus is asked for again.
  static func type(_ ask: Ask.Type_, marks: Marks) async throws -> Did {
    if ask.secret == true { return try await typeSecret(ask) }
    guard let mark = ask.mark else { return try await typeWhereTheCaretIs(ask) }
    let target = try await target(ask.window, mark: mark, marks: marks, typing: true)
    let element = target.element, window = target.window
    let clear = ask.clear ?? false
    let old = value(element) ?? ""
    let new = clear ? ask.words : old + ask.words
    let rich = isRich(element, role: target.node.role)
    // WebKit only takes a value in an element that has its page's focus.
    if !rich {
      element.set(kAXFocusedAttribute, kCFBooleanTrue)
      if element.set(kAXValueAttribute, new as CFString) == .success, try await readBack(new, in: element, before: "") { return .did(.value) }
    }
    let replace = clear || !rich
    let words = replace ? new : ask.words, before = replace ? "" : old
    guard try await focus(element, of: window) else { return .not(.gone) }
    var gate = keysGate(window, into: element)
    do {
      if replace { try await clearByKeys(&gate) } else { try gate.pass(); try await Touch.key(125, .maskCommand) }
      try await Touch.type(words) { try gate.pass() }
    } catch Refused.no(.not(.unsure, _)) {}
    return try await readBack(words, in: element, before: before) ? .did(.keys) : .not(.unsure)
  }

  private static func typeWhereTheCaretIs(_ ask: Ask.Type_) async throws -> Did {
    let seen = try await ready(ask.window)
    let element = try await focused(in: seen)
    if let no = mayNotWrite(element) { return no }
    let old = element.flatMap(value) ?? ""
    var gate = keysGate(seen, into: element)
    do {
      if ask.clear == true { try await clearByKeys(&gate) }
      try await Touch.type(ask.words) { try gate.pass() }
    } catch Refused.no(.not(.unsure, _)) {}
    guard let element else { return .not(.gone) }
    return try await readBack(ask.words, in: element, before: ask.clear == true ? "" : old) ? .did(.keys) : .not(.unsure)
  }

  private static func clearByKeys(_ gate: inout Gate) async throws {
    try gate.pass()
    try await Touch.key(0, .maskCommand)
    try gate.pass()
    try await Touch.key(51)
  }

  static func keys(_ ask: Ask.Keys) async throws -> Did {
    let shortcut = try Shortcut(ask.keys)
    let seen = try await ready(ask.window)
    if changes(shortcut) {
      let element = try await focused(in: seen)
      if element != nil || ask.keys.count == 1, let no = mayNotWrite(element) { return no }
    }
    var gate = keysGate(seen)
    try gate.pass()
    try await Touch.key(shortcut.code, shortcut.flags, words: ask.keys.count == 1 ? Array(ask.keys.utf16) : nil)
    return .did(.keys)
  }

  /// Held for `ms`, and let go the moment the person uses the Mac or the focus leaves the window.
  static func hold(_ ask: Ask.Hold) async throws -> Did {
    let held = try Plan.hold(ask.keys)
    let seen = try await ready(ask.window)
    var gate = keysGate(seen)
    defer { Mine.shared.release() }
    for modifier in held.modifiers {
      try gate.pass()
      Mine.shared.press(modifier.code, flag: modifier.flag)
      try await Task.sleep(for: .milliseconds(8))
    }
    if let key = held.key {
      try gate.pass()
      Mine.shared.press(key)
    }
    var left = ask.ms
    while left > 0 {
      try await Touch.pause(min(left, 100))
      left -= 100
      try gate.pass()
    }
    return .did(.keys)
  }
}
