// One recording in one .mp4, over one window after another. It pauses when there is nothing to record and finishes
// its file properly however it ends. The order of starting and stopping follows Luma's MeetingLifecycle.
import CoreGraphics
import Foundation
import os

actor Recording {
  struct Limits: Sendable {
    /// How long it waits for another window before it ends with "gone".
    var gone = Duration.seconds(60)
    /// How often the free space is looked at while recording.
    var every = Duration.seconds(10)
    /// The wait before trying again to start a stream.
    var retry = Duration.seconds(1)
    /// How long a stream gets to stop, and the file to be finished. Both together stay under 5 seconds.
    var patience = Duration.seconds(2)
    var room: @Sendable (URL) -> (free: Int64, total: Int64)? = Limits.disk
    /// The time of day in Unix milliseconds.
    var wall: @Sendable () -> Double = { Date().timeIntervalSince1970 * 1000 }

    static func disk(_ folder: URL) -> (free: Int64, total: Int64)? {
      let values = try? folder.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey, .volumeTotalCapacityKey])
      guard let free = values?.volumeAvailableCapacityForImportantUsage, let total = values?.volumeTotalCapacity else { return nil }
      return (free, Int64(total))
    }
  }

  /// A twentieth of the disk, but at least 2 GB and at most 10.
  static func tooFull(free: Int64, total: Int64) -> Bool { free < max(2_000_000_000, min(total / 20, 10_000_000_000)) }

  private let file: URL
  private let limits: Limits
  private let make: MakeFrames
  private let seen: @Sendable (CGWindowID, Sample) -> Void
  /// Whose pictures the stream gives now.
  private let showing = OSAllocatedUnfairLock<CGWindowID>(initialState: 0)
  var onEnd: (@Sendable (String) -> Void)?

  private var movie: Movie?
  private var frames: (any Frames)?
  private var window: Seen?
  /// The window whose pictures go in, while they do.
  private var running = false, asleep = false, away = false
  /// Starting, aiming and stopping the stream happen one after another, in the order asked.
  private var turns: Task<Void, Never>?
  private var ending: Task<Recorded, Never>?
  private var goneTimer, diskTimer: Task<Void, Never>?

  /// `seen` gets what goes into the file, with the window it is of, so that no second stream is needed to watch it.
  init(file: URL, limits: Limits = Limits(), frames: @escaping MakeFrames,
       seen: @escaping @Sendable (CGWindowID, Sample) -> Void = { _, _ in }) {
    self.seen = seen
    self.file = file
    self.limits = limits
    self.make = frames
  }

  func whenEnded(_ told: @escaping @Sendable (String) -> Void) { onEnd = told }

  /// Gives the time of day of its first picture, in Unix milliseconds.
  func start(_ window: Seen) async throws -> Double {
    guard movie == nil, ending == nil else { throw Sorry("That recording is already under way.") }
    if let room = limits.room(folderThatIsThere()), Self.tooFull(free: room.free, total: room.total) {
      throw Sorry("There isn't enough free space on this Mac to record.")
    }
    let movie = try Movie(file: file, wall: limits.wall) { [weak self] in Task { await self?.finish("disk") } }
    self.movie = movie
    self.window = window
    let showing = showing, seen = seen
    showing.withLock { $0 = window.id }
    let sink: Sink = { sample in
      movie.take(sample)
      seen(showing.withLock { $0 }, sample)
    }
    let frames = make(.recording, sink, { [weak self] in Task { await self?.stoppedByItself() } })
    self.frames = frames

    let starting = turn { recording in await recording.open() }
    let opened = await within(limits.patience * 3) { await starting.value }
    if opened == nil || opened! != nil {
      _ = await finish(nil)
      throw (opened ?? nil) ?? Sorry("Your Mac couldn't start the recording.")
    }
    watchTheDisk()
    let first = await within(limits.patience) { await movie.begun() }
    return (first ?? nil) ?? limits.wall()
  }

  /// The same recording goes on in another window.
  func next(_ window: Seen) async throws {
    guard movie != nil, ending == nil else { throw Sorry("That recording has ended.") }
    self.window = window
    showing.withLock { $0 = window.id }
    away = false
    goneTimer?.cancel()
    goneTimer = nil
    let moved = turn { recording in await recording.aim() }
    await moved.value
  }

  /// Its window moved or changed size.
  func follow(_ now: Seen) async {
    guard now.id == window?.id, ending == nil else { return }
    window = now
    await turn { recording in await recording.aim() }.value
  }

  /// Its window went. The file stays open for another.
  func gone() async {
    guard movie != nil, ending == nil, !away else { return }
    away = true
    movie?.hold(true)
    goneTimer = Task { [limits] in
      try? await Task.sleep(for: limits.gone)
      if !Task.isCancelled { _ = await self.finish("gone") }
    }
    await turn { recording in await recording.reconcile() }.value
  }

  /// The display or the Mac goes to sleep.
  func pause() async {
    guard movie != nil, ending == nil, !asleep else { return }
    asleep = true
    movie?.sleeping(true)
    await turn { recording in await recording.reconcile() }.value
  }

  func resume() async {
    guard movie != nil, ending == nil, asleep else { return }
    asleep = false
    movie?.sleeping(false)
    await turn { recording in await recording.reconcile() }.value
  }

  /// A second end gives the answer of the first.
  func end() async throws -> Recorded {
    guard movie != nil else { throw Sorry("That recording never started.") }
    return await finish(nil)
  }

  // MARK: - Turns

  private func turn<T: Sendable>(_ work: @escaping @Sendable (Recording) async -> T) -> Task<T, Never> {
    let before = turns
    let task = Task { [self] in
      await before?.value
      return await work(self)
    }
    turns = Task { _ = await task.value }
    return task
  }

  private var wanted: Bool { !asleep && !away && ending == nil }

  /// The first start. Gives why the stream won't, in words for the person.
  private func open() async -> Sorry? {
    guard wanted, let frames, let window else { return nil }
    do { try await frames.start(window) } catch { return error as? Sorry ?? Sorry("Your Mac couldn't start the recording.") }
    running = true
    return nil
  }

  /// Brings the stream to what is wanted now.
  private func reconcile() async {
    guard wanted else {
      if running { await stopStream() }
      return
    }
    guard !running, let frames else { return }
    for attempt in 1...3 {
      guard wanted, let window else { return }
      do {
        try await frames.start(window)
        running = true
        movie?.hold(false)
        return
      } catch {
        if attempt < 3 { try? await Task.sleep(for: limits.retry) }
      }
    }
    Task { _ = await self.finish("sleep") }
  }

  private func aim() async {
    guard running, wanted, let frames, let window else { return await reconcile() }
    movie?.hold(false)
    do { try await frames.aim(window) } catch {
      await stopStream()
      await reconcile()
    }
  }

  private func stopStream() async {
    running = false
    guard let frames else { return }
    await within(limits.patience) { await frames.stop() }
  }

  private func stoppedByItself() async {
    guard ending == nil, running else { return }
    running = false
    await turn { recording in await recording.reconcile() }.value
  }

  // MARK: - Ending

  private func finish(_ why: String?) async -> Recorded {
    if let ending { return await ending.value }
    let turns = turns, frames = frames, movie = movie!, limits = limits, file = file
    let toNow = !away, expected = !away && !asleep
    goneTimer?.cancel()
    diskTimer?.cancel()
    running = false
    let task = Task { () -> Recorded in
      // If this gives up, it still goes on by itself: a stream that starts late is stopped all the same.
      await within(limits.patience) {
        await turns?.value
        // An end right after the start still leaves a file with something in it.
        if expected { await within(.milliseconds(500)) { await movie.begun() } }
        await frames?.stop()
      }
      // A file that can't be finished in time still has all but its last piece.
      return await within(limits.patience) { await movie.finish(toNow: toNow) } ?? Recorded(seconds: 0, bytes: Movie.size(of: file))
    }
    ending = task
    let got = await task.value
    if let why { onEnd?(why) }
    return got
  }

  private func watchTheDisk() {
    diskTimer = Task { [limits] in
      while !Task.isCancelled {
        try? await Task.sleep(for: limits.every)
        if Task.isCancelled { return }
        await self.lookAtTheDisk()
      }
    }
  }

  private func lookAtTheDisk() async {
    guard running, let room = limits.room(folderThatIsThere()), Self.tooFull(free: room.free, total: room.total) else { return }
    _ = await finish("disk")
  }

  private func folderThatIsThere() -> URL {
    var folder = file.deletingLastPathComponent()
    while folder.path != "/", !FileManager.default.fileExists(atPath: folder.path) { folder.deleteLastPathComponent() }
    return folder
  }
}
