// Asking the hands the way the service does, about one of our own windows.
import Foundation
import Testing
@testable import Bench
@testable import Hand

struct Asking {
  let stage: Stage
  let hands = Hands(say: { _ in })
  private(set) var sight: Sight?

  init(_ stage: Stage) { self.stage = stage }

  private func got<T>(_ does: String, _ with: [String: Any], as: T.Type) async throws -> T {
    var with = with
    with["window"] = stage.id
    let line = try JSONSerialization.data(withJSONObject: ["id": 1, "do": does, "with": with])
    let answer = try await hands.answer(Request.read(line).1)
    return try #require(answer as? T)
  }

  /// All of the page, so that what has to be scrolled to has a mark too.
  @discardableResult mutating func see(all: Bool = true) async throws -> Sight {
    let sight = try await got("see", ["blank": [String](), "settle": 0, "all": all], as: Sight.self)
    self.sight = sight
    return sight
  }

  func control(_ name: String) throws -> Control {
    try #require(sight?.controls.first { $0.name == name }, "no control named \(name)")
  }

  func act(_ does: String, _ name: String? = nil, _ with: [String: Any] = [:]) async throws -> Did {
    try Presence.check() // before every group of events
    var with = with
    if let name { with["mark"] = try control(name).mark }
    return try await got(does, with, as: Did.self)
  }

  /// What the page logged, once it has had time to.
  func events() async throws -> [[String: Any]] {
    try await Task.sleep(for: .milliseconds(300))
    return try await stage.server.events(stage.me)
  }
  func count(_ type: String, _ id: String, in events: [[String: Any]]) -> Int {
    events.filter { $0["type"] as? String == type && $0["id"] as? String == id && $0["trusted"] as? Bool == true }.count
  }
  func value(_ id: String, in events: [[String: Any]]) -> String? {
    events.last { $0["id"] as? String == id && $0["type"] as? String == "input" }?["value"] as? String
  }
}
