// Recordings of our own bench windows. Each window is behind everything and nothing is activated.
import AVFoundation
import CoreGraphics
import os
import Testing
@testable import Hand

extension OnScreen {
  struct RecordTests {
    @Test func oneFileOverOurWindowAndThenChromium() async throws {
      try await Rig.ready()
      let page = try await Rig.page(), folder = try Rig.scratch()
      defer { try? FileManager.default.removeItem(at: folder) }
      let (ours, first) = try await Rig.window(page.url + "?me=record&moving=1", x: 80, y: 80)
      // Sound belongs to an app, and only Chromium's lands in a file. Ours plays a quiet tone.
      let (chromium, second) = try await Rig.chromium(page.url + "?me=record2&tone=440", x: 760, y: 120)

      let news = OSAllocatedUnfairLock(initialState: [Told]())
      let recordings = Recordings(frames: WindowStream.make) { one in news.withLock { $0.append(one) } }
      let file = folder.appending(path: "one.mp4").path
      var clock = ContinuousClock.now
      _ = try await recordings.start(first, file: file)
      let started = ContinuousClock.now - clock
      try await Rig.wait(6)
      clock = .now
      try await recordings.next(file, second)
      let moved = ContinuousClock.now - clock
      try await Rig.wait(6)
      let got = try await recordings.end(file)

      let film = try await Watched.read(URL(fileURLWithPath: file))
      print("RECORD started in \(started), moved in \(moved), \(film.seconds) s (\(got.seconds)), \(film.pictures) pictures, key gap \(film.keyGap), \(got.bytes / 1024) KB, loudest \(film.loud)")
      #expect(abs(film.seconds - 12) < 0.5 && abs(got.seconds - 12) < 0.5)
      #expect(film.soundTracks == 1 && film.keyGap <= 2.1 && film.keyGap > 0)
      #expect(film.loud.dropFirst(7).max() ?? 0 > 0.0003) // our tone, while Chromium's window is recorded
      #expect(news.withLock { $0 } == [])
      #expect(await ours.end() == "0")
      #expect(await chromium.end() == "0")
      page.server.close()
    }

    @Test func twoAtOnceLoseNoneOfTheirPictures() async throws {
      try await Rig.ready()
      let page = try await Rig.page(), folder = try Rig.scratch()
      defer { try? FileManager.default.removeItem(at: folder) }
      let (one, first) = try await Rig.window(page.url + "?me=two1&moving=1", x: 80, y: 80)
      let (two, second) = try await Rig.window(page.url + "?me=two2&moving=1", x: 760, y: 80)

      let came = OSAllocatedUnfairLock(initialState: [CGWindowID: Int]())
      let recordings = Recordings(frames: WindowStream.make) { _ in }
      await recordings.whenSeen { window, sample in
        if case .picture = sample { came.withLock { $0[window, default: 0] += 1 } }
      }
      let files = ["a.mp4", "b.mp4"].map { folder.appending(path: $0).path }
      _ = try await recordings.start(first, file: files[0])
      _ = try await recordings.start(second, file: files[1])
      try await Rig.wait(8)
      var counted: [Int] = [], films: [Watched] = []
      for (file, window) in zip(files, [first, second]) {
        counted.append(came.withLock { $0[window.id] ?? 0 })
        _ = try await recordings.end(file) // ending one leaves the other alone
        films.append(try await Watched.read(URL(fileURLWithPath: file)))
      }
      print("TWO came \(counted), in the files \(films.map(\.pictures)), seconds \(films.map(\.seconds))")
      for (count, film) in zip(counted, films) {
        #expect(count > 50 && film.pictures >= count && film.seconds > 7.5)
      }
      #expect(await one.end() == "0")
      #expect(await two.end() == "0")
      page.server.close()
    }

    /// A sleep that is only said, not slept: the streams stop, start again, and the time is left out.
    @Test func aSleepIsLeftOutOfTheFileAndNamed() async throws {
      try await Rig.ready()
      let page = try await Rig.page(), folder = try Rig.scratch()
      defer { try? FileManager.default.removeItem(at: folder) }
      let (ours, window) = try await Rig.window(page.url + "?me=sleep&moving=1", x: 80, y: 80)
      let news = OSAllocatedUnfairLock(initialState: [Told]())
      let recordings = Recordings(frames: WindowStream.make) { one in news.withLock { $0.append(one) } }
      let file = folder.appending(path: "sleep.mp4").path
      let started = try await recordings.start(window, file: file)
      try await Rig.wait(3)
      await recordings.pause()
      try await Rig.wait(2)
      await recordings.resume()
      try await Rig.wait(3)
      let ended = Date().timeIntervalSince1970 * 1000
      let got = try await recordings.end(file)
      let film = try await Watched.read(URL(fileURLWithPath: file))
      let left = got.gaps.reduce(0) { $0 + $1[1] - $1[0] }
      print("SLEEP \(film.seconds) s, gaps \(got.gaps.map { $0[1] - $0[0] }) ms, unaccounted \((ended - started - left) / 1000 - film.seconds) s")
      #expect(got.gaps.count == 1 && left > 1900 && left < 2300)
      #expect(abs((ended - started - left) / 1000 - film.seconds) < 0.2)
      #expect(news.withLock { $0 } == [])
      #expect(await ours.end() == "0")
      page.server.close()
    }

    @Test func killedAfterNineSecondsItStillPlays() async throws {
      try await Rig.ready()
      let page = try await Rig.page(), folder = try Rig.scratch()
      defer { try? FileManager.default.removeItem(at: folder) }
      let (ours, window) = try await Rig.window(page.url + "?me=kill&moving=1", x: 80, y: 80)
      let service = try await RigLine()
      let hand = try RigProcess(Rig.products.appending(path: "pact-hand"), [service.address])
      defer { if hand.running { kill(hand.pid, SIGKILL) } }
      hand.say(#"{"secret":"bench"}"#)
      _ = try await service.next("hello")
      let file = folder.appending(path: "killed.mp4")
      service.say(#"{"id":1,"do":"record","with":{"window":\#(window.id),"file":"\#(file.path)"}}"#)
      let answer = try await service.next("id")
      #expect(answer["ok"] as? Bool == true, "\(answer["why"] ?? "")")
      try await Rig.wait(9)
      #expect(kill(hand.pid, SIGKILL) == 0)
      try await Rig.wait(1)
      let film = try await Watched.read(file)
      print("KILLED after 9 s: \(film.seconds) s, \(film.pictures) pictures, \(film.bytes / 1024) KB")
      #expect(film.seconds >= 5 && film.pictures > 30)
      #expect(await ours.end() == "0")
      page.server.close()
    }
  }
}
