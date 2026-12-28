import AppKit
import ApplicationServices
import os

struct Node: Sendable {
  /// A subrole that couldn't be read. Such a field counts as a password field.
  static let unread = "?"

  var role, subrole, title, about, value, placeholder, id, link: String?
  var frame = CGRect.zero
  var enabled = true, focused = false
  var selected, expanded: Bool?
  var pops: String?
  var presses = false
  /// Something of it couldn't be read.
  var partial = false
  var parent: Int?
  var depth = 0
  let element: Element
}

enum Tree {
  static let most = 20_000, deepest = 200, longest = Duration.seconds(8)
  private static let woken = OSAllocatedUnfairLock(initialState: Set<pid_t>())

  static func wake(_ window: Seen) async -> AXUIElement? {
    guard let element = Windows.element(window).map(Element.init) else { return nil }
    if woken.withLock({ $0.contains(window.pid) }) { return element.ref }
    let electron = isElectron(window.pid)
    if electron || Windows.isBrowser(window.pid), !hasPage(element) {
      let app = Element.app(window.pid)
      app.set("AXEnhancedUserInterface", kCFBooleanTrue) // Chromium answers "not implemented" and does it anyway
      if electron { app.set("AXManualAccessibility", kCFBooleanTrue) }
      for _ in 0..<30 {
        try? await Task.sleep(for: .milliseconds(100))
        if hasPage(element) { break }
      }
    }
    woken.withLock { _ = $0.insert(window.pid) }
    return element.ref
  }

  private static func hasPage(_ window: Element) -> Bool { window.webAreas().contains { !$0.children.isEmpty } }
  private static func isElectron(_ pid: pid_t) -> Bool {
    guard let bundle = Running.app(pid)?.bundleURL else { return false }
    return FileManager.default.fileExists(atPath: bundle.appending(path: "Contents/Frameworks/Electron Framework.framework").path)
  }

  static func title(_ element: Element) -> String? { element.get(kAXTitleAttribute) }

  /// whole: throws rather than leave out anything it couldn't read. Only with `all`, which walks every element.
  static func read(_ window: Seen, all: Bool, whole: Bool = false) async throws -> [Node] {
    let first = !woken.withLock { $0.contains(window.pid) }
    guard let root = await wake(window).map(Element.init) else { throw Windows.gone }
    var nodes = try Reading(all: all, whole: whole).from(root)
    // WebKit builds its tree when it is first read, and that first read finds no page.
    if first, !nodes.contains(where: { $0.role == "AXWebArea" }) {
      try? await Task.sleep(for: .milliseconds(300))
      nodes = try Reading(all: all, whole: whole).from(root)
    }
    return nodes
  }
}

private struct Reading {
  let all: Bool, whole: Bool
  var nodes: [Node] = []
  private let deadline = ContinuousClock.now + Tree.longest
  private static let tooLong = Sorry("This window has too much in it to read in time.")

  private static let partly = Sorry("Part of this window couldn't be read.")

  init(all: Bool, whole: Bool) { (self.all, self.whole) = (all, whole) }

  func from(_ window: Element) throws -> [Node] {
    var reading = self
    try reading.walk(window, parent: nil, depth: 0)
    guard !reading.nodes.isEmpty else { throw Windows.gone }
    return reading.nodes
  }

  private func check(depth: Int) throws {
    guard nodes.count < Tree.most, depth <= Tree.deepest, ContinuousClock.now < deadline else { throw Self.tooLong }
  }

  private mutating func walk(_ element: Element, parent: Int?, depth: Int) throws {
    try check(depth: depth)
    let read = Self.node(element, parent: parent, depth: depth)
    if whole, read?.0.partial != false { throw Self.partly }
    guard let (node, children) = read else { return }
    let index = nodes.count
    nodes.append(node)
    if !all, node.role == "AXWebArea", try shown(element, at: index, depth: depth) { return }
    for child in children { try walk(child, parent: index, depth: depth + 1) }
  }

  private mutating func shown(_ page: Element, at root: Int, depth: Int) throws -> Bool {
    let query: [String: Any] = ["AXSearchKey": "AXAnyTypeSearchKey", "AXDirection": "AXDirectionNext", "AXResultsLimit": Tree.most,
                                "AXImmediateDescendantsOnly": false, "AXVisibleOnly": true]
    var out: CFTypeRef?
    guard AXUIElementCopyParameterizedAttributeValue(page.ref, "AXUIElementsForSearchPredicate" as CFString, query as CFDictionary, &out) == .success,
          let found = out as? [AXUIElement], !found.isEmpty else { return false }

    var below: [Element: [Element]] = [:]
    var known: Set<Element> = [page]
    for one in found.map(Element.init) {
      var chain: [Element] = [], next: Element? = one
      while let element = next, !known.contains(element), chain.count < Tree.deepest {
        chain.append(element)
        next = element.element(kAXParentAttribute)
      }
      guard var parent = next, known.contains(parent) else { continue }
      for element in chain.reversed() {
        below[parent, default: []].append(element)
        known.insert(element)
        parent = element
      }
      try check(depth: 0)
    }
    try add(below, under: page, at: root, depth: depth)
    try edges(of: page, at: root, depth: depth, known: known)
    return true
  }

