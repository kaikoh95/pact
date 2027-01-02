// All recordings run in one program: in two, ending one cut off the other.
import CoreGraphics
import Foundation
import os

actor Recordings {
  private let limits: Recording.Limits
  private let make, display: MakeFrames
  private let say: @Sendable (Told) -> Void
  /// Inside a struct: a bare closure in a lock is wrapped once more each time it is read, and every call goes that much deeper.
  private struct Listener { var told: @Sendable (CGWindowID, Sample) -> Void = { _, _ in } }
  private let seen = OSAllocatedUnfairLock(initialState: Listener())
  private var all: [String: Recording] = [:]
  private var windowOf: [String: CGWindowID] = [:]
  /// A job that is carried on may be filmed to the same name again, once its video has taken the place of the first film.
  private var ended: Set<String> = []
  private var closed = false
  private var changed: @Sendable () async -> Void = {}

  init(limits: Recording.Limits = Recording.Limits(), frames: @escaping MakeFrames, display: @escaping MakeFrames = WindowStream.display,
       say: @escaping @Sendable (Told) -> Void) {
    self.limits = limits
    self.make = frames
    self.display = display
    self.say = say
  }

  func whenSeen(_ told: @escaping @Sendable (CGWindowID, Sample) -> Void) { seen.withLock { $0.told = told } }
  func whenChanged(_ told: @escaping @Sendable () async -> Void) { changed = told }

  func windows() -> Set<CGWindowID> { Set(windowOf.values) }

  func start(_ window: Seen, file: String) async throws -> Double {
    guard !closed else { throw Sorry("Pact is quitting.") }
    guard file.hasPrefix("/") else { throw Sorry("A recording needs the whole path of its file.") }
    guard all[file] == nil || ended.remove(file) != nil else { throw Sorry("That recording is already under way.") }
    let seen = seen
    let recording = Recording(file: URL(fileURLWithPath: file), limits: limits, frames: window.id == Lock.window ? display : make) { id, sample in
      seen.withLock { $0.told }(id, sample)
    }
    all[file] = recording
    windowOf[file] = window.id
    await recording.whenEnded { [weak self, say] why in
      say(.recordingEnded(file: file, why: Told.Ended(rawValue: why) ?? .gone))
      Task { await self?.over(file) }
    }
    await changed()
    do {
      return try await recording.start(window)
    } catch {
      all[file] = nil
      await over(file)
      throw error
    }
  }

  func end(_ file: String) async throws -> Recorded {
    guard let recording = all[file] else { throw Self.unknown }
    let got = try await recording.end()
    await over(file)
    return got
  }

  func gone(_ window: CGWindowID) async {
    for (file, one) in windowOf where one == window {
      windowOf[file] = nil
      await all[file]?.gone()
    }
  }

  func follow(_ window: Seen) async {
    for (file, one) in windowOf where one == window.id { await all[file]?.follow(window) }
  }

  func pause() async { for one in all.values { await one.pause() } }
  func resume() async { for one in all.values { await one.resume() } }

  func endAll() async {
    closed = true
    windowOf = [:]
    await withTaskGroup(of: Void.self) { group in
      for one in all.values { group.addTask { _ = try? await one.end() } }
    }
  }

  private func over(_ file: String) async {
    if all[file] != nil { ended.insert(file) }
    guard windowOf.removeValue(forKey: file) != nil else { return }
    await changed()
  }

  private static let unknown = Sorry("There is no such recording.")
}
