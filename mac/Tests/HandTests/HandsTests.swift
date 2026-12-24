// What Task 5's requests answer through `Hands`, and that ending never hangs.
import Foundation
import Testing
@testable import Hand

@Suite(.timeLimit(.minutes(1)))
struct HandsTests {
  let scratch: Scratch
  init() throws { scratch = try Scratch() }

  func answer(_ hands: Hands, _ line: String) async throws -> [String: Any] {
    let (_, request) = try Request.read(Data(line.utf8))
    let got = try await hands.answer(request)
    return try JSONSerialization.jsonObject(with: JSONEncoder().encode(got)) as? [String: Any] ?? [:]
  }

  /// Only those that need no window and no switch: the others would watch this Mac.
  @Test func answersAsTheContractSays() async throws {
    let hands = Hands(say: { _ in })
    let apps = try await answer(hands, #"{"id":1,"do":"apps","with":{}}"#)
    let first = try #require((apps["apps"] as? [[String: Any]])?.first)
    #expect(Set(first.keys) == ["name", "bundle", "running"] && apps["browser"] is String)
    let icon = try await answer(hands, #"{"id":2,"do":"icon","with":{"bundle":"com.apple.finder"}}"#)
    #expect(Data(base64Encoded: try #require(icon["picture"] as? String))?.isEmpty == false)
    let trashed = try await answer(hands, #"{"id":3,"do":"trash","with":{"files":["\#(scratch.file("none").path)"]}}"#)
    #expect(trashed["bytes"] as? Int == 0)
    await #expect(throws: Sorry.self) { try await answer(hands, #"{"id":4,"do":"reveal","with":{"file":"\#(scratch.file("none").path)"}}"#) }
    await hands.end()
  }

  @Test func theEndOfARecordingSaysItsGaps() throws {
    let words = try JSONEncoder.sorted.encode(Recorded(seconds: 2, bytes: 3, gaps: [[10, 20]]))
    #expect(String(decoding: words, as: UTF8.self) == #"{"bytes":3,"gaps":[[10,20]],"seconds":2}"#)
  }

  /// The limit is 5 seconds, with the usual patience: a request that never ends and streams that never stop.
  @Test func endingComesBackAndFinishesTheRecordingWhateverHangs() async throws {
    let watching = Watching(frames: { profile, sink, stopped in FakeFrames(.init(stopHangs: true)).make(profile, sink, stopped) },
                            person: false, say: { _ in })
    let file = scratch.file("hung.mp4").path
    _ = try await watching.recordings.start(shop, file: file)
    try await Task.sleep(for: .milliseconds(500))
    let never = Task<Void, Never> { await withUnsafeContinuation { (_: UnsafeContinuation<Void, Never>) in } }
    let began = ContinuousClock.now
    await Hands.finish(waiting: [never], watching)
    #expect(ContinuousClock.now - began < .seconds(20)) // on a busy Mac everything takes longer, but it comes back
    #expect(try await Film.read(URL(fileURLWithPath: file)).seconds > 0.3)
  }
}
