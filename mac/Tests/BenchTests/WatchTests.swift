// What watching tells of our own bench windows.
import CoreGraphics
import os
import Testing
@testable import Bench
@testable import Hand

extension OnScreen {
  struct WatchBenchTests {
    final class News: Sendable {
      private let state = OSAllocatedUnfairLock(initialState: [(Told, ContinuousClock.Instant)]())
      var all: [(Told, ContinuousClock.Instant)] { state.withLock { $0 } }
      var told: [Told] { all.map(\.0) }
      func add(_ one: Told) { state.withLock { $0.append((one, .now)) } }
    }

    func watching(_ news: News) async -> (Watch, Recordings) {
      let recordings = Recordings(frames: WindowStream.make) { news.add($0) }
      let watch = Watch(say: { news.add($0) }, recordings: recordings)
      await watch.start(person: false)
      return (watch, recordings)
    }

    @Test func aChangeOfWordsInACoveredWindowIsToldOnceWithinASecondAndABit() async throws {
      try await Rig.ready()
      let page = try await Rig.page()
      let (ours, window) = try await Rig.window(page.url + "?me=watch", x: 80, y: 80)
      let cover = try Rig.bench(["cover", "60", "60", "700", "500", "60"])
      _ = try await cover.first("window")
      let news = News()
      let (watch, _) = await watching(news)
      await watch.watch([Int(window.id)])
      try await Rig.wait(3)
      let early = news.told
      let asked = ContinuousClock.now
      try Presence.check()
      ours.say("js document.getElementById('moving').textContent = 'changed words'")
      try await Rig.wait(4)
      let after = news.all.dropFirst(early.count)
      print("CHANGED before anything: \(early); after the words: \(after.map { "\($0.0) at \($0.1 - asked)" })")
      #expect(after.map(\.0) == [.changed(window: Int(window.id))])
      if let one = after.first { #expect(one.1 - asked < .milliseconds(1400)) }
      await watch.end()
      #expect(await cover.end() == "0")
      #expect(await ours.end() == "0")
      page.server.close()
    }

    @Test func followsAWindowThatMovedAndSaysWhenItIsGone() async throws {
      try await Rig.ready()
      let page = try await Rig.page()
      let (ours, window) = try await Rig.window(page.url + "?me=follow", x: 80, y: 80)
      let news = News()
      let (watch, _) = await watching(news)
      await watch.watch([Int(window.id), 999_999_999])
      #expect(news.told == [.gone(window: 999_999_999)])
      try await Rig.wait(2)
      try Presence.check()
      ours.say("move 700 300")
      try await Rig.wait(3) // the move itself may count as a change
      let before = news.told.count
      try Presence.check()
      ours.say("js document.querySelector('h1').textContent = 'Lamp shop, moved'")
      try await Rig.wait(3)
      #expect(Array(news.told.dropFirst(before)) == [.changed(window: Int(window.id))])
      let ending = ContinuousClock.now
      await ours.end()
      try await Rig.wait(1)
      print("GONE told \(news.all.first { $0.0 == .gone(window: Int(window.id)) }.map { "\($0.1 - ending)" } ?? "never"); all \(news.told)")
      #expect(news.told.filter { $0 == .gone(window: Int(window.id)) }.count == 1)
      await watch.end()
      page.server.close()
    }
  }
}
