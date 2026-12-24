// The file of a call: everything Mix adds up, written as it gets old enough. The kind of file is the one its name says.
import AVFoundation

public final class Recording: @unchecked Sendable {
  /// Kept back, for whatever is still on its way. With the pieces below and the step of the clock it stays inside
  /// the 2 seconds that may be lost when the program is ended without a word.
  private static let held = 16_000
  private let lock = NSLock()
  private let clock = DispatchQueue(label: "io.kaikoh.pact.voice.recording")
  private var open: (file: SoundFile, url: URL, mix: Mix, began: ContinuousClock.Instant, started: Int, written: Int)?
  private var tick: DispatchSourceTimer?
  private var broken = false
  private let failed: () -> Void
  private let make: (URL) -> SoundFile?

  /// `failed` is told once, if the file stops taking sound. What is in it stays.
  public convenience init(failed: @escaping @Sendable () -> Void = {}) {
    self.init(failed: failed, make: { url -> SoundFile? in url.pathExtension == "wav" ? Plain(url) : InPieces(url) })
  }

  init(failed: @escaping () -> Void, make: @escaping (URL) -> SoundFile?) {
    self.failed = failed
    self.make = make
  }

  public func start(_ url: URL) -> Bool {
    lock.withLock {
      guard open == nil, let file = make(url) else { return false }
      broken = false
      try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
      open = (file, url, Mix(), .now, Int(Date.now.timeIntervalSince1970 * 1000), 0)
      // By the clock, not by what arrives: what Pact said is written also when nothing comes after it.
      let tick = DispatchSource.makeTimerSource(queue: clock)
      tick.schedule(deadline: .now() + 0.25, repeating: 0.25)
      tick.setEventHandler { [weak self] in self?.keep() }
      tick.resume()
      self.tick = tick
      return true
    }
  }

  private func now(_ began: ContinuousClock.Instant) -> Int {
    let gone = began.duration(to: .now).components
    return Int(gone.seconds) * 16_000 + Int(gone.attoseconds / 62_500_000_000_000)
  }

  public func add(_ samples: [Int16], voice: Mix.Voice, number: Int) {
    lock.withLock {
      guard !broken, var one = open else { return }
      one.mix.add(samples, voice: voice, number: number, now: now(one.began))
      open = one
    }
  }

  /// Writes what is old enough. A quiet time is written too, so that the file runs as long as the call.
  private func keep() {
    let stopped = lock.withLock {
      guard !broken, var one = open else { return false }
      let samples = one.mix.take(through: now(one.began) - Self.held)
      if !samples.isEmpty {
        if one.file.write(samples) { one.written += samples.count } else { broken = true }
      }
      if broken { one.mix = Mix() } // nothing waits for a file that takes nothing
      open = one
      return broken
    }
    if stopped { failed() }
  }

  public func hush() {
    lock.withLock {
      guard var one = open else { return }
      one.mix.hush(now: now(one.began))
      open = one
    }
  }

  public func end() -> (started: Int, seconds: Double, bytes: Int)? {
    lock.withLock {
      guard var one = open else { return nil }
      open = nil
      tick?.cancel()
      tick = nil
      let rest = one.mix.finish()
      if !broken, !rest.isEmpty, one.file.write(rest) { one.written += rest.count }
      one.file.close()
      let bytes = (try? FileManager.default.attributesOfItem(atPath: one.url.path)[.size] as? Int) ?? 0
      return (one.started, Double(one.written) / 16_000, bytes)
    }
  }
}

protocol SoundFile {
  func write(_ samples: [Int16]) -> Bool
  func close()
}

/// Samples as they are, for a .wav.
private final class Plain: SoundFile {
  private let file: AVAudioFile

  init?(_ url: URL) {
    let settings: [String: Any] = [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16_000, AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 16]
    guard let file = try? AVAudioFile(forWriting: url, settings: settings, commonFormat: .pcmFormatInt16, interleaved: true) else { return nil }
    self.file = file
  }

  func write(_ samples: [Int16]) -> Bool {
    guard let block = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(samples.count)) else { return false }
    block.frameLength = block.frameCapacity
    samples.withUnsafeBufferPointer { block.int16ChannelData![0].update(from: $0.baseAddress!, count: samples.count) }
    return (try? file.write(from: block)) != nil
  }

  func close() { file.close() }
}

