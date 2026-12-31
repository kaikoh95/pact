import AppKit
import ApplicationServices
import os

public struct Seen: Sendable {
  public let id: CGWindowID, pid: pid_t, bundle: String, frame: CGRect
  public var over: [CGWindowID] = []
  var bare = false // the picture leaves the pointer out
  public init(id: CGWindowID, pid: pid_t, bundle: String, frame: CGRect) { self.id = id; self.pid = pid; self.bundle = bundle; self.frame = frame }
}

public enum Windows {
  static let pact = "io.kaikoh.pact"

  struct Entry { var id: CGWindowID, pid: pid_t, layer: Int, alpha: Double, frame: CGRect, title: String, owner = "" }
  struct App {
    var bundle: String, name: String, regular: Bool
    init(bundle: String, name: String, regular: Bool) { (self.bundle, self.name, self.regular) = (bundle, name, regular) }
    init(_ app: NSRunningApplication) { self.init(bundle: app.bundleIdentifier ?? "", name: app.localizedName ?? "", regular: app.activationPolicy == .regular) }
  }

  public static func list(bundle: String?) -> [Window] {
    let entries = onScreen(), apps = apps(of: entries)
    let first = front(entries, apps: apps, own: getpid())
    return listed(entries, apps: apps, own: getpid(), bundle: bundle).map { describe($0, apps[$0.pid]!, front: $0.id == first) }
  }

  private static let clean = App(bundle: Cleans.bundle, name: Cleans.name, regular: true)

  static func bundle(of pid: pid_t) -> String { Cleans.has(pid) ? Cleans.bundle : Running.app(pid)?.bundleIdentifier ?? "" }

  static func apps(of entries: [Entry]) -> [pid_t: App] {
    var apps: [pid_t: App] = [:]
    for pid in Set(entries.map(\.pid)) { apps[pid] = Cleans.has(pid) ? clean : Running.once(pid).map(App.init) }
    return apps
  }

  public static func find(_ id: Int) throws -> Seen {
    guard id > 0, let number = CGWindowID(exactly: id) else { throw gone }
    guard let entry = entry(number) else { throw isAway(number) ? away : gone }
    guard entry.pid != getpid() else { throw gone }
    let bundle = app(entry.pid)?.bundle ?? ""
    guard bundle != pact else { throw gone }
    return Seen(id: number, pid: entry.pid, bundle: bundle, frame: entry.frame)
  }
  static let gone = Sorry("That window isn't there any more.")
  /// Exactly this word: the service waits for the window to come back.
  static let away = Sorry("away")

  /// A closed window may stay listed, on the Space it was on; a minimised one stays in its app's list; one on
  /// another Space is in neither.
  static func away(exists: Bool, inAppsList: Bool, spaces: [Int], shown: Set<Int>) -> Bool {
    exists && (inAppsList || !spaces.isEmpty && shown.isDisjoint(with: spaces))
  }

  private static func isAway(_ id: CGWindowID) -> Bool {
    guard let seen = Screen.away(id) else { return false }
    return away(exists: true, inAppsList: element(seen) != nil, spaces: Spaces.of(id), shown: Spaces.shown())
  }

  static func there(_ id: CGWindowID) -> Seen? {
    if let entry = entry(id) { return Seen(id: id, pid: entry.pid, bundle: bundle(of: entry.pid), frame: entry.frame) }
    return isAway(id) ? Screen.away(id) : nil
  }

  public static func describe(_ id: Int) throws -> Window {
    let seen = try find(id)
    guard let entry = entry(seen.id), let app = app(seen.pid) else { throw gone }
    let entries = onScreen()
    return describe(entry, app, front: front(entries, apps: apps(of: entries), own: getpid()) == entry.id)
  }

  public static func order() -> [CGWindowID] { ordered(onScreen(), without: layers.withLock { $0 }) }

