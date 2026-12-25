// It reads the counters kept for each kind of event. Not HIDIdleTime, and not the "any event" counter: our own
// postToPid events reset those, and they move none of these (measured on macOS 26.0, all 16 kinds in both).
import CoreGraphics

enum Presence {
  static let quietSeconds = 600.0
  static let tables: [CGEventSourceStateID] = [.hidSystemState, .combinedSessionState]
  static let kinds: [CGEventType] = [
    .keyDown, .keyUp, .flagsChanged, .leftMouseDown, .leftMouseUp, .rightMouseDown, .rightMouseUp, .otherMouseDown, .otherMouseUp,
    .mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged, .scrollWheel, .tabletPointer, .tabletProximity,
  ]

  static func readings() -> [Double?] {
    tables.flatMap { table in kinds.map { CGEventSource.secondsSinceLastEventType(table, eventType: $0) } }
  }

  static func nobodyThere(_ readings: [Double?]) -> Bool {
    !readings.isEmpty && readings.allSatisfy { ($0 ?? -1) > quietSeconds }
  }

  struct SomebodyThere: Error, CustomStringConvertible {
    let seconds: Int
    var description: String { "Somebody was at the Mac \(seconds) s ago. The bench runs only after \(Int(Presence.quietSeconds)) s without them." }
  }

  static func check() throws {
    let readings = readings()
    if !nobodyThere(readings) { throw SomebodyThere(seconds: Int(readings.map { $0 ?? -1 }.min() ?? -1)) }
  }
}
