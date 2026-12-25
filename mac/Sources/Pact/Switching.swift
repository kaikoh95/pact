import Foundation

@MainActor final class Switching {
  var windowShows = false { didSet { keep() } }
  var step: String? { didSet { keep() } }
  private let every: Duration
  private let look: @Sendable () async -> Void
  private var looking: Task<Void, Never>?

  init(every: Duration = .seconds(1), look: @escaping @Sendable () async -> Void) {
    (self.every, self.look) = (every, look)
  }

  func cameForward() {
    Task { [look] in await look() }
  }

  private func keep() {
    guard windowShows && step == "switches" else {
      looking?.cancel()
      looking = nil
      return
    }
    guard looking == nil else { return }
    looking = Task { [every, look] in
      while !Task.isCancelled {
        await look()
        try? await Task.sleep(for: every)
      }
    }
  }
}
