// One stream of one window, for watching and recording: the display with only that window on it, cut to the window.
// ScreenCaptureKit's filter for a single window stalls after about a second.
import AppKit
import CoreMedia
import CoreVideo
import ScreenCaptureKit
import os

/// What comes out of a window's stream.
enum Sample: @unchecked Sendable {
  case picture(CVPixelBuffer, CMTime)
  case sound(CMSampleBuffer)
  /// The stream says that there is nothing new. Time passed all the same.
  case nothing
}
typealias Sink = @Sendable (Sample) -> Void

/// Watching alone is small and slow. A recording is bigger, with sound, and serves for watching as well.
struct Profile: Equatable, Sendable {
  var width, height, rate: Int
  var sound: Bool
  static let watching = Profile(width: 640, height: 400, rate: 4, sound: false)
  static let recording = Profile(width: 1280, height: 800, rate: 10, sound: true)
}

/// One window's pictures, and sound.
protocol Frames: Sendable {
  func start(_ window: Seen) async throws
  /// The same stream goes on with another window, or with this one where it is now.
  func aim(_ window: Seen) async throws
  func stop() async
}
/// `stopped` is called when the system ends the stream by itself.
typealias MakeFrames = @Sendable (Profile, @escaping Sink, _ stopped: @escaping @Sendable () -> Void) -> any Frames

final class WindowStream: NSObject, Frames, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
  static let make: MakeFrames = { profile, sink, stopped in WindowStream(profile, sink: sink, stopped: stopped) }

  private let profile: Profile
  private let sink: Sink
  private let stopped: @Sendable () -> Void
  private let queue = DispatchQueue(label: "pact.stream")
  private let stream = OSAllocatedUnfairLock<SCStream?>(uncheckedState: nil)
  private let stops = OSAllocatedUnfairLock(initialState: 0)

  private init(_ profile: Profile, sink: @escaping Sink, stopped: @escaping @Sendable () -> Void) {
    self.profile = profile
    self.sink = sink
    self.stopped = stopped
  }

  /// Where a window is on the display that has most of it, in that display's own points.
  static func cut(_ window: CGRect, displays: [CGRect]) -> (display: Int, source: CGRect)? {
    let areas = displays.map { display in
      let shared = display.intersection(window)
      return shared.isNull ? 0 : shared.width * shared.height
    }
    guard let most = areas.indices.max(by: { areas[$0] < areas[$1] }), areas[most] > 0 else { return nil }
    let display = displays[most]
    return (most, window.intersection(display).offsetBy(dx: -display.minX, dy: -display.minY))
  }

  func start(_ window: Seen) async throws {
    let before = stops.withLock { $0 }
    // Without the switch, asking for the list of windows would ask the person.
    guard CGPreflightScreenCaptureAccess() else { throw Sorry("Pact may not see the screen yet.") }
    let (filter, configuration) = try await target(window)
    let made = SCStream(filter: filter, configuration: configuration, delegate: self)
    try made.addStreamOutput(self, type: .screen, sampleHandlerQueue: queue)
    if profile.sound { try made.addStreamOutput(self, type: .audio, sampleHandlerQueue: queue) }
    stream.withLockUnchecked { $0 = made }
    try await made.startCapture()
    // macOS can't stop a stream that is only starting: it runs on. So one stopped meanwhile is stopped now.
    if stops.withLock({ $0 }) != before {
      stream.withLockUnchecked { if $0 === made { $0 = nil } }
      try? await made.stopCapture()
    }
  }

  func aim(_ window: Seen) async throws {
    guard let stream = stream.withLockUnchecked({ $0 }) else { return }
    let (filter, configuration) = try await target(window)
    try await stream.updateContentFilter(filter)
    try await stream.updateConfiguration(configuration)
  }

  func stop() async {
    stops.withLock { $0 += 1 }
    let made = stream.withLockUnchecked { one in defer { one = nil }; return one }
    try? await made?.stopCapture()
  }

  private func target(_ window: Seen) async throws -> (SCContentFilter, SCStreamConfiguration) {
    let all = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
    guard let now = all.windows.first(where: { $0.windowID == window.id }),
          let cut = Self.cut(now.frame, displays: all.displays.map(\.frame)) else { throw Windows.gone }
    let configuration = SCStreamConfiguration()
    configuration.width = profile.width
    configuration.height = profile.height
    configuration.sourceRect = cut.source
    configuration.scalesToFit = true
    configuration.preservesAspectRatio = true
    configuration.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(profile.rate))
    configuration.queueDepth = 5
    configuration.includeChildWindows = false
    configuration.pixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
    // The person's pointer belongs in the picture only while they can be in this window.
    configuration.showsCursor = Windows.order().first == window.id
    configuration.capturesAudio = profile.sound
    configuration.sampleRate = 48000
    configuration.channelCount = 1
    configuration.excludesCurrentProcessAudio = true
    // What lies over it and belongs with it, for whoever asked for that. The cut stays the window's own.
    let over = window.over.isEmpty ? [] : all.windows.filter { window.over.contains($0.windowID) }
    return (SCContentFilter(display: all.displays[cut.display], including: [now] + over), configuration)
  }

  func stream(_ stream: SCStream, didOutputSampleBuffer buffer: CMSampleBuffer, of type: SCStreamOutputType) {
    if type == .audio { return sink(.sound(buffer)) }
    let attachments = (CMSampleBufferGetSampleAttachmentsArray(buffer, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]])?.first
    let status = (attachments?[.status] as? Int).flatMap(SCFrameStatus.init(rawValue:))
    guard status == .complete || status == .started, let picture = buffer.imageBuffer else { return sink(.nothing) }
    sink(.picture(picture, CMSampleBufferGetPresentationTimeStamp(buffer)))
  }

  func stream(_ stream: SCStream, didStopWithError error: any Error) {
    let ours = self.stream.withLockUnchecked { one in
      guard one === stream else { return false }
      one = nil
      return true
    }
    if ours { stopped() }
  }
}
