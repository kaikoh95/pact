// What is painted black in a picture of the whole screen for the AI, or for somebody the person shows it to. A window is
// shown only when Pact could read where its private fields are; whatever it could not read in time is black.
import CoreGraphics
import Foundation

enum Shade {
  enum Kind: Equatable {
    /// Pact's own layer: left out of the capture itself.
    case skip
    case black
    /// An ordinary window: shown once its private fields are known, black otherwise.
    case read
    /// A menu, a bubble or a small window of an app: as its app's ordinary windows are.
    case part
    /// A prompt of the Mac itself: shown whole or black whole.
    case prompt
    case shown
  }

  /// How far a window in front is trusted to hide what is behind it: its corners are round.
  static let corner = 12.0

  static func kind(_ entry: Windows.Entry, app: Windows.App?, listed: Bool, own: pid_t, layers: Set<CGWindowID>, black: Set<CGWindowID>, on screen: CGRect) -> Kind {
    if entry.alpha <= 0 || !entry.frame.intersects(screen) || layers.contains(entry.id) { return .skip }
    if black.contains(entry.id) { return .black }
    if entry.pid == own || app?.bundle == Windows.pact { return .black }
    // The Mac's own: its Dock and menu bar are shown, and a prompt of it only where nothing in it is private.
    if let prompt = Windows.prompt(app?.bundle, owner: entry.owner) { return prompt == .plain ? .prompt : .black }
    guard let app, app.regular else { return .shown }
    return listed ? .read : .part
  }

  /// `planned` is front to back. `fields` holds the private fields, on the screen, of each window that could be read.
  static func black(_ planned: [(entry: Windows.Entry, kind: Kind)], fields: [CGWindowID: [CGRect]]) -> [CGRect] {
    var dark: Set<pid_t> = []
    for one in planned where one.kind == .black || one.kind == .read && fields[one.entry.id] == nil { dark.insert(one.entry.pid) }
    var out: [CGRect] = [], cover: [CGRect] = []
    for (entry, kind) in planned {
      switch kind {
      case .skip, .shown: continue
      case .part where !dark.contains(entry.pid): continue
      case .read where fields[entry.id] != nil:
        for field in fields[entry.id]! { out += pieces(of: field.insetBy(dx: -4, dy: -4), without: cover) }
        if entry.layer == 0, entry.alpha >= 1 { cover.append(entry.frame.insetBy(dx: corner, dy: corner)) }
      // These float above layer 0.
      case .prompt where fields[entry.id] != nil:
        if entry.alpha >= 1 { cover.append(entry.frame.insetBy(dx: corner, dy: corner)) }
      default: out += pieces(of: entry.frame, without: cover)
      }
    }
    return out
  }

  /// The parts of `rect` that none of `front` lies over.
  static func pieces(of rect: CGRect, without front: [CGRect]) -> [CGRect] {
    var left = [rect]
    for cut in front {
      left = left.flatMap { one -> [CGRect] in
        let shared = one.intersection(cut)
        guard !shared.isNull, shared.width > 0, shared.height > 0 else { return [one] }
        return [
          CGRect(x: one.minX, y: one.minY, width: one.width, height: shared.minY - one.minY),
          CGRect(x: one.minX, y: shared.maxY, width: one.width, height: one.maxY - shared.maxY),
          CGRect(x: one.minX, y: shared.minY, width: shared.minX - one.minX, height: shared.height),
          CGRect(x: shared.maxX, y: shared.minY, width: one.maxX - shared.maxX, height: shared.height),
        ].filter { $0.width > 0 && $0.height > 0 }
      }
    }
    return left
  }

  struct Read: Sendable {
    var black: [CGRect]
    /// Front to back, with what was read of each ordinary window that could be.
    var windows: [CGWindowID: (seen: Seen, nodes: [Node], controls: [Named])]
    var cover: [CGWindowID: [CGRect]]
  }

  /// Every ordinary window on the screen is read at once, each within `limit`.
  static func read(on screen: CGRect, black: Set<CGWindowID>, off: Off = Off([]), hidden: Private, within limit: Duration) async -> Read {
    let entries = Windows.everything(), apps = Windows.apps(of: entries), own = getpid()
    let listed = Set(Windows.listed(entries, apps: apps, own: own, bundle: nil).map(\.id)), layers = Windows.layer()
    let black = black.union(entries.filter { off.has(app: apps[$0.pid]?.bundle ?? "", site: nil) }.map(\.id))
    let planned = entries.map { ($0, kind($0, app: apps[$0.pid], listed: listed.contains($0.id), own: own, layers: layers, black: black, on: screen)) }
    typealias Got = (seen: Seen, nodes: [Node], controls: [Named])
    var windows: [CGWindowID: Got] = [:]
    await withTaskGroup(of: (CGWindowID, Got?).self) { group in
      for (entry, kind) in planned where kind == .read || kind == .prompt {
        let seen = Seen(id: entry.id, pid: entry.pid, bundle: apps[entry.pid]?.bundle ?? "", frame: entry.frame)
        group.addTask {
          if kind == .prompt { return (seen.id, await Windows.cleared(seen, hidden: hidden, within: limit).map { (seen, $0, []) }) }
          let got = await within(limit) { () -> Got? in
            guard !off.shows(seen), let nodes = try? await Tree.read(seen, all: false) else { return nil }
            return (seen, nodes, Naming.controls(nodes, in: seen.frame, all: false))
          }
          if let got = got ?? nil { return (seen.id, got) }
          let panel = await within(limit) { !off.shows(seen) && Windows.element(seen).map(Element.init).map(Windows.isFilePanel) == true }
          return (seen.id, panel == true ? (seen, [], []) : nil)
        }
      }
      for await (id, got) in group { windows[id] = got }
    }
    let fields = windows.mapValues { got in
      got.controls.filter(hidden.hides).map { CGRect(x: got.seen.frame.minX + $0.control.at.x, y: got.seen.frame.minY + $0.control.at.y, width: $0.control.at.w, height: $0.control.at.h) }
    }
    var cover: [CGWindowID: [CGRect]] = [:], above: [CGRect] = []
    for (entry, kind) in planned where kind == .read || kind == .prompt {
      // No number is drawn over a prompt, shown or not.
      if kind == .prompt { above.append(entry.frame); continue }
      cover[entry.id] = above
      if windows[entry.id] != nil, entry.layer == 0, entry.alpha >= 1 { above.append(entry.frame) }
    }
    return Read(black: Self.black(planned, fields: fields), windows: windows, cover: cover)
  }
}
