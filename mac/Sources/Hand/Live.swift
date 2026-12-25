// The live picture of one window: H.264 for the service, one picture each time one is asked for, no more than 15 a
// second, with the private fields black. A picture goes out only when those fields are known to have been where they
// are blacked at the moment it was drawn. When that isn't sure, nothing goes.
import CoreMedia
import CoreVideo
import Foundation
import VideoToolbox
import os

actor Live {
  /// Where the private fields are, in points from the window's top left.
  typealias Places = @Sendable (Seen, Private) async throws -> [Frame]

  private static let rate = 15, mostAsked = 6, kept = 120
  /// Reading where the private fields are may take this long. Longer, and nothing goes for that picture.
  private static let readWithin = 0.25
  /// An app tells where its fields are a moment after it has drawn them there.
  private static let tells = 0.1
  /// With nothing new for this long, the window is as it was drawn last.
  private static let still = 0.3

  private let make: MakeFrames
  private let find: @Sendable (Int) throws -> Seen
  private let places: Places
  private let over: @Sendable (Seen) -> [CGWindowID]
  private let send: @Sendable (Data) async -> Void

  private struct Watched {
    var window: Int, longest, rate: Int, hidden: Private
    /// The whole screen, for its person while the Mac is unlocked. And whether what lies over the window is shown too.
    var whole = false, over = false
    var screen: Bool { window == Lock.window }
  }
  private var watched: Watched?
  private var frames: (any Frames)?
  private var aimed = CGRect.zero, aimedOver: [CGWindowID] = []
  private var encoder: Encoder?
  /// The last few pictures of the stream that is open. Each has its own, so that one closed can't put an old picture here.
  private var latest = OSAllocatedUnfairLock<[Latest]>(uncheckedState: [])
  private var asked = 0, fresh = true, sent = 0, numbers = 0
  /// What was read last, and since when every reading has said the same.
  private var read: [Frame] = [], since = 0.0
  /// When the next may go.
  private var due = 0.0
  /// What the pictures sent lately looked like, by the time said of each, for a finger that was on one.
  private var shown: [(ms: Double, look: Look, window: CGSize)] = []
  private var wake: AsyncStream<Void>.Continuation?
  private var pump: Task<Void, Never>?
  /// Which start or end is the last one. One that was overtaken goes no further.
  private var turn = 0

  init(make: @escaping MakeFrames = WindowStream.make, find: @escaping @Sendable (Int) throws -> Seen = { try Lock.seen($0) ?? Windows.find($0) },
       places: @escaping Places = Live.places, over: @escaping @Sendable (Seen) -> [CGWindowID] = { Windows.over($0).map(\.entry.id) },
       send: @escaping @Sendable (Data) async -> Void) {
    self.make = make
    self.over = over
    self.find = find
    self.places = places
    self.send = send
  }

  static let places: Places = { seen, hidden in
    if seen.id == Lock.window { return [] } // the locked screen shows dots by itself
    return Naming.controls(try await Tree.read(seen, all: false), in: seen.frame, all: false).filter(hidden.hides).map(\.control.at)
  }

  private static var now: Double { CMClockGetTime(CMClockGetHostTimeClock()).seconds }

  /// What is watched, as it is now. The whole screen only while the Mac is unlocked, its locked screen only while it
  /// is locked. A window with what lies over it, where that was asked for.
  private func found(_ watched: Watched) throws -> Seen {
    if watched.screen, watched.whole { return try Whole.seen() }
    var seen = try find(watched.window)
    if watched.over, !watched.screen { seen.over = over(seen) }
    return seen
  }

  /// No window ends it.
  func start(window: Int?, longest: Int, rate: Int, blank: [String], whole: Bool = false, over: Bool = false) async throws {
    turn += 1
    let mine = turn
    await stop()
    guard mine == turn, let window else { return }
    watched = Watched(window: window, longest: longest, rate: rate, hidden: try Private(blank), whole: whole, over: over)
    if window == Lock.window, !whole { Lock.wake() }
    try await open()
    guard mine == turn else { return }
    let (stream, wake) = AsyncStream<Void>.makeStream(bufferingPolicy: .bufferingNewest(1))
    self.wake = wake
    pump = Task { [weak self] in
      for await _ in stream { await self?.go() }
    }
  }

  func next() {
    asked = min(asked + 1, Self.mostAsked)
    wake?.yield()
  }

  func change(rate: Int?, fresh: Bool) {
    if let rate { watched?.rate = rate; encoder?.set(rate: rate) }
    if fresh { self.fresh = true; wake?.yield() }
  }

  func end() async {
    turn += 1
    await stop()
  }

  private func stop() async {
    pump?.cancel()
    wake?.finish()
    pump = nil
    wake = nil
    watched = nil
    asked = 0
    shown = []
    await close()
  }

  private func close() async {
    let was = frames
    frames = nil
    encoder = nil
    latest = OSAllocatedUnfairLock(uncheckedState: [])
    await was?.stop()
  }

  /// The stream of the window as it is now, at its own shape.
  private func open() async throws {
    guard let watched else { return }
    let mine = turn
    let seen = try found(watched)
    let size = Self.size(of: seen.frame, longest: watched.longest)
    // Read before the first picture is drawn, so that picture can be used.
    let fields = try await places(seen, watched.hidden), then = Self.now
    let encoder = try await aside { try Encoder(width: size.width, height: size.height, rate: watched.rate) }
    guard mine == turn else { return }
    if let rate = self.watched?.rate, rate != watched.rate { encoder.set(rate: rate) }
    self.encoder = encoder
    (read, since, fresh) = (fields, then, true)
    let latest = latest, poke = Poke { [weak self] in Task { await self?.poked() } }
    // The locked screen is no window, and has a stream of its own.
    let made = (!watched.screen ? make : watched.whole ? LockStream.whole : LockStream.make)(Profile(width: size.width, height: size.height, rate: Self.rate, sound: false), { sample in
      guard case .picture(let buffer, let at) = sample else { return }
      // As many as are drawn while the last of them waits to be read.
      latest.withLockUnchecked { $0 = $0.suffix(2) + [Latest(buffer: buffer, at: at.seconds, number: ($0.last?.number ?? 0) + 1)] }
      poke.now()
    }, { [weak self] in Task { await self?.close() } })
    frames = made
    aimed = seen.frame
    aimedOver = seen.over
    sent = 0
    try await made.start(seen)
    if mine != turn { await made.stop() } // ended while it was only starting
  }

  private func poked() { wake?.yield() }

  /// Even, no more than `longest` on the long side, and no more than twice the window's points.
  static func size(of window: CGRect, longest: Int) -> (width: Int, height: Int) {
    let scale = min(2, Double(longest) / max(window.width, window.height, 1))
    return (max(2, Int(window.width * scale) & ~1), max(2, Int(window.height * scale) & ~1))
  }

  /// One picture, if one is asked for and there is one that can be shown.
  private func go() async {
    while asked > 0, !Task.isCancelled, let watched {
      do {
        let early = due - Self.now
        if early > 0 { try await Task.sleep(for: .seconds(early)) }
        let seen = try found(watched)
        // Moved or another size: the stream is cut to where it was, so it starts again.
        if frames == nil || seen.frame != aimed {
          await close()
          try Task.checkCancellation() // ended, or another window, meanwhile
          try await open()
          continue
        }
        // Something came to lie over it, or went: the same stream, at the same cut, with those windows in it.
        if seen.over != aimedOver {
          try await frames?.aim(seen)
          aimedOver = seen.over
        }
        // The oldest picture not sent yet is the one to wait for. With private fields about, it waits until the app has
        // had time to tell where they are, and a later one that has waited as long goes in its place.
        guard let oldest = latest.withLockUnchecked({ $0.first { $0.number > sent || fresh } }) else { return }
        let hold = read.isEmpty ? 0 : Self.tells
        let wait = oldest.at + hold - Self.now
        if wait > 0 { try await Task.sleep(for: .seconds(wait)) }
        let ready = latest.withLockUnchecked({ $0.last { Self.now - $0.at >= hold && ($0.number > sent || fresh) } }) ?? oldest
        let one = ready
        let began = Self.now
        let now = try await places(seen, watched.hidden)
        try Task.checkCancellation()
        guard Self.now - began <= Self.readWithin else { return later() }
        // Where they were before the picture and where they are after it are both covered.
        var covered = now
        if Picture.moved(read, now) {
          covered = read + now
          read = now
          since = Self.now
        }
        guard try found(watched).frame == aimed else { continue }
        // Drawn while the fields were already where they are now, or long still.
        let drawn = latest.withLockUnchecked { $0.last?.at ?? 0 }
        guard since <= one.at || (Self.now - since >= Self.still && Self.now - drawn >= Self.still) else { return later() }
        guard let encoder else { return }
        black(one.buffer, covered, window: aimed.size)
        guard let h264 = await encoder.encode(one, fresh: fresh) else { return later() }
        guard self.watched?.window == watched.window, encoder === self.encoder else { return }
        sent = one.number
        // Counted from when this one was begun, so that reading and encoding don't add to the time between two.
        due = max(due, began - 0.005) + 1 / Double(Self.rate)
        asked -= 1
        fresh = false
        let ms = Self.since1970(one.at)
        // A finger on the locked screen names no picture, so none of its pictures is kept to compare.
        if !watched.screen { shown = shown.suffix(Self.kept - 1) + [(ms, Look(one.buffer), aimed.size)] }
        await send(message(h264, window: watched.window, ms: ms))
      } catch is CancellationError {
        return
      } catch {
        // Unlocked: the screen is no longer watched, and nothing of it goes anywhere.
        if watched.screen, !watched.whole, !Lock.locked { await close() }
        return later() // the window is gone for a moment, or its fields couldn't be read: nothing goes
      }
    }
  }

  /// Looks again when the window has had time to settle, also if nothing new is drawn.
  private func later() {
    let wake = wake
    Task {
      try? await Task.sleep(for: .seconds(Self.still))
      wake?.yield()
    }
  }

  private func black(_ buffer: CVPixelBuffer, _ fields: [Frame], window: CGSize) {
    guard !fields.isEmpty else { return }
    CVPixelBufferLockBaseAddress(buffer, [])
    defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
    let width = CVPixelBufferGetWidth(buffer), height = CVPixelBufferGetHeight(buffer)
    // As the stream does it: the window as large as fits, from the top left.
    let scale = min(Double(width) / window.width, Double(height) / window.height), margin = 4.0
    for field in fields {
      let left = max(0, Int(((field.x - margin) * scale).rounded(.down))) & ~1
      let top = max(0, Int(((field.y - margin) * scale).rounded(.down))) & ~1
      let right = min(width, Int(((field.x + field.w + margin) * scale).rounded(.up)) + 1 & ~1)
      let bottom = min(height, Int(((field.y + field.h + margin) * scale).rounded(.up)) + 1 & ~1)
      guard right > left, bottom > top else { continue }
      for plane in 0..<2 {
        let row = CVPixelBufferGetBytesPerRowOfPlane(buffer, plane), half = plane + 1
        let base = CVPixelBufferGetBaseAddressOfPlane(buffer, plane)!
        for y in (top / half)..<(bottom / half) { memset(base + y * row + left, plane == 0 ? 16 : 128, right - left) }
      }
    }
  }

  private static func since1970(_ drawn: Double) -> Double { ((Date().timeIntervalSince1970 - (now - drawn)) * 1000).rounded() }

  /// Whether the window still looks as it did around `at` (points from its top left) in the picture of that time. No,
  /// if it isn't watched or that picture is too long ago. The private fields are black in what was sent, and are left out.
  func unchanged(window: Int, since ms: Double, at: CGPoint) -> Bool {
    guard watched?.window == window, let then = shown.last(where: { $0.ms == ms }), then.window == aimed.size,
          let now = latest.withLockUnchecked({ $0.last }) else { return false }
    return then.look.same(as: Look(now.buffer), around: at, in: aimed.size, but: read)
  }

  /// u8 flags (1: can be shown by itself), u8 0, u32 window, f64 ms since 1970, then the H.264.
  private func message(_ h264: (data: Data, fresh: Bool), window: Int, ms: Double) -> Data {
    var out = Data([h264.fresh ? 1 : 0, 0])
    withUnsafeBytes(of: UInt32(window).bigEndian) { out.append(contentsOf: $0) }
    withUnsafeBytes(of: ms.bitPattern.bigEndian) { out.append(contentsOf: $0) }
    out.append(h264.data)
    return out
  }
}

