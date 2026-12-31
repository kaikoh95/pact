// One window: the display with only that window on it, cut to the window, since ScreenCaptureKit's filter for a single
// window stalls after about a second. The whole main display: everything on it but Pact's own app.
import AppKit
import CoreMedia
import CoreVideo
import ScreenCaptureKit
import os

enum Sample: @unchecked Sendable {
  case picture(CVPixelBuffer, CMTime)
  case sound(CMSampleBuffer)
  case nothing
}
typealias Sink = @Sendable (Sample) -> Void

struct Profile: Equatable, Sendable {
  var width, height, rate: Int
  var sound: Bool
  static let watching = Profile(width: 640, height: 400, rate: 4, sound: false)
  static let recording = Profile(width: 1280, height: 800, rate: 10, sound: true)
}

protocol Frames: Sendable {
  func start(_ window: Seen) async throws
  func aim(_ window: Seen) async throws
  func stop() async
}
typealias MakeFrames = @Sendable (Profile, @escaping Sink, _ stopped: @escaping @Sendable () -> Void) -> any Frames

final class WindowStream: NSObject, Frames, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
  static let make: MakeFrames = { profile, sink, stopped in WindowStream(profile, sink: sink, stopped: stopped) }
  static let display: MakeFrames = { profile, sink, stopped in WindowStream(profile, sink: sink, stopped: stopped, whole: true) }
  /// The same for the person themselves, with Pact's window, which a tap of theirs from afar can land on.
  static let mine: MakeFrames = { profile, sink, stopped in WindowStream(profile, sink: sink, stopped: stopped, whole: true, mine: true) }

  private let profile: Profile
  private let whole, mine: Bool
  private let sink: Sink
  private let stopped: @Sendable () -> Void
  private let queue = DispatchQueue(label: "pact.stream")
  private let stream = OSAllocatedUnfairLock<SCStream?>(uncheckedState: nil)
  private let stops = OSAllocatedUnfairLock(initialState: 0)

  private init(_ profile: Profile, sink: @escaping Sink, stopped: @escaping @Sendable () -> Void, whole: Bool = false, mine: Bool = false) {
    self.profile = profile
    self.whole = whole
    self.mine = mine
    self.sink = sink
    self.stopped = stopped
  }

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

  /// The main display without Pact's own app, whichever process of Pact this is.
  static func withoutPact() async throws -> SCContentFilter {
    let all = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    guard let display = all.displays.first(where: { $0.displayID == CGMainDisplayID() }) else { throw Sorry("Pact couldn't find the screen.") }
    let own = all.applications.filter { $0.processID == getpid() || $0.bundleIdentifier == Windows.pact }
    return SCContentFilter(display: display, excludingApplications: own, exceptingWindows: [])
  }

  /// The main display without Pact's layer, which their own page draws for itself.
  private static func withoutLayer() async throws -> SCContentFilter {
    let all = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false), layer = Windows.layer()
    guard let display = all.displays.first(where: { $0.displayID == CGMainDisplayID() }) else { throw Sorry("Pact couldn't find the screen.") }
    return SCContentFilter(display: display, excludingWindows: all.windows.filter { layer.contains($0.windowID) })
  }

  static func picture(longest: Int) async throws -> (image: CGImage, scale: Double) {
    let filter = try await withoutPact()
    let size = filter.contentRect.size
    let scale = min(Double(filter.pointPixelScale), Double(max(1, longest)) / max(size.width, size.height, 1))
    let configuration = SCStreamConfiguration()
    configuration.width = max(2, Int(size.width * scale))
    configuration.height = max(2, Int(size.height * scale))
    configuration.showsCursor = true
    configuration.scalesToFit = true
    return (try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: configuration), scale)
  }

  private func target(_ window: Seen) async throws -> (SCContentFilter, SCStreamConfiguration) {
    let configuration = SCStreamConfiguration()
    configuration.width = profile.width
    configuration.height = profile.height
    configuration.scalesToFit = true
    configuration.preservesAspectRatio = true
    configuration.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(profile.rate))
    configuration.queueDepth = 5
    configuration.pixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
    configuration.capturesAudio = profile.sound
    configuration.sampleRate = 48000
    configuration.channelCount = 1
    configuration.excludesCurrentProcessAudio = true
    if whole {
      configuration.showsCursor = !(mine && window.bare)
      return (try await mine ? Self.withoutLayer() : Self.withoutPact(), configuration)
    }
    let all = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
    guard let now = all.windows.first(where: { $0.windowID == window.id }),
          let cut = Self.cut(now.frame, displays: all.displays.map(\.frame)) else { throw Windows.gone }
    configuration.sourceRect = cut.source
    configuration.includeChildWindows = false
    configuration.showsCursor = Windows.order().first == window.id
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
