// Addresses and apps. An address goes into the given window, or else gets a new one; an app shows a window it has, or
// is started. Nothing here activates an app, and an address is only ever typed into a window that was given, that the
// app has just opened, or that is empty.
import AppKit
import ApplicationServices

extension Opening {
  /// The Mac as opening sees it.
  struct Mac: Sendable {
    /// Throws while the Mac is locked or Pact may not click.
    var ready: @Sendable () throws -> Void
    var defaultBrowser: @Sendable () -> String
    var isBrowser: @Sendable (_ bundle: String) -> Bool
    var name: @Sendable (_ bundle: String) -> String
    /// The app's process, the one whose window is in front if there are several.
    var running: @Sendable (_ bundle: String) -> pid_t?
    /// Starts it behind, or asks a running one for a window.
    var start: @Sendable (_ bundle: String) async throws -> pid_t
    /// Its windows on the screen, front to back.
    var windows: @Sendable (pid_t) -> [CGWindowID]
    /// Whose window this is. Throws if it isn't on the screen.
    var bundle: @Sendable (CGWindowID) throws -> String
    /// Shows an empty page, so that nothing is lost by going elsewhere in it.
    var blank: @Sendable (CGWindowID) async -> Bool
    /// The app's own menu command for ⌘N.
    var newWindow: @Sendable (pid_t) async -> Did
    var hasField: @Sendable (CGWindowID) -> Bool
    var go: @Sendable (_ url: String, CGWindowID) async throws -> Did
    var describe: @Sendable (CGWindowID) throws -> Window
    /// A tenth of a second.
    var pause: @Sendable () async throws -> Void
  }

  /// One at a time, so that two jobs never take the same new window.
  private actor Turns {
    private var last: Task<Void, Never>?
    func take<T: Sendable>(_ work: @escaping @Sendable () async throws -> T) async throws -> T {
      let before = last
      let task = Task<T, any Error> {
        await before?.value
        return try await work()
      }
      last = Task { _ = await task.result }
      return try await task.value
    }
  }
  private static let turns = Turns()

  static func open(_ ask: Ask.Open, on mac: Mac = .this) async throws -> Window {
    try await turns.take { try await answer(ask, mac) }
  }

  private static func answer(_ ask: Ask.Open, _ mac: Mac) async throws -> Window {
    let given = try ask.window.map { number in
      guard let id = CGWindowID(exactly: number) else { throw Windows.gone }
      return id
    }
    if let url = ask.url {
      guard let parts = URLComponents(string: url), ["http", "https"].contains(parts.scheme?.lowercased() ?? ""),
            parts.host?.isEmpty == false else { throw Sorry("Pact can only open web addresses.") }
      try mac.ready()
      let bundle = try given.map(mac.bundle) ?? ask.bundle ?? mac.defaultBrowser()
      guard mac.isBrowser(bundle) else { throw Sorry("\(mac.name(bundle)) isn't a web browser.") }
      let window: CGWindowID
      if let given { window = given } else { window = try await windowForAnAddress(bundle, mac) }
      try await go(url, in: window, mac.name(bundle), mac)
      return try mac.describe(window)
    }
    try mac.ready()
    if let given { return try mac.describe(given) }
    guard let bundle = ask.bundle else { throw Sorry("Pact was asked to open nothing.") }
    if let pid = mac.running(bundle), let front = mac.windows(pid).first { return try mac.describe(front) }
    let pid = try await mac.start(bundle)
    guard let window = try await wait(mac, { mac.windows(pid).first }) else {
      throw Sorry("\(mac.name(bundle)) has no window Pact can use.")
    }
    return try mac.describe(window)
  }

  /// An empty window that a browser opened as it started, or else a new one.
  private static func windowForAnAddress(_ bundle: String, _ mac: Mac) async throws -> CGWindowID {
    let name = mac.name(bundle)
    let pid: pid_t
    if let running = mac.running(bundle) {
      pid = running
    } else {
      pid = try await mac.start(bundle)
      _ = try await wait(mac) { mac.windows(pid).first }
      let opened = mac.windows(pid)
      if opened.count == 1, mac.hasField(opened[0]), await mac.blank(opened[0]) { return opened[0] }
    }
    let before = Set(mac.windows(pid))
    let pressed = await mac.newWindow(pid)
    // unsure: it may have happened, so look all the same.
    guard pressed == .did(.press) || pressed == .not(.unsure) else { throw Sorry("Pact couldn't open a new window in \(name).") }
    func new() -> [CGWindowID] { mac.windows(pid).filter { !before.contains($0) } }
    if let window = try await wait(mac, { new().first(where: mac.hasField) }) { return window }
    throw Sorry(new().isEmpty ? "\(name) didn't open a new window." : "Pact couldn't find the address bar in \(name).")
  }

