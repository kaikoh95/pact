// Waiting for something that may never come back, such as a stream that won't stop.
import os

/// What `work` gave, or nil if it took longer than `limit`. What is still under way is then left to itself:
/// a task group would wait for it.
@discardableResult func within<T: Sendable>(_ limit: Duration, _ work: @escaping @Sendable () async -> T) async -> T? {
  await withCheckedContinuation { (done: CheckedContinuation<T?, Never>) in
    let answered = OSAllocatedUnfairLock(initialState: false)
    let answer: @Sendable (T?) -> Void = { value in
      let first = answered.withLock { was in defer { was = true }; return !was }
      if first { done.resume(returning: value) }
    }
    let timer = Task.detached {
      try? await Task.sleep(for: limit)
      answer(nil)
    }
    Task.detached {
      answer(await work())
      timer.cancel()
    }
  }
}
