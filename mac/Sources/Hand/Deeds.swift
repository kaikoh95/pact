import CoreGraphics
import Foundation
import os

final class Deeds: Sendable {
  static let shared = Deeds()
  private struct State {
    var apps: [pid_t: ContinuousClock.Instant] = [:], windows: [CGWindowID: ContinuousClock.Instant] = [:]
    var opening: [pid_t: Int] = [:]
    var made: Set<CGWindowID> = []
    var fresh: [Made] = []
  }
  private let state = OSAllocatedUnfairLock(initialState: State())

  func acted(_ pid: pid_t, window: CGWindowID) {
    state.withLock { $0.apps[pid] = .now; $0.windows[window] = .now }
  }
  func since(_ pid: pid_t) -> Double? {
    state.withLock { $0.apps[pid] }.map { Double((ContinuousClock.now - $0) / .milliseconds(1)) / 1000 }
  }
  func lastAct(_ window: CGWindowID) -> ContinuousClock.Instant? { state.withLock { $0.windows[window] } }

  func opening(_ pid: pid_t, _ on: Bool) { state.withLock { $0.opening[pid, default: 0] += on ? 1 : -1 } }
  func isOpening(_ pid: pid_t) -> Bool { state.withLock { $0.opening[pid, default: 0] > 0 } }
  /// What an open brought that wasn't there before, until the one who asked for it takes it.
  func fresh(_ pid: pid_t, _ windows: [CGWindowID], started: Bool) {
    guard let owner = Closing.owner(pid) else { return }
    let new = windows.map { Made(owner: owner, window: Int($0)) } + (started ? [Made(owner: owner, started: true)] : [])
    state.withLock { $0.fresh += new }
  }
  func takeFresh() -> [Made] { state.withLock { let all = $0.fresh; $0.fresh = []; return all } }
  func made(_ window: CGWindowID) { state.withLock { _ = $0.made.insert(window) } }
  func wasMade(_ window: CGWindowID) -> Bool { state.withLock { $0.made.contains(window) } }
}
