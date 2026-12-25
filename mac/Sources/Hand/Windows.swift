// Windows by their number: which there are, where, in what order, with what title and address.
import AppKit
import ApplicationServices
import os

public struct Seen: Sendable {
  public let id: CGWindowID, pid: pid_t, bundle: String, frame: CGRect
  /// The windows over it that a picture of it takes in as well: see `Windows.over`. None unless whoever looks asks.
  public var over: [CGWindowID] = []
  public init(id: CGWindowID, pid: pid_t, bundle: String, frame: CGRect) { self.id = id; self.pid = pid; self.bundle = bundle; self.frame = frame }
}

public enum Windows {
  static let pact = "io.kaikoh.pact"

  /// What the window server says about one window.
  struct Entry { var id: CGWindowID, pid: pid_t, layer: Int, alpha: Double, frame: CGRect, title: String, owner = "" }
  struct App {
    var bundle: String, name: String, regular: Bool
    init(bundle: String, name: String, regular: Bool) { (self.bundle, self.name, self.regular) = (bundle, name, regular) }
    init(_ app: NSRunningApplication) { self.init(bundle: app.bundleIdentifier ?? "", name: app.localizedName ?? "", regular: app.activationPolicy == .regular) }
  }

  /// Front to back.
  public static func list(bundle: String?) -> [Window] {
    let entries = onScreen(), apps = apps(of: entries)
    let first = front(entries, apps: apps, own: getpid()), layers = layers.withLock { $0 }
    return listed(entries, apps: apps, own: getpid(), bundle: bundle).map {
      describe($0, apps[$0.pid]!, front: $0.id == first, covered: covered($0.id, in: entries, without: layers))
    }
  }

  private static let clean = App(bundle: Cleans.bundle, name: Cleans.name, regular: true)

  /// Whose process this is, as the service knows apps.
  static func bundle(of pid: pid_t) -> String { Cleans.has(pid) ? Cleans.bundle : Running.app(pid)?.bundleIdentifier ?? "" }

  static func apps(of entries: [Entry]) -> [pid_t: App] {
    var apps: [pid_t: App] = [:]
    for pid in Set(entries.map(\.pid)) { apps[pid] = Cleans.has(pid) ? clean : Running.once(pid).map(App.init) }
    return apps
  }

  /// A window on the screen, of any app but Pact.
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

  /// A window that still exists but isn't on the screen. `exists`: the window server still lists it. A closed one may
  /// stay listed, on the Space it was on; a minimised one stays in its app's list; one on another Space is in neither.
  static func away(exists: Bool, inAppsList: Bool, spaces: [Int], shown: Set<Int>) -> Bool {
    exists && (inAppsList || !spaces.isEmpty && shown.isDisjoint(with: spaces))
  }

  private static func isAway(_ id: CGWindowID) -> Bool {
    guard let seen = Screen.away(id) else { return false }
    return away(exists: true, inAppsList: element(seen) != nil, spaces: Spaces.of(id), shown: Spaces.shown())
  }

  /// On the screen or away: nil only once it has closed.
  static func there(_ id: CGWindowID) -> Seen? {
    if let entry = entry(id) { return Seen(id: id, pid: entry.pid, bundle: bundle(of: entry.pid), frame: entry.frame) }
    return isAway(id) ? Screen.away(id) : nil
  }

  static func isOnScreen(_ id: CGWindowID) -> Bool { entry(id) != nil }

  /// The window as the service knows it.
  public static func describe(_ id: Int) throws -> Window {
    let seen = try find(id)
    guard let entry = entry(seen.id), let app = app(seen.pid) else { throw gone }
    let entries = onScreen()
    return describe(entry, app, front: front(entries, apps: apps(of: entries), own: getpid()) == entry.id,
                    covered: covered(entry.id, in: entries, without: layers.withLock { $0 }))
  }

  /// Which of these windows are covered now.
  static func covered(among windows: Set<CGWindowID>) -> Set<CGWindowID> {
    let entries = onScreen(), layers = layers.withLock { $0 }
    return windows.filter { covered($0, in: entries, without: layers) }
  }

  /// Moves a window that Pact has just made so that no other window holds all of it, if one does. Only its place
  /// changes: it stays behind, and its app isn't activated.
  static func uncover(_ id: CGWindowID) {
    let entries = onScreen()
    guard let own = entries.first(where: { $0.id == id }) else { return }
    let layers = layers.withLock { $0 }
    let others = entries.filter { $0.id != id && covers($0, without: layers) }.map(\.frame)
    guard var place = peeking(own.frame, from: others, on: display(of: own.frame))?.origin,
          let value = AXValueCreate(.cgPoint, &place),
          let window = element(Seen(id: id, pid: own.pid, bundle: "", frame: own.frame)) else { return }
    Element(window).set(kAXPositionAttribute, value)
  }

