// The .mp4 of one recording, written as it goes in pieces of two seconds, so that a crash loses at most the last one.
import AVFoundation

/// What `recordEnd` answers. `gaps`: each time that isn't in the file, from and to, in Unix milliseconds.
/// `small`: a second file beside it, 640 wide, with fresh pictures at the same places.
struct Recorded: Encodable, Equatable, Sendable {
  var seconds: Double, bytes: Int
  var gaps: [[Double]] = []
  var small: String?
}

/// The second, smaller file of a recording: pictures only, 640 wide, a fresh one every two seconds as the full one has.
/// A browser draws a step's first picture from it. If it can't be written, the recording goes on without it.
private final class Small {
  let file: URL
  private let writer: AVAssetWriter
  private let video: AVAssetWriterInput
  private let adaptor: AVAssetWriterInputPixelBufferAdaptor
  private var broken = false

  /// "Lamp.mp4" has "Lamp small.mp4" beside it.
  static func beside(_ file: URL) -> URL {
    file.deletingLastPathComponent().appending(path: file.deletingPathExtension().lastPathComponent + " small.mp4")
  }

  init?(beside full: URL, like size: Profile) {
    file = Self.beside(full)
    try? FileManager.default.removeItem(at: file) // an earlier one of this same recording
    guard let writer = try? AVAssetWriter(outputURL: file, fileType: .mp4) else { return nil }
    self.writer = writer
    writer.movieFragmentInterval = CMTime(seconds: 2, preferredTimescale: 600)
    writer.initialMovieFragmentInterval = CMTime(seconds: 1, preferredTimescale: 600)
    writer.shouldOptimizeForNetworkUse = false
    let width = 640, height = max(2, width * size.height / max(1, size.width)) & ~1
    video = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: width, AVVideoHeightKey: height,
      AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: 300_000, AVVideoMaxKeyFrameIntervalDurationKey: 2,
        AVVideoExpectedSourceFrameRateKey: size.rate, AVVideoAllowFrameReorderingKey: false,
      ] as [String: Any],
    ])
    video.expectsMediaDataInRealTime = true
    adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: video, sourcePixelBufferAttributes: nil)
    writer.add(video)
    guard writer.startWriting() else { return nil }
  }

  func begin(at: CMTime) { writer.startSession(atSourceTime: at) }

  func append(_ buffer: CVPixelBuffer, at: CMTime) {
    guard !broken, video.isReadyForMoreMediaData else { return }
    if !adaptor.append(buffer, withPresentationTime: at) { broken = true }
  }

  func cancel() {
    writer.cancelWriting()
    try? FileManager.default.removeItem(at: file)
  }

  /// The file's path, or nil if it came to nothing.
  func finish(_ done: @escaping @Sendable (String?) -> Void) {
    guard !broken, writer.status == .writing else {
      cancel()
      return done(nil)
    }
    video.markAsFinished()
    let writer = writer, file = file
    writer.finishWriting {
      if writer.status == .completed { return done(file.path) }
      try? FileManager.default.removeItem(at: file)
      done(nil)
    }
  }
}

final class Movie: @unchecked Sendable {
  private let queue = DispatchQueue(label: "pact.movie")
  private let file: URL
  private let writer: AVAssetWriter
  private let video, audio: AVAssetWriterInput
  private let adaptor: AVAssetWriterInputPixelBufferAdaptor
  private let small: Small?
  private let failed: @Sendable () -> Void
  /// The time of day in Unix milliseconds. The streams' clock stands still while the Mac sleeps; this one doesn't.
  private let wall: @Sendable () -> Double

  // Only on the queue.
  private var last: CVPixelBuffer?
  private var lastAt = CMTime.zero
  private var began: CMTime?
  private var held = false, over = false
  /// Time the Mac slept is left out of the file: since when it sleeps, and how much has been left out.
  private var sleptFrom: (host: CMTime, wall: Double)?
  private var left = CMTime.zero
  private var gaps: [[Double]] = []
  /// When the two clocks were last compared, and how far apart they were.
  private var looked: (wall: Double, apart: Double)?
  /// Where the sound in the file ends.
  private var soundEnds: CMTime?
  private var startedAt: Double?
  private var waiting: [CheckedContinuation<Double?, Never>] = []
  private var again: DispatchSourceTimer?

  private static func now() -> CMTime { CMClockGetTime(CMClockGetHostTimeClock()) }

  /// A time of day that went ahead of the streams' clock is a sleep nobody told us of.
  private func compareClocks() {
    guard began != nil, sleptFrom == nil, let before = looked else { return }
    let time = wall(), apart = time - Self.now().seconds * 1000
    if apart - before.apart > 500 { gaps.append([before.wall, before.wall + apart - before.apart]) }
    looked = (time, apart)
  }

