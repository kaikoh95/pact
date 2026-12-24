// The line to the service: says hello, answers each request once, sends news, and comes back after a gap.
import Foundation
import SystemConfiguration

public actor Line {
  /// The wait before each new try, the last one from then on.
  public static let usualDelays: [Duration] = [.zero, .seconds(1), .seconds(2), .seconds(5), .seconds(15)]
  private static let biggest = 32 * 1024 * 1024
  /// A line that lasted this long, or was asked something, worked: the next gap starts from the beginning.
  private static let worked = Duration.seconds(5)

  private let url: URL
  private let secret: String
  private let hands: Hands
  private let delays: [Duration]
  private var socket: URLSessionWebSocketTask? // set once hello is said
  private var asked = Set<Int>()
  private let alive: @Sendable () -> Bool

  /// `while`: whether the service is still there. Its port is anybody's once it has gone, so no new line is made then.
  public init(to: URL, secret: String, hands: Hands, while alive: @escaping @Sendable () -> Bool = { true }) {
    self.init(to: to, secret: secret, hands: hands, delays: Self.usualDelays, while: alive)
  }

  init(to: URL, secret: String, hands: Hands, delays: [Duration], while alive: @escaping @Sendable () -> Bool = { true }) {
    self.alive = alive
    var parts = URLComponents(url: to, resolvingAgainstBaseURL: false)!
    parts.scheme = "ws"
    parts.path = "/hand"
    parts.query = nil
    parts.fragment = nil
    self.url = parts.url!
    self.secret = secret
    self.hands = hands
    self.delays = delays
  }

  /// Never through a proxy: the service is on this Mac, and the secret is in the first message.
  static func configuration() -> URLSessionConfiguration {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.connectionProxyDictionary = [:]
    return configuration
  }

  /// Keeps the line up until the task is cancelled.
  public func run() async {
    let session = URLSession(configuration: Self.configuration())
    defer { session.invalidateAndCancel() }
    var tries = 0
    await hands.onPicture { [weak self] picture in await self?.send(picture: picture) }
    while !Task.isCancelled, alive() {
      let task = session.webSocketTask(with: url)
      task.maximumMessageSize = Self.biggest
      let began = ContinuousClock.now
      let wasAsked = await talk(on: task)
      socket = nil
      task.cancel(with: .goingAway, reason: nil)
      await hands.stopLive()
      await hands.endCleans()
      if wasAsked || ContinuousClock.now - began >= Self.worked { tries = 0 }
      try? await Task.sleep(for: delays[min(tries, delays.count - 1)])
      tries += 1
    }
  }

  public func tell(_ news: Told) async {
    guard let socket, let words = Self.text(news) else { return } // with no line there is nobody to tell
    try? await socket.send(.string(words))
  }

  private func send(picture: Data) async {
    try? await socket?.send(.data(picture))
  }

  /// One life of one connection. True if the service asked anything, which it only does once it has let us in.
  private func talk(on task: URLSessionWebSocketTask) async -> Bool {
    var wasAsked = false
    await withTaskCancellationHandler {
      task.resume()
      do {
        guard alive() else { return }
        try await task.send(.string(Self.text(Hello(secret: secret))!))
        socket = task
        asked = []
        while true {
          let data: Data
          switch try await task.receive() {
          case .string(let words): data = Data(words.utf8)
          case .data(let bytes): data = bytes
          @unknown default: continue
          }
          wasAsked = true
          await heard(data, on: task)
        }
      } catch {} // the line is gone: run() makes another
    } onCancel: {
      task.cancel(with: .goingAway, reason: nil)
    }
    return wasAsked
  }

  private func heard(_ data: Data, on task: URLSessionWebSocketTask) async {
    do {
      let (id, request) = try Request.read(data)
      guard asked.insert(id).inserted else { return }
      // Queued here, in the order heard. What was asked is finished even if this line goes.
      let work = await hands.start(request)
      Task {
        let answer: Answer
        switch await work.result {
        case .success(let got): answer = Answer(id: id, got: got)
        case .failure(let error): answer = Answer(id: id, why: (error as? Sorry)?.words ?? "Your Mac couldn't do that.")
        }
        await self.send(answer, on: task)
      }
    } catch let unread as Unread {
      guard let id = unread.id, asked.insert(id).inserted else { return }
      await send(Answer(id: id, why: "Pact on this Mac didn't understand that."), on: task)
    } catch {}
  }

  private func send(_ answer: Answer, on task: URLSessionWebSocketTask) async {
    guard socket === task else { return } // the service no longer waits for what was asked on an old line
    guard let words = Self.text(answer) ?? Self.text(Answer(id: answer.id, why: "Your Mac couldn't do that.")) else { return }
    try? await task.send(.string(words))
  }

  private static func text(_ value: some Encodable) -> String? {
    let encoder = JSONEncoder()
    encoder.outputFormatting = .withoutEscapingSlashes
    return (try? encoder.encode(value)).map { String(decoding: $0, as: UTF8.self) }
  }
}

private struct Hello: Encodable {
  struct Who: Encodable { let secret, mac, system: String }
  let hello: Who
  init(secret: String) {
    let version = ProcessInfo.processInfo.operatingSystemVersion
    let name = SCDynamicStoreCopyComputerName(nil, nil) as String? ?? "This Mac"
    hello = Who(secret: secret, mac: name, system: "\(version.majorVersion).\(version.minorVersion)")
  }
}

private struct Answer: Encodable {
  let id: Int
  let ok: Bool
  var got: (any Encodable & Sendable)?
  var why: String?
  init(id: Int, got: any Encodable & Sendable) { self.id = id; self.ok = true; self.got = got }
  init(id: Int, why: String) { self.id = id; self.ok = false; self.why = why }

  private enum Key: String, CodingKey { case id, ok, got, why }
  func encode(to encoder: any Encoder) throws {
    var values = encoder.container(keyedBy: Key.self)
    try values.encode(id, forKey: .id)
    try values.encode(ok, forKey: .ok)
    if let got { try got.encode(to: values.superEncoder(forKey: .got)) }
    try values.encodeIfPresent(why, forKey: .why)
  }
}
