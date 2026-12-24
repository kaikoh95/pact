// Events to one process. They go to that process only, never to the whole system, so the pointer and the keyboard
// stay the person's.
import CoreGraphics
import Foundation

enum Touch {
  static let mine: Int64 = 0x50616374 // "Pact": our own events can be told apart

  private typealias SetLocation = @convention(c) (CGEvent, CGPoint) -> Void
  // Private, so looked up by name: without it the pointer isn't used.
  private static let setLocation: SetLocation? =
    dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGEventSetWindowLocation").map { unsafeBitCast($0, to: SetLocation.self) }
  static var hasPointer: Bool { setLocation != nil }

  private static func post(_ event: CGEvent?, _ pid: pid_t) {
    event?.setIntegerValueField(.eventSourceUserData, value: mine)
    event?.postToPid(pid)
  }
  private static func source() -> CGEventSource? { CGEventSource(stateID: .privateState) }

  /// An event of a window that isn't active needs the window's number and the place in it, or AppKit sees no window.
  private static func aim(_ event: CGEvent?, _ window: Seen, at: CGPoint) {
    guard let event else { return }
    let number = Int64(window.id)
    event.setIntegerValueField(.mouseEventWindowUnderMousePointer, value: number)
    event.setIntegerValueField(.mouseEventWindowUnderMousePointerThatCanHandleThisEvent, value: number)
    event.setIntegerValueField(CGEventField(rawValue: 51)!, value: number)
    setLocation?(event, CGPoint(x: at.x - window.frame.minX, y: at.y - window.frame.minY))
  }

  /// With ⌘ held, because without it an inactive window drops the first click. `at` is on the screen.
  static func click(_ window: Seen, at: CGPoint, times: Int = 1, right: Bool = false, again: Bool = false) async throws {
    let source = source()
    func one(_ type: CGEventType, _ count: Int) {
      let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: at, mouseButton: right ? .right : .left)
      event?.setIntegerValueField(.mouseEventClickState, value: Int64(count))
      event?.flags = .maskCommand
      aim(event, window, at: at)
      post(event, window.pid)
    }
    one(.mouseMoved, 0)
    try await Task.sleep(for: .milliseconds(20))
    for count in again ? 2...2 : 1...max(1, times) {
      one(right ? .rightMouseDown : .leftMouseDown, count)
      try await Task.sleep(for: .milliseconds(30))
      one(right ? .rightMouseUp : .leftMouseUp, count)
      try await Task.sleep(for: .milliseconds(30))
    }
  }

  /// Down at `from`, over to `to` in small steps, and up. Like a click, with ⌘ held.
  static func drag(_ window: Seen, from: CGPoint, to: CGPoint) async throws {
    let source = source()
    func one(_ type: CGEventType, _ at: CGPoint) {
      let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: at, mouseButton: .left)
      event?.setIntegerValueField(.mouseEventClickState, value: 1)
      event?.flags = .maskCommand
      aim(event, window, at: at)
      post(event, window.pid)
    }
    one(.mouseMoved, from)
    try await Task.sleep(for: .milliseconds(20))
    one(.leftMouseDown, from)
    // It comes up again whatever happens on the way.
    defer { one(.leftMouseUp, to) }
    for step in 1...12 {
      try await Task.sleep(for: .milliseconds(16))
      let part = Double(step) / 12
      one(.leftMouseDragged, CGPoint(x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part))
    }
    try await Task.sleep(for: .milliseconds(30))
  }

  /// Positive goes down and right, as a person would say it.
  static func wheel(_ window: Seen, at: CGPoint, by: CGVector) {
    let event = CGEvent(scrollWheelEvent2Source: source(), units: .pixel, wheelCount: 2, wheel1: Int32(-by.dy), wheel2: Int32(-by.dx), wheel3: 0)
    event?.location = at
    aim(event, window, at: at)
    post(event, window.pid)
  }

  static func key(_ pid: pid_t, _ code: CGKeyCode, _ flags: CGEventFlags = [], words: [UInt16]? = nil) async throws {
    let source = source()
    for down in [true, false] {
      let event = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down)
      event?.flags = flags
      if let words { event?.keyboardSetUnicodeString(stringLength: words.count, unicodeString: words) }
      post(event, pid)
      try await Task.sleep(for: .milliseconds(8))
    }
  }

  /// `check` is asked before every piece.
  static func type(_ words: String, to pid: pid_t, oneAtATime: Bool = false, check: () throws -> Void) async throws {
    try await each(parts(words, oneAtATime: oneAtATime), check: check) { try await key(pid, 0, words: $0) }
  }

  static func parts(_ words: String, oneAtATime: Bool) -> [[UInt16]] {
    oneAtATime ? words.utf16.map { [$0] } : chunks(words)
  }

  /// Behind, a Chromium that has been in front takes only events of one unit; more are dropped without a word.
  static func oneAtATime(_ window: Seen) async -> Bool {
    guard !Borrow.isActive(window.pid) else { return false }
    return await Borrow.App.of(window) != .webkit
  }

  static func each<Part>(_ parts: [Part], check: () throws -> Void, _ send: (Part) async throws -> Void) async throws {
    for part in parts {
      try check()
      try await send(part)
    }
  }

  /// Parts of at most 20 UTF-16 units, which is what one event takes, never splitting a character. One that is longer
  /// than that goes alone, split between its surrogate pairs. From Luma's Assist.swift.
  static func chunks(_ words: String) -> [[UInt16]] {
    var all: [[UInt16]] = [], part: [UInt16] = []
    func end() {
      if !part.isEmpty { all.append(part) }
      part = []
    }
    for character in words {
      let units = Array(character.utf16)
      if part.count + units.count > 20 { end() }
      guard units.count > 20 else { part += units; continue }
      for scalar in character.unicodeScalars {
        if part.count + scalar.utf16.count > 20 { end() }
        part += scalar.utf16
      }
      end()
    }
    end()
    return all
  }
}
