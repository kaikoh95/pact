// The live picture with made-up windows and no screen: what goes out is read back with this Mac's own decoder.
import CoreMedia
import CoreVideo
import Foundation
import Testing
import VideoToolbox
import os
@testable import Hand

/// A dark window with one light field, drawn where the test says it is, each time the test says to.
private final class Scene: Frames, @unchecked Sendable {
  struct State { var field: Frame?, window = CGRect(x: 0, y: 0, width: 320, height: 200), log = [String](), size = (0, 0), unread = false }
  let state = OSAllocatedUnfairLock(uncheckedState: State())
  private var sink: Sink = { _ in }
  private var profile = Profile.watching

  var make: MakeFrames {
    { profile, sink, _ in
      self.profile = profile
      self.sink = sink
      return self
    }
  }
  var startTakes = Duration.zero
  let starting = OSAllocatedUnfairLock(initialState: false)
  func start(_ window: Seen) async throws {
    starting.withLock { $0 = true }
    try? await Task.sleep(for: startTakes)
    state.withLockUnchecked { $0.log.append("start \(window.id)"); $0.size = (profile.width, profile.height) }
    draw()
  }
  func aim(_ window: Seen) async throws {
    state.withLockUnchecked { $0.log.append("aim") }
    draw()
  }
  var stopTakes = Duration.zero
  func stop() async {
    try? await Task.sleep(for: stopTakes)
    state.withLockUnchecked { $0.log.append("stop") }
  }

  var find: @Sendable (Int) throws -> Seen {
    { id in Seen(id: CGWindowID(id), pid: 1, bundle: "test", frame: self.state.withLockUnchecked { $0.window }) }
  }
  /// How long the fields of a window take to read, by its number.
  var slow: [Int: Duration] = [:]
  var places: Live.Places {
    { seen, _ in
      if let time = self.slow[Int(seen.id)] { try await Task.sleep(for: time) }
      return try self.state.withLockUnchecked { state in
        if state.unread { throw Sorry("Too much in it.") }
        return state.field.map { [$0] } ?? []
      }
    }
  }
  func move(_ field: Frame?) {
    state.withLockUnchecked { $0.field = field }
    draw()
  }

  func draw() {
    let (field, window, size) = state.withLockUnchecked { ($0.field, $0.window, $0.size) }
    var made: CVPixelBuffer?
    CVPixelBufferCreate(nil, size.0, size.1, kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange, [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &made)
    let buffer = made!
    CVPixelBufferLockBaseAddress(buffer, [])
    for plane in 0..<2 {
      memset(CVPixelBufferGetBaseAddressOfPlane(buffer, plane), plane == 0 ? 60 : 128, CVPixelBufferGetBytesPerRowOfPlane(buffer, plane) * CVPixelBufferGetHeightOfPlane(buffer, plane))
    }
    if let field {
      let scale = Double(size.0) / window.width, row = CVPixelBufferGetBytesPerRowOfPlane(buffer, 0)
      let luma = CVPixelBufferGetBaseAddressOfPlane(buffer, 0)!
      for y in Int(field.y * scale)..<min(size.1, Int((field.y + field.h) * scale)) {
        memset(luma + y * row + Int(field.x * scale), 235, Int(field.w * scale))
      }
    }
    CVPixelBufferUnlockBaseAddress(buffer, [])
    sink(.picture(buffer, CMClockGetTime(CMClockGetHostTimeClock())))
  }
}

/// What came out, and it as pixels.
private final class Out: @unchecked Sendable {
  struct Picture { var fresh: Bool, window: UInt32, ms: Double, h264: Data }
  private let got = OSAllocatedUnfairLock(initialState: [Data]())
  private let (stream, came) = AsyncStream<Void>.makeStream()
  private var session: VTDecompressionSession?, format: CMVideoFormatDescription?

  var send: @Sendable (Data) async -> Void { { data in self.got.withLock { $0.append(data) }; self.came.yield() } }
  var count: Int { got.withLock { $0.count } }

  /// The picture of that number, from 0, waiting for it.
  func picture(_ at: Int) async -> Picture {
    var more = stream.makeAsyncIterator()
    while count <= at { await more.next() }
    let data = got.withLock { $0[at] }
    var number = UInt32(0), ms = UInt64(0)
    for byte in data[2..<6] { number = number << 8 | UInt32(byte) }
    for byte in data[6..<14] { ms = ms << 8 | UInt64(byte) }
    return Picture(fresh: data[0] == 1, window: number, ms: Double(bitPattern: ms), h264: data.subdata(in: 14..<data.count))
  }

