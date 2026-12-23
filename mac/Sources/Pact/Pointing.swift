// What the layer is told of the pointer: where it is over the window at most 30 times a second, and once when it has left.
import Foundation

struct Pointing {
  static let gap = Duration.nanoseconds(33_333_334)

  enum Say: Equatable { case nothing, tell(CGPoint?), later(Duration) } // later: look again then, or the last move is lost

  private var told: CGPoint? // where the page believes it is
  private var at: Duration?

  /// `point` is nil when the pointer isn't over the window, or another window lies over that place.
  mutating func saw(_ point: CGPoint?, at now: Duration) -> Say {
    if point == told { return .nothing }
    // Leaving is told at once.
    if point != nil, let at, now - at < Self.gap { return .later(at + Self.gap - now) }
    told = point
    if point != nil { at = now }
    return .tell(point)
  }
}
