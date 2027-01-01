// An app or an address is opened in front, where the job that asked for it works. An address is only ever typed into
// a window that was given, that the app has just opened, or that is empty.
import AppKit
import ApplicationServices

extension Opening {
  struct Mac: Sendable {
    var ready: @Sendable () throws -> Void
    var defaultBrowser: @Sendable () -> String
    var isBrowser: @Sendable (_ bundle: String) -> Bool
    var name: @Sendable (_ bundle: String) -> String
    var running: @Sendable (_ bundle: String) -> pid_t?
    var start: @Sendable (_ bundle: String) async throws -> pid_t
    var windows: @Sendable (pid_t) -> [CGWindowID]
    var bundle: @Sendable (CGWindowID) throws -> String
    var blank: @Sendable (CGWindowID) async -> Bool
    var newWindow: @Sendable (pid_t) async -> Did
    var hasField: @Sendable (CGWindowID) -> Bool
    var go: @Sendable (_ url: String, CGWindowID) async throws -> Did
    var describe: @Sendable (CGWindowID) throws -> Window
    var opening: @Sendable (pid_t, Bool) -> Void
    var made: @Sendable (CGWindowID) -> Void
    /// Opened for the job, so its to close. Of an app that came back with several windows only the app is: those are the person's.
    var fresh: @Sendable (pid_t, [CGWindowID], _ started: Bool) -> Void
    var bring: @Sendable (CGWindowID) async throws -> Bool
    var pause: @Sendable () async throws -> Void
  }

  static func open(_ ask: Ask.Open, on mac: Mac = .this) async throws -> Window {
    let given = try ask.window.map { number in
      guard let id = CGWindowID(exactly: number) else { throw Windows.gone }
      return id
    }
    try mac.ready()
    if let url = ask.url {
      guard let parts = URLComponents(string: url), ["http", "https"].contains(parts.scheme?.lowercased() ?? ""),
            parts.host?.isEmpty == false else { throw Sorry("Pact can only open web addresses.") }
      let bundle = try given.map(mac.bundle) ?? ask.bundle ?? mac.defaultBrowser()
      guard mac.isBrowser(bundle) else { throw Sorry("\(mac.name(bundle)) isn't a web browser.") }
      let window: CGWindowID
      if let given { window = given } else { window = try await windowForAnAddress(bundle, mac) }
      try await inFront(window, mac)
      try await go(url, in: window, mac.name(bundle), mac)
      return try mac.describe(window)
    }
    if let given {
      try await inFront(given, mac)
      return try mac.describe(given)
    }
    guard let bundle = ask.bundle else { throw Sorry("Pact was asked to open nothing.") }
    if let pid = mac.running(bundle), let front = mac.windows(pid).first {
      try await inFront(front, mac)
      return try mac.describe(front)
    }
    let ran = mac.running(bundle) != nil
    let pid = try await mac.start(bundle)
    mac.opening(pid, true)
    defer { mac.opening(pid, false) }
    let found = try await wait(mac, { mac.windows(pid).first })
    let came = mac.windows(pid)
    came.forEach(mac.made)
    mac.fresh(pid, came.count == 1 ? came : [], !ran)
    guard let window = found else { throw Sorry("\(mac.name(bundle)) has no window Pact can use.") }
    try await inFront(window, mac)
    return try mac.describe(window)
  }

  private static func inFront(_ window: CGWindowID, _ mac: Mac) async throws {
    guard try await mac.bring(window) else { throw Windows.gone }
  }

  private static func windowForAnAddress(_ bundle: String, _ mac: Mac) async throws -> CGWindowID {
    let name = mac.name(bundle)
    let pid: pid_t
    if let running = mac.running(bundle) {
      pid = running
    } else {
      pid = try await mac.start(bundle)
      _ = try await wait(mac) { mac.windows(pid).first }
      let opened = mac.windows(pid)
      opened.forEach(mac.made)
      mac.fresh(pid, opened.count == 1 ? opened : [], true)
      if opened.count == 1, mac.hasField(opened[0]), await mac.blank(opened[0]) { return opened[0] }
    }
    mac.opening(pid, true)
    defer { mac.opening(pid, false) }
    let before = Set(mac.windows(pid))
    var pressed = await mac.newWindow(pid)
    // A browser that is still starting has no menu yet.
    for _ in 0..<50 where pressed == .not(.off) {
      try await mac.pause()
      pressed = await mac.newWindow(pid)
    }
    // unsure: it may have happened, so look all the same.
    guard pressed == .did(.press) || pressed == .not(.unsure) else { throw Sorry("Pact couldn't open a new window in \(name).") }
    func new() -> [CGWindowID] { mac.windows(pid).filter { !before.contains($0) } }
    let window = try await wait(mac, { new().first(where: mac.hasField) })
    new().forEach(mac.made)
    mac.fresh(pid, new(), false)
    if let window { return window }
    throw Sorry(new().isEmpty ? "\(name) didn't open a new window." : "Pact couldn't find the address bar in \(name).")
  }

  private static func go(_ url: String, in window: CGWindowID, _ name: String, _ mac: Mac) async throws {
    switch try await mac.go(url, window) {
    case .did: return
    case .not(.gone, _): throw Sorry("Pact couldn't find the address bar in \(name).")
    case .not(.theirs, _): throw Sorry("You used your Mac while Pact was typing the address in \(name).")
    case .not: throw Sorry("Pact couldn't type the address in \(name).")
    }
  }

  private static func wait<T>(_ mac: Mac, _ look: () -> T?) async throws -> T? {
    for _ in 0..<50 {
      if let found = look() { return found }
      try await mac.pause()
    }
    return look()
  }
}

extension Opening.Mac {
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
        configuration.activates = true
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
    bundle: { id in
      guard let window = Windows.there(id) else { throw Windows.gone }
      return window.bundle
    },
    blank: { id in
      guard let window = try? Windows.find(Int(id)), await Tree.wake(window) != nil else { return false }
      return (try? Windows.describe(Int(id)).url).map(blanks.contains) ?? false
    },
    newWindow: { pid in Menu.press(pid, "n", shift: false) },
    hasField: { id in (try? Windows.find(Int(id))).flatMap(Address.field(of:)) != nil },
    go: { url, id in
      let window = try Windows.find(Int(id))
      // A window just made isn't asked for its tree or its address: a browser may not build one for seconds. Its
      // title says that the page has come.
      if Deeds.shared.wasMade(id) {
        let title = { Windows.element(window).map(Element.init)?.get(kAXTitleAttribute, as: String.self) }
        let was = title()
        let did = try await Address.go(url, in: window)
        guard case .did = did else { return did }
        for _ in 0..<20 where title() == was { try await Task.sleep(for: .milliseconds(100)) }
        return did
      }
      _ = await Tree.wake(window)
      let before = try? Windows.describe(Int(id)).url
      let did = try await Address.go(url, in: window)
      guard case .did = did, before != url else { return did }
      for _ in 0..<20 where (try? Windows.describe(Int(id)).url) == before { try await Task.sleep(for: .milliseconds(100)) }
      return did
    },
    describe: { try Windows.describe(Int($0)) },
    opening: { Deeds.shared.opening($0, $1) },
    made: { Deeds.shared.made($0) },
    fresh: { Deeds.shared.fresh($0, $1, started: $2) },
    bring: { id in
      guard let window = Windows.there(id), !Front.isPact(window.pid) else { return false }
      return try await Front.shown(window) != nil
    },
    pause: { try await Task.sleep(for: .milliseconds(100)) })
}