/// A picture as the mean brightness of each square of 8 by 8 of its pixels.
private struct Look {
  let width, height: Int, squares: [UInt8]
  private static let side = 8

  init(_ buffer: CVPixelBuffer) {
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    let row = CVPixelBufferGetBytesPerRowOfPlane(buffer, 0), side = Self.side
    let luma = CVPixelBufferGetBaseAddressOfPlane(buffer, 0)!.assumingMemoryBound(to: UInt8.self)
    let width = CVPixelBufferGetWidthOfPlane(buffer, 0) / side, height = CVPixelBufferGetHeightOfPlane(buffer, 0) / side
    var squares = [UInt8](repeating: 0, count: width * height)
    for y in 0..<height {
      for x in 0..<width {
        var sum = 0
        for down in 0..<side { for along in 0..<side { sum += Int(luma[(y * side + down) * row + x * side + along]) } }
        squares[y * width + x] = UInt8(sum / (side * side))
      }
    }
    (self.width, self.height, self.squares) = (width, height, squares)
  }

  /// The 48 by 48 pixels around the place. A blinking caret changes a square or two, a changed button many.
  func same(as other: Look, around at: CGPoint, in window: CGSize, but hidden: [Frame]) -> Bool {
    guard width == other.width, height == other.height, window.width > 0 else { return false }
    let scale = min(Double(width * Self.side) / window.width, Double(height * Self.side) / window.height)
    let cx = Int(at.x * scale) / Self.side, cy = Int(at.y * scale) / Self.side
    var changed = 0
    for y in max(0, cy - 3)..<min(height, cy + 3) {
      for x in max(0, cx - 3)..<min(width, cx + 3) {
        let point = CGPoint(x: (Double(x * Self.side) + 4) / scale, y: (Double(y * Self.side) + 4) / scale)
        if hidden.contains(where: { point.x >= $0.x - 8 && point.x <= $0.x + $0.w + 8 && point.y >= $0.y - 8 && point.y <= $0.y + $0.h + 8 }) { continue }
        if abs(Int(squares[y * width + x]) - Int(other.squares[y * width + x])) > 8 { changed += 1 }
      }
    }
    return changed < 3
  }
}

