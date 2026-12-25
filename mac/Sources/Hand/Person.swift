// Notices that the person clicked, typed or scrolled in a watched window. The tap only listens, and nothing about
// which key it was is ever read. What Pact posts to a process never reaches it, so everything here is somebody else.
import AppKit
import ApplicationServices
import os

/// Which of what was heard is worth telling. Pure.
struct Noticing {
  enum Kind { case button, key, wheel }
  /// Where Pact's layer takes clicks, on the screen, and whether it has the keyboard.
  struct Layer: Sendable { var areas: [CGRect] = []; var hasKeyboard = false }
  struct Around {
    var watched: Set<CGWindowID>
    /// The topmost window at a place, and the focused window of the front app. Asked only when it matters.
    var under: (CGPoint) -> CGWindowID?
    var typingIn: () -> CGWindowID?
    var layer: Layer
  }
  private struct Same: Hashable { let window: CGWindowID; let how: Told.Touch }
  private var told: [Same: Duration] = [:]
  private var wheelLookedUp: Duration?

  mutating func heard(_ kind: Kind, at: CGPoint, time: Duration, _ around: Around) -> Told? {
    let how: Told.Touch = switch kind { case .button: .click; case .key: .type; case .wheel: .scroll }
    let told = told
    func recent(_ window: CGWindowID) -> Bool { told[Same(window: window, how: how)].map { time - $0 < .milliseconds(500) } ?? false }
    // A wheel says a great deal. Nothing is looked up while there is nothing left to say.
    guard !around.watched.allSatisfy(recent) else { return nil }
    if kind == .wheel {
      if let last = wheelLookedUp, time - last < .milliseconds(250) { return nil }
      wheelLookedUp = time
    }
    let window: CGWindowID?
    if kind == .key {
      window = around.layer.hasKeyboard ? nil : around.typingIn()
    } else {
      window = around.layer.areas.contains { $0.contains(at) } ? nil : around.under(at)
    }
    guard let window, around.watched.contains(window), !recent(window) else { return nil }
    self.told[Same(window: window, how: how)] = time
    return .touched(window: Int(window), how: how)
  }
}

/// The listening tap. Its events come on the thread of the loop it was added to.
public final class Person: @unchecked Sendable {
  private static let layer = OSAllocatedUnfairLock(initialState: Noticing.Layer())
  /// The app says where its layer takes clicks, in the screen's coordinates from the top left, and whether it has the keyboard.
  public static func layer(areas: [CGRect], hasKeyboard: Bool) {
    layer.withLock { $0 = Noticing.Layer(areas: areas, hasKeyboard: hasKeyboard) }
  }

  private let watched: @Sendable () -> Set<CGWindowID>
  private let tell: @Sendable (Told) -> Void
  private let clicked: @Sendable () -> Void
  private let began = ContinuousClock.now
  private var noticing = Noticing() // only on the tap's thread
  private var tap: CFMachPort?
  private var source: CFRunLoopSource?

  init(watched: @escaping @Sendable () -> Set<CGWindowID>, tell: @escaping @Sendable (Told) -> Void, clicked: @escaping @Sendable () -> Void) {
    self.watched = watched
    self.tell = tell
    self.clicked = clicked
  }

  /// Without the accessibility switch there is no tap: making one would ask for it.
  func start(on loop: Loop) {
    loop.perform { [self] in
      guard tap == nil, AXIsProcessTrusted() else { return }
      let types: [CGEventType] = [.leftMouseDown, .rightMouseDown, .otherMouseDown, .keyDown, .scrollWheel]
      let mask = types.reduce(CGEventMask(0)) { $0 | (1 << $1.rawValue) }
      let made = CGEvent.tapCreate(
        tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly, eventsOfInterest: mask,
        callback: { _, type, event, info in
          // Their finger on the locked screen is posted by Pact for the whole system, and is no touch at this Mac.
          if event.getIntegerValueField(.eventSourceUserData) != Touch.mine {
            Unmanaged<Person>.fromOpaque(info!).takeUnretainedValue().heard(type, at: event.location)
          }
          return Unmanaged.passUnretained(event)
        }, userInfo: Unmanaged.passUnretained(self).toOpaque())
      guard let made else { return }
      tap = made
      source = CFMachPortCreateRunLoopSource(nil, made, 0)
      CFRunLoopAddSource(CFRunLoopGetCurrent(), source, .commonModes)
    }
  }

  func stop(on loop: Loop) {
    loop.perform { [self] in
      guard let tap else { return }
      CGEvent.tapEnable(tap: tap, enable: false)
      CFRunLoopRemoveSource(CFRunLoopGetCurrent(), source, .commonModes)
      CFMachPortInvalidate(tap)
      self.tap = nil
    }
  }

  private func heard(_ type: CGEventType, at place: CGPoint) {
    let kind: Noticing.Kind
    switch type {
    case .leftMouseDown, .rightMouseDown, .otherMouseDown: kind = .button
    case .keyDown: kind = .key
    case .scrollWheel: kind = .wheel
    case .tapDisabledByTimeout, .tapDisabledByUserInput:
      if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
      return
    default: return
    }
    if kind == .button { clicked() }
    let watched = watched()
    let around = Noticing.Around(watched: watched, under: Self.topmost, typingIn: { Self.focused(among: watched) },
                                 layer: Self.layer.withLock { $0 })
    if let news = noticing.heard(kind, at: place, time: ContinuousClock.now - began, around) { tell(news) }
  }

  private static func topmost(at place: CGPoint) -> CGWindowID? {
    let order = Windows.order()
    let frames = Screen.frames()
    return order.first { frames[$0]?.contains(place) == true }
  }

  /// The watched window that has the keyboard, if the front app's focused one is watched.
  private static func focused(among watched: Set<CGWindowID>) -> CGWindowID? {
    guard let front = NSWorkspace.shared.frontmostApplication?.processIdentifier,
          let focused = Element.app(front).element(kAXFocusedWindowAttribute) else { return nil }
    return watched.first { id in
      guard let window = Screen.window(id), window.pid == front, let element = Windows.element(window) else { return false }
      return CFEqual(element, focused.ref)
    }
  }
}