  private static func go(_ url: String, in window: CGWindowID, _ name: String, _ mac: Mac) async throws {
    switch try await mac.go(url, window) {
    case .did: return
    case .not(.gone, _): throw Sorry("Pact couldn't find the address bar in \(name).")
    case .not(.covered, _): throw Sorry("Pact couldn't type the address in \(name) while another of its windows is in use.")
    case .not: throw Sorry("Pact couldn't type the address in \(name).")
    }
  }

  /// Looks again for at most 5 seconds, after something was asked of an app.
  private static func wait<T>(_ mac: Mac, _ look: () -> T?) async throws -> T? {
    for _ in 0..<50 {
      if let found = look() { return found }
      try await mac.pause()
    }
    return look()
  }
}

extension Opening.Mac {
  /// The empty pages of the browsers.
  private static let blanks: Set<String> = [
    "about:blank", "chrome://newtab/", "chrome://new-tab-page/", "edge://newtab/", "about:newtab", "favorites://",
  ]

  static let this = Opening.Mac(
    ready: {
      let session = CGSessionCopyCurrentDictionary() as? [String: Any]
      if session?["CGSSessionScreenIsLocked"] as? Bool == true { throw Sorry("Your Mac is locked.") }
      if !AXIsProcessTrusted() || !CGPreflightPostEventAccess() { throw Sorry("Pact may not click yet.") }
    },
    defaultBrowser: { Opening.defaultBrowser() },
    isBrowser: { bundle in
      NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundle)
        .flatMap { Bundle(url: $0)?.infoDictionary }.map(Windows.opensWeb) ?? false
    },
    name: { bundle in
      guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundle) else { return "That app" }
      let name = FileManager.default.displayName(atPath: url.path)
      return name.hasSuffix(".app") ? String(name.dropLast(4)) : name
    },
    running: { bundle in
      let all = NSRunningApplication.runningApplications(withBundleIdentifier: bundle).map(\.processIdentifier)
      guard all.count > 1 else { return all.first }
      let owned = all.map { ($0, Screen.windows(of: $0)) }
      return Windows.order().lazy.compactMap { id in owned.first { $0.1.contains(id) }?.0 }.first ?? all.first
    },
    start: { bundle in
      guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundle) else { throw Sorry("That app isn't on this Mac.") }
      let started = await within(.seconds(10)) { () -> pid_t? in
        let configuration = NSWorkspace.OpenConfiguration()
        configuration.activates = false
        configuration.addsToRecentItems = false
        return try? await NSWorkspace.shared.openApplication(at: url, configuration: configuration).processIdentifier
      }
      guard let pid = started ?? nil else { throw Sorry("That app didn't start.") }
      return pid
    },
    windows: { pid in
      let own = Screen.windows(of: pid)
      return Windows.order().filter(own.contains)
    },
    bundle: { try Windows.find(Int($0)).bundle },
    blank: { id in
      guard let window = try? Windows.find(Int(id)), await Tree.wake(window) != nil else { return false }
      // A page that can't be read isn't taken to be empty.
      return (try? Windows.describe(Int(id)).url).map(blanks.contains) ?? false
    },
    newWindow: { pid in Menu.press(pid, "n", shift: false) },
    hasField: { id in (try? Windows.find(Int(id))).flatMap(Address.field(of:)) != nil },
    go: { url, id in
      let window = try Windows.find(Int(id))
      _ = await Tree.wake(window)
      let before = try? Windows.describe(Int(id)).url
      let did = try await Address.go(url, in: window)
      guard case .did = did, before != url else { return did }
      // The answer comes once the window is on its way there, so that what is seen next isn't the old page.
      for _ in 0..<20 where (try? Windows.describe(Int(id)).url) == before { try await Task.sleep(for: .milliseconds(100)) }
      return did
    },
    describe: { try Windows.describe(Int($0)) },
    pause: { try await Task.sleep(for: .milliseconds(100)) })
}
