import AVFoundation
import os
import Testing
@testable import Hand

/// Why it ended, as onEnd told it.
final class Ends: Sendable {
  private let state = OSAllocatedUnfairLock(initialState: [String]())
  var all: [String] { state.withLock { $0 } }
  func add(_ why: String) { state.withLock { $0.append(why) } }
}

/// A folder of the test's own, removed by its full path when the test is done.
final class Scratch: Sendable {
  let folder = URL(fileURLWithPath: NSTemporaryDirectory()).appending(path: "pact-test-\(UUID().uuidString)", directoryHint: .isDirectory)
  init() throws { try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false) }
  deinit { try? FileManager.default.removeItem(at: folder) }
  func file(_ name: String) -> URL { folder.appending(path: name) }
}

/// What a file holds, read through to the end.
struct Film {
  var soundEnds = 0.0
  /// The second at which the first light picture is shown.
  var lightAt: Double?
  var seconds = 0.0, pictures = 0, size = CGSize.zero, soundTracks = 0
  static func read(_ file: URL) async throws -> Film {
    let asset = AVURLAsset(url: file)
    var film = Film()
    film.seconds = try await asset.load(.duration).seconds
    let video = try #require(try await asset.loadTracks(withMediaType: .video).first)
    film.size = try await video.load(.naturalSize)
    let sound = try await asset.loadTracks(withMediaType: .audio)
    film.soundTracks = sound.count
    // By the samples themselves: where the last of them is played.
    if let track = sound.first {
      let reader = try AVAssetReader(asset: asset)
      let output = AVAssetReaderTrackOutput(track: track, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM])
      reader.add(output)
      #expect(reader.startReading())
      while let one = output.copyNextSampleBuffer() {
        film.soundEnds = max(film.soundEnds, (CMSampleBufferGetPresentationTimeStamp(one) + CMSampleBufferGetDuration(one)).seconds)
      }
    }
    let reader = try AVAssetReader(asset: asset)
    let output = AVAssetReaderTrackOutput(track: video, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
    reader.add(output)
    #expect(reader.startReading())
    while let one = output.copyNextSampleBuffer() {
      guard let picture = CMSampleBufferGetImageBuffer(one) else { continue }
      film.pictures += 1
      CVPixelBufferLockBaseAddress(picture, .readOnly)
      let row = CVPixelBufferGetBytesPerRowOfPlane(picture, 0)
      let middle = CVPixelBufferGetBaseAddressOfPlane(picture, 0)!.load(fromByteOffset: 400 * row + 640, as: UInt8.self)
      CVPixelBufferUnlockBaseAddress(picture, .readOnly)
      if middle > 190, film.lightAt == nil { film.lightAt = CMSampleBufferGetPresentationTimeStamp(one).seconds }
    }
    #expect(reader.status == .completed)
    return film
  }
}

let shop = Seen(id: 1, pid: 1, bundle: "test", frame: CGRect(x: 0, y: 0, width: 800, height: 500))
let other = Seen(id: 2, pid: 1, bundle: "test", frame: CGRect(x: 0, y: 0, width: 400, height: 600))

@Suite(.timeLimit(.minutes(1)))
struct RecordingTests {
  let scratch: Scratch
  init() throws { scratch = try Scratch() }

  func recording(_ name: String, _ frames: FakeFrames, _ change: (inout Recording.Limits) -> Void = { _ in }) async -> (Recording, Ends, URL) {
    var limits = Recording.Limits()
    limits.room = { _ in (free: 100_000_000_000, total: 200_000_000_000) }
    change(&limits)
    let file = scratch.file(name), ends = Ends()
    let recording = Recording(file: file, limits: limits, frames: frames.make)
    await recording.whenEnded { ends.add($0) }
    return (recording, ends, file)
  }

  func until(_ done: () -> Bool) async throws {
    for _ in 0..<400 where !done() { try await Task.sleep(for: .milliseconds(10)) }
    #expect(done())
  }

