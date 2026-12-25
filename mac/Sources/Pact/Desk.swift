import AppKit
import Hand

enum Seeing: Equatable {
  case moved
  case changed
  case pointer
  case clicked(NSPoint)
}

@MainActor struct Desk {
  var place: (CGWindowID) -> CGRect? // in the window server's measure. Nil: not on the screen
  var top: (NSPoint) -> Int
  var tall: () -> CGFloat
  var pointer: () -> NSPoint
  var buttonDown: () -> Bool
  var now: () -> Duration
  var order: (Panel, CGWindowID) -> Void
  var remove: (Panel) -> Void
  var follow: (Seen, @escaping (Seeing) -> Void) -> () -> Void
  var listen: (@escaping (Seeing) -> Void) -> () -> Void
  var layer: ([CGRect], Bool) -> Void
}
