// What `Hands` keeps for watching, recording and the switches, and what the app tells it.
import CoreGraphics
import Foundation

final class Watching: Sendable {
  let recordings: Recordings
  let switches: Switches
  private let watch: Watch
  private let ready: Task<Void, Never>
  private let accessibility: Heard

  /// `person`: whether to listen for the person, which tests don't.
  init(frames: @escaping MakeFrames = WindowStream.make, person: Bool = true, say: @escaping @Sendable (Told) -> Void) {
    let recordings = Recordings(frames: frames, say: say)
    let watch = Watch(say: say, recordings: recordings, frames: frames)
    let switches = Switches(say: say)
    (self.recordings, self.watch, self.switches) = (recordings, watch, switches)
    ready = Task { await watch.start(person: person) }
    // macOS says when somebody changed who may use accessibility. The switch itself follows a moment later.
    accessibility = Heard(DistributedNotificationCenter.default().addObserver(forName: .init("com.apple.accessibility.api"), object: nil, queue: nil) { _ in
      Task {
        try? await Task.sleep(for: .milliseconds(300))
        await switches.look()
      }
    })
  }

  /// Asked by the service when it finds the hands: the switches, and before them whether the Mac is locked.
  func state() async -> SwitchState {
    await ready.value
    await watch.tellIfLocked()
    return await switches.state()
  }

  func watch(_ windows: [Int]) async {
    await ready.value
    await watch.watch(windows)
  }

  // Not before the watching has joined the recordings, or it wouldn't see their windows go.
  func record(_ window: Seen, file: String) async throws -> Double {
    await ready.value
    return try await recordings.start(window, file: file)
  }

  func settle(_ window: CGWindowID, quiet: Duration = .milliseconds(300), most: Duration) async -> Bool {
    await watch.settle(window, quiet: quiet, most: most)
  }

  /// Finishes every recording and stops watching.
  func end() async {
    DistributedNotificationCenter.default().removeObserver(accessibility.token)
    async let files: Void = recordings.endAll()
    async let rest: Void = watch.end()
    _ = await (files, rest)
  }
}

/// A notification's token, which may be handed back from anywhere.
private final class Heard: @unchecked Sendable {
  let token: any NSObjectProtocol
  init(_ token: any NSObjectProtocol) { self.token = token }
}

struct Apps: Encodable, Sendable {
  let apps: [Opening.App], browser: String
  init(_ found: (apps: [Opening.App], browser: String)) { (apps, browser) = found }
}

extension Hands {
  /// macOS sends no news of the screen recording switch. The app looks when its window comes forward and,
  /// only while set-up shows that switch, once a second.
  public func lookAtSwitches() async { await watching.switches.look() }
}
