// Pact acts in the window that is in front, so the window an act names is brought there first.
import AppKit
import ApplicationServices

enum Front {
  /// Asked afresh: the workspace's answer is only as new as the last turn of the run loop.
  static func pid() -> pid_t {
    let app: Element? = Element(AXUIElementCreateSystemWide()).element(kAXFocusedApplicationAttribute)
    var pid: pid_t = 0
    if let app, AXUIElementGetPid(app.ref, &pid) == .success { return pid }
    return NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0
  }

  static func isPact(_ pid: pid_t) -> Bool { pid == getpid() || Windows.bundle(of: pid) == Windows.pact }

  static func has(_ window: Seen) -> Bool { pid() == window.pid && Acts.isFocused(window) }

  /// Out of the Dock, onto the Space that is shown, in front of its app's other windows, and its app in front.
  static func bring(_ window: Seen) async throws -> Bool {
    if has(window) { return true }
    let element = Windows.element(window).map(Element.init)
    if element?.get(kAXMinimizedAttribute, as: Bool.self) == true { element?.set(kAXMinimizedAttribute, kCFBooleanFalse) }
    element?.perform(kAXRaiseAction)
    element?.set(kAXMainAttribute, kCFBooleanTrue)
    Running.app(window.pid)?.activate()
    for attempt in 0..<60 {
      if has(window) { return true }
      // An app that isn't in front may be refused when it asks for another to come forward.
      if attempt == 8 {
        Element.app(window.pid).set(kAXFrontmostAttribute, kCFBooleanTrue)
        element?.perform(kAXRaiseAction)
      }
      try await Task.sleep(for: .milliseconds(25))
    }
    return false
  }

  /// Brought forward and found where it then is: a Space takes a moment to slide in.
  static func shown(_ window: Seen) async throws -> Seen? {
    guard try await bring(window) else { return nil }
    for _ in 0..<40 {
      if let seen = try? Windows.find(Int(window.id)) { return seen }
      try await Task.sleep(for: .milliseconds(50))
    }
    return nil
  }
}

/// One act at a time: there is one pointer and one keyboard.
actor Turns {
  static let desktop = Turns()
  private var last: Task<Void, Never>?
  func take<T: Sendable>(_ work: @escaping @Sendable () async throws -> T) async throws -> T {
    let before = last
    let task = Task<T, any Error> {
      await before?.value
      return try await work()
    }
    last = Task { _ = await task.result }
    return try await task.value
  }
}
