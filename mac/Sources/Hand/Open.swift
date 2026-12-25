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
    var go: @Sendable (_ url: String, CGWindowID, _ asked: Bool, _ sent: @Sendable () -> Void) async throws -> Did
    var describe: @Sendable (CGWindowID) throws -> Window
    /// Says that Pact is making a window in an app, and which one it made.
    var opening: @Sendable (pid_t, Bool) -> Void
    var made: @Sendable (CGWindowID) -> Void
    /// Moves a window Pact has just made out from inside any other, so that its app goes on drawing it.
    var uncover: @Sendable (CGWindowID) -> Void
    /// The front app's process, and putting one back there.
    var front: @Sendable () -> pid_t
    var bringBack: @Sendable (pid_t) async -> Void
    var mainWindow: @Sendable (pid_t) -> CGWindowID?
    var makeMain: @Sendable (CGWindowID) -> Void
    /// Seconds since the person's last key.
    var sinceKey: @Sendable () -> Double
    /// A tenth of a second.
    var pause: @Sendable () async throws -> Void
  }

  /// The person is using another window of the browser. `window` is the one to hear about: the given one, or else the
  /// one they were typing in.
  struct Busy: Error {
    let window: CGWindowID
    let given: Bool
  }

  /// One at a time, so that two jobs never take the same new window.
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
      var theirs: (pid: pid_t, window: CGWindowID)? // what the person was using in the browser
      let typingIn = given == nil ? mac.running(bundle).flatMap(mac.mainWindow) : nil
      if let given { window = given } else {
        if let pid = mac.running(bundle), mac.front() == pid {
          try await pauseInTheirTyping(mac)
          theirs = mac.mainWindow(pid).map { (pid, $0) }
        }
        window = try await windowForAnAddress(bundle, mac)
        // A new window often gets the frame of the one in front of it, and a browser stops drawing a window that
        // another holds all of. Never one the person already had.
        mac.uncover(window)
      }
      // Their window is the main one again, whether or not the address arrived.
      let opened = window, was = theirs
      let giveBack: @Sendable () -> Void = { if let was, was.window != opened, mac.front() == was.pid { mac.makeMain(was.window) } }
      do {
        try await go(url, in: window, ask.borrow ?? false, mac.name(bundle), mac, sent: giveBack)
      } catch let error {
        giveBack()
        if error is BusyThere { throw Busy(window: given ?? typingIn ?? window, given: given != nil) }
        throw error
      }
      return try mac.describe(window)
    }
    try mac.ready()
    if let given { return try mac.describe(given) }
    guard let bundle = ask.bundle else { throw Sorry("Pact was asked to open nothing.") }
    if let pid = mac.running(bundle), let front = mac.windows(pid).first { return try mac.describe(front) }
    let front = mac.front()
    let pid = try await mac.start(bundle)
    mac.opening(pid, true)
    defer { mac.opening(pid, false) }
    let found = try await wait(mac, { mac.windows(pid).first })
    await keep(front, inFrontOf: pid, mac)
    mac.windows(pid).forEach(mac.made)
    guard let window = found else {
      throw Sorry("\(mac.name(bundle)) has no window Pact can use.")
    }
    return try mac.describe(window)
  }

  /// An empty window that a browser opened as it started, or else a new one.
  private static func windowForAnAddress(_ bundle: String, _ mac: Mac) async throws -> CGWindowID {
    let name = mac.name(bundle)
    let front = mac.front()
    let pid: pid_t
    if let running = mac.running(bundle) {
      pid = running
    } else {
      pid = try await mac.start(bundle)
      _ = try await wait(mac) { mac.windows(pid).first }
      await keep(front, inFrontOf: pid, mac)
      let opened = mac.windows(pid)
      opened.forEach(mac.made)
      if opened.count == 1, mac.hasField(opened[0]), await mac.blank(opened[0]) { return opened[0] }
    }
    mac.opening(pid, true)
    defer { mac.opening(pid, false) }
    let before = Set(mac.windows(pid))
    var pressed = await mac.newWindow(pid)
    // A browser that is still starting has no menu yet, so it is waited for as the window is: 5 s at most.
    for _ in 0..<50 where pressed == .not(.off) {
      try await mac.pause()
      pressed = await mac.newWindow(pid)
    }
    // unsure: it may have happened, so look all the same.
    guard pressed == .did(.press) || pressed == .not(.unsure) else { throw Sorry("Pact couldn't open a new window in \(name).") }
    func new() -> [CGWindowID] { mac.windows(pid).filter { !before.contains($0) } }
    let window = try await wait(mac, { new().first(where: mac.hasField) })
    await keep(front, inFrontOf: pid, mac)
    new().forEach(mac.made)
    if let window { return window }
    throw Sorry(new().isEmpty ? "\(name) didn't open a new window." : "Pact couldn't find the address bar in \(name).")
  }

  private struct BusyThere: Error {}

  /// Some browsers come to the front for a new window, and as they start. The app that was there comes back.
  private static func keep(_ front: pid_t, inFrontOf pid: pid_t, _ mac: Mac) async {
    if front != pid, mac.front() == pid { await mac.bringBack(front) }
  }

  /// A new window takes the keyboard, so it waits until the person has stopped typing for a moment: 10 s at most.
  private static func pauseInTheirTyping(_ mac: Mac) async throws {
    for _ in 0..<100 where mac.sinceKey() < 1.5 { try await mac.pause() }
  }

  private static func go(_ url: String, in window: CGWindowID, _ asked: Bool, _ name: String, _ mac: Mac, sent: @Sendable () -> Void) async throws {
    switch try await mac.go(url, window, asked, sent) {
    case .did: return
    case .not(.gone, _): throw Sorry("Pact couldn't find the address bar in \(name).")
    case .not(.busy, _): throw BusyThere()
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
    go: { url, id, asked, sent in
      let window = try Windows.find(Int(id))
      // A window just made shows nothing that could be taken for the new page. Its tree isn't woken or asked for its
      // address: a browser that is behind may not build one for seconds (measured: 6 s waited for nothing). Its
      // title, which is the window's own, says that the page has come.
      if Deeds.shared.wasMade(id) {
        let title = { Windows.element(window).map(Element.init)?.get(kAXTitleAttribute, as: String.self) }
        let was = title()
        let did = try await Address.go(url, in: window, asked: asked)
        sent()
        guard case .did = did else { return did }
        for _ in 0..<20 where title() == was { try await Task.sleep(for: .milliseconds(100)) }
        return did
      }
      _ = await Tree.wake(window)
      let before = try? Windows.describe(Int(id)).url
      let did = try await Address.go(url, in: window, asked: asked)
      sent()
      guard case .did = did, before != url else { return did }
      // The answer comes once the window is on its way there, so that what is seen next isn't the old page.
      for _ in 0..<20 where (try? Windows.describe(Int(id)).url) == before { try await Task.sleep(for: .milliseconds(100)) }
      return did
    },
    describe: { try Windows.describe(Int($0)) },
    opening: { Deeds.shared.opening($0, $1) },
    made: { Deeds.shared.made($0) },
    uncover: { Windows.uncover($0) },
    front: { Borrow.front() },
    bringBack: { await Borrow.bringBack($0) },
    mainWindow: { pid in
      let focused = Element.app(pid).element(kAXFocusedWindowAttribute)
      return Screen.windows(of: pid).first { id in (try? Windows.find(Int(id))).flatMap(Windows.element).map(Element.init) == focused }
    },
    makeMain: { id in (try? Windows.find(Int(id))).flatMap(Windows.element).map(Element.init)?.set(kAXMainAttribute, kCFBooleanTrue) },
    sinceKey: { Borrow.sinceKey() },
    pause: { try await Task.sleep(for: .milliseconds(100)) })
}
