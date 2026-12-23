// A line of the app's own to the service, beside the pages'. "Stop everything" is native and goes this way, because
// WebKit slows a page that is hidden. So does the question whether a job is running.
import Foundation

struct OwnLine: Sendable {
  private let url: URL
  private let secret: String

  init(address: URL, secret: String) {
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
  func stopEverything() async -> Bool {
    await talk(#"{"id":1,"do":"pause","with":{"on":true}}"#) { said in
      said["id"] as? Int == 1 ? said["ok"] as? Bool == true : nil
    } == true
  }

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

  /// Says hello and then `words`, and reads until `answer` finds what it waits for. All of it within a second.
  private func talk<T: Sendable>(_ words: String, answer: @escaping @Sendable ([String: Any]) -> T?) async -> T? {
    let session = URLSession(configuration: Self.configuration)
    defer { session.invalidateAndCancel() }
    let task = session.webSocketTask(with: url)
    task.maximumMessageSize = 32 * 1024 * 1024
    let late = Task {
      try await Task.sleep(for: .seconds(1))
      task.cancel()
    }
    defer { late.cancel() }
    task.resume()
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
  }
}