/// The stream's last picture.
private struct Latest: @unchecked Sendable { var buffer: CVPixelBuffer, at: Double, number: Int }

/// Tells of a new picture from the stream's own queue.
private struct Poke: Sendable { let now: @Sendable () -> Void }

/// This Mac's H.264 encoder, set for a picture that is watched as it is made.
private final class Encoder: @unchecked Sendable {
  private let session: VTCompressionSession
  private var count: Int64 = 0

  init(width: Int, height: Int, rate: Int) throws {
    var made: VTCompressionSession?
    let low = [kVTVideoEncoderSpecification_EnableLowLatencyRateControl: true] as CFDictionary
    VTCompressionSessionCreate(allocator: nil, width: Int32(width), height: Int32(height), codecType: kCMVideoCodecType_H264,
                               encoderSpecification: low, imageBufferAttributes: nil, compressedDataAllocator: nil,
                               outputCallback: nil, refcon: nil, compressionSessionOut: &made)
    guard let made else { throw Sorry("Your Mac couldn't start the live picture.") }
    session = made
    let settings: [CFString: Any] = [
      kVTCompressionPropertyKey_RealTime: true,
      kVTCompressionPropertyKey_ProfileLevel: kVTProfileLevel_H264_ConstrainedBaseline_AutoLevel,
      kVTCompressionPropertyKey_AllowFrameReordering: false,
      kVTCompressionPropertyKey_ExpectedFrameRate: 15,
      kVTCompressionPropertyKey_AverageBitRate: rate,
      kVTCompressionPropertyKey_MaxKeyFrameInterval: 100_000, // a whole one only when asked
    ]
    VTSessionSetProperties(made, propertyDictionary: settings as CFDictionary)
  }

