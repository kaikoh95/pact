// What happens when Pact is to quit. A job that runs is asked about without holding anything up: a window that waits
// for an answer on the main thread would stop "stop everything", the layer and the watch over the service.
import AppKit

@MainActor final class Quitting {
  private enum State { case no, looking, asking, sure, stopping }
  private var state = State.no
  typealias Answer = @MainActor (Bool) -> Void
  private let jobRuns: @MainActor () async -> Bool
  private let ask: @MainActor (@escaping Answer) -> Void
  private let stop: @MainActor () async -> Void
  private let reply: Answer
  private let again: @MainActor () -> Void

  /// `ask` puts the question and returns. `reply` is macOS's answer after "later". `again` quits once more.
  init(jobRuns: @escaping @MainActor () async -> Bool, ask: @escaping @MainActor (@escaping Answer) -> Void,
       stop: @escaping @MainActor () async -> Void, reply: @escaping Answer, again: @escaping @MainActor () -> Void) {
    (self.jobRuns, self.ask, self.stop, self.reply, self.again) = (jobRuns, ask, stop, reply, again)
  }

  /// The person said yes to closing somewhere else, with no quit under way: Pact quits and doesn't ask again.
  func agreed() {
    guard state == .no else { return }
    state = .sure
    again()
  }

  func should() -> NSApplication.TerminateReply {
    switch state {
    case .looking, .stopping: return .terminateLater
    case .asking: return .terminateCancel
    case .no, .sure: break
    }
    let sure = state == .sure
    state = .looking
    Task {
      if !sure, await jobRuns() {
        state = .asking
        reply(false)
        ask { [self] quit in
          state = quit ? .sure : .no
          if quit { again() }
        }
        return
      }
      state = .stopping
      await stop()
      reply(true)
    }
    return .terminateLater
  }
}
