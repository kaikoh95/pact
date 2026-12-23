// A way to try the built app without it ever coming to the front, only in a build made for that
// (build.sh --trial) and only when PACT_TRIAL=1. It says what happens as lines of JSON, and takes
// stop, close, open, quit and report on its input. A released app has none of this, and so keeps its things in the
// usual folder whoever starts it.
import AppKit

@MainActor struct Trial {
  let resources: URL? // PACT_TRIAL_FOLDER: a stand-in for the app's Resources
  let home: URL? // PACT_HOME: a data folder of its own

  static var current: Trial? { of(ProcessInfo.processInfo.environment) }

  static func of(_ env: [String: String]) -> Trial? {
    #if PACT_TRIAL
    guard env["PACT_TRIAL"] == "1" else { return nil }
    func path(_ name: String) -> URL? { env[name].flatMap { $0.hasPrefix("/") ? URL(fileURLWithPath: $0) : nil } }
    return Trial(resources: path("PACT_TRIAL_FOLDER"), home: path("PACT_HOME"))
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
    // "word rest": what a picture or a measurement of the app needs, without anybody's hands on it.
    let word = String(line.prefix { $0 != " " }), rest = String(line.dropFirst(word.count + 1))
    let numbers = rest.split(separator: " ").compactMap { Double($0) }
    let window = app.main.window
    switch word {
    case "size" where numbers.count == 2: window.setContentSize(NSSize(width: numbers[0], height: numbers[1]))
    case "wide": if let screen = window.screen { window.setFrame(screen.visibleFrame, display: true) }
    case "light", "dark": NSApp.appearance = NSAppearance(named: word == "dark" ? .darkAqua : .aqua)
    case "go": app.main.go(rest)
    case "unseen": app.hidePages(rest == "1") // as when the Mac is locked or its display sleeps
    case "snap": // the window's page as WebKit draws it, written to a file
      app.main.page?.view.takeSnapshot(with: nil) { image, _ in
        let png = image?.cgImage(forProposedRect: nil, context: nil, hints: nil)
          .flatMap { NSBitmapImageRep(cgImage: $0).representation(using: .png, properties: [:]) }
        say(["snapped": (try? png?.write(to: URL(fileURLWithPath: rest))) != nil])
      }
    case "listen": // say also what the pages tell the app from now on
      for page in [app.main.page, app.stage?.page].compactMap({ $0 }) {
        let heard = page.heard
        page.heard = { say(["heard": "\($0)"]); heard($0) }
      }
    case "hit" where numbers.count == 2: // which view a press there would reach, x and y from the window's top left
      guard let frame = window.contentView?.superview else { return }
      let view = frame.hitTest(NSPoint(x: numbers[0], y: frame.bounds.height - numbers[1]))
      say(["hit": view.map { "\(type(of: $0))" } ?? "nothing", "moves": view?.mouseDownCanMoveWindow ?? false])
    case "js", "layerjs":
      let view = word == "js" ? app.main.page?.view : app.stage?.page?.view
      guard let view else { return say(["js": NSNull()]) }
      view.callAsyncJavaScript(rest, arguments: [:], in: nil, in: .page) { result in
        switch result {
        case .success(let value): say(["js": value])
        case .failure(let error): say(["js": NSNull(), "error": "\(error)"])
        }
      }
    case "stop": app.stopEverything()
    case "close": app.main.window.performClose(nil)
    case "open": app.openPact()
    // From the run loop, as a menu's Quit comes. From inside the main queue, the quitting would wait on itself.
    case "quit": NSApp.perform(#selector(NSApplication.terminate(_:)), with: nil, afterDelay: 0)
    case "report":
      say(["window": app.main.window.windowNumber, "visible": app.main.window.isVisible, "title": app.main.window.title,
           "active": NSApp.isActive, "key": NSApp.keyWindow != nil, "seen": window.occlusionState.contains(.visible),
           "size": [window.frame.width, window.frame.height]])
    default: break
    }
  }
}
