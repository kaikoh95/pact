// The file of a call: everything Mix adds up, written as it gets old enough. The kind of file is the one its name says.
import AVFoundation

public final class Recording: @unchecked Sendable {
  private let lock = NSLock()
  private var open: (file: AVAudioFile, url: URL, mix: Mix, began: ContinuousClock.Instant, started: Int, written: Int)?

  public init() {}

  public func start(_ url: URL) -> Bool {
    let settings: [String: Any] = url.pathExtension == "wav"
      ? [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16_000, AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 16]
      : [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 16_000, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 32_000]
    return lock.withLock {
      guard open == nil, let file = try? AVAudioFile(forWriting: url, settings: settings, commonFormat: .pcmFormatInt16, interleaved: true) else { return false }
      try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
      open = (file, url, Mix(), .now, Int(Date.now.timeIntervalSince1970 * 1000), 0)
      return true
    }
  }

  private func now(_ began: ContinuousClock.Instant) -> Int {
    let gone = began.duration(to: .now).components
    return Int(gone.seconds) * 16_000 + Int(gone.attoseconds / 62_500_000_000_000)
  }

  public func add(_ samples: [Int16], voice: Mix.Voice, number: Int) {
    lock.withLock {
      guard var one = open else { return }
      let now = now(one.began)
      one.mix.add(samples, voice: voice, number: number, now: now)
      // Two seconds are kept back, for whatever is still on its way.
      one.written += write(one.mix.take(upTo: now - 32_000), to: one.file)
      open = one
    }
  }

  public func hush() {
    lock.withLock {
      guard var one = open else { return }
      one.mix.hush(now: now(one.began))
      open = one
    }
  }

  private func write(_ samples: [Int16], to file: AVAudioFile) -> Int {
    guard !samples.isEmpty, let block = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(samples.count)) else { return 0 }
    block.frameLength = block.frameCapacity
    samples.withUnsafeBufferPointer { block.int16ChannelData![0].update(from: $0.baseAddress!, count: samples.count) }
    return (try? file.write(from: block)) == nil ? 0 : samples.count
  }

  public func end() -> (started: Int, seconds: Double, bytes: Int)? {
    lock.withLock {
      guard var one = open else { return nil }
      open = nil
      one.written += write(one.mix.finish(), to: one.file)
      one.file.close()
      let bytes = (try? FileManager.default.attributesOfItem(atPath: one.url.path)[.size] as? Int) ?? 0
      return (one.started, Double(one.written) / 16_000, bytes)
    }
  }
}
