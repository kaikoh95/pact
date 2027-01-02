import Carbon.HIToolbox
import CoreGraphics

/// One shortcut that reaches Pact from any app. The system hands over only these keys, so it needs no switch in the Mac's settings.
@MainActor public final class HotKey {
  public static let shared = HotKey()
  /// Without one, nobody listens and no keys are taken.
  public var pressed: (() -> Void)?

  private var held: EventHotKeyRef?
  private var words: String?
  private var hears = false

  func set(_ words: String?) throws {
    guard pressed != nil, words != self.words || held == nil else { return }
    guard let words else { return letGo() }
    let keys = try Self.keys(words)
    if Self.isSystems(keys) { throw Sorry("macOS uses those keys itself. Pick others.") }
    listen()
    var new: EventHotKeyRef?
    let id = EventHotKeyID(signature: 0x50616374, id: 1)
    guard RegisterEventHotKey(UInt32(keys.code), Self.carbon(keys.flags), id, GetApplicationEventTarget(), OptionBits(kEventHotKeyExclusive), &new) == noErr, let new else {
      throw Sorry("Another app uses those keys. Pick others.")
    }
    letGo()
    (held, self.words) = (new, words)
  }

  private func letGo() {
    if let held { UnregisterEventHotKey(held) }
    (held, words) = (nil, nil)
  }

  /// A plain letter would be taken from everything they type, so it needs ⌘, ⌥ or ⌃ with it. A function key doesn't.
  static func keys(_ words: String) throws -> Shortcut {
    let keys = try Shortcut(words)
    let functions: Set<CGKeyCode> = [122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111]
    guard functions.contains(keys.code) || !keys.flags.isDisjoint(with: [.maskCommand, .maskAlternate, .maskControl]) else {
      throw Sorry("Use ⌘, ⌥ or ⌃ with a key.")
    }
    return keys
  }

  static func carbon(_ flags: CGEventFlags) -> UInt32 {
    let pairs: [(CGEventFlags, Int)] = [(.maskCommand, cmdKey), (.maskAlternate, optionKey), (.maskControl, controlKey), (.maskShift, shiftKey)]
    return pairs.reduce(0) { flags.contains($1.0) ? $0 | UInt32($1.1) : $0 }
  }

  private static func isSystems(_ keys: Shortcut) -> Bool {
    var list: Unmanaged<CFArray>?
    guard CopySymbolicHotKeys(&list) == noErr, let all = list?.takeRetainedValue() as? [[String: Any]] else { return false }
    return all.contains {
      $0[kHISymbolicHotKeyEnabled] as? Bool == true && $0[kHISymbolicHotKeyCode] as? Int == Int(keys.code)
        && $0[kHISymbolicHotKeyModifiers] as? Int == Int(carbon(keys.flags))
    }
  }

  private func listen() {
    guard !hears else { return }
    hears = true
    var kind = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
    InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in
      MainActor.assumeIsolated { HotKey.shared.pressed?() }
      return noErr
    }, 1, &kind, nil, nil)
  }
}
