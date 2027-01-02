// "Stop everything" goes by a line of the app's own, because WebKit slows a page that is hidden.
import Foundation
import Synchronization

struct OwnLine: Sendable {
  private let url: URL
  private let secret: String
  private let life: Life?

  init(address: URL, secret: String, life: Life? = nil) {
    self.life = life
    var parts = URLComponents(url: address, resolvingAgainstBaseURL: false)!
    parts.scheme = "ws"
    parts.path = "/line"
    parts.fragment = nil
    (url, self.secret) = (parts.url!, secret)
  }

  /// The secret is said on this line, so it must never go by a proxy.
  static var configuration: URLSessionConfiguration {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.connectionProxyDictionary = [:]
    return configuration
  }

  func stopEverything() async -> Bool { await ask("pause", ["on": true]) }

  func jobRuns() async -> Bool? {
    await view("now").map(Self.busy)
  }

  func view(_ name: String) async -> (any Sendable)? {
    await talk(#"{"watch":{"\#(name)":0}}"#) { said in
      said["view"] as? String == name ? said["all"].map { $0 as AnyObject } : nil
    }
  }

  static func busy(_ now: Any) -> Bool {
    let jobs = (now as? [String: Any])?["jobs"] as? [[String: Any]] ?? []
    return jobs.contains { !["done", "stopped", "failed"].contains($0["state"] as? String ?? "") }
  }

  func steps() -> AsyncStream<String> {
    let (steps, tell) = AsyncStream<String>.makeStream()
    let task = Task {
      _ = await talk(#"{"watch":{"me":0}}"#, within: nil) { said -> Bool? in
        if let step = Self.step(in: said) { tell.yield(step) }
        return nil
      }
      tell.finish()
    }
    tell.onTermination = { _ in task.cancel() }
    return steps
  }

  func calls() -> AsyncStream<Bool?> {
    let (calls, tell) = AsyncStream<Bool?>.makeStream()
    let task = Task {
      let last = Mutex<Bool?>(nil)
      _ = await talk(#"{"watch":{"call":0}}"#, within: nil) { said -> Bool? in
        guard said["view"] as? String == "call" else { return nil }
        let muted = last.withLock { now -> Bool? in
          now = Self.muted(in: said, was: now)
          return now
        }
        tell.yield(muted)
        return nil
      }
      tell.finish()
    }
    tell.onTermination = { _ in task.cancel() }
    return calls
  }

  func guests() -> AsyncStream<[Guest]> { following("friends", Self.guests) }
  func news() -> AsyncStream<[Notice]> { following("macNews", Self.notices) }
  /// Nil: nothing is asked. False: it waits for the person's answer. True: they said yes, so Pact closes.
  func closings() -> AsyncStream<Bool?> { following("closing", Self.closing) }
  func floats() -> AsyncStream<Bool> { following("settings") { ($0 as? [String: Any]).map { $0["floating"] as? Bool != false } ?? false } }
  func own() -> AsyncStream<Own> { following("me") { Own(in: $0) } }

  struct Own: Sendable, Equatable {
    var ready = false, paused = false
    init() {}
    init(in view: Any?) {
      let me = view as? [String: Any]
      (ready, paused) = (me?["setUp"] as? String == "done", me?["paused"] as? Bool == true)
    }
  }

  private func following<T: Sendable>(_ view: String, _ read: @escaping @Sendable (Any?) -> T) -> AsyncStream<T> {
    let (stream, tell) = AsyncStream<T>.makeStream()
    let task = Task {
      let last = Mutex<Seen>(Seen(nil))
      _ = await talk(#"{"watch":{"\#(view)":0}}"#, within: nil) { said -> Bool? in
        guard said["view"] as? String == view else { return nil }
        tell.yield(last.withLock { seen in
          seen = Seen(Self.applied(said, to: seen.value))
          return read(seen.value)
        })
        return nil
      }
      tell.finish()
    }
    tell.onTermination = { _ in task.cancel() }
    return stream
  }

  static func notices(in view: Any?) -> [Notice] {
    ((view as? [String: Any])?["list"] as? [Any] ?? []).compactMap(Notice.init)
  }

  static func closing(in view: Any?) -> Bool? {
    (view as? [String: Any]).map { $0["go"] as? Bool == true }
  }

  func askToClose() async -> Bool {
    await talk(#"{"id":1,"do":"closing","with":{"ask":"quit"}}"#) { said in
      said["id"] as? Int == 1 ? (said["got"] as? [String: Any])?["why"] as? String == "update" : nil
    } == true
  }

  struct Guest: Sendable, Equatable { let id: String; let line: String }
  private struct Seen: @unchecked Sendable { let value: Any?; init(_ value: Any?) { self.value = value } }