  @Test func anOrdinaryFileWithPicturesAndSound() async throws {
    let frames = FakeFrames()
    let (recording, ends, file) = await recording("new/folder/a.mp4", frames)
    let started = try await recording.start(shop)
    #expect(abs(started - Date().timeIntervalSince1970 * 1000) < 1500) // Unix time in milliseconds
    try await Task.sleep(for: .milliseconds(1200))
    let got = try await recording.end()
    let film = try await Film.read(file)
    #expect(got.seconds > 1 && got.seconds < 1.8 && abs(film.seconds - got.seconds) < 0.3)
    #expect(got.bytes == (try Data(contentsOf: file).count) && got.gaps == [])
    #expect(film.size == CGSize(width: 1280, height: 800) && film.soundTracks == 1 && film.pictures >= 10)
    #expect(frames.log.last == "stop")
    #expect(ends.all == []) // only an end of its own is news
  }

  @Test func aFileThatIsThereIsRefused() async throws {
    try Data("mine".utf8).write(to: scratch.file("kept.mp4"))
    let frames = FakeFrames()
    let (recording, _, file) = await recording("kept.mp4", frames)
    await #expect(throws: Sorry.self) { try await recording.start(shop) }
    #expect(try String(contentsOf: file, encoding: .utf8) == "mine")
    #expect(frames.log == [])
  }

  @Test func onlyOurOwnLeftoversGo() async throws {
    let ours = scratch.file("a.mp4.sb-1234-xyz"), theirs = scratch.file("b.mp4.sb-1234"), alike = scratch.file("a.mp4.notes")
    for one in [ours, theirs, alike] { try Data().write(to: one) }
    let (recording, _, _) = await recording("a.mp4", FakeFrames())
    _ = try await recording.start(shop)
    _ = try await recording.end()
    #expect(!FileManager.default.fileExists(atPath: ours.path))
    #expect(FileManager.default.fileExists(atPath: theirs.path) && FileManager.default.fileExists(atPath: alike.path))
  }

  @Test func aStillPageGetsItsLastPictureAgain() async throws {
    let (recording, _, file) = await recording("still.mp4", FakeFrames(.init(onlyOnePicture: true)))
    _ = try await recording.start(shop)
    try await Task.sleep(for: .milliseconds(2600))
    let got = try await recording.end()
    let film = try await Film.read(file)
    #expect(got.seconds > 2.3 && film.pictures >= 3)
  }

  @Test func aStreamThatWontStartLeavesNoFile() async throws {
    let (recording, _, file) = await recording("no.mp4", FakeFrames(.init(startFails: { _ in true })))
    await #expect(throws: Sorry("No stream.")) { try await recording.start(shop) } // in the stream's own words
    #expect(!FileManager.default.fileExists(atPath: file.path))
  }

  @Test func endBeforeStartHasFinishedEndsAfterIt() async throws {
    let frames = FakeFrames(.init(startTakes: .milliseconds(400)))
    let (recording, _, file) = await recording("crossed.mp4", frames)
    let starting = Task { try await recording.start(shop) }
    try await until { frames.log == ["start 1"] }
    let got = try await recording.end()
    _ = try await starting.value
    #expect(frames.log == ["start 1", "started 1", "stop"])
    #expect(got.bytes > 0)
    _ = try await Film.read(file)
  }

  /// The second in the file of a moment, as the service works it out.
  func second(of moment: Double, started: Double, _ gaps: [[Double]]) -> Double {
    (moment - started - gaps.filter { $0[1] <= moment }.reduce(0) { $0 + $1[1] - $1[0] }) / 1000
  }
  func now() -> Double { Date().timeIntervalSince1970 * 1000 }

  @Test func theEndSaysWhatWasLeftOutSoThatEveryMomentCanBeFound() async throws {
    let frames = FakeFrames()
    let (recording, _, file) = await recording("gaps.mp4", frames)
    let started = try await recording.start(shop)
    try await Task.sleep(for: .milliseconds(500))
    let slept = now()
    await recording.pause()
    try await Task.sleep(for: .seconds(1))
    let woke = now()
    await recording.resume()
    try await Task.sleep(for: .milliseconds(500))
    let moment = now()
    frames.turnLight()
    try await Task.sleep(for: .milliseconds(500))
    let got = try await recording.end()
    let gap = try #require(got.gaps.first)
    #expect(got.gaps.count == 1 && abs(gap[0] - slept) < 100 && abs(gap[1] - woke) < 100)
    let film = try await Film.read(file)
    let found = try #require(film.lightAt)
    #expect(abs(second(of: moment, started: started, got.gaps) - found) < 0.2)
    #expect(try await recording.end() == got)
  }

