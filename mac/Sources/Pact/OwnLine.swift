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
