// A window's stream without a screen: made-up pictures and silence, in the host's time, as ScreenCaptureKit gives them.
import AVFoundation
import os
@testable import Hand

final class FakeFrames: Frames, @unchecked Sendable {
  struct Script: Sendable {
    var startTakes = Duration.zero
    var startFails: @Sendable (Int) -> Bool = { _ in false } // by the number of the start, from 1
    var stopHangs = false
    var onlyOnePicture = false
  }
  private let state = OSAllocatedUnfairLock(initialState: (log: [String](), starts: 0, pictures: 0))
  private var script = Script()
  private let light = OSAllocatedUnfairLock(initialState: false)
  /// The pictures turn light from now on, to find this moment in a file.
  func turnLight() { light.withLock { $0 = true } }
  private var sink: Sink = { _ in }
  private var stopped: @Sendable () -> Void = {}
  private var running: Task<Void, Never>?

  init(_ script: Script = Script()) { self.script = script }
  var log: [String] { state.withLock { $0.log } }
  var pictures: Int { state.withLock { $0.pictures } }
  private func note(_ words: String) { state.withLock { $0.log.append(words) } }

  var make: MakeFrames {
    { _, sink, stopped in
      self.sink = sink
      self.stopped = stopped
      return self
    }
  }
  /// As when the system ends the stream by itself.
  func stops() {
    running?.cancel()
    stopped()
  }

  func start(_ window: Seen) async throws {
    let number = state.withLock { $0.starts += 1; return $0.starts }
    note("start \(window.id)")
    try? await Task.sleep(for: script.startTakes)
    if script.startFails(number) { throw Sorry("No stream.") }
    note("started \(window.id)")
    let sink = sink, once = script.onlyOnePicture
    running = Task { [state, light] in
      var made = 0
      while !Task.isCancelled {
        let now = CMClockGetTime(CMClockGetHostTimeClock())
        if !once || made == 0 {
          made += 1
          state.withLock { $0.pictures += 1 }
          sink(.picture(Self.picture(made, light: light.withLock { $0 }), now))
        } else {
          sink(.nothing)
        }
        sink(.sound(Self.silence(at: now)))
        try? await Task.sleep(for: .milliseconds(100))
      }
    }
  }
  func aim(_ window: Seen) async throws { note("aim \(window.id)") }
  func stop() async {
    note("stop")
    running?.cancel()
    if script.stopHangs { await withUnsafeContinuation { (_: UnsafeContinuation<Void, Never>) in } }
  }

  /// A grey picture with a block that moves.
  static func picture(_ number: Int, light: Bool = false) -> CVPixelBuffer {
    var made: CVPixelBuffer?
    CVPixelBufferCreate(nil, 1280, 800, kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange, nil, &made)
    let buffer = made!
    CVPixelBufferLockBaseAddress(buffer, [])
    for plane in 0...1 {
      let base = CVPixelBufferGetBaseAddressOfPlane(buffer, plane)!
      memset(base, plane == 0 && light ? 235 : 128, CVPixelBufferGetBytesPerRowOfPlane(buffer, plane) * CVPixelBufferGetHeightOfPlane(buffer, plane))
    }
    let row = CVPixelBufferGetBytesPerRowOfPlane(buffer, 0), base = CVPixelBufferGetBaseAddressOfPlane(buffer, 0)!
    for y in 100..<200 { memset(base + y * row + (number * 40) % 1100, 235, 100) }
    CVPixelBufferUnlockBaseAddress(buffer, [])
    return buffer
  }

  /// A tenth of a second of silence.
  static func silence(at: CMTime) -> CMSampleBuffer {
    var format = AudioStreamBasicDescription(mSampleRate: 48000, mFormatID: kAudioFormatLinearPCM,
      mFormatFlags: kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked, mBytesPerPacket: 4, mFramesPerPacket: 1, mBytesPerFrame: 4,
      mChannelsPerFrame: 1, mBitsPerChannel: 32, mReserved: 0)
    var description: CMAudioFormatDescription?
    CMAudioFormatDescriptionCreate(allocator: nil, asbd: &format, layoutSize: 0, layout: nil, magicCookieSize: 0, magicCookie: nil,
                                   extensions: nil, formatDescriptionOut: &description)
    var block: CMBlockBuffer?
    CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: 19200, blockAllocator: nil, customBlockSource: nil,
                                       offsetToData: 0, dataLength: 19200, flags: kCMBlockBufferAssureMemoryNowFlag, blockBufferOut: &block)
    CMBlockBufferFillDataBytes(with: 0, blockBuffer: block!, offsetIntoDestination: 0, dataLength: 19200)
    var sample: CMSampleBuffer?
    CMAudioSampleBufferCreateReadyWithPacketDescriptions(allocator: nil, dataBuffer: block!, formatDescription: description!,
      sampleCount: 4800, presentationTimeStamp: at, packetDescriptions: nil, sampleBufferOut: &sample)
    return sample!
  }
}
