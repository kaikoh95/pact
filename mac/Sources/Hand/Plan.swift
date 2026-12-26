// What a drag and a held key are made of, worked out before anything is posted.
import CoreGraphics

enum Plan {
  enum Step: Equatable {
    case move(CGPoint), down(CGPoint), wait(Double), drag(CGPoint), up
  }

  /// Points between two events of a drag, and the milliseconds between them.
  static let stride = 12.0, beat = 16.0

  /// Press, stay for `hold` ms, go along the line in even steps, rest at the far end, let go. An app takes a press for
  /// a drag only once the pointer has moved a little, and for a drop only where the pointer has come to rest.
  static func drag(from: CGPoint, to: CGPoint, hold: Double) -> [Step] {
    let far = hypot(to.x - from.x, to.y - from.y)
    let count = max(4, Int((far / stride).rounded(.up)))
    var steps: [Step] = [.move(from), .wait(30), .down(from), .wait(max(60, hold))]
    for step in 1...count {
      let part = Double(step) / Double(count)
      steps += [.drag(CGPoint(x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part)), .wait(beat)]
    }
    return steps + [.drag(to), .wait(60), .up]
  }

  struct Held: Equatable {
    var modifiers: [Modifier] = []
    var key: CGKeyCode?
  }
  struct Modifier: Equatable {
    var code: CGKeyCode
    var flag: CGEventFlags
    static func == (a: Modifier, b: Modifier) -> Bool { a.code == b.code && a.flag == b.flag }
  }

  private static let modifiers: [String: Modifier] = [
    "cmd": Modifier(code: 55, flag: .maskCommand), "shift": Modifier(code: 56, flag: .maskShift),
    "alt": Modifier(code: 58, flag: .maskAlternate), "option": Modifier(code: 58, flag: .maskAlternate),
    "ctrl": Modifier(code: 59, flag: .maskControl),
  ]

  /// "shift", "w", "cmd+shift", "shift+arrowright": modifiers in the order given, then at most one other key, last.
  static func hold(_ words: String) throws -> Held {
    let parts = words.lowercased().split(separator: "+", omittingEmptySubsequences: false).map(String.init)
    var held = Held()
    for (index, part) in parts.enumerated() {
      if let modifier = modifiers[part] {
        guard !held.modifiers.contains(modifier) else { throw Shortcut.unknown }
        held.modifiers.append(modifier)
      } else {
        guard index == parts.count - 1, let code = Shortcut.code(part) else { throw Shortcut.unknown }
        held.key = code
      }
    }
    return held
  }
}
