// Which app a process is. macOS now and then says "none" of an app that is running (measured: once in 44,001 times).
// Taken at its word, that closed a window in the middle of a purchase.
import AppKit

enum Running {
  /// Asked again while the process is there, for up to 25 ms.
  static func app(_ pid: pid_t) -> NSRunningApplication? {
    steady({ once(pid) }, alive: { kill(pid, 0) == 0 || errno == EPERM }, pause: { usleep(5_000) })
  }

  /// Asked once, for going through every process with a window: some of those are no apps at all.
  static func once(_ pid: pid_t) -> NSRunningApplication? { NSRunningApplication(processIdentifier: pid) }

  static func steady<App>(_ ask: () -> App?, alive: () -> Bool, pause: () -> Void) -> App? {
    for _ in 0..<5 {
      if let app = ask() { return app }
      guard alive() else { return nil }
      pause()
    }
    return nil
  }
}
