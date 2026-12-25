import Foundation

/// While a room that this Mac opened is on, the Mac doesn't fall asleep by itself: it keeps the room's order, and
/// nothing shared goes ahead without it. Closing the lid still wins, and so does the person choosing Sleep.
final class Stay: @unchecked Sendable {
  static let shared = Stay()
  private let lock = NSLock()
  private var held: NSObjectProtocol?

  /// Whether an activity is held after this, for tests of the rule.
  @discardableResult
  func set(_ on: Bool) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if on, held == nil {
      held = ProcessInfo.processInfo.beginActivity(options: .idleSystemSleepDisabled, reason: "A shared job this Mac opened is on")
    } else if !on, let activity = held {
      ProcessInfo.processInfo.endActivity(activity)
      held = nil
    }
    return held != nil
  }
}