  deinit { VTCompressionSessionInvalidate(session) }

  func set(rate: Int) { VTSessionSetProperty(session, key: kVTCompressionPropertyKey_AverageBitRate, value: rate as CFNumber) }

  /// Nil if the encoder left it out to keep to its rate.
  func encode(_ picture: Latest, fresh: Bool) async -> (data: Data, fresh: Bool)? {
    count += 1
    let options = fresh ? [kVTEncodeFrameOptionKey_ForceKeyFrame: true] as CFDictionary : nil
    return await withCheckedContinuation { done in
      let status = VTCompressionSessionEncodeFrame(session, imageBuffer: picture.buffer, presentationTimeStamp: CMTime(value: count, timescale: 15),
                                                   duration: .invalid, frameProperties: options, infoFlagsOut: nil) { status, _, sample in
        done.resume(returning: status == noErr ? sample.flatMap(Self.annexB) : nil)
      }
      if status != noErr { done.resume(returning: nil) }
    }
  }

  /// Start codes in front of each unit, the two parameter sets in front of a whole picture, and no SEI.
  private static func annexB(_ sample: CMSampleBuffer) -> (data: Data, fresh: Bool)? {
    guard let block = CMSampleBufferGetDataBuffer(sample) else { return nil }
    let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[CFString: Any]]
    let fresh = !(attachments?.first?[kCMSampleAttachmentKey_NotSync] as? Bool ?? false)
    let mark = Data([0, 0, 0, 1])
    var out = Data()
    if fresh, let format = CMSampleBufferGetFormatDescription(sample) {
      for index in 0..<2 {
        var set: UnsafePointer<UInt8>?, size = 0
        CMVideoFormatDescriptionGetH264ParameterSetAtIndex(format, parameterSetIndex: index, parameterSetPointerOut: &set, parameterSetSizeOut: &size, parameterSetCountOut: nil, nalUnitHeaderLengthOut: nil)
        guard let set else { return nil }
        out += mark + Data(bytes: set, count: size)
      }
    }
    let total = CMBlockBufferGetDataLength(block)
    var bytes = Data(count: total)
    bytes.withUnsafeMutableBytes { _ = CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: total, destination: $0.baseAddress!) }
    var at = 0
    while at + 4 < total {
      let size = bytes[at..<at + 4].reduce(0) { $0 << 8 | Int($1) }
      guard size > 0, at + 4 + size <= total else { return nil }
      if bytes[at + 4] & 31 != 6 { out += mark + bytes[(at + 4)..<(at + 4 + size)] }
      at += 4 + size
    }
    return (out, fresh)
  }
}
