// scroll and front.
import AppKit
import ApplicationServices

extension Acts {
  /// Where the things on the page are, to tell whether it moved.
  private static func places(_ window: Seen) async throws -> [CGRect] {
    try await Tree.read(window, all: false).map(\.frame)
  }
  private static func moved(_ window: Seen, from before: [CGRect]) async throws -> Bool {
    for _ in 0..<6 {
      try await Task.sleep(for: .milliseconds(50))
      if try await places(window) != before { return true }
    }
    return false
  }

  /// `by` is in window heights. Down is positive.
  static func scroll(_ ask: Ask.Scroll, marks: Marks) async throws -> Did {
    let seen = try ready(ask.window)
    guard ask.by.count == 2 else { throw Sorry("Pact couldn't tell which way to scroll.") }
    let point: CGPoint
    if let at = ask.at, at.count == 2 {
      point = CGPoint(x: seen.frame.minX + at[0], y: seen.frame.minY + at[1])
      guard seen.frame.contains(point) else { return .not(.covered) }
      // A finger on what lies over the window scrolls that.
      if let above = over(seen, at: point) {
        guard let window = above else { return .not(.secret) }
        Touch.wheel(window, at: point, by: CGVector(dx: ask.by[0] * seen.frame.height, dy: ask.by[1] * seen.frame.height))
        return .did(.scroll)
      }
    } else if let mark = ask.mark {
      point = try await target(ask.window, mark: mark, marks: marks).middle
    } else {
      let page = Windows.element(seen).map(Element.init)?.webAreas().first
      let area = page.map { visible($0, in: seen) } ?? seen.frame
      point = CGPoint(x: area.midX, y: area.midY)
    }
    var left = CGVector(dx: ask.by[0] * seen.frame.height, dy: ask.by[1] * seen.frame.height)
    let before = try await places(seen)
    for _ in 0..<50 where left != .zero {
      let step = CGVector(dx: max(-400, min(400, left.dx)), dy: max(-400, min(400, left.dy)))
      Touch.wheel(seen, at: point, by: step)
      left = CGVector(dx: left.dx - step.dx, dy: left.dy - step.dy)
      try await Task.sleep(for: .milliseconds(20))
    }
    if try await moved(seen, from: before) { return .did(.scroll) }
    guard setBar(seen, at: point, by: ask.by[1]) else { return .not(.off) }
    return try await moved(seen, from: before) ? .did(.scroll) : .not(.off)
  }

  /// The scroll bar's own value, where there is one.
  private static func setBar(_ window: Seen, at point: CGPoint, by: Double) -> Bool {
    var queue = Windows.element(window).map { [Element($0)] } ?? [], next = 0
    while next < queue.count, next < 500 {
      let element = queue[next]
      next += 1
      if element.role == "AXScrollArea", element.frame?.contains(point) == true,
         let bar = element.element("AXVerticalScrollBar"), let now = bar.get(kAXValueAttribute, as: Double.self) {
        return bar.set(kAXValueAttribute, max(0, min(1, now + by * 0.25)) as CFNumber) == .success
      }
      if element.role != "AXWebArea" { queue += element.children }
    }
    return false
  }

  /// The only thing in Hand that brings an app forward, and only when asked.
  static func front(_ ask: Ask.OneWindow, activate: (pid_t) -> Bool = { Running.app($0)?.activate() == true }) throws -> Did {
    var seen: Seen, away = false
    do { seen = try ready(ask.window) } catch Refused.no(.not(.away, _)) {
      guard let id = CGWindowID(exactly: ask.window), let found = Screen.away(id) else { return .not(.gone) }
      (seen, away) = (found, true)
    }
    let window = Windows.element(seen).map(Element.init)
    // Out of the Dock. One on another Space isn't in the app's list: activating the app is what there is.
    if away { window?.set(kAXMinimizedAttribute, kCFBooleanFalse) }
    guard away && window == nil || window?.perform(kAXRaiseAction) == .success,
          activate(seen.pid) else { return .not(.unsure) }
    return .did(.press)
  }
}
