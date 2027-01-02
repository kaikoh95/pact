import CoreMedia
import CoreVideo
import Foundation
import Testing
import os
@testable import Hand

/// A camera whose first tries fail, as the display's does in the moment a Mac is unlocked.
private final class Camera: Sendable {
  let left: OSAllocatedUnfairLock<Int>
  let ends = OSAllocatedUnfairLock<[@Sendable () -> Void]>(initialState: [])
  init(fails: Int) { left = OSAllocatedUnfairLock(initialState: fails) }

  struct Stream: Frames {
    let camera: Camera, profile: Profile, sink: Sink
    func start(_ window: Seen) async throws {
      if camera.left.withLock({ left in defer { left -= 1 }; return left > 0 }) { throw Sorry("Pact couldn't find the screen.") }
      var made: CVPixelBuffer?
      CVPixelBufferCreate(nil, profile.width, profile.height, kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange, [kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary] as CFDictionary, &made)
      sink(.picture(made!, CMClockGetTime(CMClockGetHostTimeClock())))
    }
    func aim(_ window: Seen) async throws {}
    func stop() async {}
  }
  var make: MakeFrames {
    { profile, sink, stopped in
      self.ends.withLock { $0.append(stopped) }
      return Stream(camera: self, profile: profile, sink: sink)
    }
  }
}

struct LiveTests {
  @Test(.timeLimit(.minutes(1))) func aJobCarriedOnIsFilmedToANameThatIsFreeAgain() async throws {
    let file = FileManager.default.temporaryDirectory.appending(path: "pact-\(UUID().uuidString).mp4").path
    defer { try? FileManager.default.removeItem(atPath: file) }
    let window = Seen(id: 7, pid: 0, bundle: "", frame: CGRect(x: 0, y: 0, width: 320, height: 200))
    let recordings = Recordings(frames: Camera(fails: 0).make) { _ in }
    _ = try await recordings.start(window, file: file)
    await #expect(throws: Sorry.self) { try await recordings.start(window, file: file) }
    _ = try await recordings.end(file)
    try FileManager.default.removeItem(atPath: file)
    _ = try await recordings.start(window, file: file)
    await #expect(throws: Sorry.self) { try await recordings.start(window, file: file) }
    _ = try await recordings.end(file)
  }

  private func live(_ camera: Camera, places: @escaping Live.Places = { _, _, _, _ in [] }) -> (Live, AsyncStream<Data>) {
    let (pictures, sent) = AsyncStream<Data>.makeStream()
    let live = Live(make: camera.make, find: { _ in Seen(id: 7, pid: 0, bundle: "", frame: CGRect(x: 0, y: 0, width: 320, height: 200)) },
                    places: places, over: { _ in [] }, send: { sent.yield($0) })
    return (live, pictures)
  }

  @Test(.timeLimit(.minutes(1))) func aPictureThatCouldNotStartIsTriedAgain() async throws {
    let (live, pictures) = live(Camera(fails: 2))
    try? await live.start(window: 7, longest: 320, rate: 500_000, blank: [])
    await live.next()
    #expect(await pictures.first { _ in true } != nil)
    await live.end()
  }

  @Test(.timeLimit(.minutes(1))) func anOldStreamThatEndsLateLeavesTheNewOneAlone() async throws {
    let camera = Camera(fails: 0), (live, pictures) = live(camera)
    try await live.start(window: 7, longest: 320, rate: 500_000, blank: [])
    try await live.start(window: 7, longest: 320, rate: 500_000, blank: [])
    camera.ends.withLock { $0[0] }()
    try await Task.sleep(for: .milliseconds(50))
    await live.next()
    #expect(await pictures.first { _ in true } != nil)
    #expect(camera.ends.withLock { $0.count } == 2)
    await live.end()
  }

  @Test(.timeLimit(.minutes(1))) func noPictureLeavesBeforeItsPrivateFieldsAreKnown() async throws {
    let known = OSAllocatedUnfairLock(initialState: false), first = OSAllocatedUnfairLock(initialState: true)
    let sent = OSAllocatedUnfairLock(initialState: 0)
    let (live, pictures) = live(Camera(fails: 0)) { _, _, _, _ in
      if first.withLock({ was in defer { was = false }; return was }) || known.withLock({ $0 }) { return [] }
      throw Sorry("The page could not be read.")
    }
    let heard = Task { for await _ in pictures { sent.withLock { $0 += 1 } } }
    try await live.start(window: 7, longest: 320, rate: 500_000, blank: [])
    await live.next()
    try await Task.sleep(for: .milliseconds(400))
    #expect(sent.withLock { $0 } == 0)
    known.withLock { $0 = true }
    for _ in 0..<100 where sent.withLock({ $0 }) == 0 { try await Task.sleep(for: .milliseconds(20)) }
    #expect(sent.withLock { $0 } == 1)
    heard.cancel()
    await live.end()
  }

  @Test(.timeLimit(.minutes(1))) func aPictureSaysWhetherItIsForThePersonAlone() async throws {
    for bare in [true, false] {
      let (live, pictures) = live(Camera(fails: 0))
      try await live.start(window: 7, longest: 320, rate: 500_000, blank: [], over: bare)
      await live.next()
      #expect(await pictures.first { _ in true }?[1] == (bare ? 1 : 0))
      await live.end()
    }
  }
}
