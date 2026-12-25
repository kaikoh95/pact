// The Mac's locked screen, for its person alone. Its picture goes to their own paired browser, and their finger and
// keys go to it, as events for the whole system: the locked screen belongs to no app that Pact could send them to.
// Only while the Mac is locked, and only when they do it themselves. Pact never unlocks a Mac, and keeps nothing typed here.
import ApplicationServices
import Carbon.HIToolbox
import CoreGraphics
import CoreMedia
import CoreVideo
import IOKit.pwr_mgt
import os

enum Lock {
  /// Stands for the locked screen where a live picture names a window. No window has this number.
  static let window = 0

  static var locked: Bool {
    (CGSessionCopyCurrentDictionary() as? [String: Any])?["CGSSessionScreenIsLocked"] as? Bool ?? false
  }

  /// The main display as what is watched, while the Mac is locked. Nil for a window.
  static func seen(_ window: Int) throws -> Seen? {
    guard window == Self.window else { return nil }
    guard locked else { throw Windows.gone }
    return Seen(id: 0, pid: 0, bundle: "", frame: CGDisplayBounds(CGMainDisplayID()))
  }

  /// Turns a sleeping display on, as a key pressed at the Mac would. Until then the locked screen shows no field.
  static func wake(why: String = "Pact: its person is unlocking the Mac") {
    var assertion = IOPMAssertionID(0)
    IOPMAssertionDeclareUserActivity(why as CFString, kIOPMUserActiveLocal, &assertion)
  }

  /// For a job that would work but for a display that sleeps: turns it on, and says whether it came on within 2 s.
  /// A Mac that turns out to be locked stays locked: the service asks its person, as ever.
  static func wakeForWork() async -> Bool {
    wake(why: "Pact: a job is carrying on")
    for _ in 0..<20 {
      if CGDisplayIsAsleep(CGMainDisplayID()) == 0 { return true }
      try? await Task.sleep(for: .milliseconds(100))
    }
    return false
  }

  // MARK: - Their finger and keys

  private static let shift: CGKeyCode = 56, backspace: CGKeyCode = 51, enter: CGKeyCode = 36

  static func post(_ event: CGEvent?) {
    event?.setIntegerValueField(.eventSourceUserData, value: Touch.mine)
    event?.post(tap: .cghidEventTap)
  }

  static func key(_ code: CGKeyCode, flags: CGEventFlags = [], words: [UInt16]? = nil) async throws {
    let source = CGEventSource(stateID: .hidSystemState)
    for down in [true, false] {
      let event = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down)
      event?.flags = flags
      if let words { event?.keyboardSetUnicodeString(stringLength: words.count, unicodeString: words) }
      post(event)
      try await Task.sleep(for: .milliseconds(8))
    }
  }

  /// Which key writes each character on the keyboard as it is set now, and whether with Shift.
  @MainActor private static func layout() -> [Character: (code: CGKeyCode, shift: Bool)] {
    guard let source = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(),
          let property = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) else { return [:] }
    let data = Unmanaged<CFData>.fromOpaque(property).takeUnretainedValue() as Data
    var found: [Character: (code: CGKeyCode, shift: Bool)] = [:]
    data.withUnsafeBytes { bytes in
      guard let keyboard = bytes.bindMemory(to: UCKeyboardLayout.self).baseAddress else { return }
      // The number pad's keys are left out. The plain key wins over the one with Shift.
      for shift in [true, false] {
        for code in (0..<128).reversed() where !(65...92).contains(code) {
          var dead: UInt32 = 0, length = 0
          var written = [UniChar](repeating: 0, count: 4)
          let status = UCKeyTranslate(keyboard, UInt16(code), UInt16(kUCKeyActionDown), shift ? UInt32(shiftKey >> 8) : 0, UInt32(LMGetKbdType()),
                                      OptionBits(kUCKeyTranslateNoDeadKeysBit), &dead, written.count, &length, &written)
          guard status == noErr, length == 1, written[0] >= 32, let scalar = Unicode.Scalar(written[0]) else { continue }
          found[Character(scalar)] = (CGKeyCode(code), shift)
        }
      }
    }
    return found
  }

  /// Each character as its own key, with Shift really pressed around a capital: the locked screen goes by the keys,
  /// and takes no value that is only set. One that the keyboard doesn't have goes as the character itself.
  /// `while`: asked before each character, and false ends it. On the locked screen that is "still locked".
  static func type(_ words: String, while goes: () -> Bool = { locked }) async throws -> Bool {
    let keys = await layout()
    let source = CGEventSource(stateID: .hidSystemState)
    func shift(_ down: Bool) async throws {
      let event = CGEvent(keyboardEventSource: source, virtualKey: Self.shift, keyDown: down)
      event?.flags = down ? .maskShift : []
      post(event)
      try await Task.sleep(for: .milliseconds(8))
    }
    for character in words {
      guard goes() else { return false } // unlocked meanwhile: the rest would go to whatever app is in front
      let written = Array(String(character).utf16)
      guard let found = keys[character] else { try await key(0, words: written); continue }
      if found.shift { try await shift(true) }
      try await key(found.code, flags: found.shift ? .maskShift : [], words: written)
      if found.shift { try await shift(false) }
    }
    return true
  }

  /// `count` 2: the second click of a double click.
  static func press(at place: CGPoint, right: Bool = false, count: Int64 = 1) async throws {
    let source = CGEventSource(stateID: .hidSystemState)
    for type in [CGEventType.mouseMoved, right ? .rightMouseDown : .leftMouseDown, right ? .rightMouseUp : .leftMouseUp] {
      let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: place, mouseButton: right ? .right : .left)
      if type != .mouseMoved { event?.setIntegerValueField(.mouseEventClickState, value: count) }
      post(event)
      try await Task.sleep(for: .milliseconds(30))
    }
  }

  /// One tap, one key, some words, or their whole password on the locked screen. Nothing is said, kept or written
  /// about what was typed.
  static func act(_ ask: Ask.Unlock) async throws -> Did {
    guard locked else { return .not(.gone) }
    guard AXIsProcessTrusted(), CGPreflightPostEventAccess() else { return .not(.notAllowed) }
    wake()
    if let at = ask.at {
      guard at.count == 2, at.allSatisfy({ $0 >= 0 && $0 <= 1 }) else { return .not(.gone) }
      let screen = CGDisplayBounds(CGMainDisplayID())
      try await press(at: CGPoint(x: screen.minX + at[0] * screen.width, y: screen.minY + at[1] * screen.height))
      return .did(.pointer)
    }
    if let password = ask.password {
      // The field is there only once a key has brought it up. Backspace does, and writes nothing.
      try await key(backspace)
      try await Task.sleep(for: .milliseconds(400))
      guard try await type(password) else { return .not(.gone) }
      try await Task.sleep(for: .milliseconds(60))
      try await key(enter)
      return .did(.keys)
    }
    switch ask.keys {
    case "return": try await key(enter)
    case "backspace": try await key(backspace)
    case nil: break
    default: return .not(.gone)
    }
    if let words = ask.words, !(try await type(words)) { return .not(.gone) }
    return .did(.keys)
  }
}

