// Opus with the Mac's own converter: 20 ms a packet. What is sent is 48,000 samples a second, what is heard comes out
// at 16,000, which is what hearing takes.
import AVFoundation

private let loud = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 48_000, channels: 1, interleaved: false)!
let heard16 = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true)!
private let opus = AVAudioFormat(streamDescription: [AudioStreamBasicDescription(
  mSampleRate: 48_000, mFormatID: kAudioFormatOpus, mFormatFlags: 0, mBytesPerPacket: 0, mFramesPerPacket: 960,
  mBytesPerFrame: 0, mChannelsPerFrame: 1, mBitsPerChannel: 0, mReserved: 0)])!

/// Hands a converter one buffer, and then says that there is no more for now.
func once(_ buffer: AVAudioBuffer) -> AVAudioConverterInputBlock {
  nonisolated(unsafe) var next: AVAudioBuffer? = buffer
  return { _, status in
    defer { next = nil }
    status.pointee = next == nil ? .noDataNow : .haveData
    return next
  }
}

public final class OpusEncoder {
  private let converter = AVAudioConverter(from: loud, to: opus)!
  private var kept: [Float] = []

  public init() { converter.bitRate = 24_000 }

  /// The packets for these samples. What doesn't fill one waits for more.
  public func packets(_ samples: [Float]) -> [Data] {
    kept += samples
    var got: [Data] = []
    var at = 0
    while kept.count - at >= 960 {
      let block = AVAudioPCMBuffer(pcmFormat: loud, frameCapacity: 960)!
      block.frameLength = 960
      kept.withUnsafeBufferPointer { block.floatChannelData![0].update(from: $0.baseAddress! + at, count: 960) }
      at += 960
      got += encode(block)
    }
    kept.removeFirst(at)
    return got
  }

  /// What is left, filled up with silence.
  public func finish() -> [Data] {
    kept.isEmpty ? [] : packets([Float](repeating: 0, count: 960 - kept.count))
  }

  private func encode(_ block: AVAudioPCMBuffer) -> [Data] {
    var got: [Data] = []
    let feed = once(block)
    while true {
      let out = AVAudioCompressedBuffer(format: opus, packetCapacity: 8, maximumPacketSize: 1500)
      var error: NSError?
      let status = converter.convert(to: out, error: &error, withInputFrom: feed)
      for i in 0..<Int(out.packetCount) {
        let one = out.packetDescriptions![i]
        got.append(Data(bytes: out.data + Int(one.mStartOffset), count: Int(one.mDataByteSize)))
      }
      if status != .haveData || out.packetCount == 0 { return got }
    }
  }
}

public final class OpusDecoder {
  private let converter = AVAudioConverter(from: opus, to: heard16)!

  public init() {}

  /// 320 samples, always: a packet that can't be read is 20 ms of silence.
  public func samples(_ packet: Data) -> [Int16] {
    var got = [Int16](repeating: 0, count: 320)
    guard !packet.isEmpty, packet.count <= 1500 else { return got }
    let input = AVAudioCompressedBuffer(format: opus, packetCapacity: 1, maximumPacketSize: packet.count)
    packet.withUnsafeBytes { input.data.copyMemory(from: $0.baseAddress!, byteCount: packet.count) }
    input.packetCount = 1
    input.byteLength = UInt32(packet.count)
    input.packetDescriptions![0] = .init(mStartOffset: 0, mVariableFramesInPacket: 0, mDataByteSize: UInt32(packet.count))
    let out = AVAudioPCMBuffer(pcmFormat: heard16, frameCapacity: 2000)!
    var error: NSError?
    guard converter.convert(to: out, error: &error, withInputFrom: once(input)) != .error else {
      converter.reset()
      return got
    }
    // The first packet comes out short by what the codec holds back. The silence goes in front, where it was.
    let count = min(Int(out.frameLength), 320)
    for i in 0..<count { got[320 - count + i] = out.int16ChannelData![0][i] }
    return got
  }
}

/// The numbers of one voice's packets, which grow by one for every 20 ms.
public struct Incoming {
  private var next: UInt32?

  public init() {}

  /// How many packets are missing before this one. Nil: it came too late, or twice.
  public mutating func take(number: UInt32) -> Int? {
    let gap = next.map { Int(number) - Int($0) } ?? 0
    if gap < 0, gap > -500 { return nil }
    next = number &+ 1
    // Ten seconds without one, either way, is another call, not a gap to fill.
    return gap < 0 || gap > 500 ? 0 : gap
  }
}
