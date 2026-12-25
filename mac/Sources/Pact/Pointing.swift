import Foundation

struct Pointing {
  static let gap = Duration.nanoseconds(33_333_334)

  enum Say: Equatable { case nothing, tell(CGPoint?), later(Duration) }

  private var told: CGPoint?
  private var at: Duration?

  mutating func saw(_ point: CGPoint?, at now: Duration) -> Say {
    if point == told { return .nothing }
    if point != nil, let at, now - at < Self.gap { return .later(at + Self.gap - now) }
    told = point
    if point != nil { at = now }
    return .tell(point)
  }
}
