// What Pact itself holds down, and whether its person has used the Mac since an act began. Whatever the person does
// ends the act there and lets go of everything.
import CoreGraphics
import Foundation
import os

final class Mine: Sendable {
  static let shared = Mine()
  @TaskLocal static var act: Int?

  private struct Key { var code: CGKeyCode; var flag: CGEventFlags }
  private struct State {
    var turn = 0
    var button: (button: CGMouseButton, at: CGPoint, count: Int64)?
    var keys: [Key] = []
    var used: ContinuousClock.Instant?
  }
  private let state = OSAllocatedUnfairLock(initialState: State())

  var turn: Int { state.withLock { $0.turn } }

  static func during<T: Sendable>(_ work: @Sendable () async throws -> T) async rethrows -> T {
    try await $act.withValue(shared.turn) { try await work() }
  }

  static func pass() throws {
    if let act, act != shared.turn { throw Refused.no(.not(.theirs)) }
  }

  func theirs(used: Bool) {
    state.withLock {
      $0.turn += 1
      if used { $0.used = .now }
    }
    release()
  }

  /// Seconds since the person last pressed a button or a key, as far as the tap heard.
  func sinceUsed() -> Double {
    state.withLock { $0.used }.map { Double((ContinuousClock.now - $0) / .milliseconds(1)) / 1000 } ?? .infinity
  }

  func press(_ button: CGMouseButton, at: CGPoint, count: Int64) {
    state.withLock { $0.button = (button, at, count) }
    Touch.mouse(button == .right ? .rightMouseDown : .leftMouseDown, at: at, button: button, count: count)
  }

  func drag(to at: CGPoint) {
    guard let held = state.withLock({ state -> CGMouseButton? in
      guard state.button != nil else { return nil }
      state.button!.at = at
      return state.button!.button
    }) else { return }
    Touch.mouse(held == .right ? .rightMouseDragged : .leftMouseDragged, at: at, button: held, count: 1)
  }

  func press(_ code: CGKeyCode, flag: CGEventFlags = []) {
    let flags = state.withLock { state -> CGEventFlags in
      state.keys.append(Key(code: code, flag: flag))
      return state.keys.reduce(into: CGEventFlags()) { $0.formUnion($1.flag) }
    }
    Touch.key(code, down: true, flags: flags)
  }

  /// Safe to call when nothing is held, and from the tap's own thread.
  func release() {
    let (button, keys) = state.withLock { state in
      defer { (state.button, state.keys) = (nil, []) }
      return (state.button, state.keys)
    }
    if let button { Touch.mouse(button.button == .right ? .rightMouseUp : .leftMouseUp, at: button.at, button: button.button, count: button.count) }
    for index in keys.indices.reversed() {
      Touch.key(keys[index].code, down: false, flags: keys[..<index].reduce(into: CGEventFlags()) { $0.formUnion($1.flag) })
    }
  }
}
