// What watching has to remember between pictures and events, so as to tell each thing once. Pure.
import CoreGraphics
import os

/// One `Stillness` for each watched window. Fed from the streams' own queues.
final class Changes: Sendable {
  private struct Past { var still = Stillness(quiet: .seconds(1)); var newest: Duration? }
  private let windows = OSAllocatedUnfairLock(initialState: [CGWindowID: Past]())

  func watch(_ now: Set<CGWindowID>) {
    windows.withLock { past in
      past = past.filter { now.contains($0.key) }
      for one in now where past[one] == nil { past[one] = Past() }
    }
  }
  func wants(_ window: CGWindowID) -> Bool { windows.withLock { $0[window] != nil } }

  /// Nil: nothing new, but time passed. True when the window changed and is now still.
  func saw(_ window: CGWindowID, _ patches: Patches?, at: Duration) -> Bool {
    windows.withLock { windows in
      guard var past = windows[window] else { return false }
      if let patches {
        let new = past.still.saw(patches, at: at)
        if new || past.newest == nil { past.newest = at }
      }
      let changed = past.still.tick(at)
      windows[window] = past
      return changed
    }
  }

  /// When something new last came, or the first picture. Nil while no picture came.
  func newest(_ window: CGWindowID) -> Duration? { windows.withLock { $0[window]?.newest } }
}

/// Which watched window is in front of every other one.
struct FrontNews {
  private var told: Int?
  mutating func saw(top: Int?, watched: Set<Int>) -> Told? {
    let now = top.flatMap { watched.contains($0) ? $0 : nil }
    guard now != told else { return nil }
    told = now
    return .front(window: now)
  }
}

/// A window that is dragged says so all the time. Its stream follows at most every `gap`.
struct Pace {
  let gap: Duration
  private var began: [CGWindowID: Duration] = [:]
  private var waiting: Set<CGWindowID> = []
  init(gap: Duration) { self.gap = gap }

  /// How long to wait before following, or nil because one is waiting already and will see the newest place.
  mutating func ask(_ window: CGWindowID, at: Duration) -> Duration? {
    guard !waiting.contains(window) else { return nil }
    waiting.insert(window)
    return began[window].map { max(.zero, $0 + gap - at) } ?? .zero
  }
  mutating func began(_ window: CGWindowID, at: Duration) {
    waiting.remove(window)
    began[window] = at
  }
}
