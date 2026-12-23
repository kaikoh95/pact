// The .mp4 of one recording, written as it goes in pieces of two seconds, so that a crash loses at most the last one.
import AVFoundation

final class Movie: @unchecked Sendable {
  private let queue = DispatchQueue(label: "pact.movie")
  private let file: URL
  private let writer: AVAssetWriter
  private let video, audio: AVAssetWriterInput
  private let adaptor: AVAssetWriterInputPixelBufferAdaptor
  private let failed: @Sendable () -> Void

  // Only on the queue.
  private var last: CVPixelBuffer?
  private var lastAt = CMTime.zero
  private var began: CMTime?
  private var held = false, over = false
  private var startedAt: Double?
  private var waiting: [CheckedContinuation<Double?, Never>] = []
  private var again: DispatchSourceTimer?

  private static func now() -> CMTime { CMClockGetTime(CMClockGetHostTimeClock()) }

  /// Refuses a file that is there already.
  init(file: URL, failed: @escaping @Sendable () -> Void) throws {
    let folder = file.deletingLastPathComponent()
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    Self.clearLeftovers(of: file)
    guard !FileManager.default.fileExists(atPath: file.path) else { throw Sorry("There is already a file where that recording would go.") }
    self.file = file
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
    let timer = DispatchSource.makeTimerSource(queue: queue)
    timer.schedule(deadline: .now() + 0.5, repeating: 0.5)
    timer.setEventHandler { [weak self] in self?.repeatStill() }
    timer.resume()
    again = timer
  }

  func take(_ sample: Sample) {
    queue.async { [self] in
      guard !over, !held else { return }
      switch sample {
      case .picture(let buffer, let at): append(buffer, at: at)
      case .sound(let sound):
        // Sound from before the first picture has no place in the file.
        guard let began, audio.isReadyForMoreMediaData, CMSampleBufferGetPresentationTimeStamp(sound) >= began else { return }
        if !audio.append(sound) { check() }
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

  /// The same picture again, so that a still page has its length and the pieces go on.
  private func repeatStill() {
    let now = Self.now()
    if !over, !held, let last, (now - lastAt).seconds > 0.9 { append(last, at: now) }
  }

  private func append(_ buffer: CVPixelBuffer, at: CMTime) {
    guard video.isReadyForMoreMediaData, began == nil || at > lastAt else { return }
    if began == nil {
      began = at
      writer.startSession(atSourceTime: at)
      startedAt = (Date().timeIntervalSince1970 - (Self.now() - at).seconds) * 1000
      answerWaiting()
    }
    guard adaptor.append(buffer, withPresentationTime: at) else { return check() }
    last = buffer
    lastAt = at
  }

  private func check() {
    if writer.status == .failed { failed() }
  }

  /// Finishes the file. `toNow`: the last picture holds until now.
  func finish(toNow: Bool) async -> (seconds: Double, bytes: Int) {
    await withCheckedContinuation { (done: CheckedContinuation<(seconds: Double, bytes: Int), Never>) in
      queue.async { [self] in
        if toNow, !held, let last { append(last, at: Self.now()) }
        over = true
        again?.cancel()
        answerWaiting()
        guard let began else {
          writer.cancelWriting()
          return done.resume(returning: (0, 0))
        }
        let seconds = (lastAt - began).seconds
        video.markAsFinished()
        audio.markAsFinished()
        let file = file
        writer.finishWriting {
          Self.clearLeftovers(of: file)
          done.resume(returning: (seconds, Self.size(of: file)))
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
