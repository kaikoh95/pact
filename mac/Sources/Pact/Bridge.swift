// What the pages and the app tell each other: ToApp and FromApp of pages/src/bridge.ts.
import Foundation
import Hand

enum PageKind { case window, stage }

enum ToApp: Equatable {
  case areas([Frame]), at(String), drag, folder, go(String), typing(Bool)

  /// Nil for anything that isn't exactly one of these.
  init?(_ body: Any) {
    guard let message = body as? [String: Any], let (name, value) = message.first, message.count == 1 else { return nil }
    switch name {
    case "areas":
      guard let list = value as? [[Double]], list.count <= 200, list.allSatisfy({ $0.count == 4 && $0.allSatisfy(\.isFinite) }) else { return nil }
      self = .areas(list.map { Frame(x: $0[0], y: $0[1], w: $0[2], h: $0[3]) })
    case "at":
      guard let address = value as? String, Self.isOurs(address) else { return nil }
      self = .at(address)
    case "drag" where value as? Bool == true: self = .drag
    case "folder" where value as? Bool == true: self = .folder
    case "go":
      guard let address = value as? String, Self.isOurs(address) else { return nil }
      self = .go(address)
    case "typing":
      guard let on = value as? Bool else { return nil }
      self = .typing(on)
    default: return nil
    }
  }

  /// An address in Pact's own window: it starts with one slash, so it can't name another place.
  static func isOurs(_ address: String) -> Bool {
    address.first == "/" && !address.dropFirst().hasPrefix("/") && !address.contains("\\")
      && !address.unicodeScalars.contains { $0.value < 0x20 || $0.value == 0x7f }
  }

  func allowed(from page: PageKind) -> Bool {
    switch self {
    case .at, .drag, .folder: page == .window
    case .areas, .go, .typing: page == .stage
    }
  }
}

enum CallAsk: String { case mute, end }

enum FromApp {
  case pointer(CGPoint?), clicked(Clicked), go(String)
  case call(CallAsk) // the window: what the menu bar asks of the call that is on in it
  case folder(String?) // the window: the folder the person chose. Nil: none

  var detail: [String: Any] {
    switch self {
    case .pointer(let at): ["pointer": at.map { [Double($0.x), Double($0.y)] as Any } ?? NSNull()]
    case .clicked(let place): ["clicked": place.rawValue]
    case .go(let address): ["go": address]
    case .call(let ask): ["call": ask.rawValue]
    case .folder(let path): ["folder": path as Any? ?? NSNull()]
    }
  }
}