  /// The display that has most of it, in the window server's points.
  private static func display(of frame: CGRect) -> CGRect {
    var ids = [CGDirectDisplayID](repeating: 0, count: 16), count: UInt32 = 0
    CGGetActiveDisplayList(16, &ids, &count)
    func shared(_ display: CGRect) -> CGFloat {
      let both = display.intersection(frame)
      return both.isNull ? 0 : both.width * both.height
    }
    return ids.prefix(Int(count)).map(CGDisplayBounds).max { shared($0) < shared($1) } ?? CGDisplayBounds(CGMainDisplayID())
  }

  /// Normal windows, front to back, without Pact's layer.
  public static func order() -> [CGWindowID] { ordered(onScreen(), without: layers.withLock { $0 }) }

  private static let layers = OSAllocatedUnfairLock(initialState: Set<CGWindowID>())
  /// The layer's window is over another at the normal level and must not count as covering it.
  public static func isLayer(_ window: CGWindowID) { layers.withLock { _ = $0.insert(window) } }

  private typealias GetWindow = @convention(c) (AXUIElement, UnsafeMutablePointer<CGWindowID>) -> AXError
  // Private, so looked up by name: without it windows are matched by process, place and title.
  private static let getWindow: GetWindow? =
    dlsym(UnsafeMutableRawPointer(bitPattern: -2), "_AXUIElementGetWindow").map { unsafeBitCast($0, to: GetWindow.self) }

  /// The accessibility element of a window.
  public static func element(_ window: Seen) -> AXUIElement? {
    let all = Element.app(window.pid).elements(kAXWindowsAttribute)
    if let getWindow {
      return all.first { one in
        var id: CGWindowID = 0
        return getWindow(one.ref, &id) == .success && id == window.id
      }?.ref
    }
    let title = entry(window.id)?.title ?? ""
    let same = all.filter { $0.frame?.integral == window.frame.integral && (title.isEmpty || $0.get(kAXTitleAttribute) == title) }
    return same.count == 1 ? same[0].ref : nil
  }

  // MARK: - Pure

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

  /// A window that hides what is behind it.
  private static func covers(_ entry: Entry, without layers: Set<CGWindowID>) -> Bool {
    entry.layer == 0 && entry.alpha >= 1 && !layers.contains(entry.id)
  }

  /// Whether one window in front holds all of this one. A Chromium stops drawing a window of its own in that state,
  /// and macOS tells every app so when the window in front is opaque: the page isn't drawn again, and every picture
  /// of it is the old one. Chromium's own check goes by the frame of one window, as this does (its
  /// window_occlusion_checker_mac.mm). `entries` are front to back.
  static func covered(_ id: CGWindowID, in entries: [Entry], without layers: Set<CGWindowID>) -> Bool {
    guard let at = entries.firstIndex(where: { $0.id == id }) else { return false }
    return entries[..<at].contains { covers($0, without: layers) && $0.frame.contains(entries[at].frame) }
  }

  /// Where a window can stand so that none of `others` holds all of it: `step` points out of them to the right, to
  /// the left or below, on its display if that can be, or else over the display's right or bottom edge, where
  /// Chromium's check still takes it for uncovered. Nil if it is in none of them now, or if no such place is found.
  static func peeking(_ frame: CGRect, from others: [CGRect], on display: CGRect, by step: CGFloat = 8) -> CGRect? {
    let around = others.filter { $0.contains(frame) }
    guard let right = around.map(\.maxX).max(), let left = around.map(\.minX).min(), let bottom = around.map(\.maxY).max() else { return nil }
    let places = [
      frame.offsetBy(dx: right - frame.maxX + step, dy: 0), frame.offsetBy(dx: left - frame.minX - step, dy: 0),
      frame.offsetBy(dx: 0, dy: bottom - frame.maxY + step),
    ].filter { place in !others.contains { $0.contains(place) } }
    return places.first(where: display.contains) ?? places.first { $0.minX >= display.minX }
  }

  /// The Mac's own prompts, by the process that draws them: Touch ID and the Mac's password, passkeys, and the alerts
  /// that ask for a permission or a yes. Their windows belong to none of the person's apps.
  static let prompts: Set<String> = [
    "com.apple.LocalAuthentication.UIAgent", "com.apple.LocalAuthenticationRemoteService", "com.apple.SecurityAgent",
    "com.apple.AuthenticationServicesCore.AuthenticationServicesAgent", "com.apple.UserNotificationCenter", "com.apple.coreservices.uiagent",
  ]
  private static let promptNames: Set<String> = ["coreautha", "SecurityAgent", "AuthenticationServicesAgent", "UserNotificationCenter", "CoreServicesUIAgent"]

