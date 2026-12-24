// Which Space a window is on, and which are shown. Private calls, looked up by name: without them a window on another
// Space counts as closed.
import CoreGraphics
import Foundation

enum Spaces {
  private typealias Connection = @convention(c) () -> Int32
  private typealias OfWindows = @convention(c) (Int32, Int32, CFArray) -> Unmanaged<CFArray>?
  private typealias OfDisplays = @convention(c) (Int32) -> Unmanaged<CFArray>?

  private static func symbol<T>(_ name: String, as: T.Type) -> T? {
    dlsym(UnsafeMutableRawPointer(bitPattern: -2), name).map { unsafeBitCast($0, to: T.self) }
  }

  static func of(_ window: CGWindowID) -> [Int] {
    guard let connection = symbol("CGSMainConnectionID", as: Connection.self),
          let ask = symbol("CGSCopySpacesForWindows", as: OfWindows.self) else { return [] }
    return ask(connection(), 7, [window] as CFArray)?.takeRetainedValue() as? [Int] ?? []
  }

  /// The one each display shows.
  static func shown() -> Set<Int> {
    guard let connection = symbol("CGSMainConnectionID", as: Connection.self),
          let ask = symbol("CGSCopyManagedDisplaySpaces", as: OfDisplays.self),
          let displays = ask(connection())?.takeRetainedValue() as? [[String: Any]] else { return [] }
    return Set(displays.compactMap { ($0["Current Space"] as? [String: Any])?["ManagedSpaceID"] as? Int })
  }
}
