// The tap only listens, and nothing about which key it was is ever read. What Pact posts carries its tag and is not
// the person's; everything else is.
import AppKit
import ApplicationServices
import os

struct Noticing {
  enum Kind { case button, key, wheel, move }
  struct Heard: Equatable {
    /// Pact's own act ends here and lets go of what it holds.
    var stops = false
    var tells: Told.Theirs?
  }
  struct Layer: Sendable { var areas: [CGRect] = []; var hasKeyboard = false }

  /// Points the pointer has to travel before it counts: a mouse that is only nudged, or settles, is nobody's wish.
  static let threshold = 4.0
  static let again = Duration.milliseconds(250)

  private var from: CGPoint?
  private var told: [Told.Theirs: Duration] = [:]

  /// `own`: the place is Pact's own, or for a key, Pact has the keyboard. Asked only for a button or a key.
  mutating func heard(_ kind: Kind, mine: Bool, at: CGPoint, time: Duration, own: () -> Bool) -> Heard {
    if mine {
      if kind == .button || kind == .move { from = at }
      return Heard()
    }
    let how: Told.Theirs
    switch kind {
    case .move:
      guard let from else { self.from = at; return Heard() }
      guard hypot(at.x - from.x, at.y - from.y) >= Self.threshold else { return Heard() }
      self.from = at
      how = .move
    case .button:
      from = at
      how = own() ? .move : .use
    case .key: how = own() ? .move : .use
    case .wheel: how = .move
    }
    if let last = told[how], time - last < Self.again { return Heard(stops: true) }
    told[how] = time
    return Heard(stops: true, tells: how)
  }
}

public final class Person: @unchecked Sendable {
  private static let layer = OSAllocatedUnfairLock(initialState: Noticing.Layer())
  public static func layer(areas: [CGRect], hasKeyboard: Bool) {
    layer.withLock { $0 = Noticing.Layer(areas: areas, hasKeyboard: hasKeyboard) }
  }
  static var layerHasKeyboard: Bool { layer.withLock { $0.hasKeyboard } }

  private let tell: @Sendable (Told) -> Void
  private let clicked: @Sendable () -> Void
  private let began = ContinuousClock.now
  private var noticing = Noticing() // only on the tap's thread
  private var tap: CFMachPort?
  private var source: CFRunLoopSource?
  private var secure: (any DispatchSourceTimer)?
  private var wasSecure = false

  init(tell: @escaping @Sendable (Told) -> Void, clicked: @escaping @Sendable () -> Void) {
    self.tell = tell
    self.clicked = clicked
  }

  /// Without the accessibility switch there is no tap: making one would ask for it.
  func start(on loop: Loop) {
    loop.perform { [self] in
      guard tap == nil, AXIsProcessTrusted() else { return }
      let types: [CGEventType] = [.leftMouseDown, .rightMouseDown, .otherMouseDown, .keyDown, .flagsChanged, .scrollWheel,
                                  .mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged]
      let mask = types.reduce(CGEventMask(0)) { $0 | (1 << $1.rawValue) }
      let made = CGEvent.tapCreate(
        tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly, eventsOfInterest: mask,
        callback: { _, type, event, info in
          Unmanaged<Person>.fromOpaque(info!).takeUnretainedValue()
            .heard(type, mine: event.getIntegerValueField(.eventSourceUserData) == Touch.mine, at: event.location)
          return Unmanaged.passUnretained(event)
        }, userInfo: Unmanaged.passUnretained(self).toOpaque())
      guard let made else { return }
      tap = made
      source = CFMachPortCreateRunLoopSource(nil, made, 0)
      CFRunLoopAddSource(CFRunLoopGetCurrent(), source, .commonModes)
      watchSecureInput()
    }
  }

  func stop(on loop: Loop) {
    loop.perform { [self] in
      secure?.cancel()
      secure = nil
      guard let tap else { return }
      CGEvent.tapEnable(tap: tap, enable: false)
      CFRunLoopRemoveSource(CFRunLoopGetCurrent(), source, .commonModes)
      CFMachPortInvalidate(tap)
      self.tap = nil
    }
  }

  /// While secure input is on, keys go to a password field without passing the tap. macOS sends no news of it.
  private func watchSecureInput() {
    let timer = DispatchSource.makeTimerSource(queue: .global())
    timer.schedule(deadline: .now(), repeating: .milliseconds(250))
    timer.setEventHandler { [weak self] in
      guard let self else { return }
      let now = Desk.secure
      guard now != wasSecure else { return }
      wasSecure = now
      tell(.secure(on: now))
    }
    timer.resume()
    secure = timer
  }

  private func heard(_ type: CGEventType, mine: Bool, at place: CGPoint) {
    let kind: Noticing.Kind
    switch type {
    case .leftMouseDown, .rightMouseDown, .otherMouseDown: kind = .button
    case .keyDown, .flagsChanged: kind = .key
    case .scrollWheel: kind = .wheel
    case .mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged: kind = .move
    case .tapDisabledByTimeout, .tapDisabledByUserInput:
      if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
      return
    default: return
    }
    if kind == .button, !mine { clicked() }
    let heard = noticing.heard(kind, mine: mine, at: place, time: ContinuousClock.now - began) {
      kind == .key ? Self.hasKeyboard() : Self.own(at: place)
    }
    if heard.stops { Afar.shared.yield(); Mine.shared.theirs(used: kind == .button || kind == .key) }
    if let how = heard.tells { tell(.theirs(how: how)) }
  }

  private static func hasKeyboard() -> Bool {
    if layerHasKeyboard { return true }
    guard let front = NSWorkspace.shared.frontmostApplication else { return false }
    return front.processIdentifier == getpid() || front.bundleIdentifier == Windows.pact
  }

  private static func own(at place: CGPoint) -> Bool {
    let entries = Windows.everything()
    return Desk.own(at: place, in: entries, apps: Windows.apps(of: entries), own: getpid(), layers: Windows.layer(), areas: layer.withLock { $0.areas })
  }
}
