// The stage's desk on the real Mac.
import AppKit
import ApplicationServices
import Hand

extension Desk {
  static let mac: Desk = {
    let began = ContinuousClock.now
    return Desk(
      place: { id in
        var bare = [UnsafeRawPointer(bitPattern: UInt(id))] // the list holds bare numbers, not objects
        let list = CFArrayCreate(nil, &bare, 1, nil)
        guard let info = (CGWindowListCreateDescriptionFromArray(list) as? [[String: Any]])?.first,
              info[kCGWindowIsOnscreen as String] as? Bool == true, let bounds = info[kCGWindowBounds as String] as? NSDictionary else { return nil }
        return CGRect(dictionaryRepresentation: bounds)
      },
      top: { NSWindow.windowNumber(at: $0, belowWindowWithWindowNumber: 0) },
      tall: { NSScreen.screens.first?.frame.height ?? 0 },
      pointer: { NSEvent.mouseLocation },
      buttonDown: { NSEvent.pressedMouseButtons != 0 },
      now: { ContinuousClock.now - began },
      order: { panel, window in
        panel.order(.above, relativeTo: Int(window))
        Windows.isLayer(CGWindowID(panel.windowNumber)) // it mustn't count as covering what it lies over
      },
      remove: { $0.orderOut(nil) },
      follow: { window, send in
        let following = Following(window, send: send)
        return { following.stop() }
      },
      listen: { send in
        watching([.mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged, .leftMouseUp, .rightMouseUp, .otherMouseUp]) { send(.pointer) }
          + watching([.leftMouseDown, .rightMouseDown, .otherMouseDown]) { send(.clicked(NSEvent.mouseLocation)) }
      },
      layer: { Person.layer(areas: $0, hasKeyboard: $1) })
  }()

  /// Hears these events, in other apps and in our own, until the returned closure is called.
  fileprivate static func watching(_ events: NSEvent.EventTypeMask, _ heard: @escaping () -> Void) -> () -> Void {
    let others = NSEvent.addGlobalMonitorForEvents(matching: events) { _ in heard() }
    let ours = NSEvent.addLocalMonitorForEvents(matching: events) { heard(); return $0 }
    return { [others, ours].compactMap { $0 }.forEach(NSEvent.removeMonitor) }
  }
}

private func + (a: @escaping () -> Void, b: @escaping () -> Void) -> () -> Void { { a(); b() } }

/// Follows one window: notifications say when to look, and while it moves a look at every refresh of the screen.
/// Nothing looks when nothing happens.
@MainActor private final class Following: NSObject {
  private let window: Seen
  private let send: (Seeing) -> Void
  private var observer: AXObserver?
  private var asking: Asking?
  private var notices: [any NSObjectProtocol] = []
  private var unlisten: (() -> Void)?
  private var link: CADisplayLink?
  private var last = CGRect.zero
  private var movedAt = ContinuousClock.now
  private var looks: Task<Void, Never>?
  private var exit: (any DispatchSourceProcess)?

  init(_ window: Seen, send: @escaping (Seeing) -> Void) {
    (self.window, self.send) = (window, send)
    super.init()
    asking = Asking { [weak self] in self?.listenToWindow() ?? true }
    for name in [NSWorkspace.didActivateApplicationNotification, NSWorkspace.activeSpaceDidChangeNotification,
                 NSWorkspace.didHideApplicationNotification, NSWorkspace.didUnhideApplicationNotification, NSWorkspace.didTerminateApplicationNotification] {
      notices.append(NSWorkspace.shared.notificationCenter.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
        MainActor.assumeIsolated { self?.settle() }
      })
    }
    // An app without a Dock icon ends without a word from the workspace or from accessibility.
    let exit = DispatchSource.makeProcessSource(identifier: window.pid, eventMask: .exit, queue: .main)
    exit.setEventHandler { [weak self] in MainActor.assumeIsolated { self?.settle() } }
    exit.resume()
    self.exit = exit
    // A click raises a window above the layer.
    unlisten = Desk.watching([.leftMouseDown, .leftMouseUp]) { [weak self] in self?.settle() }
  }

  /// False: the app didn't answer.
  private func listenToWindow() -> Bool {
    guard let element = Windows.element(window) else { return false }
    var made: AXObserver?
    let heard: AXObserverCallback = { _, _, name, context in
      let name = name as String
      MainActor.assumeIsolated { Unmanaged<Following>.fromOpaque(context!).takeUnretainedValue().heard(name) }
    }
    guard AXObserverCreate(window.pid, heard, &made) == .success, let made else { return false }
    let me = Unmanaged.passUnretained(self).toOpaque()
    for name in [kAXMovedNotification, kAXResizedNotification, kAXWindowMiniaturizedNotification, kAXWindowDeminiaturizedNotification,
                 kAXUIElementDestroyedNotification] {
      if AXObserverAddNotification(made, element, name as CFString, me) == .cannotComplete { return false }
    }
    for name in [kAXMainWindowChangedNotification, kAXFocusedWindowChangedNotification] {
      AXObserverAddNotification(made, AXUIElementCreateApplication(window.pid), name as CFString, me)
    }
    CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(made), .commonModes)
    observer = made
    send(.changed) // it may have moved before there was anybody to tell of it
    return true
  }

  private func heard(_ name: String) {
    if name == kAXMovedNotification || name == kAXResizedNotification {
      send(.moved)
      chase()
    } else {
      settle()
    }
  }

  /// The order of windows and what shows can lag behind the news, for as long as an animation lasts.
  private func settle() {
    looks?.cancel()
    send(.changed)
    looks = Task { [weak self] in
      for wait in [100, 300, 600] {
        try? await Task.sleep(for: .milliseconds(wait))
        if Task.isCancelled { return }
        self?.send(.changed)
      }
    }
  }

  private func chase() {
    movedAt = .now
    guard link == nil, let screen = NSScreen.screens.first else { return }
    let link = screen.displayLink(target: self, selector: #selector(tick))
    link.add(to: .main, forMode: .common)
    self.link = link
  }

  @objc private func tick() {
    let now = Desk.mac.place(window.id) ?? .zero
    if now != last {
      last = now
      movedAt = .now
      send(.moved)
    } else if .now - movedAt > .milliseconds(300) {
      link?.invalidate()
      link = nil
    }
  }

  func stop() {
    asking?.stop()
    exit?.cancel()
    looks?.cancel()
    link?.invalidate()
    link = nil
    unlisten?()
    notices.forEach(NSWorkspace.shared.notificationCenter.removeObserver)
    if let observer { CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(observer), .commonModes) }
    observer = nil
  }
}