/// The locked screen's pictures, a few a second. ScreenCaptureKit can list no display while a Mac is locked, so each
/// is the display as the older capture gives it, which shows the locked screen.
final class LockStream: Frames, @unchecked Sendable {
  static let make: MakeFrames = { profile, sink, stopped in LockStream(profile, sink: sink, stopped: stopped) }
  /// The same pictures of the whole screen while the Mac is unlocked, for its person. Locked, it ends.
  static let whole: MakeFrames = { profile, sink, stopped in LockStream(profile, sink: sink, stopped: stopped, whole: true) }

  typealias Capture = @convention(c) (CGDirectDisplayID) -> Unmanaged<CGImage>?
  // Looked up by name: the SDK no longer offers it, though the system still has it.
  static let capture: Capture? =
    dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGDisplayCreateImage").map { unsafeBitCast($0, to: Capture.self) }
  private static let rate = 5, wholeRate = 10

  private let whole: Bool
  private let profile: Profile
  private let sink: Sink
  private let stopped: @Sendable () -> Void
  private let loop = OSAllocatedUnfairLock<Task<Void, Never>?>(uncheckedState: nil)

  private init(_ profile: Profile, sink: @escaping Sink, stopped: @escaping @Sendable () -> Void, whole: Bool = false) {
    self.whole = whole
    self.profile = profile
    self.sink = sink
    self.stopped = stopped
  }

  func start(_ window: Seen) async throws {
    guard CGPreflightScreenCaptureAccess() else { throw Sorry("Pact may not see the screen yet.") }
    guard let capture = Self.capture else { throw Sorry("Your Mac couldn't show its locked screen.") }
    let (profile, sink, stopped, whole) = (profile, sink, stopped, whole)
    let task = Task {
      while !Task.isCancelled, Lock.locked != whole {
        if let image = capture(CGMainDisplayID())?.takeRetainedValue(), let picture = Self.buffer(image, profile) {
          sink(.picture(picture, CMClockGetTime(CMClockGetHostTimeClock())))
        }
        try? await Task.sleep(for: .milliseconds(1000 / (whole ? Self.wholeRate : Self.rate)))
      }
      // Unlocked, or locked while the whole screen was shown: nothing more of the screen is taken.
      if !Task.isCancelled { stopped() }
    }
    loop.withLockUnchecked { $0?.cancel(); $0 = task }
  }

  func aim(_ window: Seen) async throws {}

  func stop() async {
    loop.withLockUnchecked { $0?.cancel(); $0 = nil }
  }

  /// The picture at the stream's size.
  private static func buffer(_ image: CGImage, _ profile: Profile) -> CVPixelBuffer? {
    var made: CVPixelBuffer?
    let attributes = [kCVPixelBufferCGBitmapContextCompatibilityKey: true, kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary] as CFDictionary
    CVPixelBufferCreate(nil, profile.width, profile.height, kCVPixelFormatType_32BGRA, attributes, &made)
    guard let made else { return nil }
    CVPixelBufferLockBaseAddress(made, [])
    defer { CVPixelBufferUnlockBaseAddress(made, []) }
    guard let context = CGContext(data: CVPixelBufferGetBaseAddress(made), width: profile.width, height: profile.height, bitsPerComponent: 8,
                                  bytesPerRow: CVPixelBufferGetBytesPerRow(made), space: CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) else { return nil }
    context.interpolationQuality = .medium
    context.draw(image, in: CGRect(x: 0, y: 0, width: profile.width, height: profile.height))
    return made
  }
}
