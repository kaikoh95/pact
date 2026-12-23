// What the window server knows of windows that needn't be on the screen now, such as a minimised one.
import AppKit
import CoreGraphics

enum Screen {
  private static func read(_ options: CGWindowListOption, _ window: CGWindowID) -> [[String: Any]] {
    CGWindowListCopyWindowInfo(options, window) as? [[String: Any]] ?? []
  }
  private static func frame(_ info: [String: Any]) -> CGRect? {
    (info[kCGWindowBounds as String] as? NSDictionary).flatMap { CGRect(dictionaryRepresentation: $0) }
  }

  /// Nil only if there is no such window any more.
  static func window(_ id: CGWindowID) -> Seen? {
    guard let info = read(.optionIncludingWindow, id).first(where: { $0[kCGWindowNumber as String] as? CGWindowID == id }),
          let pid = info[kCGWindowOwnerPID as String] as? pid_t, let frame = frame(info) else { return nil }
    return Seen(id: id, pid: pid, bundle: Running.app(pid)?.bundleIdentifier ?? "", frame: frame)
  }

  /// A window the server lists, on the screen or not. A closed one can still be among these.
  static func away(_ id: CGWindowID) -> Seen? {
    guard let info = read([.optionAll, .excludeDesktopElements], kCGNullWindowID).first(where: { $0[kCGWindowNumber as String] as? CGWindowID == id }),
          info[kCGWindowLayer as String] as? Int == 0, let pid = info[kCGWindowOwnerPID as String] as? pid_t, let frame = frame(info) else { return nil }
    return Seen(id: id, pid: pid, bundle: Running.app(pid)?.bundleIdentifier ?? "", frame: frame)
  }

  /// Where each window on the screen is.
  static func frames() -> [CGWindowID: CGRect] {
    var all: [CGWindowID: CGRect] = [:]
    for info in read([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) {
      if let id = info[kCGWindowNumber as String] as? CGWindowID { all[id] = frame(info) }
    }
    return all
  }

  /// The windows a process has that are big enough to use.
  static func windows(of pid: pid_t) -> Set<CGWindowID> {
    Set(read([.optionAll, .excludeDesktopElements], kCGNullWindowID).compactMap { info in
      guard info[kCGWindowOwnerPID as String] as? pid_t == pid, info[kCGWindowLayer as String] as? Int == 0,
            let frame = frame(info), frame.width >= 80, frame.height >= 80 else { return nil }
      return info[kCGWindowNumber as String] as? CGWindowID
    })
  }
}
