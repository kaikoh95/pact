import AppKit
import Hand

enum Clicked: String { case page, outside }

struct Areas {
  var frames: [Frame] // from the window's top left

  func takes(_ point: CGPoint) -> Bool {
    frames.contains { point.x >= $0.x && point.x <= $0.x + $0.w && point.y >= $0.y && point.y <= $0.y + $0.h }
  }

  func clicked(_ point: CGPoint, inWindow: Bool) -> Clicked? {
    guard inWindow else { return .outside }
    return takes(point) ? nil : .page
  }
}

/// The window server counts down from the top of the first screen, AppKit up from its bottom.
enum Screen {
  static func cocoa(_ window: CGRect, tall: CGFloat) -> NSRect {
    NSRect(x: window.minX, y: tall - window.maxY, width: window.width, height: window.height)
  }
  static func inside(_ point: NSPoint, of window: CGRect, tall: CGFloat) -> CGPoint? {
    let own = CGPoint(x: point.x - window.minX, y: tall - point.y - window.minY)
    return own.x >= 0 && own.y >= 0 && own.x <= window.width && own.y <= window.height ? own : nil
  }
}