  static func guests(in view: Any?) -> [Guest] {
    let list = (view as? [String: Any])?["list"] as? [[String: Any]] ?? []
    return list.compactMap { one in
      guard let id = one["id"] as? String, let name = one["name"] as? String else { return nil }
      return Guest(id: id, line: "\(name) \(one["control"] as? Bool == true ? "is in control" : "is watching")")
    }
  }

  /// A Patch as contract.ts describes it: with a value it is set there, and the place after a list's last one adds to
  /// it. Without one it is taken away, and a list closes up.
  static func applied(_ said: [String: Any], to was: Any?) -> Any? {
    if said.keys.contains("all") { return said["all"] is NSNull ? nil : said["all"] }
    var now = was
    for change in said["set"] as? [[Any]] ?? [] where !change.isEmpty {
      now = put(change.count == 2 ? change[1] : nil, remove: change.count < 2, at: (change[0] as? [Any] ?? [])[...], in: now)
    }
    return now
  }

  private static func put(_ value: Any?, remove: Bool, at path: ArraySlice<Any>, in whole: Any?) -> Any? {
    guard let step = path.first else { return remove ? nil : value }
    let rest = path.dropFirst()
    if let key = step as? String {
      var all = whole as? [String: Any] ?? [:]
      if rest.isEmpty, remove { all[key] = nil } else { all[key] = put(value, remove: remove, at: rest, in: all[key]) }
      return all
    }
    guard let place = step as? Int, place >= 0 else { return whole }
    var list = whole as? [Any] ?? []
    if rest.isEmpty, remove {
      if place < list.count { list.remove(at: place) }
    } else if place < list.count {
      list[place] = put(value, remove: remove, at: rest, in: list[place]) ?? NSNull()
    } else if place == list.count, let added = put(value, remove: remove, at: rest, in: nil) {
      list.append(added)
    }
    return list
  }

  static func muted(in said: [String: Any], was: Bool?) -> Bool? {
    let of = { (call: Any?) -> Bool? in (call as? [String: Any]).map { $0["muted"] as? Bool == true } }
    if said.keys.contains("all") { return of(said["all"]) }
    var now = was
    for change in said["set"] as? [[Any]] ?? [] where !change.isEmpty {
      let path = change[0] as? [Any] ?? []
      if path.isEmpty { now = change.count == 2 ? of(change[1]) : nil }
      else if path.count == 1, path.first as? String == "muted", now != nil { now = change.count == 2 && change[1] as? Bool == true }
    }
    return now
  }

  func ask(_ command: String, _ with: [String: any Sendable]) async -> Bool {
    guard let words = try? JSONSerialization.data(withJSONObject: ["id": 1, "do": command, "with": with]) else { return false }
    return await talk(String(decoding: words, as: UTF8.self)) { said in
      said["id"] as? Int == 1 ? said["ok"] as? Bool == true : nil
    } == true
  }

  static func step(in said: [String: Any]) -> String? {
    guard said["view"] as? String == "me" else { return nil }
    if let all = said["all"] as? [String: Any] { return all["setUp"] as? String }
    var step: String?
    for change in said["set"] as? [[Any]] ?? [] where change.count == 2 {
      let path = change[0] as? [Any] ?? []
      if path.isEmpty { step = (change[1] as? [String: Any])?["setUp"] as? String }
      if path.count == 1, path.first as? String == "setUp" { step = change[1] as? String }
    }
    return step
  }

  private func talk<T: Sendable>(_ words: String, within: Duration? = .seconds(1), answer: @escaping @Sendable ([String: Any]) -> T?) async -> T? {
    let session = URLSession(configuration: Self.configuration)
    defer { session.invalidateAndCancel() }
    let task = session.webSocketTask(with: url)
    task.maximumMessageSize = 32 * 1024 * 1024
    let late = Task {
      guard let within else { return }
      try await Task.sleep(for: within)
      task.cancel()
    }
    defer { late.cancel() }
    if life?.isOver == true { return nil } // the port may be somebody else's by now
    task.resume()
    return await withTaskCancellationHandler {
      do {
      let hello = try JSONEncoder().encode(["hello": ["code": secret]])
      try await task.send(.string(String(decoding: hello, as: UTF8.self)))
      var welcome = false
      while true {
        guard case .string(let text) = try await task.receive(),
              let said = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { continue }
        if !welcome, said["welcome"] != nil {
          welcome = true
          try await task.send(.string(words))
        } else if let found = answer(said) {
          return found
        }
      }
      } catch { return nil }
    } onCancel: {
      task.cancel()
    }
  }
}