/// The file's own rate: three samples for each one that is mixed. Each lies on the line between its neighbours, so
/// nothing is added to the sound but the rate. `last`: the sample before these, which the first ones lean on.
func upsampled(_ samples: [Int16], last: Int16) -> [Int16] {
  var out = [Int16](repeating: 0, count: samples.count * 3)
  var before = Int32(last)
  for (i, sample) in samples.enumerated() {
    let now = Int32(sample)
    out[i * 3] = Int16((before * 2 + now) / 3)
    out[i * 3 + 1] = Int16((before + now * 2) / 3)
    out[i * 3 + 2] = sample
    before = now
  }
  return out
}

/// AAC, one channel, 48,000 a second, 64 kbit, in pieces of half a second, each readable by itself once it is there:
/// the file of a call that was cut off opens like any other, up to its last pieces. Refuses a file that is there already.
private final class InPieces: SoundFile {
  private static let rate: Int32 = 48_000
  private var last: Int16 = 0
  private let writer: AVAssetWriter
  private let input: AVAssetWriterInput
  private let format: CMAudioFormatDescription
  private var count: Int64 = 0
  private var waiting: [Int16] = []

  init?(_ url: URL) {
    var plain = AudioStreamBasicDescription(
      mSampleRate: Float64(Self.rate), mFormatID: kAudioFormatLinearPCM, mFormatFlags: kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked,
      mBytesPerPacket: 2, mFramesPerPacket: 1, mBytesPerFrame: 2, mChannelsPerFrame: 1, mBitsPerChannel: 16, mReserved: 0)
    var format: CMAudioFormatDescription?
    CMAudioFormatDescriptionCreate(allocator: nil, asbd: &plain, layoutSize: 0, layout: nil, magicCookieSize: 0, magicCookie: nil, extensions: nil, formatDescriptionOut: &format)
    guard let format, let writer = try? AVAssetWriter(outputURL: url, fileType: .m4a) else { return nil }
    writer.movieFragmentInterval = CMTime(seconds: 0.5, preferredTimescale: 600)
    writer.initialMovieFragmentInterval = CMTime(seconds: 0.5, preferredTimescale: 600)
    // With it on, nothing could be read after a kill.
    writer.shouldOptimizeForNetworkUse = false
    input = AVAssetWriterInput(mediaType: .audio, outputSettings: [
      AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: Int(Self.rate), AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 64_000,
    ])
    input.expectsMediaDataInRealTime = true
    writer.add(input)
    guard writer.startWriting() else { return nil }
    writer.startSession(atSourceTime: .zero)
    self.writer = writer
    self.format = format
  }

  /// What the writer can't take yet goes with the next.
  func write(_ samples: [Int16]) -> Bool {
    guard writer.status == .writing else {
      waiting = []
      return false
    }
    waiting += upsampled(samples, last: last)
    last = samples.last ?? last
    _ = send()
    return writer.status == .writing
  }

  private func send() -> Bool {
    guard !waiting.isEmpty, input.isReadyForMoreMediaData else { return false }
    let length = waiting.count * 2
    var block: CMBlockBuffer?, buffer: CMSampleBuffer?
    CMBlockBufferCreateWithMemoryBlock(
      allocator: nil, memoryBlock: nil, blockLength: length, blockAllocator: nil, customBlockSource: nil,
      offsetToData: 0, dataLength: length, flags: kCMBlockBufferAssureMemoryNowFlag, blockBufferOut: &block)
    guard let block else { return false }
    _ = waiting.withUnsafeBytes { CMBlockBufferReplaceDataBytes(with: $0.baseAddress!, blockBuffer: block, offsetIntoDestination: 0, dataLength: length) }
    CMAudioSampleBufferCreateReadyWithPacketDescriptions(
      allocator: nil, dataBuffer: block, formatDescription: format, sampleCount: waiting.count,
      presentationTimeStamp: CMTime(value: count, timescale: Self.rate), packetDescriptions: nil, sampleBufferOut: &buffer)
    guard let buffer, input.append(buffer) else { return false }
    count += Int64(waiting.count)
    waiting = []
    return true
  }

  /// Waits for the writer: whoever ends a recording is on a queue of its own.
  func close() {
    // A writer that has failed is left as it is: what it wrote can be read, and finishing it would be an error.
    guard writer.status == .writing else { return }
    for _ in 0..<200 where !waiting.isEmpty && !send() { Thread.sleep(forTimeInterval: 0.005) }
    input.markAsFinished()
    let done = DispatchSemaphore(value: 0)
    writer.finishWriting { done.signal() }
    _ = done.wait(timeout: .now() + 10)
  }
}
