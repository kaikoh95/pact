// The places its person switched off, which nobody they let in is shown. By the rule of isAt in engine/src/gate.ts.
import ApplicationServices
import Foundation

struct Off: Sendable, Equatable {
  private let names: [String]

  init(_ names: [String]) { self.names = names.map(Self.host).filter { !$0.isEmpty } }

  static func host(_ name: String) -> String {
    var host = name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    host.replace(#/^[a-z]+:\/\//#, with: "")
    host.replace(#/\/.*$/#, with: "")
    host.replace(#/\.+$/#, with: "")
    host.replace(#/^www\./#, with: "")
    return host
  }

  func has(app: String, site: String?) -> Bool {
    let app = app.lowercased(), site = site.map(Self.host) ?? ""
    return names.contains { app == $0 || site == $0 || site.hasSuffix(".\($0)") }
  }

  /// A browser whose address can't be read may be anywhere, so it counts as being at one.
  func shows(_ seen: Seen) -> Bool {
    guard !names.isEmpty, Windows.isBrowser(seen.pid) else { return false }
    let page = Windows.element(seen).map(Element.init)?.webAreas().first
    guard let address: URL = page?.get(kAXURLAttribute) else { return true }
    return has(app: seen.bundle, site: address.host())
  }
}
