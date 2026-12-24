// An app may be too busy to answer the moment the layer arrives at its window. It is asked again a moment later, a
// few times, so that the layer follows its window.
import Foundation

@MainActor final class Asking {
  private var task: Task<Void, Never>?

  /// `attempt` is true once it has its answer.
  @discardableResult
  init(times: Int = 4, every: Duration = .seconds(1), attempt: @escaping @MainActor () -> Bool) {
    if attempt() { return }
    task = Task {
      for _ in 0..<times {
        try? await Task.sleep(for: every)
        if Task.isCancelled || attempt() { return }
      }
    }
  }

  func stop() { task?.cancel() }
}
