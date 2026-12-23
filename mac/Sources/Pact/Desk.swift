// The little the stage needs of the Mac, so that what it decides can be tried without a screen.
import AppKit
import Hand

enum Seeing: Equatable {
  case moved // the window went somewhere or changed size
  case changed // anything that can change the order of windows, or whether it shows
  case pointer // the pointer moved, or a button came up
  case clicked(NSPoint)
}

@MainActor struct Desk {
  var place: (CGWindowID) -> CGRect? // in the window server's measure. Nil: not on the screen
  var top: (NSPoint) -> Int // the number of the window on top at that point
  var tall: () -> CGFloat // the first screen's height
  var pointer: () -> NSPoint
  var buttonDown: () -> Bool
  var now: () -> Duration
  var order: (Panel, CGWindowID) -> Void // just above that window
  var remove: (Panel) -> Void
  /// Tells of the window moving and of anything that changes the order, until the returned closure is called.
  var follow: (Seen, @escaping (Seeing) -> Void) -> () -> Void
  /// Tells of the pointer and of clicks, until the returned closure is called.
  var listen: (@escaping (Seeing) -> Void) -> () -> Void
  /// Where the layer takes clicks, on the screen from its top left, and whether it has the keyboard.
  var layer: ([CGRect], Bool) -> Void
}
