// A line of the app's own to the service, beside the pages'. "Stop everything" is native and goes this way, because
// WebKit slows a page that is hidden. So does the question whether a job is running.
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

  /// True once the service says that it has paused.
  func stopEverything() async -> Bool { await ask("pause", ["on": true]) }

  /// Nil if the service doesn't say.
  func jobRuns() async -> Bool? {
    await view("now").map(Self.busy)
  }

  /// What one of the service's views shows now, or nil if it doesn't say.
  func view(_ name: String) async -> (any Sendable)? {
    await talk(#"{"watch":{"\#(name)":0}}"#) { said in
      said["view"] as? String == name ? said["all"].map { $0 as AnyObject } : nil
    }
  }

  /// A job runs from the moment it starts until it is done, stopped or failed.
  static func busy(_ now: Any) -> Bool {
    let jobs = (now as? [String: Any])?["jobs"] as? [[String: Any]] ?? []
    return jobs.contains { !["done", "stopped", "failed"].contains($0["state"] as? String ?? "") }
  }

  /// Where set-up is, now and after every change, for as long as the line lasts.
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

  /// The call that is on, now and after every change: whether it is muted, or nil for none.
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

  /// Who the person has let into a job, now and after every change: each one's id and the line the pages show for them.
  func guests() -> AsyncStream<[Guest]> {
    let (guests, tell) = AsyncStream<[Guest]>.makeStream()
    let task = Task {
      let last = Mutex<Seen>(Seen(nil))
      _ = await talk(#"{"watch":{"friends":0}}"#, within: nil) { said -> Bool? in
        guard said["view"] as? String == "friends" else { return nil }
        let now = last.withLock { seen -> [Guest] in
          seen = Seen(Self.applied(said, to: seen.value))
          return Self.guests(in: seen.value)
        }
        tell.yield(now)
        return nil
      }
      tell.finish()
    }
    tell.onTermination = { _ in task.cancel() }
    return guests
  }

  /// What is asked before Pact closes under a job that runs, now and after every change. Nil: nothing is asked.
  /// False: it waits for the person's answer, here or in a browser of their own. True: they said yes, so Pact closes.
  func closings() -> AsyncStream<Bool?> {
    let (closings, tell) = AsyncStream<Bool?>.makeStream()
    let task = Task {
      let last = Mutex<Seen>(Seen(nil))
      _ = await talk(#"{"watch":{"closing":0}}"#, within: nil) { said -> Bool? in
        guard said["view"] as? String == "closing" else { return nil }
        let now = last.withLock { seen -> Bool? in
          seen = Seen(Self.applied(said, to: seen.value))
          return Self.closing(in: seen.value)
        }
        tell.yield(now)
        return nil
      }
      tell.finish()
    }
    tell.onTermination = { _ in task.cancel() }
    return closings
  }

  /// The Mac's own notices of the last minute, now and after every change.
  func news() -> AsyncStream<[Notice]> {
    let (news, tell) = AsyncStream<[Notice]>.makeStream()
    let task = Task {
      let last = Mutex<Seen>(Seen(nil))
      _ = await talk(#"{"watch":{"macNews":0}}"#, within: nil) { said -> Bool? in
        guard said["view"] as? String == "macNews" else { return nil }
        let now = last.withLock { seen -> [Notice] in
          seen = Seen(Self.applied(said, to: seen.value))
          return Self.notices(in: seen.value)
        }
        tell.yield(now)
        return nil
      }
      tell.finish()
    }
    tell.onTermination = { _ in task.cancel() }
    return news
  }

  static func notices(in view: Any?) -> [Notice] {
    ((view as? [String: Any])?["list"] as? [Any] ?? []).compactMap(Notice.init)
  }

  /// The view `closing`: nil for no question, else whether the person has said yes.
  static func closing(in view: Any?) -> Bool? {
    (view as? [String: Any]).map { $0["go"] as? Bool == true }
  }

  /// Says that Pact was told to quit under a job that runs, so the person's own browsers ask too. True: an update waits.
  func askToClose() async -> Bool {
    await talk(#"{"id":1,"do":"closing","with":{"ask":"quit"}}"#) { said in
      said["id"] as? Int == 1 ? (said["got"] as? [String: Any])?["why"] as? String == "update" : nil
    } == true
  }

  struct Guest: Sendable, Equatable { let id: String; let line: String }
  /// A view as it was last told, which only its own lock ever touches.
  private struct Seen: @unchecked Sendable { let value: Any?; init(_ value: Any?) { self.value = value } }

  /// The lines for the view `friends`: "Ben is watching" or "Ben is in control".
  static func guests(in view: Any?) -> [Guest] {
    let list = (view as? [String: Any])?["list"] as? [[String: Any]] ?? []
    return list.compactMap { one in
      guard let id = one["id"] as? String, let name = one["name"] as? String else { return nil }
      return Guest(id: id, line: "\(name) \(one["control"] as? Bool == true ? "is in control" : "is watching")")
    }
  }

  /// A view after a message that says it whole or says what changed, as contract.ts describes a Patch: with a value it is
  /// set there, and the place after a list's last one adds to it. Without one it is taken away, and a list closes up.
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

  /// Whether the call is muted, after a message that says the view `call` whole or says what changed. Nil: no call is on.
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

  /// True once the service says that it has done it.
  func ask(_ command: String, _ with: [String: any Sendable]) async -> Bool {
    guard let words = try? JSONSerialization.data(withJSONObject: ["id": 1, "do": command, "with": with]) else { return false }
    return await talk(String(decoding: words, as: UTF8.self)) { said in
      said["id"] as? Int == 1 ? said["ok"] as? Bool == true : nil
    } == true
  }

  /// `setUp` of the view `me`, from a message that says it whole or says what changed.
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

  /// Says hello and then `words`, and reads until `answer` finds what it waits for. `within` nil: for as long as it takes.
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