  /// A Mac that sleeps without saying so first: the streams' clock stands still while the time of day goes on.
  @Test func aSleepThatWasNeverToldIsAGapToo() async throws {
    let jumped = OSAllocatedUnfairLock(initialState: 0.0)
    let wall: @Sendable () -> Double = { Date().timeIntervalSince1970 * 1000 + jumped.withLock { $0 } }
    let frames = FakeFrames()
    let (recording, _, file) = await recording("night.mp4", frames) { $0.wall = wall }
    let started = try await recording.start(shop)
    try await Task.sleep(for: .milliseconds(700))
    jumped.withLock { $0 = 3_600_000 }
    try await Task.sleep(for: .milliseconds(700))
    let moment = wall()
    frames.turnLight()
    try await Task.sleep(for: .milliseconds(500))
    let got = try await recording.end()
    #expect(got.gaps.count == 1)
    let gap = try #require(got.gaps.first)
    #expect(abs(gap[1] - gap[0] - 3_600_000) < 100)
    let film = try await Film.read(file)
    #expect(film.seconds < 3)
    #expect(abs(second(of: moment, started: started, got.gaps) - (try #require(film.lightAt))) < 0.2)
  }

  @Test func aSecondEndGivesTheSameAnswer() async throws {
    let frames = FakeFrames()
    let (recording, _, _) = await recording("twice.mp4", frames)
    _ = try await recording.start(shop)
    try await Task.sleep(for: .milliseconds(300))
    async let one = recording.end()
    async let two = recording.end()
    let (first, second) = try await (one, two)
    let third = try await recording.end()
    #expect(first == second && second == third)
    #expect(frames.log.filter { $0 == "stop" }.count == 1)
  }

  @Test func aWindowThatGoesPausesAndItGoesOnInAnother() async throws {
    let frames = FakeFrames()
    let (recording, ends, file) = await recording("moved.mp4", frames)
    _ = try await recording.start(shop)
    try await Task.sleep(for: .milliseconds(500))
    await recording.gone()
    let then = frames.pictures
    try await Task.sleep(for: .milliseconds(1200))
    #expect(frames.pictures == then && frames.log.last == "stop")
    try await recording.next(other)
    try await Task.sleep(for: .milliseconds(500))
    let got = try await recording.end()
    #expect(frames.log.contains("started 2") && ends.all == [])
    let film = try await Film.read(file)
    #expect(film.seconds > 2 && abs(film.seconds - got.seconds) < 0.3) // the time without a window is still in it
    #expect(film.soundTracks == 1)
    #expect(abs(film.soundEnds - film.seconds) < 0.4) // and the sound after it is still beside its pictures
  }

  @Test func nextWhileItRunsOnlyAimsElsewhere() async throws {
    let frames = FakeFrames()
    let (recording, _, _) = await recording("aimed.mp4", frames)
    _ = try await recording.start(shop)
    try await recording.next(other)
    _ = try await recording.end()
    #expect(frames.log == ["start 1", "started 1", "aim 2", "stop"])
  }

  @Test func aMinuteWithoutAWindowEndsItWithGone() async throws {
    let (recording, ends, file) = await recording("gone.mp4", FakeFrames()) { $0.gone = .milliseconds(1500) }
    _ = try await recording.start(shop)
    try await Task.sleep(for: .milliseconds(500))
    let went = now()
    await recording.gone()
    try await until { ends.all == ["gone"] }
    let got = try await recording.end()
    // The wait for another window isn't in the file.
    #expect(got.gaps.count == 1 && abs((got.gaps.first?[0] ?? 0) - went) < 200 && (got.gaps.first?[1] ?? 0) - went > 1400)
    #expect(got.seconds > 0.3 && got.seconds < 1) // up to when the window went
    #expect(try await Film.read(file).seconds < 1)
    await #expect(throws: Sorry.self) { try await recording.next(other) }
    #expect(ends.all == ["gone"])
  }

  @Test func sleepPausesAndItGoesOnInTheSameFile() async throws {
    let frames = FakeFrames()
    let (recording, ends, file) = await recording("sleep.mp4", frames)
    _ = try await recording.start(shop)
    try await Task.sleep(for: .milliseconds(400))
    await recording.pause()
    await recording.pause() // the display and then the Mac
    try await Task.sleep(for: .seconds(1))
    await recording.resume()
    try await Task.sleep(for: .milliseconds(400))
    let got = try await recording.end()
    #expect(frames.log == ["start 1", "started 1", "stop", "start 1", "started 1", "stop"])
    #expect(ends.all == [])
    let film = try await Film.read(file)
    // The second the Mac slept isn't in it, or a night would be hours of one picture.
    #expect(got.seconds > 0.6 && got.seconds < 1.1 && abs(film.seconds - got.seconds) < 0.3)
    #expect(abs(film.soundEnds - film.seconds) < 0.4)
  }

