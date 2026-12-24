import Foundation
import Testing
@testable import Hand

/// What was asked, in the order it started and ended.
actor Log {
  var entries: [String] = []
  func add(_ entry: String) { entries.append(entry) }
}

@Suite(.timeLimit(.minutes(1)))
struct LineTests {
  /// A line to the server, with stand-in hands. It ends when the test does.
  func joined(_ server: Server, delays: [Duration] = [.zero, .milliseconds(20)],
              doing: @escaping @Sendable (Request) async throws -> any Encodable & Sendable) -> (Line, Task<Void, Never>) {
    let line = Line(to: server.address, secret: "s3cret", hands: Hands(say: { _ in }, doing: doing), delays: delays)
    return (line, Task { await line.run() })
  }

  /// macOS lists a proxy for everything for ws://127.0.0.1 too, and the secret is in the first message.
  @Test func neverThroughAProxy() {
    #expect(Line.configuration().connectionProxyDictionary?.isEmpty == true)
  }

  /// The port of a service that has ended is anybody's, and the secret is in the first message.
  @Test(.timeLimit(.minutes(1))) func aServiceThatHasEndedIsNotConnectedTo() async throws {
    let server = try await Server()
    let line = Line(to: server.address, secret: "s3cret", hands: Hands(say: { _ in }), delays: [.zero], while: { false })
    await line.run() // returns, without anybody asking it to stop
  }

