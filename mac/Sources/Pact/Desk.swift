import AppKit
import Hand

enum Seeing: Equatable {
  case moved
  case changed
  case pointer(pacts: Bool) // pacts: Pact moved it, not the person
  case clicked(NSPoint)
}

@MainActor struct Desk {
  var inside: () -> Bool // the person is in Pact's own window, which shows Pact itself
  var place: () -> CGRect? // the main display between its menu bar and its Dock, in the window server's measure. Nil: no display
  var ours: (NSPoint) -> Bool // a window of Pact's own, other than the layer, is on top there
  var tall: () -> CGFloat
  var pointer: () -> NSPoint
  var buttonDown: () -> Bool
  var now: () -> Duration
  var order: (Panel) -> Void
  var remove: (Panel) -> Void
  var follow: (@escaping (Seeing) -> Void) -> () -> Void
  var listen: (@escaping (Seeing) -> Void) -> () -> Void
  var layer: ([CGRect], Bool) -> Void
}
