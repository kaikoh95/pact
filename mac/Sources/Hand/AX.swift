// The few calls to the accessibility interface that everything else is made of.
import ApplicationServices

/// An element of another app. Its functions may be called from any thread.
struct Element: @unchecked Sendable, Hashable {
  let ref: AXUIElement
  init(_ ref: AXUIElement) { self.ref = ref }
  static func == (a: Element, b: Element) -> Bool { CFEqual(a.ref, b.ref) }
  func hash(into hasher: inout Hasher) { hasher.combine(CFHash(ref)) }

  /// Every message to an app gets this long, set once for the whole process.
  private static let limited: Void = { _ = AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 1) }()

  static func app(_ pid: pid_t) -> Element {
    _ = limited
    return Element(AXUIElementCreateApplication(pid))
  }

  func get<T>(_ name: String, as: T.Type = T.self) -> T? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(ref, name as CFString, &value) == .success else { return nil }
    return value as? T
  }
  func element(_ name: String) -> Element? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(ref, name as CFString, &value) == .success, let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return Element(value as! AXUIElement)
  }
  func elements(_ name: String) -> [Element] { (get(name, as: [AXUIElement].self) ?? []).map(Element.init) }
  /// False once the app has let go of it. One that is only out of view still answers.
  var isAlive: Bool {
    var value: CFTypeRef?
    return AXUIElementCopyAttributeValue(ref, kAXRoleAttribute as CFString, &value) != .invalidUIElement
  }
  var role: String? { self.get(kAXRoleAttribute) }
  var children: [Element] { elements(kAXChildrenAttribute) }
  var frame: CGRect? {
    guard let value: CFTypeRef = self.get("AXFrame"), CFGetTypeID(value) == AXValueGetTypeID() else { return nil }
    var rect = CGRect.zero
    return AXValueGetValue(value as! AXValue, .cgRect, &rect) ? rect : nil
  }
  @discardableResult func set(_ name: String, _ value: CFTypeRef) -> AXError { AXUIElementSetAttributeValue(ref, name as CFString, value) }
  @discardableResult func perform(_ action: String) -> AXError { AXUIElementPerformAction(ref, action as CFString) }

  /// The pages below this element, without going into them.
  func webAreas(most: Int = 500) -> [Element] {
    var queue = [(self, 0)], next = 0, found: [Element] = []
    while next < queue.count, next < most {
      let (element, depth) = queue[next]
      next += 1
      if element.role == "AXWebArea" { found.append(element); continue }
      if depth < 25 { queue += element.children.map { ($0, depth + 1) } }
    }
    return found
  }
}
