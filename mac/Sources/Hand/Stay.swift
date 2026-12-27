import Foundation
import IOKit.ps

/// Closing the lid still wins, and so does the person choosing Sleep. With the display on, the Mac doesn't lock by itself.
final class Stay: @unchecked Sendable {
  static let shared = Stay()
  private let lock = NSLock()
  private var held: NSObjectProtocol?
  private var lit: NSObjectProtocol?
  private var wanted = (display: false, mains: false)
  private var listening = false

  func set(_ on: Bool, display: Bool, mains: Bool = false) {
    lock.lock()
    hold(&held, on, .idleSystemSleepDisabled, "A shared job this Mac opened is on")
    wanted = (display, mains)
    let listen = mains && !listening
    if listen { listening = true }
    light()
    lock.unlock()
    if listen { hear() }
  }

  static func lights(display: Bool, mains: Bool, plugged: Bool) -> Bool { display && (!mains || plugged) }

  private static var plugged: Bool {
    IOPSGetProvidingPowerSourceType(IOPSCopyPowerSourcesInfo()?.takeRetainedValue())?.takeUnretainedValue() as String? == kIOPSACPowerValue
  }

  private func light() {
    let on = Self.lights(display: wanted.display, mains: wanted.mains, plugged: wanted.mains ? Self.plugged : true)
    hold(&lit, on, [.idleDisplaySleepDisabled, .idleSystemSleepDisabled], "Its person wants the display on, or has an open promise")
  }

  private func hear() {
    let heard: IOPowerSourceCallbackType = { _ in
      Stay.shared.lock.lock()
      defer { Stay.shared.lock.unlock() }
      Stay.shared.light()
    }
    guard let source = IOPSNotificationCreateRunLoopSource(heard, nil)?.takeRetainedValue() else { return }
    CFRunLoopAddSource(CFRunLoopGetMain(), source, .defaultMode)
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
