// The bench's rules, kept where its windows are opened: nobody at the Mac (Presence), and the person's front app stays in front.
import AppKit

enum Rules {
  static func refuseIfSomebodyIsThere() {
    do { try Presence.check() } catch { fail("\(error)") }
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