  private func clocksFromHere() {
    let time = wall()
    looked = (time, time - Self.now().seconds * 1000)
  }

  /// Refuses a file that is there already.
  init(file: URL, wall: @escaping @Sendable () -> Double, failed: @escaping @Sendable () -> Void) throws {
    let folder = file.deletingLastPathComponent()
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    Self.clearLeftovers(of: file)
    guard !FileManager.default.fileExists(atPath: file.path) else { throw Sorry("There is already a file where that recording would go.") }
    self.file = file
    self.wall = wall
    self.failed = failed
    writer = try AVAssetWriter(outputURL: file, fileType: .mp4)
    writer.movieFragmentInterval = CMTime(seconds: 2, preferredTimescale: 600)
    writer.initialMovieFragmentInterval = CMTime(seconds: 1, preferredTimescale: 600)
    // With it on, nothing could be read after a kill.
    writer.shouldOptimizeForNetworkUse = false
    let size = Profile.recording
    video = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: size.width, AVVideoHeightKey: size.height,
      AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: 1_500_000, AVVideoMaxKeyFrameIntervalDurationKey: 2,
        AVVideoExpectedSourceFrameRateKey: size.rate, AVVideoAllowFrameReorderingKey: false,
      ] as [String: Any],
    ])
    audio = AVAssetWriterInput(mediaType: .audio, outputSettings: [
      AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 48000, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 64000,
    ])
    video.expectsMediaDataInRealTime = true
    audio.expectsMediaDataInRealTime = true
    adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: video, sourcePixelBufferAttributes: nil)
    writer.add(video)
    writer.add(audio)
    guard writer.startWriting() else { throw Sorry("Your Mac couldn't start the recording.") }
    small = Small(beside: file, like: size)
    let timer = DispatchSource.makeTimerSource(queue: queue)
    timer.schedule(deadline: .now() + 0.5, repeating: 0.5)
    timer.setEventHandler { [weak self] in self?.repeatStill() }
    timer.resume()
    again = timer
  }

  func take(_ sample: Sample) {
    queue.async { [self] in
      compareClocks()
      guard !over, !held, sleptFrom == nil else { return }
      switch sample {
      case .picture(let buffer, let at): append(buffer, at: at - left)
      case .sound(let sound): append(sound)
      case .nothing: break
      }
    }
  }

  /// The time of day of the first picture in Unix milliseconds, once there is one. Nil if the file ends without any.
  func begun() async -> Double? {
    await withCheckedContinuation { one in
      queue.async { [self] in
        if startedAt != nil || over { one.resume(returning: startedAt) } else { waiting.append(one) }
      }
    }
  }

  private func answerWaiting() {
    for one in waiting { one.resume(returning: startedAt) }
    waiting = []
  }

  /// Held, nothing goes in, not even the last picture again.
  func hold(_ on: Bool) { queue.async { [self] in held = on } }

  func sleeping(_ on: Bool) {
    queue.async { [self] in
      if on {
        compareClocks() // this may come only after the sleep it announces
        sleptFrom = sleptFrom ?? (Self.now(), wall())
      } else if let from = sleptFrom {
        left = left + (Self.now() - from.host)
        sleptFrom = nil
        if began != nil { gaps.append([from.wall, wall()]) }
        clocksFromHere()
      }
    }
  }

  /// The same picture again, so that a still page has its length and the pieces go on.
  private func repeatStill() {
    compareClocks()
    let now = Self.now() - left
    if !over, !held, sleptFrom == nil, let last, (now - lastAt).seconds > 0.9 { append(last, at: now) }
  }

  private func append(_ sound: CMSampleBuffer) {
    // Sound from before the first picture has no place in the file.
    guard let began else { return }
    let at = CMSampleBufferGetPresentationTimeStamp(sound) - left
    guard at >= began, fillSilence(before: at, like: sound), audio.isReadyForMoreMediaData, let placed = Self.placed(sound, at: at) else { return }
    guard audio.append(placed) else { return check() }
    soundEnds = at + CMSampleBufferGetDuration(sound)
  }

  /// The writer closes a gap in the sound by moving what follows up, away from its pictures. So a gap, as while
  /// there was no window, is filled. False while the writer can't take it all yet.
  private func fillSilence(before at: CMTime, like sound: CMSampleBuffer) -> Bool {
    var from = soundEnds ?? began!
    while (at - from).seconds > 0.05 {
      let seconds = min(1, (at - from).seconds)
      guard audio.isReadyForMoreMediaData, let silence = Self.silence(seconds: seconds, at: from, like: sound), audio.append(silence) else {
        soundEnds = from
        return false
      }
      from = from + CMSampleBufferGetDuration(silence)
    }
    return true
  }

  private static func placed(_ sound: CMSampleBuffer, at: CMTime) -> CMSampleBuffer? {
    guard at != CMSampleBufferGetPresentationTimeStamp(sound) else { return sound }
    let one = CMSampleBufferGetDuration(sound).value / CMTimeValue(max(1, CMSampleBufferGetNumSamples(sound)))
    var timing = CMSampleTimingInfo(duration: CMTime(value: one, timescale: CMSampleBufferGetDuration(sound).timescale),
                                    presentationTimeStamp: at, decodeTimeStamp: .invalid)
    var copy: CMSampleBuffer?
    CMSampleBufferCreateCopyWithNewTiming(allocator: nil, sampleBuffer: sound, sampleTimingEntryCount: 1, sampleTimingArray: &timing, sampleBufferOut: &copy)
    return copy
  }

  /// Silence in the same format as `sound`.
  private static func silence(seconds: Double, at: CMTime, like sound: CMSampleBuffer) -> CMSampleBuffer? {
    guard let format = CMSampleBufferGetFormatDescription(sound),
          let kind = CMAudioFormatDescriptionGetStreamBasicDescription(format)?.pointee else { return nil }
    let frames = max(1, Int(seconds * kind.mSampleRate))
    let apart = kind.mFormatFlags & kAudioFormatFlagIsNonInterleaved != 0
    let bytes = frames * Int(kind.mBytesPerFrame) * (apart ? Int(kind.mChannelsPerFrame) : 1)
    var block: CMBlockBuffer?
    CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: bytes, blockAllocator: nil, customBlockSource: nil,
                                       offsetToData: 0, dataLength: bytes, flags: kCMBlockBufferAssureMemoryNowFlag, blockBufferOut: &block)
    guard let block, CMBlockBufferFillDataBytes(with: 0, blockBuffer: block, offsetIntoDestination: 0, dataLength: bytes) == noErr else { return nil }
    var silence: CMSampleBuffer?
    CMAudioSampleBufferCreateReadyWithPacketDescriptions(allocator: nil, dataBuffer: block, formatDescription: format, sampleCount: frames,
                                                         presentationTimeStamp: at, packetDescriptions: nil, sampleBufferOut: &silence)
    return silence
  }

  private func append(_ buffer: CVPixelBuffer, at: CMTime) {
    guard video.isReadyForMoreMediaData, began == nil || at > lastAt else { return }
    if began == nil {
      began = at
      writer.startSession(atSourceTime: at)
      small?.begin(at: at)
      startedAt = wall() - (Self.now() - at).seconds * 1000 // nothing left out yet
      clocksFromHere()
      answerWaiting()
    }
    guard adaptor.append(buffer, withPresentationTime: at) else { return check() }
    small?.append(buffer, at: at)
    last = buffer
    lastAt = at
  }

  private func check() {
    if writer.status == .failed { failed() }
  }

  /// Finishes the file. `toNow`: the last picture holds until now.
  func finish(toNow: Bool) async -> Recorded {
    await withCheckedContinuation { (done: CheckedContinuation<Recorded, Never>) in
      queue.async { [self] in
        compareClocks()
        if toNow, !held, sleptFrom == nil, let last { append(last, at: Self.now() - left) }
        over = true
        again?.cancel()
        answerWaiting()
        guard let began else {
          writer.cancelWriting()
          small?.cancel()
          return done.resume(returning: Recorded(seconds: 0, bytes: 0))
        }
        // What came after the end of the file, for a sleep or a window that never came back.
        if let from = sleptFrom {
          gaps.append([from.wall, wall()])
        } else if !toNow {
          gaps.append([wall() - (Self.now() - left - lastAt).seconds * 1000, wall()])
        }
        let seconds = (lastAt - began).seconds, gaps = gaps
        video.markAsFinished()
        audio.markAsFinished()
        let file = file, small = small
        writer.finishWriting {
          Self.clearLeftovers(of: file)
          let whole = Recorded(seconds: seconds, bytes: Self.size(of: file), gaps: gaps)
          guard let small else { return done.resume(returning: whole) }
          small.finish { path in
            var with = whole
            with.small = path
            done.resume(returning: with)
          }
        }
      }
    }
  }

  static func size(of file: URL) -> Int {
    (try? FileManager.default.attributesOfItem(atPath: file.path)[.size] as? Int) ?? 0
  }

  /// What an earlier writer of this same file left beside it.
  private static func clearLeftovers(of file: URL) {
    let folder = file.deletingLastPathComponent(), prefix = file.lastPathComponent + ".sb-"
    for name in (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? [] where name.hasPrefix(prefix) {
      try? FileManager.default.removeItem(at: folder.appending(path: name))
    }
  }
}
