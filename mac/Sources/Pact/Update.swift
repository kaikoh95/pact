// An update that waits. mac/install.sh leaves a note in Pact's folder with its own number among the Mac's programs, and
// waits for Pact to close by itself. While the service is up, it reads the note and knows whether a job runs
// (service/src/closing.ts). While it isn't, no job can run, and the app reads the note itself.
import Foundation

enum Update {
  static let note = "update-waiting"

  /// Whether the note names an installer that still runs. For one that has gone Pact never closes: nobody would open it again.
  static func waits(_ note: String?, alive: (pid_t) -> Bool = { kill($0, 0) == 0 || errno == EPERM }) -> Bool {
    guard let pid = note.flatMap({ pid_t($0.trimmingCharacters(in: .whitespacesAndNewlines)) }), pid > 1 else { return false }
    return alive(pid)
  }

  static func waits(in home: URL) -> Bool {
    waits(try? String(contentsOf: home.appending(path: note), encoding: .utf8))
  }

  /// Pact's own folder, where the service keeps everything.
  static var home: URL { Surroundings.accountHome.appending(path: "Library/Application Support/Pact") }
}
