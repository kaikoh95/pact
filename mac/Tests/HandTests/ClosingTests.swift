import CoreGraphics
import Testing
import os
@testable import Hand

struct ClosingTests {
  final class Desk: Sendable {
    struct State { var apps: [pid_t: Set<CGWindowID>]; var asks: Set<CGWindowID> = []; var unread = false; var quit: [pid_t] = [] }
    let state: OSAllocatedUnfairLock<State>
    init(_ apps: [pid_t: Set<CGWindowID>], asks: Set<CGWindowID> = [], unread: Bool = false) { state = .init(initialState: State(apps: apps, asks: asks, unread: unread)) }
    var mac: Closing.Mac {
      let state = state
      return Closing.Mac(
        ready: {},
        pid: { owner in state.withLock { now in pid_t(owner).flatMap { now.apps[$0] == nil ? nil : $0 } } },
        owns: { pid, id in state.withLock { $0.apps[pid]?.contains(id) == true } },
        ordinary: { pid in state.withLock { $0.unread ? nil : $0.apps[pid] } },
        close: { pid, id in state.withLock { if !$0.asks.contains(id) { $0.apps[pid]?.remove(id) } } },
        quit: { pid in state.withLock { $0.quit.append(pid); if $0.asks.isDisjoint(with: $0.apps[pid] ?? []) { $0.apps[pid] = nil } } },
        pause: {})
    }
    var apps: [pid_t: Set<CGWindowID>] { state.withLock { $0.apps } }
    var quit: [pid_t] { state.withLock { $0.quit } }
  }

  @Test func onlyTheWindowsOfTheJob() async throws {
    let desk = Desk([7: [1, 2, 3], 8: [4]])
    #expect(try await Closing.close([Made(owner: "7", window: 2), Made(owner: "7", window: 4), Made(owner: "9", window: 1)], on: desk.mac).isEmpty)
    #expect(desk.apps == [7: [1, 3], 8: [4]] && desk.quit.isEmpty)
  }

  @Test func anAppItStartedQuitsUnlessAnotherWindowIsInIt() async throws {
    let made = [Made(owner: "7", window: 1), Made(owner: "7", started: true)]
    let alone = Desk([7: [1]]), shared = Desk([7: [1, 2]]), unread = Desk([7: [1]], unread: true)
    for desk in [alone, shared, unread] { #expect(try await Closing.close(made, on: desk.mac).isEmpty) }
    #expect(alone.apps == [:] && shared.apps == [7: [2]] && unread.quit.isEmpty)
  }

  @Test func whatAsksToSaveStaysAndIsSaid() async throws {
    let window = Made(owner: "7", window: 1), app = Made(owner: "7", started: true)
    #expect(try await Closing.close([window], on: Desk([7: [1]], asks: [1]).mac) == [window])
    #expect(try await Closing.close([window, app], on: Desk([7: [1]], asks: [1]).mac) == [window, app])
  }

  @Test func aProcessIsKnownByWhenItStarted() throws {
    let own = try #require(Closing.owner(getpid()))
    #expect(Closing.Mac.this.pid(own) == getpid() && Closing.Mac.this.pid("\(getpid())@1.0") == nil)
  }
}
