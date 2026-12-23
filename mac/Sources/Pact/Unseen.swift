// Whether anybody could see the screen. The pages are hidden while nobody can, so that they draw nothing.
import AppKit

@MainActor final class Unseen {
  static let locked = Notification.Name("com.apple.screenIsLocked")
  static let unlocked = Notification.Name("com.apple.screenIsUnlocked")

  private var why: Set<String> = []
  private var listening: [(NotificationCenter, any NSObjectProtocol)] = []
  private let changed: (Bool) -> Void
  var now: Bool { !why.isEmpty }

  init(workspace: NotificationCenter = NSWorkspace.shared.notificationCenter,
       everywhere: NotificationCenter = DistributedNotificationCenter.default(), changed: @escaping (Bool) -> Void) {
    self.changed = changed
    listen(workspace, NSWorkspace.screensDidSleepNotification, NSWorkspace.screensDidWakeNotification, "asleep")
    listen(workspace, NSWorkspace.sessionDidResignActiveNotification, NSWorkspace.sessionDidBecomeActiveNotification, "another's turn")
    listen(everywhere, Self.locked, Self.unlocked, "locked")
  }

  isolated deinit {
    for (center, one) in listening { center.removeObserver(one) }
  }

  private func listen(_ center: NotificationCenter, _ from: Notification.Name, _ to: Notification.Name, _ reason: String) {
    for (name, on) in [(from, true), (to, false)] {
      let one = center.addObserver(forName: name, object: nil, queue: nil) { [weak self] _ in
        // These are posted on the main thread.
        MainActor.assumeIsolated { self?.set(reason, on) }
      }
      listening.append((center, one))
    }
  }

  private func set(_ reason: String, _ on: Bool) {
    let before = now
    if on { why.insert(reason) } else { why.remove(reason) }
    if now != before { changed(now) }
  }
}