  @Test func aStreamThatWontStartAgainEndsItWithSleep() async throws {
    let frames = FakeFrames(.init(startFails: { $0 > 1 }))
    let (recording, ends, file) = await recording("over.mp4", frames) { $0.retry = .milliseconds(20) }
    _ = try await recording.start(shop)
    try await Task.sleep(for: .milliseconds(400))
    await recording.pause()
    await recording.resume()
    try await until { ends.all == ["sleep"] }
    #expect(frames.log.filter { $0 == "start 1" }.count == 4) // the first, and three tries
    #expect(try await Film.read(file).seconds > 0.2)
  }

  @Test func aStreamThatStopsByItselfIsStartedAgain() async throws {
    let frames = FakeFrames()
    let (recording, ends, _) = await recording("again.mp4", frames) { $0.retry = .milliseconds(20) }
    _ = try await recording.start(shop)
    frames.stops()
    try await until { frames.log.filter { $0 == "started 1" }.count == 2 }
    _ = try await recording.end()
    #expect(ends.all == [])
  }

  @Test func aDiskThatGetsFullEndsItWithDisk() async throws {
    let free = OSAllocatedUnfairLock(initialState: Int64(50_000_000_000))
    let (recording, ends, file) = await recording("full.mp4", FakeFrames()) {
      $0.every = .milliseconds(100)
      $0.room = { _ in (free: free.withLock { $0 }, total: 200_000_000_000) }
    }
    _ = try await recording.start(shop)
    try await Task.sleep(for: .milliseconds(500))
    #expect(ends.all == [])
    free.withLock { $0 = 1_000_000_000 }
    try await until { ends.all == ["disk"] }
    #expect(try await Film.read(file).seconds > 0.3)
  }

  @Test func aDiskThatIsAlreadyFullStartsNothing() async throws {
    let (recording, _, file) = await recording("never.mp4", FakeFrames()) { $0.room = { _ in (free: 1_000_000_000, total: 10_000_000_000) } }
    await #expect(throws: Sorry.self) { try await recording.start(shop) }
    #expect(!FileManager.default.fileExists(atPath: file.path))
  }

  /// A twentieth of the disk, but at least 2 GB and at most 10.
  @Test(arguments: [(10, 2.0), (100, 5.0), (460, 10.0), (2000, 10.0)])
  func nearlyFull(disk: Int, limit: Double) {
    let total = Int64(disk) * 1_000_000_000, at = Int64(limit * 1_000_000_000)
    #expect(Recording.tooFull(free: at - 100_000_000, total: total))
    #expect(!Recording.tooFull(free: at + 100_000_000, total: total))
  }

  @Test func aStreamThatHangsHoldsNothingUp() async throws {
    let (recording, _, file) = await recording("hung.mp4", FakeFrames(.init(stopHangs: true))) { $0.patience = .milliseconds(300) }
    _ = try await recording.start(shop)
    try await Task.sleep(for: .milliseconds(400))
    let began = ContinuousClock.now
    _ = try await recording.end()
    #expect(ContinuousClock.now - began < .seconds(15))
    #expect(try await Film.read(file).seconds > 0.2)
  }

  @Test func aStartThatHangsHoldsNothingUp() async throws {
    let (recording, _, _) = await recording("stuck.mp4", FakeFrames(.init(startTakes: .seconds(30)))) { $0.patience = .milliseconds(300) }
    let starting = Task { try await recording.start(shop) }
    try await Task.sleep(for: .milliseconds(100))
    let began = ContinuousClock.now
    _ = try await recording.end()
    #expect(ContinuousClock.now - began < .seconds(15))
    starting.cancel()
    _ = await starting.result
  }
}

@Suite(.timeLimit(.minutes(1)))
struct RecordingsTests {
  let scratch: Scratch
  init() throws { scratch = try Scratch() }