  private static let layers = OSAllocatedUnfairLock(initialState: Set<CGWindowID>())
  public static func isLayer(_ window: CGWindowID) { layers.withLock { _ = $0.insert(window) } }
  static func layer() -> Set<CGWindowID> { layers.withLock { $0 } }

  private typealias GetWindow = @convention(c) (AXUIElement, UnsafeMutablePointer<CGWindowID>) -> AXError
  // Private, so looked up by name: without it windows are matched by process, place and title.
  private static let getWindow: GetWindow? =
    dlsym(UnsafeMutableRawPointer(bitPattern: -2), "_AXUIElementGetWindow").map { unsafeBitCast($0, to: GetWindow.self) }

  public static func element(_ window: Seen) -> AXUIElement? {
    let all = Element.app(window.pid).elements(kAXWindowsAttribute)
    if let getWindow {
      return all.first { one in
        var id: CGWindowID = 0
        return getWindow(one.ref, &id) == .success && id == window.id
      }?.ref ?? sheet(window.id, on: all)?.ref
    }
    let title = entry(window.id)?.title ?? ""
    let same = all.filter { $0.frame?.integral == window.frame.integral && (title.isEmpty || $0.get(kAXTitleAttribute) == title) }
    return same.count == 1 ? same[0].ref : nil
  }

  /// A sheet is a window of its own to the window server, but an app only names it inside the window it hangs on.
  private static func sheet(_ id: CGWindowID, on windows: [Element]) -> Element? {
    var held = windows
    for _ in 0..<3 {
      held = held.flatMap(\.children).filter { $0.role == kAXSheetRole }
      if let found = held.first(where: { number(of: $0) == id }) { return found }
    }
    return nil
  }

  /// The Mac's own window for choosing a file or a folder. Another process draws it, slowly, and it asks for nothing private.
  static func isFilePanel(_ element: Element) -> Bool {
    ["open-panel", "save-panel"].contains(element.get(kAXIdentifierAttribute, as: String.self))
  }

  static func listed(_ entries: [Entry], apps: [pid_t: App], own: pid_t, bundle: String?) -> [Entry] {
    entries.filter { entry in
      guard entry.layer == 0, entry.alpha > 0, entry.pid != own, entry.frame.width >= 80, entry.frame.height >= 80,
            let app = apps[entry.pid], app.regular, app.bundle != pact else { return false }
      return bundle == nil || app.bundle == bundle
    }
  }

  static func front(_ entries: [Entry], apps: [pid_t: App], own: pid_t) -> CGWindowID? {
    listed(entries, apps: apps, own: own, bundle: nil).first?.id
  }

  enum Prompt { case secret, plain }
  /// The secret ones ask for a password, a finger or a passkey, and may show no field for it, so they are never read.
  private static let prompts: [String: Prompt] = [
    "com.apple.LocalAuthentication.UIAgent": .secret, "com.apple.LocalAuthenticationRemoteService": .secret, "com.apple.SecurityAgent": .secret,
    "com.apple.AuthenticationServicesCore.AuthenticationServicesAgent": .secret,
    "com.apple.UserNotificationCenter": .plain, "com.apple.coreservices.uiagent": .plain,
  ]
  private static let promptNames: [String: Prompt] = [
    "coreautha": .secret, "SecurityAgent": .secret, "AuthenticationServicesAgent": .secret, "UserNotificationCenter": .plain, "CoreServicesUIAgent": .plain,
  ]

  static func prompt(_ bundle: String?, owner: String) -> Prompt? {
    guard let bundle, !bundle.isEmpty else { return promptNames[owner] }
    return prompts[bundle]
  }

  static func prompt(_ seen: Seen) -> Prompt? { prompt(seen.bundle, owner: entry(seen.id)?.owner ?? "") }

