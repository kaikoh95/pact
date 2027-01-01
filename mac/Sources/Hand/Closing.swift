// Closes what a job opened, and nothing else. A window goes by its own close button and an app by its own Quit, so
// either can still ask whether to save: what stays open then is said, never forced.
import AppKit
import ApplicationServices

public struct Made: Codable, Equatable, Hashable, Sendable {
  /// The process and when it started. A window's number, and a process's, can be somebody else's after a restart.
  public var owner: String
  public var window: Int?
  public var started: Bool?
  public init(owner: String, window: Int? = nil, started: Bool? = nil) { (self.owner, self.window, self.started) = (owner, window, started) }
}

enum Closing {
  struct Mac: Sendable {
    var ready: @Sendable () throws -> Void
    var pid: @Sendable (_ owner: String) -> pid_t?
    var owns: @Sendable (pid_t, CGWindowID) -> Bool
    /// Nil: it couldn't be read, so the app may hold windows of the person.
    var ordinary: @Sendable (pid_t) -> Set<CGWindowID>?
    var close: @Sendable (pid_t, CGWindowID) -> Void
    var quit: @Sendable (pid_t) -> Void
    var pause: @Sendable () async throws -> Void
  }

  static func close(_ all: [Made], on mac: Mac = .this) async throws -> [Made] {
    try mac.ready()
    var left: [Made] = []
    for (owner, made) in Dictionary(grouping: all, by: \.owner).sorted(by: { $0.key < $1.key }) {
      guard let pid = mac.pid(owner) else { continue }
      let windows = Set(made.compactMap { $0.window.flatMap(CGWindowID.init(exactly:)) })
      let quits = made.contains { $0.started == true } && mac.ordinary(pid).map { $0.isSubset(of: windows) } == true
      if quits { mac.quit(pid) } else { for window in windows where mac.owns(pid, window) { mac.close(pid, window) } }
      func open() -> Bool { mac.pid(owner) != nil && (quits || windows.contains { mac.owns(pid, $0) }) }
      for _ in 0..<30 where open() { try await mac.pause() }
      guard open() else { continue }
      left += made.filter { one in one.window.flatMap(CGWindowID.init(exactly:)).map { mac.owns(pid, $0) } ?? quits }
    }
    return left
  }

  static func owner(_ pid: pid_t) -> String? {
    var info = proc_bsdinfo()
    let size = Int32(MemoryLayout<proc_bsdinfo>.size)
    guard proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, size) == size else { return nil }
    return "\(pid)@\(info.pbi_start_tvsec).\(info.pbi_start_tvusec)"
  }
}

extension Closing.Mac {
  static let this = Closing.Mac(
    ready: {
      if (CGSessionCopyCurrentDictionary() as? [String: Any])?["CGSSessionScreenIsLocked"] as? Bool == true { throw Sorry("Your Mac is locked.") }
      if !AXIsProcessTrusted() { throw Sorry("Pact may not click yet.") }
    },
    pid: { owner in
      guard let pid = owner.split(separator: "@").first.flatMap({ pid_t($0) }), Closing.owner(pid) == owner else { return nil }
      return pid
    },
    owns: { pid, id in Windows.there(id)?.pid == pid },
    ordinary: { pid in
      if let found = Windows.standard(pid) { return found }
      return Screen.windows(of: pid).isEmpty ? [] : nil
    },
    close: { pid, id in
      guard let window = Windows.there(id), window.pid == pid, let element = Windows.element(window).map(Element.init) else { return }
      element.element(kAXCloseButtonAttribute)?.perform(kAXPressAction)
    },
    quit: { pid in _ = Running.app(pid)?.terminate() },
    pause: { try await Task.sleep(for: .milliseconds(100)) })
}