  @Test func saysHelloAndAnswers() async throws {
    let server = try await Server()
    let (line, running) = joined(server) { request in
      guard case .press(let a) = request else { throw Sorry("Not that.") }
      if a.mark == "odd" { throw CocoaError(.fileNoSuchFile) }
      return Did.did(.press)
    }
    defer { running.cancel() }
    var links = server.links.makeAsyncIterator()
    let link = try #require(await links.next())
    let hello = try #require(await link.next()?["hello"] as? [String: String])
    #expect(hello["secret"] == "s3cret")
    #expect(hello["mac"]?.isEmpty == false && hello["system"]?.contains(".") == true)

    link.say(#"{"id":1,"do":"press","with":{"window":1,"mark":"a"}}"#)
    let pressed = try #require(await link.next())
    #expect(pressed["id"] as? Int == 1 && pressed["ok"] as? Bool == true)
    #expect((pressed["got"] as? [String: Any])?["how"] as? String == "press")

    link.say(#"{"id":2,"do":"format","with":{}}"#)
    let unknown = try #require(await link.next())
    #expect(unknown["id"] as? Int == 2 && unknown["ok"] as? Bool == false && unknown["why"] is String)

    link.say(#"{"id":3,"do":"front","with":{"window":1}}"#)
    #expect(await link.next()?["why"] as? String == "Not that.")

    link.say(#"{"id":4,"do":"press","with":{"window":1,"mark":"odd"}}"#)
    #expect(await link.next()?["why"] as? String == "Your Mac couldn't do that.")

    await line.tell(.gone(window: 9))
    #expect(await link.next()?["told"] as? String == "gone")
  }

  @Test func aPictureGoesAsBytes() async throws {
    let server = try await Server()
    let hands = Hands(say: { _ in }, doing: { _ in Did.did(.press) })
    let line = Line(to: server.address, secret: "s3cret", hands: hands, delays: [.zero])
    let running = Task { await line.run() }
    defer { running.cancel() }
    var links = server.links.makeAsyncIterator()
    let link = try #require(await links.next())
    _ = await link.next()
    // Pictures come only after the service has asked for them. Before its first answer the line may not count as up.
    link.say(#"{"id":1,"do":"press","with":{"window":1,"mark":"a"}}"#)
    #expect(await link.next()?["id"] as? Int == 1)
    await hands.picture?(Data([1, 0, 0, 0, 0, 7]))
    #expect(await link.next()?["binary"] as? Int == 6)
  }

  @Test func aNumberIsAnsweredOnce() async throws {
    let server = try await Server()
    let log = Log()
    let (_, running) = joined(server) { request in
      await log.add(request.kind)
      return Did.did(.press)
    }
    defer { running.cancel() }
    var links = server.links.makeAsyncIterator()
    let link = try #require(await links.next())
    _ = await link.next()
    link.say(#"{"id":1,"do":"press","with":{"window":1,"mark":"a"}}"#)
    link.say(#"{"id":1,"do":"press","with":{"window":1,"mark":"a"}}"#)
    link.say(#"{"id":2,"do":"front","with":{"window":1}}"#)
    #expect(await link.next()?["id"] as? Int == 1)
    #expect(await link.next()?["id"] as? Int == 2)
    #expect(await log.entries == ["press", "front"])
  }

  @Test func oneAtATimeForAWindowAndSeveralAtOnce() async throws {
    let server = try await Server()
    let log = Log()
    let (_, running) = joined(server) { request in
      let name = "\(request.kind) \(request.window!)"
      await log.add("start \(name)")
      if request.kind == "press" { try await Task.sleep(for: .milliseconds(300)) }
      await log.add("end \(name)")
      return Did.did(.press)
    }
    defer { running.cancel() }
    var links = server.links.makeAsyncIterator()
    let link = try #require(await links.next())
    _ = await link.next()
    link.say(#"{"id":1,"do":"press","with":{"window":1,"mark":"a"}}"#)
    link.say(#"{"id":2,"do":"front","with":{"window":1}}"#)
    link.say(#"{"id":3,"do":"front","with":{"window":2}}"#)
    var answered: [Int] = []
    for _ in 1...3 { answered.append(try #require(await link.next()?["id"] as? Int)) }
    #expect(answered.first == 3)
    #expect(Set(answered) == [1, 2, 3]) // what waits its turn is the act. Two answers may leave in either order
    let entries = await log.entries
    #expect(entries.firstIndex(of: "end press 1")! < entries.firstIndex(of: "start front 1")!)
  }

  @Test func aWrongSecretIsTriedAgainWithLongerGaps() async throws {
    let server = try await Server()
    // far enough apart that a busy Mac, where one new line can take a tenth of a second, doesn't blur them
    let delays: [Duration] = [.zero, .milliseconds(500), .milliseconds(800)]
    let (_, running) = joined(server, delays: delays) { _ in Did.did(.press) }
    defer { running.cancel() }
    var times: [ContinuousClock.Instant] = []
    var links = server.links.makeAsyncIterator()
    for _ in 1...5 {
      let link = try #require(await links.next())
      _ = await link.next()
      times.append(link.at)
      link.cut() // as the service does with a secret it doesn't know
    }
    let gaps = zip(times.dropFirst(), times).map { $0 - $1 }
    #expect(gaps[0] < delays[1])
    #expect(gaps[1] >= delays[1] && gaps[2] >= delays[2])
    #expect(gaps[3] >= delays[2] && gaps[3] < delays[2] * 2) // and no longer than the last
  }

  @Test func aLineThatWorkedComesBackAtOnce() async throws {
    let server = try await Server()
    let (_, running) = joined(server, delays: [.zero, .seconds(20)]) { _ in Did.did(.press) }
    defer { running.cancel() }
    var links = server.links.makeAsyncIterator()
    for id in 1...3 {
      let link = try #require(await links.next())
      _ = await link.next()
      link.say(#"{"id":\#(id),"do":"press","with":{"window":1,"mark":"a"}}"#)
      _ = await link.next()
      link.cut()
    }
  }

  @Test func aCutInTheMiddleOfAPress() async throws {
    let server = try await Server()
    let log = Log()
    let (gate, open) = AsyncStream<Void>.makeStream()
    let (_, running) = joined(server) { request in
      await log.add("start \(request.kind)")
      if request.kind == "press" { for await _ in gate { break } }
      await log.add("end \(request.kind)")
      return Did.did(.press)
    }
    defer { running.cancel() }
    var links = server.links.makeAsyncIterator()
    let first = try #require(await links.next())
    _ = await first.next()
    first.say(#"{"id":1,"do":"press","with":{"window":1,"mark":"a"}}"#)
    while await log.entries.isEmpty { try await Task.sleep(for: .milliseconds(5)) }
    first.cut()
    let second = try #require(await links.next())
    #expect(await second.next()?["hello"] != nil)
    open.yield()
    second.say(#"{"id":2,"do":"front","with":{"window":1}}"#)
    #expect(await second.next()?["id"] as? Int == 2) // the old answer was dropped
    #expect(await log.entries == ["start press", "end press", "start front", "end front"])
  }

  @Test func aPictureOfFiveMegabytes() async throws {
    let server = try await Server()
    let picture = String(repeating: "A", count: 5 * 1024 * 1024)
    let (_, running) = joined(server) { _ in ["picture": picture] }
    defer { running.cancel() }
    var links = server.links.makeAsyncIterator()
    let link = try #require(await links.next())
    _ = await link.next()
    link.say(#"{"id":1,"do":"still","with":{"window":1,"longest":400,"blank":[]}}"#)
    #expect((await link.next()?["got"] as? [String: String])?["picture"]?.count == picture.count)
  }
}
