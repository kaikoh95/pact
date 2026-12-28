// Which window a point of the screen belongs to, and whether what Pact is about to post will reach the window an act
// names. The window server says which window a press at a point would hit; the rest is decided here.
import AppKit
import ApplicationServices
import Carbon.HIToolbox

enum Desk {
  /// `entries` are front to back and of every layer. `ordinary` gives an app's standard windows, or nil when it can't say.
  static func under(hit: CGWindowID?, in entries: [Windows.Entry], apps: [pid_t: Windows.App], own: pid_t, layers: Set<CGWindowID>,
                    ordinary: (pid_t) -> Set<CGWindowID>?) -> Under {
    guard let hit, let at = entries.firstIndex(where: { $0.id == hit }) else { return Under(window: nil) }
    let entry = entries[at], app = apps[entry.pid]
    if layers.contains(hit) || entry.pid == own || app?.bundle == Windows.pact { return Under(window: nil, own: true) }
    if let prompt = Windows.prompt(app?.bundle, owner: entry.owner) { return Under(window: prompt == .plain ? Int(hit) : nil, system: true) }
    guard let app, app.regular else { return Under(window: nil, system: true) }
    let listed = Set(Windows.listed(entries, apps: apps, own: own, bundle: nil).map(\.id))
    let standard = ordinary(entry.pid)
    func stands(_ id: CGWindowID) -> Bool { listed.contains(id) && standard?.contains(id) != false }
    if stands(hit) { return Under(window: Int(hit)) }
    // A menu, a sheet or a bubble belongs to the window of its app that it lies over.
    let behind = entries[(at + 1)...].first { $0.pid == entry.pid && stands($0.id) }
    if let window = behind?.id ?? (listed.contains(hit) ? hit : entries.first { $0.pid == entry.pid && stands($0.id) }?.id) {
      return Under(window: Int(window))
    }
    return Under(window: nil, system: true)
  }

  /// For the tap, which can't ask the window server: Pact's own layer where it takes the pointer, or a window of Pact
  /// with no ordinary window in front of it there.
  static func own(at point: CGPoint, in entries: [Windows.Entry], apps: [pid_t: Windows.App], own: pid_t, layers: Set<CGWindowID>, areas: [CGRect]) -> Bool {
    if areas.contains(where: { $0.contains(point) }) { return true }
    for entry in entries where entry.alpha > 0 && !layers.contains(entry.id) && entry.frame.contains(point) {
      if entry.pid == own || apps[entry.pid]?.bundle == Windows.pact { return true }
      if entry.layer == 0 { return false }
    }
    return false
  }

  enum Reach: Equatable { case reaches, prompt, other }

  /// The pointer reaches the window named when the press would hit it, or something of its app's that lies over it.
  static func pointer(named: CGWindowID, hit: CGWindowID?, over: [(id: CGWindowID, system: Bool)], under: Under) -> Reach {
    if hit == named { return .reaches }
    if let above = over.first(where: { $0.id == hit }) { return above.system ? .prompt : .reaches }
    return under.own != true && under.system != true && under.window == Int(named) ? .reaches : .other
  }

  /// Keys reach the window named when its app is in front, the app's focus is in that window, and Pact's own layer
  /// hasn't taken the keyboard.
  static func keys(front: pid_t, pid: pid_t, focused: Bool, layerHasKeyboard: Bool) -> Bool {
    front == pid && focused && !layerHasKeyboard
  }
}

extension Desk {
  @MainActor private static func top(at point: CGPoint) -> CGWindowID? {
    let tall = CGDisplayBounds(CGMainDisplayID()).height
    let number = NSWindow.windowNumber(at: NSPoint(x: point.x, y: tall - point.y), belowWindowWithWindowNumber: 0)
    return number > 0 ? CGWindowID(exactly: number) : nil
  }

  static func hit(at point: CGPoint) async -> (hit: CGWindowID?, under: Under) {
    let hit = await top(at: point)
    let entries = Windows.everything()
    return (hit, under(hit: hit, in: entries, apps: Windows.apps(of: entries), own: getpid(), layers: Windows.layer(), ordinary: Windows.standard))
  }

  static func under(_ ask: Ask.Under) async throws -> Under {
    guard ask.at.count == 2 else { throw Sorry("That isn't a place on the screen.") }
    return await hit(at: CGPoint(x: ask.at[0], y: ask.at[1])).under
  }

  static func reach(_ named: Seen, at point: CGPoint) async -> Reach {
    let found = await hit(at: point)
    return pointer(named: named.id, hit: found.hit, over: Windows.over(named).map { ($0.entry.id, $0.system) }, under: found.under)
  }

  static func hasKeys(_ window: Seen) -> Bool {
    keys(front: Front.pid(), pid: window.pid, focused: Acts.isFocused(window), layerHasKeyboard: Person.layerHasKeyboard)
  }

  static var secure: Bool { IsSecureEventInputEnabled() }
}

extension Acts {
  /// Asked with the pointer where it will press, at the moment of pressing.
  static func reaches(_ named: Seen, at point: CGPoint) async throws {
    try Mine.pass()
    switch await Desk.reach(named, at: point) {
    case .reaches: return
    case .prompt: throw Refused.no(.not(.secret))
    case .other: throw Refused.no(.not(.gone))
    }
  }
}
