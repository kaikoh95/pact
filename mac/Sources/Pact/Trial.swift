// A way to try the built app without it ever coming to the front, only in a build made for that
// (build.sh --trial) and only when PACT_TRIAL=1. It says what happens as lines of JSON, and takes
// stop, close, open, quit and report on its input. A released app has none of this.
import AppKit

@MainActor struct Trial {
  let resources: URL? // PACT_TRIAL_FOLDER: a stand-in for the app's Resources

  static var current: Trial? {
    #if PACT_TRIAL
    let env = ProcessInfo.processInfo.environment
    guard env["PACT_TRIAL"] == "1" else { return nil }
    return Trial(resources: env["PACT_TRIAL_FOLDER"].map { URL(fileURLWithPath: $0) })
    #else
    return nil
    #endif
  }

  func say(_ what: [String: Any]) {
    guard let line = try? JSONSerialization.data(withJSONObject: what, options: .sortedKeys) else { return }
    FileHandle.standardOutput.write(line + Data("\n".utf8))
  }

  func begin(_ app: App) {
    say(["window": app.main.window.windowNumber])
    Thread.detachNewThread {
      while let line = readLine() { DispatchQueue.main.async { MainActor.assumeIsolated { heard(line, app) } } }
    }
  }

  private func heard(_ line: String, _ app: App) {
    switch line {
    case "stop": app.stopEverything()
    case "close": app.main.window.performClose(nil)
    case "open": app.openPact()
    // From the run loop, as a menu's Quit comes. From inside the main queue, the quitting would wait on itself.
    case "quit": NSApp.perform(#selector(NSApplication.terminate(_:)), with: nil, afterDelay: 0)
    case "report":
      say(["window": app.main.window.windowNumber, "visible": app.main.window.isVisible, "title": app.main.window.title,
           "active": NSApp.isActive, "key": NSApp.keyWindow != nil])
    default: break
    }
  }
}