  /// The windows that lie over one and belong with it, front to back: those of the same process that are no window
  /// of their own (a sheet, a bubble, a menu, a dialog), and the Mac's own prompts. Another app's window that only
  /// overlaps is never one, nor is another ordinary window of the same app: that may be the person's own, or another
  /// job's. `standard`: the same process's ordinary windows, or nil where the app can't be asked, and then nothing of
  /// that process counts. `entries` are front to back.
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
      guard app?.regular != true, prompts.contains(app?.bundle ?? "") || app == nil && promptNames.contains(entry.owner) else { return nil }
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

  // MARK: - Asking the Mac

  static func isBrowser(_ pid: pid_t) -> Bool {
    Cleans.has(pid) || Running.app(pid)?.bundleURL.flatMap { Bundle(url: $0)?.infoDictionary }.map(opensWeb) ?? false
  }

  /// What lies over a window and belongs with it, front to back.
  static func over(_ seen: Seen) -> [(entry: Entry, system: Bool)] {
    let entries = onScreen()
    return over(seen.id, in: entries, apps: apps(of: entries), own: getpid(), without: layers.withLock { $0 }, standard: standard)
  }

  /// The numbers of a process's ordinary windows, as the app itself names them. Nil if it doesn't answer, or if their
  /// numbers can't be had.
  private static func standard(_ pid: pid_t) -> Set<CGWindowID>? {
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

  /// The number of the window an element is, or is in.
  static func number(of element: Element) -> CGWindowID? {
    var id: CGWindowID = 0
    guard let getWindow, getWindow(element.ref, &id) == .success, id != 0 else { return nil }
    return id
  }

  /// A window over another as the service is told of it: whose it is, what it is called, where it lies in the window
  /// under it, and the words in it where its app lets them be read. The Mac's own prompts let nothing be read.
  static func describe(_ over: (entry: Entry, system: Bool), in seen: Seen) -> Over {
    let entry = over.entry
    let name = app(entry.pid)?.name ?? entry.owner
    var words: [String] = [], title = entry.title
    if !over.system {
      var hit: AXUIElement?
      AXUIElementCopyElementAtPosition(Element.app(entry.pid).ref, Float(entry.frame.midX), Float(entry.frame.midY), &hit)
      // Up to its window, which must be this one: the app answers with whatever it takes to be in front there.
      var top = hit.map(Element.init), depth = 0
      while let parent = top?.element(kAXParentAttribute), top?.role != kAXWindowRole, depth < Tree.deepest { top = parent; depth += 1 }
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
    if over.system { one.system = true }
    return one
  }

  /// For one look at the whole screen: where the windows are that must not show (those named, and Pact's own), and
  /// what is on the screen, front to back: the ordinary windows and the Mac's own prompts, never one that isn't shown.
  static func onWholeScreen(black: Set<CGWindowID>) -> (black: [CGRect], front: [ScreenSight.Front]) {
    let entries = onScreen(), apps = apps(of: entries), layers = layers.withLock { $0 }
    var hidden: [CGRect] = [], front: [ScreenSight.Front] = []
    for entry in entries where entry.alpha > 0 && !layers.contains(entry.id) {
      let app = apps[entry.pid]
      if black.contains(entry.id) || entry.pid == getpid() || app?.bundle == pact { hidden.append(entry.frame); continue }
      let prompt = app?.regular != true && (prompts.contains(app?.bundle ?? "") || app == nil && promptNames.contains(entry.owner))
      guard prompt || entry.layer == 0 && app?.regular == true && entry.frame.width >= 80 && entry.frame.height >= 80, front.count < 20 else { continue }
      front.append(ScreenSight.Front(app: app?.name ?? entry.owner, title: String(entry.title.prefix(200))))
    }
    return (hidden, front)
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
  private static func onScreen() -> [Entry] { entries([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) }
  /// Nil unless the window is on the screen now.
  private static func entry(_ id: CGWindowID) -> Entry? { onScreen().first { $0.id == id } }

  private static func describe(_ entry: Entry, _ app: App, front: Bool, covered: Bool) -> Window {
    let seen = Seen(id: entry.id, pid: entry.pid, bundle: app.bundle, frame: entry.frame)
    let element = element(seen).map(Element.init)
    var window = Window(id: Int(entry.id), app: app.name, bundle: app.bundle, title: element?.get(kAXTitleAttribute) ?? entry.title,
                        frame: Frame(x: entry.frame.minX, y: entry.frame.minY, w: entry.frame.width, h: entry.frame.height), front: front)
    if covered { window.covered = true }
    if isBrowser(entry.pid), let page = element?.webAreas().first, let address: URL = page.get(kAXURLAttribute) {
      window.url = clean(address.absoluteString)
    }
    return window
  }
}
