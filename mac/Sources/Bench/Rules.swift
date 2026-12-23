// The bench's rules, kept where its windows are opened: nobody at the Mac, and the person's front app stays in front.
import AppKit
import IOKit

enum Rules {
  static let quietSeconds = 600.0

  /// Seconds since the last key or click on the Mac's own devices. Nil if it can't be told.
  static func idle() -> Double? {
    let service = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("IOHIDSystem"))
    guard service != 0 else { return nil }
    defer { IOObjectRelease(service) }
    let value = IORegistryEntryCreateCFProperty(service, "HIDIdleTime" as CFString, nil, 0)?.takeRetainedValue()
    return (value as? NSNumber).map { $0.doubleValue / 1e9 }
  }

  static func refuseIfSomebodyIsThere() {
    guard let seconds = idle() else { fail("The time since the last key or click can't be read, so the bench doesn't run.") }
    if seconds < quietSeconds { fail("Somebody was at the Mac \(Int(seconds)) s ago. The bench runs only after \(Int(quietSeconds)) s without them.") }
  }

  static func fail(_ words: String) -> Never {
    FileHandle.standardError.write(Data("\(words)\n".utf8))
    exit(3)
  }
}

func report(_ values: [String: Any]) {
  print(String(decoding: try! JSONSerialization.data(withJSONObject: values, options: .sortedKeys), as: UTF8.self))
  fflush(stdout)
}
