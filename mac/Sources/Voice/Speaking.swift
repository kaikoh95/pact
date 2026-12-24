// Words into speech with Apple's voices. Nothing is played: the samples go out as packets, and into the recording.
import AVFoundation

/// The voice a language is spoken with, and whether a larger one than the small kind is on this Mac.
public struct Speaks: Codable, Equatable, Sendable {
  public var language: String
  public var voice: String?
  public var better: Bool

  public init(language: String, voice: String?, better: Bool) {
    (self.language, self.voice, self.better) = (language, voice, better)
  }
}

public final class Speaking: @unchecked Sendable {
  public struct Heard: Sendable {
    public var packet: @Sendable (Data) -> Void
    public var samples: @Sendable ([Int16]) -> Void // the same sound at 16,000 a second, for the recording
    public var began: @Sendable () -> Void // the first packet has left
    public var done: @Sendable () -> Void // the last one has
    public init(packet: @escaping @Sendable (Data) -> Void, samples: @escaping @Sendable ([Int16]) -> Void = { _ in },
                began: @escaping @Sendable () -> Void = {}, done: @escaping @Sendable () -> Void = {}) {
      (self.packet, self.samples, self.began, self.done) = (packet, samples, began, done)
    }
  }

  /// One sentence on its way. Only the one that is current may send anything.
  private final class Sentence {
    let heard: Heard
    let encoder = OpusEncoder()
    var up: AVAudioConverter?
    var down: AVAudioConverter?
    var began = false
    init(_ heard: Heard) { self.heard = heard }
  }

  private let synthesizer = AVSpeechSynthesizer()
  private let lock = NSLock()
  private var current: Sentence?

  public init() {}

  /// The Mac's best voice for a language. Of equally good ones, the one the Mac itself would take.
  public static func voice(for language: String) -> AVSpeechSynthesisVoice? {
    let mine = AVSpeechSynthesisVoice.currentLanguageCode()
    let usual = AVSpeechSynthesisVoice(language: mine.hasPrefix(language + "-") ? mine : language)
    let all = AVSpeechSynthesisVoice.speechVoices().filter { $0.language == language || $0.language.hasPrefix(language + "-") }
    let best = all.map(\.quality.rawValue).max()
    if let usual, usual.quality.rawValue == best { return usual }
    return all.first { $0.quality.rawValue == best && $0.language == usual?.language } ?? all.first { $0.quality.rawValue == best }
  }

  /// Another of the Mac's voices for a language, for someone made up: counted from the best, and round again when
  /// there are fewer. Nil: none speaks it.
  public static func voice(for language: String, nth: Int) -> AVSpeechSynthesisVoice? {
    guard nth > 0, let first = voice(for: language) else { return voice(for: language) }
    let rest = AVSpeechSynthesisVoice.speechVoices()
      .filter { ($0.language == language || $0.language.hasPrefix(language + "-")) && $0.identifier != first.identifier }
      .sorted { ($0.quality.rawValue, $1.identifier) > ($1.quality.rawValue, $0.identifier) }
    let all = [first] + rest
    return all[nth % all.count]
  }

  /// Apple's rate is no factor: these give the lengths nearest to the speeds in Settings.
  static func rate(_ speed: Double) -> Float {
    speed < 0.9 ? 0.35 : speed < 1.1 ? AVSpeechUtteranceDefaultSpeechRate : speed < 1.4 ? 0.54 : 0.575
  }

  /// A silent sentence, so that the first real one isn't the slow one.
  public func ready(_ language: String) {
    say(" .", in: language, speed: 1, Heard(packet: { _ in }))
  }

  /// False: no voice here speaks the language.
  @discardableResult
  public func say(_ words: String, in language: String, speed: Double, voice nth: Int = 0, _ heard: Heard) -> Bool {
    guard let voice = Self.voice(for: language, nth: nth) else { return false }
    let utterance = AVSpeechUtterance(string: words)
    utterance.voice = voice
    utterance.rate = Self.rate(speed)
    let sentence = Sentence(heard)
    // Stopping a synthesizer that says nothing still costs a tenth of a second at the next sentence.
    let busy = lock.withLock {
      defer { current = sentence }
      return current != nil
    }
    nonisolated(unsafe) let (one, box) = (utterance, sentence)
    DispatchQueue.main.async { [self] in
      if busy { synthesizer.stopSpeaking(at: .immediate) }
      synthesizer.write(one) { [self] buffer in
        guard let buffer = buffer as? AVAudioPCMBuffer else { return }
        take(buffer, for: box)
      }
    }
    return true
  }

  /// After this returns, no more of what was being said goes out.
  public func hush() {
    lock.withLock { current = nil }
    DispatchQueue.main.async { [self] in _ = synthesizer.stopSpeaking(at: .immediate) }
  }

  private func take(_ buffer: AVAudioPCMBuffer, for sentence: Sentence) {
    lock.withLock {
      guard current === sentence else { return }
      let last = buffer.frameLength == 0
      var packets: [Data] = []
      if !last {
        let loud = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 48_000, channels: 1, interleaved: false)!
        sentence.up = sentence.up ?? AVAudioConverter(from: buffer.format, to: loud)
        sentence.down = sentence.down ?? AVAudioConverter(from: buffer.format, to: heard16)
        if let got = convert(buffer, with: sentence.up!) {
          packets = sentence.encoder.packets(Array(UnsafeBufferPointer(start: got.floatChannelData![0], count: Int(got.frameLength))))
        }
        if let got = convert(buffer, with: sentence.down!) {
          sentence.heard.samples(Array(UnsafeBufferPointer(start: got.int16ChannelData![0], count: Int(got.frameLength))))
        }
      } else {
        packets = sentence.encoder.finish()
      }
      for packet in packets {
        sentence.heard.packet(packet)
        if !sentence.began {
          sentence.began = true
          sentence.heard.began()
        }
      }
      // Some voices end with more than one empty buffer: only the first counts.
      if last {
        current = nil
        sentence.heard.done()
      }
    }
  }

  private func convert(_ buffer: AVAudioPCMBuffer, with converter: AVAudioConverter) -> AVAudioPCMBuffer? {
    let room = Double(buffer.frameLength) * converter.outputFormat.sampleRate / buffer.format.sampleRate
    guard let out = AVAudioPCMBuffer(pcmFormat: converter.outputFormat, frameCapacity: AVAudioFrameCount(room) + 64) else { return nil }
    var error: NSError?
    return converter.convert(to: out, error: &error, withInputFrom: once(buffer)) == .error ? nil : out
  }
}