  /// What a prompt of the Mac itself holds. Nil: it asks for something private, or could not be read in time.
  static func cleared(_ seen: Seen, hidden: Private, within limit: Duration) async -> [Node]? {
    let got = await within(limit) { () -> [Node]? in
      guard let nodes = try? await Tree.read(seen, all: true, whole: true), hidden.clears(nodes, in: seen.frame) else { return nil }
      return nodes
    }
    return got ?? nil
  }

  /// Another ordinary window of the same app is never one: that may be the person's own, or another job's.
  static func over(_ id: CGWindowID, in entries: [Entry], apps: [pid_t: App], own: pid_t, without layers: Set<CGWindowID>,
                   standard: (pid_t) -> Set<CGWindowID>?) -> [(entry: Entry, system: Bool)] {
    guard let at = entries.firstIndex(where: { $0.id == id }) else { return [] }
    let window = entries[at]
    var ordinary: Set<CGWindowID>??
    return entries[..<at].compactMap { entry in
      let shared = entry.frame.intersection(window.frame)
      guard entry.alpha > 0, entry.pid != own, !layers.contains(entry.id), !shared.isNull, shared.width >= 8, shared.height >= 8 else { return nil }
      if entry.pid == window.pid {
        if ordinary == nil { ordinary = .some(standard(window.pid)) }
        guard let ordinary = ordinary!, !ordinary.contains(entry.id) else { return nil }
        return (entry, false)
      }
      let app = apps[entry.pid]
      guard app?.regular != true, prompt(app?.bundle, owner: entry.owner) != nil else { return nil }
      return (entry, true)
    }
  }

  static func ordered(_ entries: [Entry], without layers: Set<CGWindowID>) -> [CGWindowID] {
    entries.filter { $0.layer == 0 && $0.alpha > 0 && !layers.contains($0.id) }.map(\.id)
  }

  static func clean(_ address: String) -> String {
    guard var parts = URLComponents(string: address), parts.user != nil || parts.password != nil else { return address }
    parts.user = nil
    parts.password = nil
    return parts.string ?? ""
  }

  static func opensWeb(_ info: [String: Any]) -> Bool {
    let types = info["CFBundleURLTypes"] as? [[String: Any]] ?? []
    return types.contains { ($0["CFBundleURLSchemes"] as? [String] ?? []).contains { ["http", "https"].contains($0.lowercased()) } }
  }

  static func isBrowser(_ pid: pid_t) -> Bool {
    Cleans.has(pid) || Running.app(pid)?.bundleURL.flatMap { Bundle(url: $0)?.infoDictionary }.map(opensWeb) ?? false
  }

  static func over(_ seen: Seen) -> [(entry: Entry, system: Bool)] {
    let entries = onScreen()
    return over(seen.id, in: entries, apps: apps(of: entries), own: getpid(), without: layers.withLock { $0 }, standard: standard)
  }

  static func standard(_ pid: pid_t) -> Set<CGWindowID>? {
    guard let getWindow else { return nil }
    let all = Element.app(pid).elements(kAXWindowsAttribute)
    guard !all.isEmpty else { return nil }
    var found: Set<CGWindowID> = []
    for one in all {
      var id: CGWindowID = 0
      guard getWindow(one.ref, &id) == .success else { return nil }
      if one.get(kAXSubroleAttribute, as: String.self) == (kAXStandardWindowSubrole as String) { found.insert(id) }
    }
    return found
  }

  static func number(of element: Element) -> CGWindowID? {
    var id: CGWindowID = 0
    guard let getWindow, getWindow(element.ref, &id) == .success, id != 0 else { return nil }
    return id
  }

