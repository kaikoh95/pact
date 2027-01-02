// ToApp and FromApp of pages/src/bridge.ts.
import Foundation
import Hand

enum PageKind { case window, stage }

enum ToApp: Equatable {
  case areas([Frame]), at(String), drag, folder, go(String), typing(Bool), open(Bool), call(String?)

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
    case "open":
      guard let on = value as? Bool else { return nil }
      self = .open(on)
    case "call" where value as? Bool == true: self = .call(nil)
    case "call":
      guard let job = value as? String, !job.isEmpty, job.count <= 200 else { return nil }
      self = .call(job)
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
    case .areas, .go, .typing, .open, .call: page == .stage
    }
  }
}

enum CallAsk: String { case start, mute, end }

enum FromApp {
  case pointer(CGPoint?), clicked(Clicked), go(String), summon(Bool)
  case call(CallAsk, job: String? = nil)
  case folder(String?)

  var detail: [String: Any] {
    switch self {
    case .pointer(let at): ["pointer": at.map { [Double($0.x), Double($0.y)] as Any } ?? NSNull()]
    case .clicked(let place): ["clicked": place.rawValue]
    case .go(let address): ["go": address]
    case .summon(let open): ["summon": open]
    case .call(let ask, let job): job.map { ["call": ask.rawValue, "job": $0] } ?? ["call": ask.rawValue]
    case .folder(let path): ["folder": path as Any? ?? NSNull()]
    }
  }
}
