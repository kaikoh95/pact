// Playwright's Chromium, started in the background. Every start has a profile folder of its own: a second start on a
// profile in use goes to the first copy, which then comes to the front.
import AppKit

@MainActor enum Chromium {
  private static var application: URL {
    if let given = ProcessInfo.processInfo.environment["PACT_CHROMIUM"] { return URL(fileURLWithPath: given) }
    let builds = FileManager.default.homeDirectoryForCurrentUser.appending(path: "Library/Caches/ms-playwright")
    let newest = newest((try? FileManager.default.contentsOfDirectory(atPath: builds.path)) ?? []) ?? "chromium"
    return builds.appending(path: "\(newest)/chrome-mac-arm64/Google Chrome for Testing.app")
  }

  nonisolated static func newest(_ folders: [String]) -> String? {
    func number(_ name: String) -> Int? { name.hasPrefix("chromium-") ? Int(name.dropFirst("chromium-".count)) : nil }
    return folders.filter { number($0) != nil }.max { number($0)! < number($1)! }
  }

  static func start(url: String, at place: CGRect) {
    let profile = FileManager.default.temporaryDirectory.appending(path: "pact-bench-\(UUID().uuidString)", directoryHint: .isDirectory)
    do { try FileManager.default.createDirectory(at: profile, withIntermediateDirectories: false) }
    catch { Rules.fail("No folder for Chromium's profile.") }
    let configuration = NSWorkspace.OpenConfiguration()
    configuration.activates = false
    configuration.addsToRecentItems = false
    configuration.createsNewApplicationInstance = true
    configuration.arguments = [
      "--user-data-dir=\(profile.path)", "--use-mock-keychain", "--password-store=basic", "--no-first-run",
      "--no-default-browser-check", "--disable-background-networking", "--disable-component-update", "--disable-sync",
      "--autoplay-policy=no-user-gesture-required", "--disable-features=MediaRouter,DialMediaRouteProvider,Translate",
      "--window-position=\(Int(place.minX)),\(Int(place.minY))", "--window-size=\(Int(place.width)),\(Int(place.height))", url,
    ]
    var started: pid_t = 0
    var ended = false
    endings.append {
      ended = true
      stop(started)
      try? FileManager.default.removeItem(at: profile)
    }
    NSWorkspace.shared.openApplication(at: application, configuration: configuration) { running, _ in
      let pid = running?.processIdentifier ?? 0
      DispatchQueue.main.async {
        MainActor.assumeIsolated {
          guard pid > 1 else { Rules.fail("Chromium didn't start.") }
          if ended { return stop(pid) }
          started = pid
          report(["pid": Int(pid)])
        }
      }
    }
    listen { line in if line == nil || line == "quit" { finish() } }
  }

  /// Only the process we started, by its number.
  private static func stop(_ pid: pid_t) {
    guard pid > 1 else { return }
    kill(pid, SIGTERM)
    for _ in 0..<10 {
      if kill(pid, 0) != 0 { return }
      usleep(300_000)
    }
    kill(pid, SIGKILL)
  }
}
