// A picture goes out only when the private fields are known to have been where they are blacked at the moment it
// was drawn. When that isn't sure, nothing goes.
import CoreMedia
import CoreVideo
import Foundation
import VideoToolbox
import os

actor Live {
  typealias Places = @Sendable (Seen, Private, Off, _ mine: Bool) async throws -> [Frame]

  private static let rate = 15, mostAsked = 6, kept = 120
  private static let readWithin = 0.25
  /// An app tells where its fields are a moment after it has drawn them there.
  private static let tells = 0.1
  private static let still = 0.3

  private let make: MakeFrames
  private let find: @Sendable (Int) throws -> Seen
  private let places: Places
  private let over: @Sendable (Seen) -> [CGWindowID]
  private let send: @Sendable (Data) async -> Void

  private struct Watched {
    var window: Int, longest, rate: Int, hidden: Private
    var whole = false, over = false, off = Off([])
    var screen: Bool { window == Lock.window }
  }
  private var watched: Watched?
  private var frames: (any Frames)?
  private var aimed = CGRect.zero, aimedOver: [CGWindowID] = [], aimedBare = false
  private var encoder: Encoder?
  private var latest = OSAllocatedUnfairLock<[Latest]>(uncheckedState: [])
  private var asked = 0, fresh = true, sent = 0, numbers = 0
  private var read: [Frame] = [], since = 0.0
  private var due = 0.0
  private var shown: [(ms: Double, look: Look, window: CGSize)] = []
  private var wake: AsyncStream<Void>.Continuation?
  private var pump: Task<Void, Never>?
  private var turn = 0, opened = 0

  init(make: @escaping MakeFrames = WindowStream.make, find: @escaping @Sendable (Int) throws -> Seen = { try Lock.seen($0) ?? Windows.find($0) },
       places: @escaping Places = Live.places, over: @escaping @Sendable (Seen) -> [CGWindowID] = { Windows.over($0).map(\.entry.id) },
       send: @escaping @Sendable (Data) async -> Void) {
    self.make = make
    self.over = over
    self.find = find
    self.places = places
    self.send = send
  }

  static let places: Places = { seen, hidden, off, mine in
    if mine { return [] } // it is their own Mac: nothing is kept from them
    if seen.id == Lock.window {
      if Lock.locked { return [] } // the locked screen shows dots by itself
      return await Shade.read(on: seen.frame, black: [], off: off, hidden: hidden, within: .milliseconds(150)).black.map {
        Frame(x: $0.minX - seen.frame.minX, y: $0.minY - seen.frame.minY, w: $0.width, h: $0.height)
      }
    }
    return Naming.controls(try await Tree.read(seen, all: false), in: seen.frame, all: false).filter(hidden.hides).map(\.control.at)
  }

  private static var now: Double { CMClockGetTime(CMClockGetHostTimeClock()).seconds }

  private func found(_ watched: Watched) throws -> Seen {
    if watched.screen, watched.whole {
      var seen = try Whole.seen()
      seen.bare = Afar.shared.leads
      if watched.over { seen.over = Windows.layer().sorted() } // so that a layer that comes later is left out too
      return seen
    }
    var seen = try find(watched.window)
    if watched.over, !watched.screen { seen.over = over(seen) }
    return seen
  }

  func start(window: Int?, longest: Int, rate: Int, blank: [String], whole: Bool = false, over: Bool = false, off: [String] = []) async throws {
    turn += 1
    let mine = turn
    await stop()
    guard mine == turn, let window else { return }
    watched = Watched(window: window, longest: longest, rate: rate, hidden: try Private(blank), whole: whole, over: over, off: Off(off))
    if window == Lock.window, !whole { Lock.wake() }
    // In the moment a Mac is unlocked it lists no display yet, so what fails here is tried again.
    var failed = false
    do { try await open() } catch { failed = true }
    guard mine == turn else { return }
    let (stream, wake) = AsyncStream<Void>.makeStream(bufferingPolicy: .bufferingNewest(1))
    self.wake = wake
    pump = Task { [weak self] in
      for await _ in stream { await self?.go() }
    }
    if failed { later() }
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

  private func open() async throws {
    guard let watched else { return }
    let mine = turn
    let seen = try found(watched)
    let size = Self.size(of: seen.frame, longest: watched.longest)
    let fields = try await places(seen, watched.hidden, watched.off, watched.over), then = Self.now
    let encoder = try await aside { try Encoder(width: size.width, height: size.height, rate: watched.rate) }
    guard mine == turn else { return }
    if let rate = self.watched?.rate, rate != watched.rate { encoder.set(rate: rate) }
    self.encoder = encoder
    (read, since, fresh) = (fields, then, true)
    let latest = latest, poke = Poke { [weak self] in Task { await self?.poked() } }
    opened += 1
    let this = opened
    let made = (!watched.screen ? make : watched.whole ? (watched.over ? WindowStream.mine : WindowStream.display) : LockStream.make)(Profile(width: size.width, height: size.height, rate: Self.rate, sound: false), { sample in
      guard case .picture(let buffer, let at) = sample else { return }
      latest.withLockUnchecked { $0 = $0.suffix(2) + [Latest(buffer: buffer, at: at.seconds, number: ($0.last?.number ?? 0) + 1)] }
      poke.now()
    }, { [weak self] in Task { await self?.ended(this) } })
    frames = made
    aimed = seen.frame
    aimedOver = seen.over
    aimedBare = seen.bare
    sent = 0
    do { try await made.start(seen) } catch {
      if this == opened { await close() }
      throw error
    }
    if mine != turn { await made.stop() }
  }

  /// One that was closed already may say so late, when another has taken its place.
  private func ended(_ one: Int) async {
    guard one == opened else { return }
    await close()
    wake?.yield()
  }

  /// The pointer went to their page's own drawing, or came back.
  func pointed() { wake?.yield() }

  private func poked() { wake?.yield() }

  static func size(of window: CGRect, longest: Int) -> (width: Int, height: Int) {
    let scale = min(2, Double(longest) / max(window.width, window.height, 1))
    return (max(2, Int(window.width * scale) & ~1), max(2, Int(window.height * scale) & ~1))
  }

  private func go() async {
    while asked > 0, !Task.isCancelled, let watched {
      do {
        let early = due - Self.now
        if early > 0 { try await Task.sleep(for: .seconds(early)) }
        let seen = try found(watched)
        if frames == nil || seen.frame != aimed {
          await close()
          try Task.checkCancellation()
          try await open()
          continue
        }
        if seen.over != aimedOver || seen.bare != aimedBare {
          try await frames?.aim(seen)
          aimedOver = seen.over
          aimedBare = seen.bare
        }
        guard let oldest = latest.withLockUnchecked({ $0.first { $0.number > sent || fresh } }) else { return }
        let hold = read.isEmpty ? 0 : Self.tells
        let wait = oldest.at + hold - Self.now
        if wait > 0 { try await Task.sleep(for: .seconds(wait)) }
        let ready = latest.withLockUnchecked({ $0.last { Self.now - $0.at >= hold && ($0.number > sent || fresh) } }) ?? oldest
        let one = ready
        let began = Self.now
        let now = try await places(seen, watched.hidden, watched.off, watched.over)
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
        let drawn = latest.withLockUnchecked { $0.last?.at ?? 0 }
        guard since <= one.at || (Self.now - since >= Self.still && Self.now - drawn >= Self.still) else { return later() }
        guard let encoder else { return }
        black(one.buffer, covered, window: aimed.size)
        guard let h264 = await encoder.encode(one, fresh: fresh) else { return later() }
        guard self.watched?.window == watched.window, encoder === self.encoder else { return }
        sent = one.number
        due = max(due, began - 0.005) + 1 / Double(Self.rate)
        asked -= 1
        fresh = false
        let ms = Self.since1970(one.at)
        if !watched.screen || watched.whole { shown = shown.suffix(Self.kept - 1) + [(ms, Look(one.buffer), aimed.size)] }
        await send(message(h264, bare: watched.over, window: watched.window, ms: ms))
      } catch is CancellationError {
        return
      } catch {
        if watched.screen, !watched.whole, !Lock.locked { await close() }
        return later()
      }
    }
  }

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

  /// `at` is in the window. While the whole screen is watched, the window is looked for on it.
  func unchanged(window: Int, since ms: Double, at: CGPoint) -> Bool {
    var at = at
    if let watched, watched.screen, watched.whole, window != Lock.window {
      guard let frame = try? find(window).frame else { return false }
      at = CGPoint(x: at.x + frame.minX - aimed.minX, y: at.y + frame.minY - aimed.minY)
    } else if watched?.window != window { return false }
    guard let then = shown.last(where: { $0.ms == ms }), then.window == aimed.size,
          let now = latest.withLockUnchecked({ $0.last }) else { return false }
    return then.look.same(as: Look(now.buffer), around: at, in: aimed.size, but: read)
  }

  /// u8 flags (1: can be shown by itself), u8 1 when nothing is covered in it, so only the person may have it, u32 window, f64 ms since 1970, then the H.264.
  private func message(_ h264: (data: Data, fresh: Bool), bare: Bool, window: Int, ms: Double) -> Data {
    var out = Data([h264.fresh ? 1 : 0, bare ? 1 : 0])
    withUnsafeBytes(of: UInt32(window).bigEndian) { out.append(contentsOf: $0) }
    withUnsafeBytes(of: ms.bitPattern.bigEndian) { out.append(contentsOf: $0) }
    out.append(h264.data)
    return out
  }
}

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

private struct Latest: @unchecked Sendable { var buffer: CVPixelBuffer, at: Double, number: Int }

private struct Poke: Sendable { let now: @Sendable () -> Void }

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