  /// The brightest pixel of a picture, and its size. Every picture since the last whole one has to have been looked at.
  func look(_ picture: Picture) throws -> (brightest: UInt8, width: Int, height: Int) {
    var units: [Data] = [], start: Int?
    let bytes = [UInt8](picture.h264)
    var i = 0
    while i + 4 <= bytes.count {
      if bytes[i] == 0, bytes[i + 1] == 0, bytes[i + 2] == 0, bytes[i + 3] == 1 {
        if let start { units.append(Data(bytes[start..<i])) }
        start = i + 4
        i += 4
      } else { i += 1 }
    }
    units.append(Data(bytes[start!...]))
    let sets = units.filter { [7, 8].contains($0[0] & 31) }
    if sets.count == 2 {
      let first = [UInt8](sets[0]), second = [UInt8](sets[1])
      first.withUnsafeBufferPointer { a in
        second.withUnsafeBufferPointer { b in
          _ = CMVideoFormatDescriptionCreateFromH264ParameterSets(allocator: nil, parameterSetCount: 2, parameterSetPointers: [a.baseAddress!, b.baseAddress!], parameterSetSizes: [a.count, b.count], nalUnitHeaderLength: 4, formatDescriptionOut: &format)
        }
      }
      session = nil
      VTDecompressionSessionCreate(allocator: nil, formatDescription: format!, decoderSpecification: nil, imageBufferAttributes: [kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange] as CFDictionary, outputCallback: nil, decompressionSessionOut: &session)
    }
    var slices = Data()
    for unit in units where ![7, 8].contains(unit[0] & 31) {
      withUnsafeBytes(of: UInt32(unit.count).bigEndian) { slices.append(contentsOf: $0) }
      slices.append(unit)
    }
    var block: CMBlockBuffer?, sample: CMSampleBuffer?, size = slices.count
    CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: size, blockAllocator: nil, customBlockSource: nil, offsetToData: 0, dataLength: size, flags: kCMBlockBufferAssureMemoryNowFlag, blockBufferOut: &block)
    _ = slices.withUnsafeBytes { CMBlockBufferReplaceDataBytes(with: $0.baseAddress!, blockBuffer: block!, offsetIntoDestination: 0, dataLength: size) }
    CMSampleBufferCreateReady(allocator: nil, dataBuffer: block, formatDescription: format, sampleCount: 1, sampleTimingEntryCount: 0, sampleTimingArray: nil, sampleSizeEntryCount: 1, sampleSizeArray: &size, sampleBufferOut: &sample)
    let seen = OSAllocatedUnfairLock(initialState: (UInt8(0), 0, 0))
    let status = VTDecompressionSessionDecodeFrame(session!, sampleBuffer: sample!, flags: [], infoFlagsOut: nil) { _, _, image, _, _ in
      guard let image else { return }
      CVPixelBufferLockBaseAddress(image, .readOnly)
      let width = CVPixelBufferGetWidthOfPlane(image, 0), height = CVPixelBufferGetHeightOfPlane(image, 0), row = CVPixelBufferGetBytesPerRowOfPlane(image, 0)
      let luma = CVPixelBufferGetBaseAddressOfPlane(image, 0)!.assumingMemoryBound(to: UInt8.self)
      var most: UInt8 = 0
      for y in 0..<height { for x in 0..<width { most = max(most, luma[y * row + x]) } }
      CVPixelBufferUnlockBaseAddress(image, .readOnly)
      seen.withLock { [most] in $0 = (most, width, height) }
    }
    try #require(status == noErr)
    let answer = seen.withLock { $0 }
    try #require(answer.1 > 0)
    return answer
  }
}

private func live(_ scene: Scene, _ out: Out) async throws -> Live {
  let live = Live(make: scene.make, find: scene.find, places: scene.places, send: out.send)
  try await live.start(window: 7, longest: 1280, rate: 1_000_000, blank: [])
  return live
}
private func quiet() async { try? await Task.sleep(for: .milliseconds(400)) }