  final class Heard: Sendable {
    private let state = OSAllocatedUnfairLock(initialState: (news: [Told](), windows: Set<CGWindowID>()))
    var news: [Told] { state.withLock { $0.news } }
    var windows: Set<CGWindowID> { state.withLock { $0.windows } }
    func say(_ one: Told) { state.withLock { $0.news.append(one) } }
    func saw(_ window: CGWindowID) { state.withLock { _ = $0.windows.insert(window) } }
  }

  func recordings(_ heard: Heard, _ make: @escaping @Sendable () -> FakeFrames, change: (inout Recording.Limits) -> Void = { _ in }) -> Recordings {
    var limits = Recording.Limits()
    limits.room = { _ in nil }
    change(&limits)
    let recordings = Recordings(limits: limits, frames: { profile, sink, stopped in make().make(profile, sink, stopped) }) { heard.say($0) }
    return recordings
  }

  @Test func eachFileIsARecordingOfItsOwn() async throws {
    let heard = Heard()
    let recordings = recordings(heard) { FakeFrames() }
    await recordings.whenSeen { window, _ in heard.saw(window) }
    let a = scratch.file("a.mp4").path, b = scratch.file("b.mp4").path
    _ = try await recordings.start(shop, file: a)
    _ = try await recordings.start(other, file: b)
    await #expect(throws: Sorry.self) { try await recordings.start(shop, file: a) }
    await #expect(throws: Sorry.self) { try await recordings.start(shop, file: "somewhere/a.mp4") }
    #expect(await recordings.windows() == [1, 2])
    try await Task.sleep(for: .milliseconds(300))
    #expect(heard.windows == [1, 2]) // its pictures serve for watching too
    let first = try await recordings.end(a)
    #expect(first.bytes > 0)
    #expect(try await recordings.end(a) == first)
    #expect(await recordings.windows() == [2])
    await #expect(throws: Sorry.self) { try await recordings.end(scratch.file("none.mp4").path) }
    await #expect(throws: Sorry.self) { try await recordings.next(a, shop) }
    await recordings.endAll()
    #expect(try await Film.read(URL(fileURLWithPath: b)).seconds > 0.2)
    await #expect(throws: Sorry.self) { try await recordings.start(shop, file: scratch.file("late.mp4").path) }
    #expect(heard.news == [])
  }

  /// Each picture once went two calls deeper than the one before it, and after a minute the stack was full.
  @Test func laterPicturesArriveNoDeeperThanTheFirst() async throws {
    let depths = OSAllocatedUnfairLock(initialState: [Int]())
    let recordings = recordings(Heard()) { FakeFrames() }
    await recordings.whenSeen { _, _ in
      let deep = Thread.callStackReturnAddresses.count
      depths.withLock { $0.append(deep) }
    }
    let file = scratch.file("long.mp4").path
    _ = try await recordings.start(shop, file: file)
    for _ in 0..<500 where depths.withLock({ $0.count }) < 40 { try await Task.sleep(for: .milliseconds(10)) }
    _ = try await recordings.end(file)
    let all = depths.withLock { $0 }
    try #require(all.count >= 40)
    #expect(all[39] < all[0] + 10)
  }

  @Test func aRecordingThatEndsByItselfIsToldWithItsFile() async throws {
    let heard = Heard()
    let recordings = recordings(heard, { FakeFrames() }) { $0.gone = .milliseconds(100) }
    let file = scratch.file("gone.mp4").path
    _ = try await recordings.start(shop, file: file)
    await recordings.gone(shop.id)
    for _ in 0..<300 where heard.news.isEmpty { try await Task.sleep(for: .milliseconds(10)) }
    #expect(heard.news == [.recordingEnded(file: file, why: .gone)])
    #expect(await recordings.windows() == [])
    #expect(try await recordings.end(file).bytes > 0)
  }

  @Test func everyRecordingIsFinishedEvenWithStreamsThatHang() async throws {
    let recordings = recordings(Heard(), { FakeFrames(.init(stopHangs: true)) }) { $0.patience = .seconds(2) }
    let files = ["a.mp4", "b.mp4", "c.mp4"].map { scratch.file($0).path }
    for file in files { _ = try await recordings.start(shop, file: file) }
    try await Task.sleep(for: .milliseconds(300))
    let began = ContinuousClock.now
    await recordings.endAll()
    #expect(ContinuousClock.now - began < .seconds(5)) // together: one after another would take 6
    for file in files { #expect(try await Film.read(URL(fileURLWithPath: file)).seconds > 0.1) }
  }
}
