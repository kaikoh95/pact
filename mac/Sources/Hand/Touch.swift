// Every event goes to the whole system, as the person's own would, and carries Pact's tag so that the tap can tell
// the two apart.
import CoreGraphics
import Foundation

enum Touch {
  static let mine: Int64 = 0x50616374 // "Pact"

  static func post(_ event: CGEvent?) {
    event?.setIntegerValueField(.eventSourceUserData, value: mine)
    event?.post(tap: .cghidEventTap)
  }
  private static func source() -> CGEventSource? { CGEventSource(stateID: .hidSystemState) }

  static func mouse(_ type: CGEventType, at: CGPoint, button: CGMouseButton = .left, count: Int64 = 0) {
    Afar.shared.yield()
    let event = CGEvent(mouseEventSource: source(), mouseType: type, mouseCursorPosition: at, mouseButton: button)
    if type != .mouseMoved { event?.setIntegerValueField(.mouseEventClickState, value: count) }
    post(event)
  }

  static func key(_ code: CGKeyCode, down: Bool, flags: CGEventFlags = [], words: [UInt16]? = nil) {
    let event = CGEvent(keyboardEventSource: source(), virtualKey: code, keyDown: down)
    event?.flags = flags
    if let words { event?.keyboardSetUnicodeString(stringLength: words.count, unicodeString: words) }
    post(event)
  }

  /// `reaches` is asked with the pointer already there, just before each press.
  static func click(at: CGPoint, times: Int = 1, right: Bool = false, again: Bool = false, reaches: () async throws -> Void) async throws {
    try Mine.pass()
    mouse(.mouseMoved, at: at)
    try await Task.sleep(for: .milliseconds(30))
    defer { Mine.shared.release() }
    for count in again ? 2...2 : 1...max(1, times) {
      try await reaches()
      Mine.shared.press(right ? .right : .left, at: at, count: Int64(count))
      try await Task.sleep(for: .milliseconds(30))
      Mine.shared.release()
      try await Task.sleep(for: .milliseconds(30))
    }
  }

  static func drag(_ steps: [Plan.Step], reaches: () async throws -> Void) async throws {
    defer { Mine.shared.release() }
    for step in steps {
      try Mine.pass()
      switch step {
      case .move(let at): mouse(.mouseMoved, at: at)
      case .down(let at):
        try await reaches()
        Mine.shared.press(.left, at: at, count: 1)
      case .wait(let ms): try await pause(ms)
      case .drag(let at): Mine.shared.drag(to: at)
      case .up: Mine.shared.release()
      }
    }
  }

  /// In short pieces, so that it ends within a moment of the person's hand on the Mac.
  static func pause(_ ms: Double) async throws {
    var left = ms
    while left > 0 {
      try Mine.pass()
      try await Task.sleep(for: .milliseconds(min(left, 25)))
      left -= 25
    }
    try Mine.pass()
  }

  /// The wheel turns what is under the pointer. Positive goes down and right, as a person would say it.
  static func wheel(by: CGVector) {
    post(CGEvent(scrollWheelEvent2Source: source(), units: .pixel, wheelCount: 2, wheel1: Int32(-by.dy), wheel2: Int32(-by.dx), wheel3: 0))
  }

  static func key(_ code: CGKeyCode, _ flags: CGEventFlags = [], words: [UInt16]? = nil) async throws {
    for down in [true, false] {
      key(code, down: down, flags: flags, words: words)
      try await Task.sleep(for: .milliseconds(8))
    }
  }

  static func type(_ words: String, check: () throws -> Void) async throws {
    try await each(chunks(words), check: check) { try await key(0, words: $0) }
  }

  static func each<Part>(_ parts: [Part], check: () throws -> Void, _ send: (Part) async throws -> Void) async throws {
    for part in parts {
      try check()
      try await send(part)
    }
  }

  /// Parts of at most 20 UTF-16 units, which is what one event takes, never splitting a character.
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
