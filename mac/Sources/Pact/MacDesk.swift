import AppKit
import Hand

extension Desk {
  /// What Pact's own pointer and keys carry, so that they can be told from the person's: `Touch.mine` in Hand.
  private static let pacts: Int64 = 0x50616374

  static let mac: Desk = {
    let began = ContinuousClock.now
    return Desk(
      inside: { NSApp.isActive && NSApp.windows.contains { !($0 is Panel) && $0.isVisible && !$0.isMiniaturized && $0.canBecomeMain } },
      place: {
        guard let screen = NSScreen.screens.first else { return nil }
        let free = screen.visibleFrame
        return CGRect(x: free.minX, y: screen.frame.maxY - free.maxY, width: free.width, height: free.height)
      },
      ours: {
        let top = NSWindow.windowNumber(at: $0, belowWindowWithWindowNumber: 0)
        return NSApp.window(withWindowNumber: top).map { !($0 is Panel) } ?? false
      },
      tall: { NSScreen.screens.first?.frame.height ?? 0 },
      pointer: { NSEvent.mouseLocation },
      buttonDown: { NSEvent.pressedMouseButtons != 0 },
      now: { ContinuousClock.now - began },
      order: { panel in
        panel.level = .floating
        panel.collectionBehavior.formUnion([.canJoinAllSpaces, .stationary])
        panel.orderFrontRegardless()
        Windows.isLayer(CGWindowID(panel.windowNumber))
      },
      remove: { $0.orderOut(nil) },
      follow: { send in
        let following = Following(send: send)
        return { following.stop() }
      },
      listen: { send in
        watching([.mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged, .leftMouseUp, .rightMouseUp, .otherMouseUp]) { send(.pointer(pacts: $0)) }
          + watching([.leftMouseDown, .rightMouseDown, .otherMouseDown]) { if !$0 { send(.clicked(NSEvent.mouseLocation)) } }
      },
      layer: { Person.layer(areas: $0, hasKeyboard: $1) })
  }()

  /// heard: whether the event was Pact's own.
  fileprivate static func watching(_ events: NSEvent.EventTypeMask, _ heard: @escaping (Bool) -> Void) -> () -> Void {
    let own: (NSEvent) -> Bool = { $0.cgEvent?.getIntegerValueField(.eventSourceUserData) == pacts }
    let others = NSEvent.addGlobalMonitorForEvents(matching: events) { heard(own($0)) }
    let ours = NSEvent.addLocalMonitorForEvents(matching: events) { heard(own($0)); return $0 }
    return { [others, ours].compactMap { $0 }.forEach(NSEvent.removeMonitor) }
  }
}

private func + (a: @escaping () -> Void, b: @escaping () -> Void) -> () -> Void { { a(); b() } }

/// The display's free part changes with the screens, another Space or a full screen app puts the layer behind, and it gives way to Pact's own window.
@MainActor private final class Following {
  private let send: (Seeing) -> Void
  private var notices: [(NotificationCenter, any NSObjectProtocol)] = []

  init(send: @escaping (Seeing) -> Void) {
    self.send = send
    watch(.default, NSApplication.didChangeScreenParametersNotification, .moved)
    watch(NSWorkspace.shared.notificationCenter, NSWorkspace.activeSpaceDidChangeNotification, .changed)
    for name in [NSApplication.didBecomeActiveNotification, NSApplication.didResignActiveNotification, NSWindow.didMiniaturizeNotification, NSWindow.didDeminiaturizeNotification,
                 NSWindow.didChangeOcclusionStateNotification] { watch(.default, name, .moved) }
  }

  private func watch(_ center: NotificationCenter, _ name: Notification.Name, _ what: Seeing) {
    notices.append((center, center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
      MainActor.assumeIsolated { self?.send(what) }
    }))
  }

  func stop() {
    for (center, notice) in notices { center.removeObserver(notice) }
    notices = []
  }
}
