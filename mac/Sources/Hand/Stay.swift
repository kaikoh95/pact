import Foundation

/// Closing the lid still wins, and so does the person choosing Sleep.
final class Stay: @unchecked Sendable {
  static let shared = Stay()
  private let lock = NSLock()
  private var held: NSObjectProtocol?
  private var lit: NSObjectProtocol?

  func set(_ on: Bool, display: Bool) {
    lock.lock()
    defer { lock.unlock() }
    hold(&held, on, .idleSystemSleepDisabled, "A shared job this Mac opened is on")
    hold(&lit, display, [.idleDisplaySleepDisabled, .idleSystemSleepDisabled], "Its person asked Pact to keep the display on")
  }

  private func hold(_ activity: inout NSObjectProtocol?, _ on: Bool, _ options: ProcessInfo.ActivityOptions, _ reason: String) {
    if on, activity == nil {
      activity = ProcessInfo.processInfo.beginActivity(options: options, reason: reason)
    } else if !on, let one = activity {
      ProcessInfo.processInfo.endActivity(one)
      activity = nil
    }
  }
}
