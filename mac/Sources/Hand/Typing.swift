// choose, type and keys. Typing sets the value in a plain field, and uses keys in rich text, without a mark, and where
// the value doesn't read back. Always read back; never a second try.
import ApplicationServices

/// When the last key went into each list: it keeps what was typed for about a second.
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
  /// Why words may not be written where the caret is: a password field, or one that can't be told from one.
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

  static func choose(_ ask: Ask.Choose, marks: Marks) async throws -> Did {
    let target = try await target(ask.window, mark: ask.mark, marks: marks, typing: true)
    let element = target.element, window = target.window
    try await Lists.shared.waitFor(element)
    return try await withKeys(window, asked: ask.borrow ?? false) { gate in
      guard try await focus(element, of: window) else { return .not(.covered) }
      var held = gate
      defer { gate = held }
      return try await choose(ask.option, value: { value(element) ?? "" }, press: { letter in
        try held.pass()
        try await Touch.key(window.pid, 0, words: Array(String(letter).utf16))
        await Lists.shared.typed(in: element)
      }, pause: {
        // A covered Chromium keeps the old value until the element is asked for its focus again (measured).
        if !Borrow.isActive(window.pid) { element.set(kAXFocusedAttribute, kCFBooleanTrue) }
        try await Task.sleep(for: .milliseconds(60))
      })
    }
  }

  /// Chromium changes a rich field's value without telling the page, and its rich and plain fields of several lines
  /// look the same.
  private static func isRich(_ element: Element, role: String?) -> Bool {
    guard role == "AXTextArea", let page = chain(element).first(where: { $0.role == "AXWebArea" }) else { return false }
    var names: CFArray?
    AXUIElementCopyAttributeNames(page.ref, &names)
    return (names as? [String])?.contains("ChromeAXNodeId") == true
  }

  /// A field's value reaches the accessibility tree a little after the field, more so in a covered window.
  private static func readBack(_ words: String, in element: Element, before: String) async throws -> Bool {
    var pid: pid_t = 0
    AXUIElementGetPid(element.ref, &pid)
    for attempt in 0..<20 {
      try await Task.sleep(for: .milliseconds(30))
      if arrived(words, now: value(element) ?? "", before: before) { return true }
      // A covered Chromium leaves its tree as it was until something is asked of the element (measured: not within
      // 6 s, and 55 ms after its focus was set again). Never while the person is in the app.
      if attempt % 5 == 4, !Borrow.isActive(pid) { element.set(kAXFocusedAttribute, kCFBooleanTrue) }
    }
    return false
  }

  /// The element the caret is in. A WebKit app that is behind names none, so then it is looked for in the window.
  private static func focused(in window: Seen) async throws -> Element? {
    if let element = Element.app(window.pid).element(kAXFocusedUIElementAttribute) { return element }
    for all in [false, true] {
      if let node = try await Tree.read(window, all: all).first(where: \.focused) { return node.element }
    }
    return nil
  }

  /// Whether a key would write in, or change, the field it goes to.
  static func changes(_ shortcut: Shortcut) -> Bool {
    if case .key(let code, _) = shortcut { return ![36, 48, 53].contains(code) } // Return, Tab, Escape
    return true
  }

  /// What the person typed into the phone's private field. It goes only into the field the caret is in, and only if
  /// that is one of theirs: a password field, or one whose name says so. Nothing is read back and nothing is said.
  private static func typeSecret(_ ask: Ask.Type_) async throws -> Did {
    let hidden = try Private(ask.blank ?? [])
    let seen = try ready(ask.window)
    // With one of the Mac's own prompts over the window, the field they mean is likely in that, where no window's
    // keys go: `covered` says so, and the whole screen is where they type into it.
    let no: @Sendable () -> Did = { Windows.over(seen).contains(where: \.system) ? .not(.covered) : .not(.secret) }
    do {
      return try await withKeys(seen, asked: ask.borrow ?? false) { gate in
        guard let element = try await focused(in: seen) else { return no() }
        if !isSecret(element) {
          let nodes = try await Tree.read(seen, all: false)
          let named = Naming.controls(nodes, in: seen.frame, all: false).first { nodes[$0.node].element == element }
          guard let named, hidden.hides(named) else { return no() }
        }
        try await clearByKeys(seen.pid, &gate)
        try await Touch.type(ask.words, to: seen.pid, oneAtATime: Touch.oneAtATime(seen)) { try gate.pass() }
        return .did(.keys)
      }
    } catch Refused.no(.not(.busy, _)) where Windows.over(seen).contains(where: \.system) {
      return .not(.covered)
    }
  }

  static func type(_ ask: Ask.Type_, marks: Marks) async throws -> Did {
    if ask.secret == true { return try await typeSecret(ask) }
    guard let mark = ask.mark else { return try await typeWhereTheCaretIs(ask) }
    let target = try await target(ask.window, mark: mark, marks: marks, typing: true)
    let element = target.element, window = target.window
    let clear = ask.clear ?? false
    let old = value(element) ?? ""
    let new = clear ? ask.words : old + ask.words
    let rich = isRich(element, role: target.node.role)
    // A value names its element, so it can't land anywhere else, and the window needn't have the keyboard. WebKit
    // only takes it in an element that has its page's focus.
    if !rich {
      element.set(kAXFocusedAttribute, kCFBooleanTrue)
      if element.set(kAXValueAttribute, new as CFString) == .success, try await readBack(new, in: element, before: "") { return .did(.value) }
    }
    // Keys. A plain field gets all of it anew; a rich one keeps what it has unless it is to be cleared.
    let replace = clear || !rich
    let words = replace ? new : ask.words, before = replace ? "" : old
    do {
      return try await withKeys(window, asked: ask.borrow ?? false) { gate in
        guard try await focus(element, of: window) else { return .not(.covered) }
        if replace { try await clearByKeys(window.pid, &gate) } else { try gate.pass(); try await Touch.key(window.pid, 125, .maskCommand) }
        try await Touch.type(words, to: window.pid, oneAtATime: Touch.oneAtATime(window)) { try gate.pass() }
        return try await readBack(words, in: element, before: before) ? .did(.keys) : .not(.unsure)
      }
    } catch Refused.no(.not(.unsure, _)) {
      // Stopped half way, and the window before has its keyboard again. It may all have arrived.
      return try await readBack(words, in: element, before: before) ? .did(.keys) : .not(.unsure)
    }
  }

  private static func typeWhereTheCaretIs(_ ask: Ask.Type_) async throws -> Did {
    let seen = try ready(ask.window)
    return try await withKeys(seen, asked: ask.borrow ?? false) { gate in
      let element = try await focused(in: seen)
      if let no = mayNotWrite(element) { return no }
      let old = element.flatMap(value) ?? ""
      if ask.clear == true { try await clearByKeys(seen.pid, &gate) }
      try await Touch.type(ask.words, to: seen.pid, oneAtATime: Touch.oneAtATime(seen)) { try gate.pass() }
      guard let element else { return .not(.gone) }
      return try await readBack(ask.words, in: element, before: ask.clear == true ? "" : old) ? .did(.keys) : .not(.unsure)
    }
  }

  /// ⌘A doesn't arrive behind.
  private static func selectAll(_ pid: pid_t, _ gate: inout Gate) async throws {
    try gate.pass()
    try await Touch.key(pid, 125, .maskCommand)
    try gate.pass()
    try await Touch.key(pid, 126, [.maskCommand, .maskShift])
  }
  private static func clearByKeys(_ pid: pid_t, _ gate: inout Gate) async throws {
    try await selectAll(pid, &gate)
    try gate.pass()
    try await Touch.key(pid, 51)
  }

  static func keys(_ ask: Ask.Keys) async throws -> Did {
    let shortcut = try Shortcut(ask.keys)
    let seen = try ready(ask.window)
    return try await withKeys(seen, asked: ask.borrow ?? false) { gate in
      if changes(shortcut) {
        let element = try await focused(in: seen)
        // With nothing named as having the caret, only what writes a character is held back.
        if element != nil || ask.keys.count == 1, let no = mayNotWrite(element) { return no }
      }
      switch shortcut {
      case .selectAll: try await selectAll(seen.pid, &gate)
      case .menu(let letter, let shift):
        try gate.pass()
        return Menu.press(seen.pid, letter, shift: shift)
      case .key(let code, let flags):
        // A single character goes with its own words, so that it is right on any keyboard.
        try gate.pass()
        try await Touch.key(seen.pid, code, flags, words: ask.keys.count == 1 ? Array(ask.keys.utf16) : nil)
      }
      return .did(.keys)
    }
  }
}