  static func describe(_ over: (entry: Entry, system: Bool), in seen: Seen, prompt nodes: [Node]? = nil) -> Over {
    let entry = over.entry
    let name = app(entry.pid)?.name ?? entry.owner
    var words: [String] = [], title = entry.title
    // Its file names are no words of a prompt.
    if !over.system, let panel = element(Seen(id: entry.id, pid: entry.pid, bundle: seen.bundle, frame: entry.frame)).map(Element.init), isFilePanel(panel) {
      title = panel.get(kAXIdentifierAttribute) == "save-panel" ? "Save a file" : "Choose a file or a folder"
    } else if !over.system {
      var hit: AXUIElement?
      AXUIElementCopyElementAtPosition(Element.app(entry.pid).ref, Float(entry.frame.midX), Float(entry.frame.midY), &hit)
      // Up to its window, which must be this one: the app answers with whatever it takes to be in front there.
      var top = hit.map(Element.init), depth = 0
      while let parent = top?.element(kAXParentAttribute), top?.role != kAXWindowRole, top?.role != kAXSheetRole, depth < Tree.deepest { top = parent; depth += 1 }
      if let top, number(of: top) == entry.id {
        if title.isEmpty { title = top.get(kAXTitleAttribute) ?? "" }
        var queue = [top], next = 0
        while next < queue.count, next < 300, words.count < 40 {
          let element = queue[next]
          next += 1
          if element.get(kAXSubroleAttribute, as: String.self) == "AXSecureTextField" { continue }
          let role = element.role
          let said: String? = role == "AXStaticText" ? element.get(kAXValueAttribute) : role == "AXButton" || role == "AXCheckBox" ? element.get(kAXTitleAttribute) : nil
          if let said = said?.trimmingCharacters(in: .whitespacesAndNewlines), !said.isEmpty { words.append(String(said.prefix(200))) }
          queue += element.children
        }
      }
    }
    var one = Over(app: name, title: title, at: Frame(x: entry.frame.minX - seen.frame.minX, y: entry.frame.minY - seen.frame.minY, w: entry.frame.width, h: entry.frame.height), words: words)
    if over.system {
      one.system = true
      if let nodes {
        let read = Naming.read(nodes, in: entry.frame)
        one.window = Int(entry.id)
        one.words = read.words + read.controls.map(\.control.name).filter { !$0.isEmpty }
      } else {
        one.title = ""
      }
    }
    return one
  }

  private static func app(_ pid: pid_t) -> App? { Cleans.has(pid) ? clean : Running.app(pid).map(App.init) }

  private static func entries(_ options: CGWindowListOption, _ window: CGWindowID) -> [Entry] {
    let all = CGWindowListCopyWindowInfo(options, window) as? [[String: Any]] ?? []
    return all.compactMap { info in
      guard let id = info[kCGWindowNumber as String] as? CGWindowID, let pid = info[kCGWindowOwnerPID as String] as? pid_t,
            let bounds = info[kCGWindowBounds as String] as? NSDictionary, let frame = CGRect(dictionaryRepresentation: bounds) else { return nil }
      return Entry(id: id, pid: pid, layer: info[kCGWindowLayer as String] as? Int ?? 0, alpha: info[kCGWindowAlpha as String] as? Double ?? 1,
                   frame: frame, title: info[kCGWindowName as String] as? String ?? "", owner: info[kCGWindowOwnerName as String] as? String ?? "")
    }
  }
  /// Front to back, of every layer.
  static func everything() -> [Entry] { onScreen() }
  private static func onScreen() -> [Entry] { entries([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) }
  private static func entry(_ id: CGWindowID) -> Entry? { onScreen().first { $0.id == id } }

  private static func describe(_ entry: Entry, _ app: App, front: Bool) -> Window {
    let seen = Seen(id: entry.id, pid: entry.pid, bundle: app.bundle, frame: entry.frame)
    let element = element(seen).map(Element.init)
    var window = Window(id: Int(entry.id), app: app.name, bundle: app.bundle, title: element?.get(kAXTitleAttribute) ?? entry.title,
                        frame: Frame(x: entry.frame.minX, y: entry.frame.minY, w: entry.frame.width, h: entry.frame.height), front: front)
    if isBrowser(entry.pid), let page = element?.webAreas().first, let address: URL = page.get(kAXURLAttribute) {
      window.url = clean(address.absoluteString)
    }
    return window
  }
}
