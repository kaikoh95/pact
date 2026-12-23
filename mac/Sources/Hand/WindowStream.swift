// One stream of one window, for watching and recording.
import CoreMedia
import CoreVideo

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
