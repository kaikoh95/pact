// "cmd+f" to a key, and what to do with it. Pure.
import CoreGraphics

enum Shortcut: Equatable {
  case key(CGKeyCode, CGEventFlags)
  case selectAll // ⌘A doesn't arrive behind, so the caret is moved and the selection stretched
  case menu(Character, shift: Bool) // an app's shortcuts don't arrive behind, so its menu command is pressed

  private static let modifiers: [String: CGEventFlags] = [
    "cmd": .maskCommand, "shift": .maskShift, "alt": .maskAlternate, "option": .maskAlternate, "ctrl": .maskControl,
  ]
  private static let named: [String: CGKeyCode] = [
    "return": 36, "enter": 36, "tab": 48, "space": 49, "escape": 53, "esc": 53, "backspace": 51, "delete": 51, "forwarddelete": 117,
    "arrowup": 126, "up": 126, "arrowdown": 125, "down": 125, "arrowleft": 123, "left": 123, "arrowright": 124, "right": 124,
    "pageup": 116, "pagedown": 121, "home": 115, "end": 119,
    "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97, "f7": 98, "f8": 100, "f9": 101, "f10": 109, "f11": 103, "f12": 111,
  ]
  // The places of the letters, digits and signs on a US keyboard.
  private static let letters: [Character: CGKeyCode] = [
    "a": 0, "b": 11, "c": 8, "d": 2, "e": 14, "f": 3, "g": 5, "h": 4, "i": 34, "j": 38, "k": 40, "l": 37, "m": 46, "n": 45, "o": 31,
    "p": 35, "q": 12, "r": 15, "s": 1, "t": 17, "u": 32, "v": 9, "w": 13, "x": 7, "y": 16, "z": 6,
    "0": 29, "1": 18, "2": 19, "3": 20, "4": 21, "5": 23, "6": 22, "7": 26, "8": 28, "9": 25,
    "-": 27, "=": 24, "[": 33, "]": 30, "\\": 42, ";": 41, "'": 39, ",": 43, ".": 47, "/": 44, "`": 50,
  ]

  init(_ words: String) throws {
    var parts = words.lowercased().split(separator: "+", omittingEmptySubsequences: false).map(String.init)
    let key = parts.popLast() ?? ""
    var flags: CGEventFlags = []
    for part in parts {
      guard let flag = Self.modifiers[part] else { throw Self.unknown }
      flags.insert(flag)
    }
    if let code = Self.named[key] { self = .key(code, flags); return }
    guard key.count == 1, let letter = key.first, let code = Self.letters[letter] else { throw Self.unknown }
    if flags == .maskCommand, letter == "a" { self = .selectAll }
    else if flags == .maskCommand || flags == [.maskCommand, .maskShift] { self = .menu(letter, shift: flags.contains(.maskShift)) }
    else { self = .key(code, flags) }
  }

  /// The key itself and what is held with it, for where it goes as a real key press: on the whole screen.
  static func pressed(_ words: String) throws -> (code: CGKeyCode, flags: CGEventFlags) {
    var parts = words.lowercased().split(separator: "+", omittingEmptySubsequences: false).map(String.init)
    let key = parts.popLast() ?? ""
    var flags: CGEventFlags = []
    for part in parts {
      guard let flag = modifiers[part] else { throw unknown }
      flags.insert(flag)
    }
    guard let code = named[key] ?? (key.count == 1 ? key.first.flatMap { letters[$0] } : nil) else { throw unknown }
    return (code, flags)
  }

  private static let unknown = Sorry("Pact doesn't know that key.")
}
