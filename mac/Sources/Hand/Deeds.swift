// What Pact did in each app and window, and which windows it made itself: a new window is only news if it follows from
// an act, and what `open` made never is, to any job.
import CoreGraphics
import Foundation
import os

final class Deeds: Sendable {
  static let shared = Deeds()
  private struct State {
    var apps: [pid_t: ContinuousClock.Instant] = [:], windows: [CGWindowID: ContinuousClock.Instant] = [:]
    var opening: [pid_t: Int] = [:]
    var made: Set<CGWindowID> = []
  }
  private let state = OSAllocatedUnfairLock(initialState: State())

  func acted(_ pid: pid_t, window: CGWindowID) {
    state.withLock { $0.apps[pid] = .now; $0.windows[window] = .now }
  }
  /// Seconds since Pact's last act in the app.
  func since(_ pid: pid_t) -> Double? {
    state.withLock { $0.apps[pid] }.map { Double((ContinuousClock.now - $0) / .milliseconds(1)) / 1000 }
  }
  func lastAct(_ window: CGWindowID) -> ContinuousClock.Instant? { state.withLock { $0.windows[window] } }

  /// While Pact makes a window in an app, whatever appears there is its doing and no news.
  func opening(_ pid: pid_t, _ on: Bool) { state.withLock { $0.opening[pid, default: 0] += on ? 1 : -1 } }
  func isOpening(_ pid: pid_t) -> Bool { state.withLock { $0.opening[pid, default: 0] > 0 } }
  func made(_ window: CGWindowID) { state.withLock { _ = $0.made.insert(window) } }
  func wasMade(_ window: CGWindowID) -> Bool { state.withLock { $0.made.contains(window) } }
}