  private mutating func add(_ below: [Element: [Element]], under element: Element, at index: Int, depth: Int) throws {
    for child in below[element] ?? [] {
      try check(depth: depth + 1)
      guard let (node, children) = Self.node(child, parent: index, depth: depth + 1) else { continue }
      let at = nodes.count
      nodes.append(node)
      if below[child] != nil {
        try add(below, under: child, at: at, depth: depth + 1)
        if children.count <= 12 {
          let found = Set(below[child]!)
          for other in children where !found.contains(other) { try walk(other, parent: at, depth: depth + 2) }
        }
      } else if Naming.takesWordsFromInside(node) {
        for inside in children { try walk(inside, parent: at, depth: depth + 2) }
      }
    }
  }

  /// Chromium leaves out what is scrolled away, or squeezes it to a line at the top or bottom edge.
  private mutating func edges(of page: Element, at root: Int, depth: Int, known: Set<Element>) throws {
    var left = 80
    var queue = [page]
    while let element = queue.popLast(), left > 0 {
      let children = element.children
      for child in Set(children.prefix(3) + children.suffix(3)) where left > 0 {
        left -= 1
        try check(depth: depth)
        if let frame = child.frame, frame.height <= 1, !known.contains(child), let (node, _) = Self.node(child, parent: root, depth: depth + 1) {
          nodes.append(node)
        } else {
          queue.insert(child, at: 0)
        }
      }
    }
  }

  // WebKit makes four attributes dear (focus, place, identifier, children), so they are asked apart and only where needed.
  private static let cheap = [kAXRoleAttribute, kAXSubroleAttribute, kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute,
    kAXPlaceholderValueAttribute, kAXEnabledAttribute, kAXSelectedAttribute, kAXExpandedAttribute, "AXPopupValue", kAXURLAttribute]

  private static func values(_ element: Element, _ names: [String]) -> [AnyObject]? {
    var out: CFArray?
    guard AXUIElementCopyMultipleAttributeValues(element.ref, names as CFArray, AXCopyMultipleAttributeOptions(rawValue: 0), &out) == .success,
          let values = out as? [AnyObject], values.count == names.count else { return nil }
    return values
  }

  private static func failure(_ value: AnyObject) -> AXError? {
    guard CFGetTypeID(value) == AXValueGetTypeID(), AXValueGetType(value as! AXValue) == .axError else { return nil }
    var error = AXError.success
    AXValueGetValue(value as! AXValue, .axError, &error)
    return error
  }

  private static func text(_ value: AnyObject) -> String? {
    if let words = value as? String { return words }
    if let number = value as? NSNumber { return number.stringValue }
    return (value as? URL)?.absoluteString
  }

  static func node(_ element: Element, parent: Int?, depth: Int) -> (Node, [Element])? {
    guard let first = values(element, cheap), let role = first[0] as? String else { return nil }
    var node = Node(element: element)
    node.parent = parent
    node.depth = depth
    node.role = role
    if let error = failure(first[1]) {
      if error != .noValue && error != .attributeUnsupported { node.subrole = Node.unread }
    } else {
      node.subrole = first[1] as? String
    }
    // Having no such attribute is an answer. Any other error leaves something out.
    func lost(_ value: AnyObject) -> Bool { failure(value).map { $0 != .noValue && $0 != .attributeUnsupported } ?? false }
    node.partial = first[2...5].contains(where: lost)
    node.title = first[2] as? String
    node.about = first[3] as? String
    node.value = text(first[4])
    node.placeholder = first[5] as? String
    node.enabled = first[6] as? Bool ?? true
    node.selected = first[7] as? Bool
    node.expanded = first[8] as? Bool
    node.pops = first[9] as? String
    if role == "AXLink" || role == "AXWebArea" { node.link = text(first[10]) }

    let control = Naming.hasRole(role)
    let names = ["AXFrame", kAXChildrenAttribute] + (control ? [kAXFocusedAttribute, "AXDOMIdentifier"] : [])
    guard let second = values(element, names) else { return nil }
    if lost(second[0]) || lost(second[1]) { node.partial = true }
    if CFGetTypeID(second[0]) == AXValueGetTypeID() { AXValueGetValue(second[0] as! AXValue, .cgRect, &node.frame) }
    let children = (second[1] as? [AXUIElement] ?? []).map(Element.init)
    if control {
      node.focused = second[2] as? Bool ?? false
      node.id = (second[3] as? String).flatMap { $0.isEmpty ? nil : $0 }
    } else if Naming.mightBePressed(node) {
      var actions: CFArray?
      AXUIElementCopyActionNames(element.ref, &actions)
      node.presses = (actions as? [String])?.contains(kAXPressAction) ?? false
    }
    return (node, children)
  }
}