@Suite(.timeLimit(.minutes(2))) struct LiveTests {
  @Test func aPictureOnlyWhenOneIsAskedFor() async throws {
    let scene = Scene(), out = Out(), live = try await live(scene, out)
    await quiet()
    #expect(out.count == 0)
    await live.next()
    let first = await out.picture(0)
    #expect(first.fresh && first.window == 7)
    #expect(abs(first.ms - Date().timeIntervalSince1970 * 1000) < 5000)
    let seen = try out.look(first)
    #expect(seen.width % 2 == 0 && seen.width >= 320 && seen.width <= 1280)
    await quiet()
    #expect(out.count == 1)
    scene.draw()
    await live.next()
    #expect(await out.picture(1).fresh == false)
    await live.end()
  }

  @Test func aStillWindowIsSentAgainOnlyWhenAWholeOneIsWanted() async throws {
    let scene = Scene(), out = Out(), live = try await live(scene, out)
    await live.next()
    _ = await out.picture(0)
    await live.next()
    await quiet()
    #expect(out.count == 1) // nothing new, so nothing to send
    await live.change(rate: nil, fresh: true)
    #expect(await out.picture(1).fresh)
    await live.end()
  }

  @Test func neverMoreThan15ASecond() async throws {
    let scene = Scene(), out = Out(), live = try await live(scene, out)
    let drawing = Task { while !Task.isCancelled { scene.draw(); try? await Task.sleep(for: .milliseconds(10)) } }
    let clock = ContinuousClock(), began = clock.now
    for _ in 0..<8 { await live.next() }
    _ = await out.picture(7)
    #expect(clock.now - began >= .milliseconds(450))
    drawing.cancel()
    await live.end()
  }

  @Test func aPrivateFieldThatMovesIsNeverSeen() async throws {
    let scene = Scene(), out = Out(), live = try await live(scene, out)
    var looked = 0
    func lookAtAll() throws -> Int { out.count }
    for move in 0..<200 {
      scene.move(Frame(x: Double(10 + move * 37 % 200), y: Double(10 + move * 53 % 150), w: 80, h: 24))
      await live.next()
      // Now and then it stays a moment, and something else is drawn.
      if move % 10 == 9 { try? await Task.sleep(for: .milliseconds(450)); scene.draw(); await live.next(); try? await Task.sleep(for: .milliseconds(150)) }
      while looked < (try lookAtAll()) {
        #expect(try out.look(await out.picture(looked)).brightest < 120)
        looked += 1
      }
    }
    // And once it stays, the window is seen, with the field black.
    await live.change(rate: nil, fresh: true)
    for _ in 0..<8 { await live.next() }
    _ = await out.picture(looked)
    await quiet()
    while looked < out.count {
      #expect(try out.look(await out.picture(looked)).brightest < 120)
      looked += 1
    }
    #expect(looked >= 10)
    await live.end()
  }

  @Test func aFingerIsOnWhatItSawOrOnNothing() async throws {
    let scene = Scene(), out = Out(), live = try await live(scene, out)
    scene.move(Frame(x: 20, y: 20, w: 60, h: 30))
    scene.state.withLockUnchecked { $0.field = nil } // it is drawn there, and is no private field
    await live.next()
    let ms = await out.picture(0).ms
    let button = CGPoint(x: 40, y: 30), elsewhere = CGPoint(x: 250, y: 150)
    #expect(await live.unchanged(window: 7, since: ms, at: button))
    scene.move(nil) // the button has gone
    #expect(await live.unchanged(window: 7, since: ms, at: button) == false)
    #expect(await live.unchanged(window: 7, since: ms, at: elsewhere))
    #expect(await live.unchanged(window: 7, since: ms + 1, at: elsewhere) == false) // no picture of that time was sent
    #expect(await live.unchanged(window: 8, since: ms, at: elsewhere) == false)
    await live.end()
  }

  @Test func withTheFieldsUnreadNothingGoes() async throws {
    let scene = Scene(), out = Out(), live = try await live(scene, out)
    scene.state.withLockUnchecked { $0.unread = true }
    scene.move(Frame(x: 10, y: 10, w: 80, h: 24))
    await live.next()
    await quiet()
    #expect(out.count == 0)
    await live.end()
  }

  /// Somebody goes on to the next window while the first is still being opened.
  @Test func theWindowAskedForLastIsTheOnlyOneShown() async throws {
    let scene = Scene(), out = Out()
    scene.slow = [7: .milliseconds(300)]
    let live = Live(make: scene.make, find: scene.find, places: scene.places, send: out.send)
    let first = Task { try await live.start(window: 7, longest: 1280, rate: 1_000_000, blank: []) }
    try await Task.sleep(for: .milliseconds(100))
    try await live.start(window: 8, longest: 1280, rate: 1_000_000, blank: [])
    try await first.value
    #expect(scene.state.withLockUnchecked { $0.log } == ["start 8"])
    await live.next()
    #expect(await out.picture(0).window == 8)
    await live.end()
    #expect(scene.state.withLockUnchecked { $0.log } == ["start 8", "stop"])
  }

  @Test func theOrderHoldsHoweverLongAStopTakes() async throws {
    let scene = Scene(), out = Out(), live = try await live(scene, out)
    scene.stopTakes = .milliseconds(200)
    let second = Task { try await live.start(window: 8, longest: 1280, rate: 1_000_000, blank: []) }
    try await Task.sleep(for: .milliseconds(50))
    try await live.start(window: 9, longest: 1280, rate: 1_000_000, blank: [])
    try await second.value
    #expect(scene.state.withLockUnchecked { $0.log }.filter { $0 != "stop" } == ["start 7", "start 9"])
    await live.end()
  }

  /// A stream may not be stoppable before it runs.
  @Test func endedWhileItsStreamStartsItIsStoppedOnceItRuns() async throws {
    let scene = Scene(), out = Out()
    scene.startTakes = .milliseconds(200)
    let live = Live(make: scene.make, find: scene.find, places: scene.places, send: out.send)
    let first = Task { try await live.start(window: 7, longest: 1280, rate: 1_000_000, blank: []) }
    while !scene.starting.withLock({ $0 }) { try await Task.sleep(for: .milliseconds(5)) }
    await live.end()
    try await first.value
    #expect(scene.state.withLockUnchecked { $0.log }.suffix(2) == ["start 7", "stop"])
  }

  /// The window moved, so its stream starts again, and just then somebody goes on to the next.
  @Test func leftWhileItsStreamStartsAgain() async throws {
    let scene = Scene(), out = Out(), live = try await live(scene, out)
    scene.stopTakes = .milliseconds(200)
    scene.state.withLockUnchecked { $0.window.origin.x = 50 }
    await live.next()
    try await Task.sleep(for: .milliseconds(50))
    try await live.start(window: 8, longest: 1280, rate: 1_000_000, blank: [])
    await quiet()
    #expect(scene.state.withLockUnchecked { $0.log }.filter { $0 != "stop" } == ["start 7", "start 8"])
    await live.end()
  }

  @Test func endedWhileItOpensNothingIsLeftRunning() async throws {
    let scene = Scene(), out = Out()
    scene.slow = [7: .milliseconds(300)]
    let live = Live(make: scene.make, find: scene.find, places: scene.places, send: out.send)
    let first = Task { try await live.start(window: 7, longest: 1280, rate: 1_000_000, blank: []) }
    try await Task.sleep(for: .milliseconds(100))
    await live.end()
    try await first.value
    #expect(scene.state.withLockUnchecked { $0.log } == [])
    await live.next()
    await quiet()
    #expect(out.count == 0)
  }

  @Test func itFollowsTheWindowAndStops() async throws {
    let scene = Scene(), out = Out(), live = try await live(scene, out)
    await live.next()
    let first = try out.look(await out.picture(0))
    scene.state.withLockUnchecked { $0.window.origin.x = 50 }
    scene.draw()
    await live.next()
    _ = await out.picture(1)
    #expect(scene.state.withLockUnchecked { $0.log }.filter { $0.hasPrefix("start") }.count == 2)
    scene.state.withLockUnchecked { $0.window.size = CGSize(width: 200, height: 200) }
    scene.draw()
    await live.next()
    let third = await out.picture(2)
    let now = try out.look(third)
    #expect(third.fresh && now.width == now.height && now.width != first.width)
    try await live.start(window: nil, longest: 1280, rate: 1_000_000, blank: [])
    #expect(scene.state.withLockUnchecked { $0.log }.last == "stop")
    await live.next()
    await quiet()
    #expect(out.count == 3)
  }
}
