// Keeps the service up, and says what the window should show.
import Foundation
import Hand

@MainActor final class Keeper {
  enum State: Equatable {
    case starting
    case up(URL, String) // where it listens, and the secret
    case sorry(String, button: String) // a plain sentence, and a button that tries again
  }
  private(set) var state = State.starting { didSet { changed(state) } }
  var changed: (State) -> Void = { _ in }

  private let service: Service
  private let fresh: Restarts
  private var restarts: Restarts
  private(set) var life: Life? // of the service that is up
  private var upSince = ContinuousClock.now
  private var run = 0 // whatever an older run finds out no longer counts

  init(service: Service, restarts: Restarts = Restarts()) {
    (self.service, fresh, self.restarts) = (service, restarts, restarts)
  }

  /// The first start, and the button's.
  func start() {
    restarts = fresh
    start(after: nil)
  }

  private func start(after wait: Duration?) {
    run += 1
    let mine = run
    state = .starting
    Task {
      await service.whenEnded { [weak self] in Task { @MainActor in self?.ended(mine) } }
      if let wait { try? await Task.sleep(for: wait) }
      guard run == mine else { return }
      do {
        let at = try await service.start()
        guard run == mine else { return }
        upSince = .now
        life = await service.life
        guard run == mine else { return }
        state = .up(at.address, at.secret)
        // It may have ended on the way here, when nothing was up yet that could be said to have ended.
        if life?.isOver == true { ended(mine) }
      } catch {
        guard run == mine else { return }
        let words = (error as? Sorry)?.words ?? "Pact couldn't start."
        if wait == nil { state = .sorry(words, button: "Try again") } else { again(ranFor: .zero, why: error as? Sorry) }
      }
    }
  }

  private func ended(_ which: Int) {
    if which == run, case .up = state { again(ranFor: .now - upSince) }
  }

  /// `why` is what the last start said. A sentence for the person says more than that it keeps stopping.
  private func again(ranFor: Duration, why: Sorry? = nil) {
    if let wait = restarts.next(ranFor: ranFor) { return start(after: wait) }
    let words = why.map(\.words).flatMap { $0 == "Pact couldn't start." ? nil : $0 }
    state = .sorry(words ?? "Pact keeps stopping.", button: "Try again")
  }

  /// Pauses Pact. A service that doesn't say within a second that it has is ended, and not started again by itself.
  func stopEverything() async {
    if case .up(let address, let secret) = state, await OwnLine(address: address, secret: secret, life: life).stopEverything() { return }
    if case .sorry = state { return }
    run += 1
    state = .sorry("Pact stopped everything.", button: "Start Pact again")
    await service.end()
  }

  func end() async {
    run += 1
    await service.end()
  }
}
