// What watching has to remember between pictures and events, so as to tell each thing once. Pure.
import CoreGraphics
import os

/// One `Stillness` for each watched window. Fed from the streams' own queues.
final class Changes: Sendable {
  private struct Past { var still = Stillness(quiet: .seconds(1)); var newest: Duration?; var sign: [Int] = [] }
  private let windows = OSAllocatedUnfairLock(initialState: [CGWindowID: Past]())

  func watch(_ now: Set<CGWindowID>) {
    windows.withLock { past in
      past = past.filter { now.contains($0.key) }
      for one in now where past[one] == nil { past[one] = Past() }
    }
  }
  /// How big the window is, which says where in its patches the sharing sign falls.
  func shape(_ window: CGWindowID, _ size: CGSize) {
    let sign = Self.sign(in: size)
    windows.withLock { $0[window]?.sign = sign }
  }

  /// Another stream gives its pictures now: what it shows first is where to start from.
  func restart(_ window: CGWindowID) {
    windows.withLock { if let past = $0[window] { $0[window] = Past(sign: past.sign) } }
  }

  /// The patches under macOS's "being shared" sign, over the top left 80 by 28 points of a window. The window
  /// lies in the middle of its picture, which has the patches' own shape of 640 by 400.
  private static func sign(in window: CGSize) -> [Int] {
    guard window.width > 0, window.height > 0 else { return [] }
    let scale = min(640 / window.width, 400 / window.height)
    let left = (640 - window.width * scale) / 2, top = (400 - window.height * scale) / 2
    let columns = Int(left / 10)...min(63, Int((left + 80 * scale) / 10)), rows = Int(top / 10)...min(39, Int((top + 28 * scale) / 10))
    return rows.flatMap { row in columns.map { row * Stillness.across + $0 } }
  }

  func wants(_ window: CGWindowID) -> Bool { windows.withLock { $0[window] != nil } }

  /// Nil: nothing new, but time passed. True when the window changed and is now still.
  func saw(_ window: CGWindowID, _ patches: Patches?, at: Duration) -> Bool {
    windows.withLock { windows in
      guard var past = windows[window] else { return false }
      if var patches {
        for place in past.sign where place < patches.count { patches[place] = 0 }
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

/// Which watched windows are covered, told when that changes. One that isn't watched any more is forgotten.
struct CoveredNews {
  private var told: Set<Int> = []
  mutating func saw(covered: Set<Int>, watched: Set<Int>) -> [Told] {
    let now = covered.intersection(watched), was = told.intersection(watched)
    told = now
    return now.subtracting(was).sorted().map { .covered(window: $0, covered: true) }
      + was.subtracting(now).sorted().map { .covered(window: $0, covered: false) }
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
