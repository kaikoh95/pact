import AppKit
import ApplicationServices

extension Acts {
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

  /// `by` is in window heights. Down is positive. The wheel turns what the pointer is over, so the pointer goes there.
  static func scroll(_ ask: Ask.Scroll, marks: Marks) async throws -> Did {
    let seen = try await ready(ask.window)
    guard ask.by.count == 2 else { throw Sorry("Pact couldn't tell which way to scroll.") }
    let point: CGPoint
    if let at = ask.at, at.count == 2 {
      point = CGPoint(x: seen.frame.minX + at[0], y: seen.frame.minY + at[1])
      guard seen.frame.contains(point) else { return .not(.gone) }
    } else if let mark = ask.mark {
      point = try await target(ask.window, mark: mark, marks: marks).middle
    } else {
      let page = Windows.element(seen).map(Element.init)?.webAreas().first
      let area = page.map { visible($0, in: seen) } ?? seen.frame
      point = CGPoint(x: area.midX, y: area.midY)
    }
    var left = CGVector(dx: ask.by[0] * seen.frame.height, dy: ask.by[1] * seen.frame.height)
    let before = try await places(seen)
    try Mine.pass()
    Touch.mouse(.mouseMoved, at: point)
    try await Task.sleep(for: .milliseconds(30))
    for _ in 0..<50 where left != .zero {
      try await reaches(seen, at: point)
      let step = CGVector(dx: max(-400, min(400, left.dx)), dy: max(-400, min(400, left.dy)))
      Touch.wheel(by: step)
      left = CGVector(dx: left.dx - step.dx, dy: left.dy - step.dy)
      try await Task.sleep(for: .milliseconds(20))
    }
    if try await moved(seen, from: before) { return .did(.scroll) }
    guard setBar(seen, at: point, by: ask.by[1]) else { return .not(.off) }
    return try await moved(seen, from: before) ? .did(.scroll) : .not(.off)
  }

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

  static func front(_ ask: Ask.OneWindow) async throws -> Did {
    _ = try await ready(ask.window)
    return .did(.press)
  }
}
